import type * as z from 'zod'
import type { createItemSchema, updateItemSchema } from '@/lib/items'
import type { Item, ItemStatus, ItemType } from '@/server/db/schema'

import { and, asc, desc, eq } from 'drizzle-orm'

import { ENV } from '@/env'
import { advanceDueAt, computeNextNotifyAt, DEFAULT_CURRENCY, resolveRecurrenceAnchorDay } from '@/lib/items'
import { getDb } from '@/server/db'
import { appSettings, items, notificationChannels, notificationLogs } from '@/server/db/schema'
import { getExchangeRates } from '@/server/exchange-rates'

export type CreateItemInput = Omit<z.infer<typeof createItemSchema>, 'notes'> & {
  notes?: string | null
}
export type UpdateItemInput = Omit<z.infer<typeof updateItemSchema>, 'notes'> & {
  notes?: string | null
}
export type ListItemsFilter = {
  type?: ItemType
  status?: ItemStatus
}

function getOrCreateDefaultSettings() {
  const db = getDb()
  const row = db.select().from(appSettings).where(eq(appSettings.id, 1)).get()
  if (row) {
    return row
  }
  const now = new Date().toISOString()
  return db
    .insert(appSettings)
    .values({
      id: 1,
      timezone: ENV.TZ,
      defaultRemindTime: '09:00',
      defaultCurrency: DEFAULT_CURRENCY,
      updatedAt: now,
    })
    .returning()
    .get()
}

async function maybeFetchExchangeRates(rows: readonly Item[], baseCurrency: string) {
  const normalizedBase = baseCurrency.trim().toUpperCase()
  const needsConversion = rows.some(
    (item) =>
      item.type === 'subscription' &&
      item.status === 'active' &&
      item.amountCents !== null &&
      (item.currency ?? DEFAULT_CURRENCY).toUpperCase() !== normalizedBase,
  )
  if (!needsConversion) {
    return null
  }
  return getExchangeRates(normalizedBase)
}

export async function listItems(filter?: ListItemsFilter) {
  const db = getDb()
  const conditions = []

  if (filter?.type) {
    conditions.push(eq(items.type, filter.type))
  }
  if (filter?.status) {
    conditions.push(eq(items.status, filter.status))
  }

  const rows =
    conditions.length > 0
      ? db
          .select()
          .from(items)
          .where(and(...conditions))
          .orderBy(asc(items.dueAt))
          .all()
      : db.select().from(items).orderBy(asc(items.dueAt)).all()

  const settings = getOrCreateDefaultSettings()
  const exchangeRates = await maybeFetchExchangeRates(rows, settings.defaultCurrency)

  return {
    items: rows,
    settings,
    exchangeRates,
  }
}

export async function getOverview() {
  const db = getDb()
  const allItems = db.select().from(items).orderBy(asc(items.dueAt)).all()
  const enabledChannels = db.select().from(notificationChannels).where(eq(notificationChannels.enabled, true)).all()
  const recentLogs = db.select().from(notificationLogs).orderBy(desc(notificationLogs.id)).limit(5).all()
  const settings = getOrCreateDefaultSettings()
  const exchangeRates = await maybeFetchExchangeRates(allItems, settings.defaultCurrency)

  return {
    items: allItems,
    settings,
    exchangeRates,
    channelCount: enabledChannels.length,
    recentLogs,
  }
}

export function createItem(data: CreateItemInput): Item {
  const db = getDb()
  const settings = getOrCreateDefaultSettings()
  const now = new Date().toISOString()
  const nextNotifyAt = computeNextNotifyAt(data.dueAt, data.remindDaysBefore, settings.timezone)
  const recurrenceAnchorDay = resolveRecurrenceAnchorDay(data.dueAt, data.recurrence, settings.timezone)

  const isSubscription = data.type === 'subscription'
  return db
    .insert(items)
    .values({
      type: data.type,
      title: data.title,
      notes: data.notes ?? null,
      status: 'active',
      dueAt: data.dueAt,
      recurrence: data.recurrence,
      recurrenceAnchorDay,
      remindDaysBefore: data.remindDaysBefore,
      nextNotifyAt,
      amountCents: isSubscription ? (data.amountCents ?? 0) : null,
      currency: isSubscription ? (data.currency ?? DEFAULT_CURRENCY) : null,
      createdAt: now,
      updatedAt: now,
    })
    .returning()
    .get()
}

export function updateItem(data: UpdateItemInput): Item {
  const db = getDb()
  const existing = db.select().from(items).where(eq(items.id, data.id)).get()
  if (!existing) {
    throw new Error('Item not found')
  }

  const settings = getOrCreateDefaultSettings()
  const now = new Date().toISOString()

  const preserveNextNotifyAt =
    existing.status === 'active' && data.dueAt === existing.dueAt && data.remindDaysBefore === existing.remindDaysBefore

  const activeNextNotifyAt =
    data.status === 'active' && !preserveNextNotifyAt
      ? computeNextNotifyAt(data.dueAt, data.remindDaysBefore, settings.timezone)
      : existing.nextNotifyAt

  const nextNotifyAt = data.status === 'active' ? activeNextNotifyAt : null

  const recurrenceAnchorDay =
    data.dueAt === existing.dueAt && data.recurrence === existing.recurrence && existing.recurrenceAnchorDay !== null
      ? existing.recurrenceAnchorDay
      : resolveRecurrenceAnchorDay(data.dueAt, data.recurrence, settings.timezone)

  const isSubscription = data.type === 'subscription'

  return db
    .update(items)
    .set({
      type: data.type,
      title: data.title,
      notes: data.notes ?? null,
      status: data.status,
      dueAt: data.dueAt,
      recurrence: data.recurrence,
      recurrenceAnchorDay,
      remindDaysBefore: data.remindDaysBefore,
      nextNotifyAt,
      amountCents: isSubscription ? (data.amountCents ?? 0) : null,
      currency: isSubscription ? (data.currency ?? DEFAULT_CURRENCY) : null,
      updatedAt: now,
    })
    .where(eq(items.id, data.id))
    .returning()
    .get()
}

export function deleteItem(id: number): { ok: true } {
  const db = getDb()
  db.delete(items).where(eq(items.id, id)).run()
  return { ok: true }
}

export function completeOrAdvanceItem(id: number): Item {
  const db = getDb()
  const existing = db.select().from(items).where(eq(items.id, id)).get()
  if (!existing) {
    throw new Error('Item not found')
  }

  const settings = getOrCreateDefaultSettings()
  const now = new Date().toISOString()
  const anchorDay = resolveRecurrenceAnchorDay(
    existing.dueAt,
    existing.recurrence,
    settings.timezone,
    existing.recurrenceAnchorDay,
  )
  const nextDueAt = advanceDueAt(existing.dueAt, existing.recurrence, settings.timezone, anchorDay)

  if (nextDueAt) {
    const nextNotifyAt = computeNextNotifyAt(nextDueAt, existing.remindDaysBefore, settings.timezone)
    return db
      .update(items)
      .set({
        status: 'active',
        dueAt: nextDueAt,
        recurrenceAnchorDay: anchorDay,
        nextNotifyAt,
        updatedAt: now,
      })
      .where(eq(items.id, existing.id))
      .returning()
      .get()
  }

  return db
    .update(items)
    .set({
      status: 'completed',
      nextNotifyAt: null,
      updatedAt: now,
    })
    .where(eq(items.id, existing.id))
    .returning()
    .get()
}

export function toggleItemStatus(id: number, status: ItemStatus): Item {
  const db = getDb()
  const existing = db.select().from(items).where(eq(items.id, id)).get()
  if (!existing) {
    throw new Error('Item not found')
  }

  const settings = getOrCreateDefaultSettings()
  const now = new Date().toISOString()
  const nextNotifyAt =
    status === 'active' ? computeNextNotifyAt(existing.dueAt, existing.remindDaysBefore, settings.timezone) : null

  return db
    .update(items)
    .set({
      status,
      nextNotifyAt,
      updatedAt: now,
    })
    .where(eq(items.id, existing.id))
    .returning()
    .get()
}
