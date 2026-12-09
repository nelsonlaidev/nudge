import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { closeDb, getDb } from '@/server/db'
import { items, notificationChannels, notificationLogs } from '@/server/db/schema'
import { processDueItems } from '@/server/scheduler'

describe('scheduler processDueItems', () => {
  beforeEach(() => {
    closeDb()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    closeDb()
  })

  it('sends due reminders to Discord and Telegram and clears one-time schedule', async () => {
    const db = getDb()
    const nowIso = '2026-12-10T09:00:00.000Z'

    db.insert(notificationChannels)
      .values([
        {
          name: 'Discord Alerts',
          type: 'discord',
          enabled: true,
          configJson: JSON.stringify({ webhookUrl: 'https://discord.com/api/webhooks/1/abc' }),
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          name: 'Telegram Bot',
          type: 'telegram',
          enabled: true,
          configJson: JSON.stringify({ botToken: '123456:telegram-token', chatId: '987654' }),
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ])
      .run()

    const insertedItem = db
      .insert(items)
      .values({
        type: 'reminder',
        title: 'Renew domain',
        notes: 'example.com',
        status: 'active',
        dueAt: '2026-12-10T09:00:00.000Z',
        recurrence: 'none',
        remindDaysBefore: 0,
        nextNotifyAt: '2026-12-10T08:59:00.000Z',
        amountCents: null,
        currency: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .returning()
      .get()

    const fetchMock = vi.fn().mockResolvedValue(Response.json({ ok: true }, { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const summary = await processDueItems(new Date('2026-12-10T09:00:00.000Z'))

    expect(summary).toEqual({
      processed: 1,
      sent: 2,
      failed: 0,
      skippedNoChannels: false,
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)

    const updatedItem = db.select().from(items).where(eq(items.id, insertedItem.id)).get()
    expect(updatedItem?.nextNotifyAt).toBeNull()

    const logs = db.select().from(notificationLogs).all()
    expect(logs).toHaveLength(2)
    expect(logs.every((log) => log.status === 'sent')).toBe(true)
  })

  it('deduplicates sent channels, retries failed channels, and stops after max attempts', async () => {
    const db = getDb()
    const nowIso = '2026-12-10T09:00:00.000Z'

    db.insert(notificationChannels)
      .values([
        {
          name: 'Discord OK',
          type: 'discord',
          enabled: true,
          configJson: JSON.stringify({ webhookUrl: 'https://discord.com/api/webhooks/1/ok' }),
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          name: 'Telegram Flaky',
          type: 'telegram',
          enabled: true,
          configJson: JSON.stringify({ botToken: '123456:telegram-token', chatId: '987654' }),
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ])
      .run()

    const insertedItem = db
      .insert(items)
      .values({
        type: 'subscription',
        title: 'Cloud VM',
        notes: null,
        status: 'active',
        dueAt: '2026-12-10T09:00:00.000Z',
        recurrence: 'monthly',
        remindDaysBefore: 0,
        nextNotifyAt: '2026-12-10T09:00:00.000Z',
        amountCents: 1200,
        currency: 'USD',
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .returning()
      .get()

    const fetchMock = vi.fn((url: string) => {
      if (url.includes('discord.com')) {
        return new Response(null, { status: 204 })
      }
      return new Response('Bad Gateway', { status: 502 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const now = new Date('2026-12-10T09:01:00.000Z')

    // Attempt 1: Discord succeeds, Telegram fails -> item stays due for retry.
    const run1 = await processDueItems(now)
    expect(run1).toEqual({ processed: 1, sent: 1, failed: 1, skippedNoChannels: false })
    expect(db.select().from(items).where(eq(items.id, insertedItem.id)).get()?.nextNotifyAt).toBe(
      '2026-12-10T09:00:00.000Z',
    )

    // Attempt 2: Only Telegram is retried (Discord skipped via dedupe).
    const run2 = await processDueItems(now)
    expect(run2).toEqual({ processed: 1, sent: 0, failed: 1, skippedNoChannels: false })
    expect(fetchMock).toHaveBeenCalledTimes(3)

    // Attempt 3: Telegram hits MAX_RETRY_ATTEMPTS (3), so recurring item advances to next month.
    const run3 = await processDueItems(now)
    expect(run3).toEqual({ processed: 1, sent: 0, failed: 1, skippedNoChannels: false })

    const advancedItem = db.select().from(items).where(eq(items.id, insertedItem.id)).get()
    expect(advancedItem?.dueAt).toBe('2027-01-10T09:00:00.000Z')
    expect(advancedItem?.nextNotifyAt).toBe('2027-01-10T09:00:00.000Z')
  })
})
