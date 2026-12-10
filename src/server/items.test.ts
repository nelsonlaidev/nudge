import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DEFAULT_CURRENCY, localDateTimeToUtcIso } from '@/lib/items'
import { closeDb, getDb } from '@/server/db'
import { appSettings, items, notificationChannels, notificationLogs } from '@/server/db/schema'
import {
  completeOrAdvanceItem,
  createItem,
  deleteItem,
  getOverview,
  listItems,
  toggleItemStatus,
  updateItem,
} from '@/server/items'

describe('server items operations', () => {
  beforeEach(() => {
    closeDb()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    closeDb()
  })

  describe('createItem', () => {
    it('sets recurrenceAnchorDay for monthly/yearly items and null for non-month-based cadences', () => {
      const tz = 'Asia/Hong_Kong'
      const dueJan31 = localDateTimeToUtcIso('2026-01-31', '09:00', tz)

      const monthly = createItem({
        type: 'subscription',
        title: 'Monthly Sub',
        dueAt: dueJan31,
        recurrence: 'monthly',
        remindDaysBefore: 3,
      })
      expect(monthly.recurrenceAnchorDay).toBe(31)
      expect(monthly.amountCents).toBe(0)
      expect(monthly.currency).toBe(DEFAULT_CURRENCY)
      expect(monthly.nextNotifyAt).toBe(localDateTimeToUtcIso('2026-01-28', '09:00', tz))

      const yearly = createItem({
        type: 'expiration',
        title: 'Leap Cert',
        dueAt: localDateTimeToUtcIso('2024-02-29', '09:00', tz),
        recurrence: 'yearly',
        remindDaysBefore: 7,
      })
      expect(yearly.recurrenceAnchorDay).toBe(29)
      expect(yearly.amountCents).toBeNull()
      expect(yearly.currency).toBeNull()

      const weekly = createItem({
        type: 'reminder',
        title: 'Weekly Task',
        dueAt: dueJan31,
        recurrence: 'weekly',
        remindDaysBefore: 1,
      })
      expect(weekly.recurrenceAnchorDay).toBeNull()

      const daily = createItem({
        type: 'reminder',
        title: 'Daily Task',
        dueAt: dueJan31,
        recurrence: 'daily',
        remindDaysBefore: 0,
      })
      expect(daily.recurrenceAnchorDay).toBeNull()

      const oneTime = createItem({
        type: 'reminder',
        title: 'One-Time Task',
        dueAt: dueJan31,
        recurrence: 'none',
        remindDaysBefore: 0,
      })
      expect(oneTime.recurrenceAnchorDay).toBeNull()
    })

    it('computes nextNotifyAt using app_settings.timezone across DST', () => {
      const db = getDb()
      const tz = 'America/New_York'
      db.update(appSettings).set({ timezone: tz }).where(eq(appSettings.id, 1)).run()

      const mar10 = localDateTimeToUtcIso('2026-03-10', '09:00', tz)
      const created = createItem({
        type: 'reminder',
        title: 'DST Reminder',
        dueAt: mar10,
        recurrence: 'monthly',
        remindDaysBefore: 3,
      })

      expect(created.recurrenceAnchorDay).toBe(10)
      expect(created.nextNotifyAt).toBe(localDateTimeToUtcIso('2026-03-07', '09:00', tz))
    })
  })

  describe('updateItem', () => {
    it('throws when updating a non-existent item', () => {
      getDb()
      expect(() =>
        updateItem({
          id: 999,
          type: 'reminder',
          title: 'Missing',
          status: 'active',
          dueAt: '2026-12-20T09:00:00.000Z',
          recurrence: 'none',
          remindDaysBefore: 0,
        }),
      ).toThrow('Item not found')
    })

    it('preserves settled null nextNotifyAt and clamped anchor day when editing unrelated fields', () => {
      const db = getDb()
      const tz = 'Asia/Hong_Kong'
      const dueFeb28 = localDateTimeToUtcIso('2026-02-28', '09:00', tz)

      const inserted = db
        .insert(items)
        .values({
          type: 'subscription',
          title: 'Cloud Storage',
          notes: 'old note',
          status: 'active',
          dueAt: dueFeb28,
          recurrence: 'monthly',
          recurrenceAnchorDay: 31,
          remindDaysBefore: 3,
          nextNotifyAt: null,
          amountCents: 1000,
          currency: 'USD',
          createdAt: '2026-01-31T01:00:00.000Z',
          updatedAt: '2026-02-25T01:00:00.000Z',
        })
        .returning()
        .get()

      const updated = updateItem({
        id: inserted.id,
        type: 'subscription',
        title: 'Cloud Storage Pro',
        notes: 'updated note',
        status: 'active',
        dueAt: dueFeb28,
        recurrence: 'monthly',
        remindDaysBefore: 3,
        amountCents: 1500,
        currency: 'USD',
      })

      expect(updated.nextNotifyAt).toBeNull()
      expect(updated.recurrenceAnchorDay).toBe(31)
      expect(updated.amountCents).toBe(1500)
    })

    it('recomputes nextNotifyAt on dueAt/remindDaysBefore/resume changes and clears on pause/complete', () => {
      const tz = 'Asia/Hong_Kong'
      const dueDec28 = localDateTimeToUtcIso('2026-12-28', '09:00', tz)
      const created = createItem({
        type: 'subscription',
        title: 'Music',
        dueAt: dueDec28,
        recurrence: 'monthly',
        remindDaysBefore: 3,
        amountCents: 6800,
        currency: 'HKD',
      })

      const leadChanged = updateItem({
        id: created.id,
        type: 'subscription',
        title: 'Music',
        status: 'active',
        dueAt: dueDec28,
        recurrence: 'monthly',
        remindDaysBefore: 5,
        amountCents: 6800,
        currency: 'HKD',
      })
      expect(leadChanged.nextNotifyAt).toBe(localDateTimeToUtcIso('2026-12-23', '09:00', tz))

      const paused = updateItem({
        id: created.id,
        type: 'subscription',
        title: 'Music',
        status: 'paused',
        dueAt: dueDec28,
        recurrence: 'monthly',
        remindDaysBefore: 5,
        amountCents: 6800,
        currency: 'HKD',
      })
      expect(paused.nextNotifyAt).toBeNull()

      const resumed = updateItem({
        id: created.id,
        type: 'subscription',
        title: 'Music',
        status: 'active',
        dueAt: dueDec28,
        recurrence: 'monthly',
        remindDaysBefore: 5,
        amountCents: 6800,
        currency: 'HKD',
      })
      expect(resumed.nextNotifyAt).toBe(localDateTimeToUtcIso('2026-12-23', '09:00', tz))
    })

    it('updates recurrenceAnchorDay when dueAt changes and resets it when changing to non-month recurrence', () => {
      const tz = 'Asia/Hong_Kong'
      const created = createItem({
        type: 'subscription',
        title: 'Gym',
        dueAt: localDateTimeToUtcIso('2026-01-31', '09:00', tz),
        recurrence: 'monthly',
        remindDaysBefore: 0,
      })
      expect(created.recurrenceAnchorDay).toBe(31)

      const movedDate = updateItem({
        id: created.id,
        type: 'subscription',
        title: 'Gym',
        status: 'active',
        dueAt: localDateTimeToUtcIso('2026-02-15', '09:00', tz),
        recurrence: 'monthly',
        remindDaysBefore: 0,
      })
      expect(movedDate.recurrenceAnchorDay).toBe(15)

      const switchedToWeekly = updateItem({
        id: created.id,
        type: 'subscription',
        title: 'Gym',
        status: 'active',
        dueAt: localDateTimeToUtcIso('2026-02-15', '09:00', tz),
        recurrence: 'weekly',
        remindDaysBefore: 0,
      })
      expect(switchedToWeekly.recurrenceAnchorDay).toBeNull()
    })
  })

  describe('completeOrAdvanceItem', () => {
    it('throws when item does not exist', () => {
      getDb()
      expect(() => completeOrAdvanceItem(404)).toThrow('Item not found')
    })

    it('marks one-time items as completed and clears nextNotifyAt', () => {
      const item = createItem({
        type: 'reminder',
        title: 'Dentist',
        dueAt: '2026-12-20T09:00:00.000Z',
        recurrence: 'none',
        remindDaysBefore: 1,
      })

      const completed = completeOrAdvanceItem(item.id)
      expect(completed.status).toBe('completed')
      expect(completed.nextNotifyAt).toBeNull()
    })

    it('advances month-end recurring item preserving anchorDay and backfills legacy null anchorDay', () => {
      const db = getDb()
      const tz = 'Asia/Hong_Kong'
      const jan31 = localDateTimeToUtcIso('2026-01-31', '09:00', tz)

      const legacyRow = db
        .insert(items)
        .values({
          type: 'subscription',
          title: 'Legacy Sub',
          notes: null,
          status: 'active',
          dueAt: jan31,
          recurrence: 'monthly',
          recurrenceAnchorDay: null,
          remindDaysBefore: 2,
          nextNotifyAt: localDateTimeToUtcIso('2026-01-29', '09:00', tz),
          amountCents: 2000,
          currency: 'HKD',
          createdAt: jan31,
          updatedAt: jan31,
        })
        .returning()
        .get()

      const feb = completeOrAdvanceItem(legacyRow.id)
      expect(feb.dueAt).toBe(localDateTimeToUtcIso('2026-02-28', '09:00', tz))
      expect(feb.recurrenceAnchorDay).toBe(31)
      expect(feb.nextNotifyAt).toBe(localDateTimeToUtcIso('2026-02-26', '09:00', tz))

      const mar = completeOrAdvanceItem(legacyRow.id)
      expect(mar.dueAt).toBe(localDateTimeToUtcIso('2026-03-31', '09:00', tz))
      expect(mar.recurrenceAnchorDay).toBe(31)
      expect(mar.nextNotifyAt).toBe(localDateTimeToUtcIso('2026-03-29', '09:00', tz))
    })
  })

  describe('toggleItemStatus', () => {
    it('throws when item does not exist', () => {
      getDb()
      expect(() => toggleItemStatus(123, 'paused')).toThrow('Item not found')
    })

    it('clears nextNotifyAt on pause and recomputes in settings.timezone across DST on resume', () => {
      const db = getDb()
      const tz = 'America/New_York'
      db.update(appSettings).set({ timezone: tz }).where(eq(appSettings.id, 1)).run()

      const mar10 = localDateTimeToUtcIso('2026-03-10', '09:00', tz)
      const created = createItem({
        type: 'reminder',
        title: 'Tax Prep',
        dueAt: mar10,
        recurrence: 'none',
        remindDaysBefore: 3,
      })

      const paused = toggleItemStatus(created.id, 'paused')
      expect(paused.status).toBe('paused')
      expect(paused.nextNotifyAt).toBeNull()

      const resumed = toggleItemStatus(created.id, 'active')
      expect(resumed.status).toBe('active')
      expect(resumed.nextNotifyAt).toBe(localDateTimeToUtcIso('2026-03-07', '09:00', tz))
    })
  })

  describe('deleteItem, listItems, and getOverview', () => {
    it('deletes items and filters/sorts listItems without unnecessary FX fetch', async () => {
      const fetchMock = vi.fn()
      vi.stubGlobal('fetch', fetchMock)

      const itemA = createItem({
        type: 'reminder',
        title: 'Later Reminder',
        dueAt: '2026-12-30T09:00:00.000Z',
        recurrence: 'none',
        remindDaysBefore: 0,
      })
      const itemB = createItem({
        type: 'subscription',
        title: 'Earlier HKD Sub',
        dueAt: '2026-12-20T09:00:00.000Z',
        recurrence: 'monthly',
        remindDaysBefore: 0,
        amountCents: 5000,
        currency: 'HKD',
      })
      toggleItemStatus(itemA.id, 'paused')

      const all = await listItems()
      expect(all.items.map((item) => item.id)).toEqual([itemB.id, itemA.id])
      expect(all.exchangeRates).toBeNull()
      expect(fetchMock).not.toHaveBeenCalled()

      const onlySubs = await listItems({ type: 'subscription' })
      expect(onlySubs.items.map((item) => item.id)).toEqual([itemB.id])

      const onlyPaused = await listItems({ status: 'paused' })
      expect(onlyPaused.items.map((item) => item.id)).toEqual([itemA.id])

      expect(deleteItem(itemA.id)).toEqual({ ok: true })
      const afterDelete = await listItems()
      expect(afterDelete.items.map((item) => item.id)).toEqual([itemB.id])
    })

    it('returns overview with enabled channel count and 5 newest logs', async () => {
      const db = getDb()
      const nowIso = '2026-12-10T09:00:00.000Z'

      createItem({
        type: 'reminder',
        title: 'Check mail',
        dueAt: '2026-12-12T09:00:00.000Z',
        recurrence: 'none',
        remindDaysBefore: 0,
      })

      db.insert(notificationChannels)
        .values([
          {
            name: 'Enabled Channel',
            type: 'discord',
            enabled: true,
            configJson: JSON.stringify({ webhookUrl: 'https://discord.com/api/webhooks/1/a' }),
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          {
            name: 'Disabled Channel',
            type: 'discord',
            enabled: false,
            configJson: JSON.stringify({ webhookUrl: 'https://discord.com/api/webhooks/1/b' }),
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        ])
        .run()

      for (let i = 1; i <= 7; i++) {
        db.insert(notificationLogs)
          .values({
            itemId: null,
            channelId: null,
            itemTitle: `Log ${i}`,
            channelName: 'Enabled Channel',
            scheduledFor: 'test',
            status: 'sent',
            attempts: 1,
            error: null,
            sentAt: nowIso,
          })
          .run()
      }

      const overview = await getOverview()
      expect(overview.items).toHaveLength(1)
      expect(overview.channelCount).toBe(1)
      expect(overview.recentLogs).toHaveLength(5)
      expect(overview.recentLogs.map((log) => log.itemTitle)).toEqual(['Log 7', 'Log 6', 'Log 5', 'Log 4', 'Log 3'])
    })
  })
})
