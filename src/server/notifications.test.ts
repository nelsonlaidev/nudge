import type { Item, NotificationChannel } from '@/server/db/schema'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { closeDb, getDb } from '@/server/db'
import { notificationChannels, notificationLogs } from '@/server/db/schema'
import { formatItemNotificationMessage, sendTestNotification, sendToChannel } from '@/server/notifications'

function makeItem(overrides: Partial<Item>): Item {
  const now = '2026-12-01T00:00:00.000Z'
  return {
    id: 1,
    type: 'subscription',
    title: 'Cloud VM',
    notes: null,
    status: 'active',
    dueAt: '2026-12-28T01:00:00.000Z',
    recurrence: 'monthly',
    recurrenceAnchorDay: 28,
    remindDaysBefore: 3,
    nextNotifyAt: '2026-12-25T01:00:00.000Z',
    amountCents: 1250,
    currency: 'USD',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function makeDiscordChannel(overrides: Partial<NotificationChannel> = {}): NotificationChannel {
  const now = '2026-12-01T00:00:00.000Z'
  return {
    id: 1,
    name: 'Discord Alerts',
    type: 'discord',
    enabled: true,
    configJson: JSON.stringify({ webhookUrl: 'https://discord.com/api/webhooks/1/abc' }),
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function makeTelegramChannel(overrides: Partial<NotificationChannel> = {}): NotificationChannel {
  const now = '2026-12-01T00:00:00.000Z'
  return {
    id: 2,
    name: 'Telegram Bot',
    type: 'telegram',
    enabled: true,
    configJson: JSON.stringify({ botToken: '123456:telegram-token', chatId: '987654' }),
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

describe('notifications service', () => {
  beforeEach(() => {
    closeDb()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    closeDb()
  })

  describe('formatItemNotificationMessage', () => {
    it('formats subscription with amount, currency, recurrence, and notes', () => {
      const msg = formatItemNotificationMessage(
        makeItem({
          type: 'subscription',
          title: 'Hetzner VPS',
          amountCents: 1250,
          currency: 'USD',
          recurrence: 'monthly',
          notes: 'Auto-renew enabled',
        }),
        'Asia/Hong_Kong',
      )

      expect(msg).toContain('[Nudge · Subscription] Hetzner VPS')
      expect(msg).toContain('Due: Dec 28, 2026')
      expect(msg).toContain('(Asia/Hong_Kong)')
      expect(msg).toContain('Amount: $12.50 (Monthly)')
      expect(msg).toContain('Notes: Auto-renew enabled')
    })

    it('formats recurring reminder without notes and one-time expiration without repeat line', () => {
      const reminderMsg = formatItemNotificationMessage(
        makeItem({
          type: 'reminder',
          title: 'Pay water bill',
          recurrence: 'monthly',
          amountCents: null,
          currency: null,
          notes: null,
        }),
        'Asia/Hong_Kong',
      )
      expect(reminderMsg).toContain('[Nudge · Reminder] Pay water bill')
      expect(reminderMsg).toContain('Repeat: Monthly')
      expect(reminderMsg).not.toContain('Notes:')

      const expirationMsg = formatItemNotificationMessage(
        makeItem({
          type: 'expiration',
          title: 'GitHub Token',
          recurrence: 'none',
          amountCents: null,
          currency: null,
          notes: null,
        }),
        'Asia/Hong_Kong',
      )
      expect(expirationMsg).toContain('[Nudge · Expiration] GitHub Token')
      expect(expirationMsg).not.toContain('Repeat:')
      expect(expirationMsg).not.toContain('Amount:')
    })
  })

  describe('sendToChannel', () => {
    it('delivers to Discord webhook and surfaces HTTP errors', async () => {
      const channel = makeDiscordChannel()
      const okFetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
      vi.stubGlobal('fetch', okFetch)

      await expect(sendToChannel(channel, 'Hello Discord')).resolves.toBeUndefined()
      expect(okFetch).toHaveBeenCalledWith(
        'https://discord.com/api/webhooks/1/abc',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ content: 'Hello Discord' }),
        }),
      )

      const errFetch = vi.fn().mockResolvedValue(new Response('Unknown Webhook', { status: 404 }))
      vi.stubGlobal('fetch', errFetch)

      await expect(sendToChannel(channel, 'Hello Discord')).rejects.toThrow('Discord HTTP 404: Unknown Webhook')
    })

    it('delivers to Telegram bot API and handles HTTP and API-level errors', async () => {
      const channel = makeTelegramChannel()
      const okFetch = vi.fn().mockResolvedValue(Response.json({ ok: true }, { status: 200 }))
      vi.stubGlobal('fetch', okFetch)

      await expect(sendToChannel(channel, 'Hello Telegram')).resolves.toBeUndefined()
      expect(okFetch).toHaveBeenCalledWith(
        'https://api.telegram.org/bot123456:telegram-token/sendMessage',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ chat_id: '987654', text: 'Hello Telegram' }),
        }),
      )

      const httpErrFetch = vi.fn().mockResolvedValue(new Response('Internal Error', { status: 500 }))
      vi.stubGlobal('fetch', httpErrFetch)
      await expect(sendToChannel(channel, 'Hello Telegram')).rejects.toThrow('Telegram HTTP 500: Internal Error')

      const apiErrFetch = vi
        .fn()
        .mockResolvedValue(Response.json({ ok: false, description: 'Forbidden' }, { status: 200 }))
      vi.stubGlobal('fetch', apiErrFetch)
      await expect(sendToChannel(channel, 'Hello Telegram')).rejects.toThrow('Telegram API error: Forbidden')
    })
  })

  describe('sendTestNotification', () => {
    it('logs sent and failed test notifications in notification_logs', async () => {
      const db = getDb()
      const nowIso = '2026-12-01T00:00:00.000Z'

      const channel = db
        .insert(notificationChannels)
        .values({
          name: 'Discord Test',
          type: 'discord',
          enabled: true,
          configJson: JSON.stringify({ webhookUrl: 'https://discord.com/api/webhooks/1/test' }),
          createdAt: nowIso,
          updatedAt: nowIso,
        })
        .returning()
        .get()

      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })))
      const okResult = await sendTestNotification(channel)
      expect(okResult).toEqual({ ok: true, error: null })

      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Rate limited', { status: 429 })))
      const failResult = await sendTestNotification(channel)
      expect(failResult).toEqual({ ok: false, error: 'Discord HTTP 429: Rate limited' })

      const logs = db.select().from(notificationLogs).all()
      expect(logs).toHaveLength(2)
      expect(logs[0]?.status).toBe('sent')
      expect(logs[0]?.scheduledFor).toBe('test')
      expect(logs[1]?.status).toBe('failed')
      expect(logs[1]?.error).toBe('Discord HTTP 429: Rate limited')
    })
  })
})
