import type { Item } from '@/server/db/schema'

import { createServerFn } from '@tanstack/react-start'
import { and, asc, desc, eq } from 'drizzle-orm'

import { ENV } from '@/env'
import {
  advanceDueAt,
  computeNextNotifyAt,
  createItemSchema,
  DEFAULT_CURRENCY,
  itemIdSchema,
  listItemsFilterSchema,
  toggleItemStatusSchema,
  updateItemSchema,
} from '@/lib/items'
import { getDb } from '@/server/db'
import { appSettings, items, notificationChannels, notificationLogs } from '@/server/db/schema'
import { getExchangeRates } from '@/server/exchange-rates'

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

export const listItemsFn = createServerFn({ method: 'GET' })
  .validator(listItemsFilterSchema)
  .handler(async ({ data }) => {
    const db = getDb()
    const conditions = []

    if (data?.type) {
      conditions.push(eq(items.type, data.type))
    }
    if (data?.status) {
      conditions.push(eq(items.status, data.status))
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
  })

export const getOverviewFn = createServerFn({ method: 'GET' }).handler(async () => {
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
})

export const createItemFn = createServerFn({ method: 'POST' })
  .validator(createItemSchema)
  .handler(({ data }) => {
    const db = getDb()
    const now = new Date().toISOString()
    const nextNotifyAt = computeNextNotifyAt(data.dueAt, data.remindDaysBefore)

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
        remindDaysBefore: data.remindDaysBefore,
        nextNotifyAt,
        amountCents: isSubscription ? (data.amountCents ?? 0) : null,
        currency: isSubscription ? (data.currency ?? DEFAULT_CURRENCY) : null,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get()
  })

export const updateItemFn = createServerFn({ method: 'POST' })
  .validator(updateItemSchema)
  .handler(({ data }) => {
    const db = getDb()
    const existing = db.select().from(items).where(eq(items.id, data.id)).get()
    if (!existing) {
      throw new Error('Item not found')
    }

    const now = new Date().toISOString()
    const nextNotifyAt = data.status === 'active' ? computeNextNotifyAt(data.dueAt, data.remindDaysBefore) : null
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
        remindDaysBefore: data.remindDaysBefore,
        nextNotifyAt,
        amountCents: isSubscription ? (data.amountCents ?? 0) : null,
        currency: isSubscription ? (data.currency ?? DEFAULT_CURRENCY) : null,
        updatedAt: now,
      })
      .where(eq(items.id, data.id))
      .returning()
      .get()
  })

export const deleteItemFn = createServerFn({ method: 'POST' })
  .validator(itemIdSchema)
  .handler(({ data }) => {
    const db = getDb()
    db.delete(items).where(eq(items.id, data.id)).run()
    return { ok: true }
  })

export const completeOrAdvanceItemFn = createServerFn({ method: 'POST' })
  .validator(itemIdSchema)
  .handler(({ data }) => {
    const db = getDb()
    const existing = db.select().from(items).where(eq(items.id, data.id)).get()
    if (!existing) {
      throw new Error('Item not found')
    }

    const now = new Date().toISOString()
    const nextDueAt = advanceDueAt(existing.dueAt, existing.recurrence)

    if (nextDueAt) {
      const nextNotifyAt = computeNextNotifyAt(nextDueAt, existing.remindDaysBefore)
      return db
        .update(items)
        .set({
          status: 'active',
          dueAt: nextDueAt,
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
  })

export const toggleItemStatusFn = createServerFn({ method: 'POST' })
  .validator(toggleItemStatusSchema)
  .handler(({ data }) => {
    const db = getDb()
    const existing = db.select().from(items).where(eq(items.id, data.id)).get()
    if (!existing) {
      throw new Error('Item not found')
    }

    const now = new Date().toISOString()
    const nextNotifyAt =
      data.status === 'active' ? computeNextNotifyAt(existing.dueAt, existing.remindDaysBefore) : null

    return db
      .update(items)
      .set({
        status: data.status,
        nextNotifyAt,
        updatedAt: now,
      })
      .where(eq(items.id, existing.id))
      .returning()
      .get()
  })
