import type { ChannelType, Item, NotificationChannel } from '@/server/db/schema'

import {
  DEFAULT_CURRENCY,
  discordConfigSchema,
  formatCurrency,
  formatDateTimeInTz,
  ITEM_TYPE_LABELS,
  RECURRENCE_LABELS,
  telegramConfigSchema,
} from '@/lib/items'
import { getDb } from '@/server/db'
import { notificationLogs } from '@/server/db/schema'

type DiscordChannelConfig = {
  webhookUrl: string
}

type TelegramChannelConfig = {
  botToken: string
  chatId: string
}

type ParsedChannelConfig =
  | { type: 'discord'; config: DiscordChannelConfig }
  | { type: 'telegram'; config: TelegramChannelConfig }

function parseChannelConfig(type: ChannelType, configJson: string): ParsedChannelConfig {
  const raw: unknown = JSON.parse(configJson)
  if (type === 'discord') {
    return { type: 'discord', config: discordConfigSchema.parse(raw) }
  }
  return { type: 'telegram', config: telegramConfigSchema.parse(raw) }
}

export function formatItemNotificationMessage(item: Item, timezone: string): string {
  const typeLabel = ITEM_TYPE_LABELS[item.type]
  const dueFormatted = formatDateTimeInTz(item.dueAt, timezone)
  const lines = [`[Nudge · ${typeLabel}] ${item.title}`, `Due: ${dueFormatted} (${timezone})`]

  if (item.type === 'subscription' && item.amountCents !== null) {
    const amount = formatCurrency(item.amountCents, item.currency ?? DEFAULT_CURRENCY)
    lines.push(`Amount: ${amount} (${RECURRENCE_LABELS[item.recurrence]})`)
  } else if (item.recurrence !== 'none') {
    lines.push(`Repeat: ${RECURRENCE_LABELS[item.recurrence]}`)
  }

  if (item.notes) {
    lines.push(`Notes: ${item.notes}`)
  }

  return lines.join('\n')
}

export async function sendToChannel(channel: NotificationChannel, text: string): Promise<void> {
  const parsed = parseChannelConfig(channel.type, channel.configJson)

  if (parsed.type === 'discord') {
    const response = await fetch(parsed.config.webhookUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: text }),
      signal: AbortSignal.timeout(10_000),
    })

    if (!response.ok) {
      const body = await response.text().catch(() => '')
      const detail = body ? `: ${body.slice(0, 200)}` : ''
      throw new Error(`Discord HTTP ${response.status}${detail}`)
    }
    return
  }

  const endpoint = `https://api.telegram.org/bot${parsed.config.botToken}/sendMessage`
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      chat_id: parsed.config.chatId,
      text,
    }),
    signal: AbortSignal.timeout(10_000),
  })

  const rawBody = await response.text().catch(() => '')
  if (!response.ok) {
    const detail = rawBody ? `: ${rawBody.slice(0, 200)}` : ''
    throw new Error(`Telegram HTTP ${response.status}${detail}`)
  }

  if (rawBody) {
    try {
      const data = JSON.parse(rawBody) as { ok?: boolean; description?: string }
      if (data.ok === false) {
        throw new Error(`Telegram API error: ${data.description ?? 'Unknown error'}`)
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Telegram API error:')) {
        throw error
      }
    }
  }
}

export async function sendTestNotification(
  channel: NotificationChannel,
): Promise<{ ok: boolean; error: string | null }> {
  const db = getDb()
  const nowIso = new Date().toISOString()
  const text = `[Nudge] Test notification from "${channel.name}". Your channel is configured properly.`

  try {
    await sendToChannel(channel, text)
    db.insert(notificationLogs)
      .values({
        itemId: null,
        channelId: channel.id,
        itemTitle: 'Channel test',
        channelName: channel.name,
        scheduledFor: 'test',
        status: 'sent',
        attempts: 1,
        error: null,
        sentAt: nowIso,
      })
      .run()
    return { ok: true, error: null }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error)
    db.insert(notificationLogs)
      .values({
        itemId: null,
        channelId: channel.id,
        itemTitle: 'Channel test',
        channelName: channel.name,
        scheduledFor: 'test',
        status: 'failed',
        attempts: 1,
        error: errorMessage,
        sentAt: nowIso,
      })
      .run()
    return { ok: false, error: errorMessage }
  }
}
