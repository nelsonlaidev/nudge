import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { localDateTimeToUtcIso } from '@/lib/items'
import { closeDb, getDb } from '@/server/db'
import { appSettings, items, notificationChannels, notificationLogs } from '@/server/db/schema'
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
      advanced: 0,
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
    expect(run1).toEqual({ processed: 1, sent: 1, failed: 1, advanced: 0, skippedNoChannels: false })
    expect(db.select().from(items).where(eq(items.id, insertedItem.id)).get()?.nextNotifyAt).toBe(
      '2026-12-10T09:00:00.000Z',
    )

    // Attempt 2: Only Telegram is retried (Discord skipped via dedupe).
    const run2 = await processDueItems(now)
    expect(run2).toEqual({ processed: 1, sent: 0, failed: 1, advanced: 0, skippedNoChannels: false })
    expect(fetchMock).toHaveBeenCalledTimes(3)

    // Attempt 3: Telegram hits MAX_RETRY_ATTEMPTS (3), so recurring item advances to next month.
    const run3 = await processDueItems(now)
    expect(run3).toEqual({ processed: 1, sent: 0, failed: 1, advanced: 1, skippedNoChannels: false })

    const advancedItem = db.select().from(items).where(eq(items.id, insertedItem.id)).get()
    expect(advancedItem?.dueAt).toBe('2027-01-10T09:00:00.000Z')
    expect(advancedItem?.nextNotifyAt).toBe('2027-01-10T09:00:00.000Z')
  })

  it('advances active recurring items without enabled notification channels while keeping one-time and paused items untouched', async () => {
    const db = getDb()
    const nowIso = '2026-12-01T00:00:00.000Z'
    const dueDec28 = localDateTimeToUtcIso('2026-12-28', '09:00', 'Asia/Hong_Kong')

    const monthlySub = db
      .insert(items)
      .values({
        type: 'subscription',
        title: 'Music Plan',
        notes: null,
        status: 'active',
        dueAt: dueDec28,
        recurrence: 'monthly',
        recurrenceAnchorDay: 28,
        remindDaysBefore: 3,
        nextNotifyAt: localDateTimeToUtcIso('2026-12-25', '09:00', 'Asia/Hong_Kong'),
        amountCents: 6800,
        currency: 'HKD',
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .returning()
      .get()

    const oneTimeReminder = db
      .insert(items)
      .values({
        type: 'reminder',
        title: 'Submit form',
        notes: null,
        status: 'active',
        dueAt: dueDec28,
        recurrence: 'none',
        remindDaysBefore: 0,
        nextNotifyAt: dueDec28,
        amountCents: null,
        currency: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .returning()
      .get()

    const pausedSub = db
      .insert(items)
      .values({
        type: 'subscription',
        title: 'Paused Sub',
        notes: null,
        status: 'paused',
        dueAt: dueDec28,
        recurrence: 'monthly',
        recurrenceAnchorDay: 28,
        remindDaysBefore: 0,
        nextNotifyAt: null,
        amountCents: 1000,
        currency: 'USD',
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .returning()
      .get()

    const summary = await processDueItems(new Date(localDateTimeToUtcIso('2026-12-28', '09:01', 'Asia/Hong_Kong')))

    expect(summary).toEqual({
      processed: 0,
      sent: 0,
      failed: 0,
      advanced: 1,
      skippedNoChannels: true,
    })

    const updatedMonthly = db.select().from(items).where(eq(items.id, monthlySub.id)).get()
    expect(updatedMonthly?.dueAt).toBe(localDateTimeToUtcIso('2027-01-28', '09:00', 'Asia/Hong_Kong'))
    expect(updatedMonthly?.nextNotifyAt).toBe(localDateTimeToUtcIso('2027-01-25', '09:00', 'Asia/Hong_Kong'))
    expect(updatedMonthly?.recurrenceAnchorDay).toBe(28)

    const updatedOneTime = db.select().from(items).where(eq(items.id, oneTimeReminder.id)).get()
    expect(updatedOneTime?.dueAt).toBe(dueDec28)

    const updatedPaused = db.select().from(items).where(eq(items.id, pausedSub.id)).get()
    expect(updatedPaused?.dueAt).toBe(dueDec28)
  })

  it('sends early reminder without advancing dueAt until dueAt passes', async () => {
    const db = getDb()
    const nowIso = '2026-12-01T00:00:00.000Z'
    const tz = 'Asia/Hong_Kong'
    const dueDec28 = localDateTimeToUtcIso('2026-12-28', '09:00', tz)
    const notifyDec25 = localDateTimeToUtcIso('2026-12-25', '09:00', tz)

    db.insert(notificationChannels)
      .values({
        name: 'Discord Alerts',
        type: 'discord',
        enabled: true,
        configJson: JSON.stringify({ webhookUrl: 'https://discord.com/api/webhooks/1/abc' }),
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run()

    const sub = db
      .insert(items)
      .values({
        type: 'subscription',
        title: 'Cloud Storage',
        notes: null,
        status: 'active',
        dueAt: dueDec28,
        recurrence: 'monthly',
        recurrenceAnchorDay: 28,
        remindDaysBefore: 3,
        nextNotifyAt: notifyDec25,
        amountCents: 9900,
        currency: 'HKD',
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .returning()
      .get()

    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)

    // Dec 25: notification fires, nextNotifyAt clears, dueAt stays Dec 28.
    const dec25Run = await processDueItems(new Date(localDateTimeToUtcIso('2026-12-25', '09:01', tz)))
    expect(dec25Run).toEqual({
      processed: 1,
      sent: 1,
      failed: 0,
      advanced: 0,
      skippedNoChannels: false,
    })
    const afterNotify = db.select().from(items).where(eq(items.id, sub.id)).get()
    expect(afterNotify?.dueAt).toBe(dueDec28)
    expect(afterNotify?.nextNotifyAt).toBeNull()

    // Dec 26: nothing sent and dueAt still Dec 28.
    const dec26Run = await processDueItems(new Date(localDateTimeToUtcIso('2026-12-26', '09:01', tz)))
    expect(dec26Run).toEqual({
      processed: 0,
      sent: 0,
      failed: 0,
      advanced: 0,
      skippedNoChannels: false,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Dec 28: dueAt has passed, so item rolls over to Jan 28 with nextNotifyAt Jan 25.
    const dec28Run = await processDueItems(new Date(localDateTimeToUtcIso('2026-12-28', '09:01', tz)))
    expect(dec28Run).toEqual({
      processed: 0,
      sent: 0,
      failed: 0,
      advanced: 1,
      skippedNoChannels: false,
    })
    const afterRollover = db.select().from(items).where(eq(items.id, sub.id)).get()
    expect(afterRollover?.dueAt).toBe(localDateTimeToUtcIso('2027-01-28', '09:00', tz))
    expect(afterRollover?.nextNotifyAt).toBe(localDateTimeToUtcIso('2027-01-25', '09:00', tz))
  })

  it('preserves month-end anchor day across scheduler rollovers', async () => {
    const db = getDb()
    const nowIso = '2026-01-01T00:00:00.000Z'
    const tz = 'Asia/Hong_Kong'
    const jan31 = localDateTimeToUtcIso('2026-01-31', '09:00', tz)

    const sub = db
      .insert(items)
      .values({
        type: 'subscription',
        title: 'Month-End Plan',
        notes: null,
        status: 'active',
        dueAt: jan31,
        recurrence: 'monthly',
        recurrenceAnchorDay: null,
        remindDaysBefore: 0,
        nextNotifyAt: jan31,
        amountCents: 1500,
        currency: 'USD',
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .returning()
      .get()

    await processDueItems(new Date(localDateTimeToUtcIso('2026-01-31', '09:01', tz)))
    const febItem = db.select().from(items).where(eq(items.id, sub.id)).get()
    expect(febItem?.dueAt).toBe(localDateTimeToUtcIso('2026-02-28', '09:00', tz))
    expect(febItem?.recurrenceAnchorDay).toBe(31)

    await processDueItems(new Date(localDateTimeToUtcIso('2026-02-28', '09:01', tz)))
    const marItem = db.select().from(items).where(eq(items.id, sub.id)).get()
    expect(marItem?.dueAt).toBe(localDateTimeToUtcIso('2026-03-31', '09:00', tz))
    expect(marItem?.recurrenceAnchorDay).toBe(31)
  })

  it('sends notification with current due date before advancing on exact due timestamp with remindDaysBefore=0', async () => {
    const db = getDb()
    const tz = 'Asia/Hong_Kong'
    const nowIso = '2026-12-01T00:00:00.000Z'
    const dueDec28 = localDateTimeToUtcIso('2026-12-28', '09:00', tz)

    db.insert(notificationChannels)
      .values({
        name: 'Discord Alerts',
        type: 'discord',
        enabled: true,
        configJson: JSON.stringify({ webhookUrl: 'https://discord.com/api/webhooks/1/abc' }),
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run()

    const sub = db
      .insert(items)
      .values({
        type: 'subscription',
        title: 'Domain Hosting',
        notes: null,
        status: 'active',
        dueAt: dueDec28,
        recurrence: 'monthly',
        recurrenceAnchorDay: 28,
        remindDaysBefore: 0,
        nextNotifyAt: dueDec28,
        amountCents: 1200,
        currency: 'USD',
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .returning()
      .get()

    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)

    const summary = await processDueItems(new Date(dueDec28))
    expect(summary).toEqual({
      processed: 1,
      sent: 1,
      failed: 0,
      advanced: 1,
      skippedNoChannels: false,
    })

    const requestInit = fetchMock.mock.calls[0]?.[1] as { body?: string } | undefined
    const payload = JSON.parse(requestInit?.body ?? '{}') as { content?: string }
    expect(payload.content).toContain('Dec 28, 2026')

    const updated = db.select().from(items).where(eq(items.id, sub.id)).get()
    expect(updated?.dueAt).toBe(localDateTimeToUtcIso('2027-01-28', '09:00', tz))
    expect(updated?.nextNotifyAt).toBe(localDateTimeToUtcIso('2027-01-28', '09:00', tz))
  })

  it('catches up multi-month downtime cleanly without skipping an upcoming cycle or bursting notifications', async () => {
    const db = getDb()
    const tz = 'Asia/Hong_Kong'
    const nowIso = '2026-12-01T00:00:00.000Z'
    const dueDec28 = localDateTimeToUtcIso('2026-12-28', '09:00', tz)

    db.insert(notificationChannels)
      .values({
        name: 'Discord Alerts',
        type: 'discord',
        enabled: true,
        configJson: JSON.stringify({ webhookUrl: 'https://discord.com/api/webhooks/1/abc' }),
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run()

    const sub = db
      .insert(items)
      .values({
        type: 'subscription',
        title: 'Server Bill',
        notes: null,
        status: 'active',
        dueAt: dueDec28,
        recurrence: 'monthly',
        recurrenceAnchorDay: 28,
        remindDaysBefore: 3,
        nextNotifyAt: localDateTimeToUtcIso('2026-12-25', '09:00', tz),
        amountCents: 2000,
        currency: 'USD',
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .returning()
      .get()

    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)

    const mar26 = new Date(localDateTimeToUtcIso('2027-03-26', '10:00', tz))
    const run1 = await processDueItems(mar26)
    expect(run1).toEqual({
      processed: 1,
      sent: 1,
      failed: 0,
      advanced: 1,
      skippedNoChannels: false,
    })

    const afterRun1 = db.select().from(items).where(eq(items.id, sub.id)).get()
    expect(afterRun1?.dueAt).toBe(localDateTimeToUtcIso('2027-03-28', '09:00', tz))
    expect(afterRun1?.nextNotifyAt).toBe(localDateTimeToUtcIso('2027-03-25', '09:00', tz))

    const mar26Plus1m = new Date(localDateTimeToUtcIso('2027-03-26', '10:01', tz))
    const run2 = await processDueItems(mar26Plus1m)
    expect(run2).toEqual({
      processed: 1,
      sent: 1,
      failed: 0,
      advanced: 0,
      skippedNoChannels: false,
    })

    const afterRun2 = db.select().from(items).where(eq(items.id, sub.id)).get()
    expect(afterRun2?.dueAt).toBe(localDateTimeToUtcIso('2027-03-28', '09:00', tz))
    expect(afterRun2?.nextNotifyAt).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('handles remindDaysBefore larger than recurrence interval without skipping cycles', async () => {
    const db = getDb()
    const tz = 'Asia/Hong_Kong'
    const nowIso = '2026-12-01T00:00:00.000Z'
    const dueDec10 = localDateTimeToUtcIso('2026-12-10', '09:00', tz)

    db.insert(notificationChannels)
      .values({
        name: 'Discord Alerts',
        type: 'discord',
        enabled: true,
        configJson: JSON.stringify({ webhookUrl: 'https://discord.com/api/webhooks/1/abc' }),
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run()

    const daily = db
      .insert(items)
      .values({
        type: 'reminder',
        title: 'Daily Check',
        notes: null,
        status: 'active',
        dueAt: dueDec10,
        recurrence: 'daily',
        recurrenceAnchorDay: null,
        remindDaysBefore: 3,
        nextNotifyAt: localDateTimeToUtcIso('2026-12-07', '09:00', tz),
        amountCents: null,
        currency: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .returning()
      .get()

    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)

    const dec10Run = await processDueItems(new Date(localDateTimeToUtcIso('2026-12-10', '09:01', tz)))
    expect(dec10Run).toEqual({
      processed: 1,
      sent: 1,
      failed: 0,
      advanced: 1,
      skippedNoChannels: false,
    })

    const afterDec10 = db.select().from(items).where(eq(items.id, daily.id)).get()
    expect(afterDec10?.dueAt).toBe(localDateTimeToUtcIso('2026-12-11', '09:00', tz))
    expect(afterDec10?.nextNotifyAt).toBe(localDateTimeToUtcIso('2026-12-08', '09:00', tz))
  })

  it('delivers reminder if a notification channel is enabled mid-lead-window before dueAt', async () => {
    const db = getDb()
    const tz = 'Asia/Hong_Kong'
    const nowIso = '2026-12-01T00:00:00.000Z'
    const dueDec28 = localDateTimeToUtcIso('2026-12-28', '09:00', tz)
    const notifyDec25 = localDateTimeToUtcIso('2026-12-25', '09:00', tz)

    const sub = db
      .insert(items)
      .values({
        type: 'subscription',
        title: 'Video Plan',
        notes: null,
        status: 'active',
        dueAt: dueDec28,
        recurrence: 'monthly',
        recurrenceAnchorDay: 28,
        remindDaysBefore: 3,
        nextNotifyAt: notifyDec25,
        amountCents: 1500,
        currency: 'USD',
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .returning()
      .get()

    // Dec 25: no channels enabled yet -> nothing sent, dueAt stays Dec 28.
    const dec25Run = await processDueItems(new Date(localDateTimeToUtcIso('2026-12-25', '09:01', tz)))
    expect(dec25Run).toEqual({
      processed: 0,
      sent: 0,
      failed: 0,
      advanced: 0,
      skippedNoChannels: true,
    })
    expect(db.select().from(items).where(eq(items.id, sub.id)).get()?.dueAt).toBe(dueDec28)

    // Dec 26: channel gets added & enabled -> reminder fires and nextNotifyAt clears.
    db.insert(notificationChannels)
      .values({
        name: 'Discord Alerts',
        type: 'discord',
        enabled: true,
        configJson: JSON.stringify({ webhookUrl: 'https://discord.com/api/webhooks/1/abc' }),
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .run()

    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)

    const dec26Run = await processDueItems(new Date(localDateTimeToUtcIso('2026-12-26', '09:01', tz)))
    expect(dec26Run).toEqual({
      processed: 1,
      sent: 1,
      failed: 0,
      advanced: 0,
      skippedNoChannels: false,
    })
    const afterDec26 = db.select().from(items).where(eq(items.id, sub.id)).get()
    expect(afterDec26?.dueAt).toBe(dueDec28)
    expect(afterDec26?.nextNotifyAt).toBeNull()

    // Dec 28: rolls over to Jan 28.
    const dec28Run = await processDueItems(new Date(localDateTimeToUtcIso('2026-12-28', '09:01', tz)))
    expect(dec28Run).toEqual({
      processed: 0,
      sent: 0,
      failed: 0,
      advanced: 1,
      skippedNoChannels: false,
    })
    expect(db.select().from(items).where(eq(items.id, sub.id)).get()?.dueAt).toBe(
      localDateTimeToUtcIso('2027-01-28', '09:00', tz),
    )
  })

  it('uses non-default app_settings.timezone across DST transition during scheduler rollover', async () => {
    const db = getDb()
    const tz = 'America/New_York'
    const nowIso = '2026-02-01T00:00:00.000Z'
    db.update(appSettings).set({ timezone: tz }).where(eq(appSettings.id, 1)).run()

    const feb15 = localDateTimeToUtcIso('2026-02-15', '09:00', tz)
    const sub = db
      .insert(items)
      .values({
        type: 'subscription',
        title: 'US News',
        notes: null,
        status: 'active',
        dueAt: feb15,
        recurrence: 'monthly',
        recurrenceAnchorDay: 15,
        remindDaysBefore: 3,
        nextNotifyAt: null,
        amountCents: 1000,
        currency: 'USD',
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      .returning()
      .get()

    const summary = await processDueItems(new Date(localDateTimeToUtcIso('2026-02-15', '09:01', tz)))
    expect(summary).toEqual({
      processed: 0,
      sent: 0,
      failed: 0,
      advanced: 1,
      skippedNoChannels: true,
    })

    const rolled = db.select().from(items).where(eq(items.id, sub.id)).get()
    expect(rolled?.dueAt).toBe(localDateTimeToUtcIso('2026-03-15', '09:00', tz))
    expect(rolled?.nextNotifyAt).toBe(localDateTimeToUtcIso('2026-03-12', '09:00', tz))
  })
})
