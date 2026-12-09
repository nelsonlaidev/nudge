import type { Item, NotificationChannel, NotificationLog } from '@/server/db/schema'

import { and, eq, isNotNull, lte } from 'drizzle-orm'
import cron from 'node-cron'

import { advancePastNow, DEFAULT_TIMEZONE } from '@/lib/items'
import { getDb } from '@/server/db'
import { appSettings, items, notificationChannels, notificationLogs } from '@/server/db/schema'
import { formatItemNotificationMessage, sendToChannel } from '@/server/notifications'

const MAX_RETRY_ATTEMPTS = 3

export type SchedulerRunSummary = {
  processed: number
  sent: number
  failed: number
  skippedNoChannels: boolean
}

const globalForScheduler = globalThis as typeof globalThis & {
  __nudgeSchedulerStarted?: boolean
}

type ChannelDeliveryOutcome = 'skipped' | 'sent' | 'failed-final' | 'failed-retryable'

async function deliverToChannel(
  item: Item,
  channel: NotificationChannel,
  scheduledFor: string,
  message: string,
  existingLog: NotificationLog | undefined,
): Promise<ChannelDeliveryOutcome> {
  if (existingLog?.status === 'sent') {
    return 'skipped'
  }

  if (existingLog?.status === 'failed' && existingLog.attempts >= MAX_RETRY_ATTEMPTS) {
    return 'skipped'
  }

  const db = getDb()
  const attemptTimestamp = new Date().toISOString()
  const nextAttempts = (existingLog?.attempts ?? 0) + 1

  try {
    await sendToChannel(channel, message)

    if (existingLog) {
      db.update(notificationLogs)
        .set({
          itemTitle: item.title,
          channelName: channel.name,
          status: 'sent',
          attempts: nextAttempts,
          error: null,
          sentAt: attemptTimestamp,
        })
        .where(eq(notificationLogs.id, existingLog.id))
        .run()
    } else {
      db.insert(notificationLogs)
        .values({
          itemId: item.id,
          channelId: channel.id,
          itemTitle: item.title,
          channelName: channel.name,
          scheduledFor,
          status: 'sent',
          attempts: 1,
          error: null,
          sentAt: attemptTimestamp,
        })
        .run()
    }

    return 'sent'
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error)

    if (existingLog) {
      db.update(notificationLogs)
        .set({
          itemTitle: item.title,
          channelName: channel.name,
          status: 'failed',
          attempts: nextAttempts,
          error: errorMessage,
          sentAt: attemptTimestamp,
        })
        .where(eq(notificationLogs.id, existingLog.id))
        .run()
    } else {
      db.insert(notificationLogs)
        .values({
          itemId: item.id,
          channelId: channel.id,
          itemTitle: item.title,
          channelName: channel.name,
          scheduledFor,
          status: 'failed',
          attempts: 1,
          error: errorMessage,
          sentAt: attemptTimestamp,
        })
        .run()
    }

    return nextAttempts < MAX_RETRY_ATTEMPTS ? 'failed-retryable' : 'failed-final'
  }
}

async function processSingleItem(
  item: Item,
  enabledChannels: readonly NotificationChannel[],
  timezone: string,
  now: Date,
): Promise<{ sent: number; failed: number }> {
  const scheduledFor = item.nextNotifyAt
  if (!scheduledFor) {
    return { sent: 0, failed: 0 }
  }

  const db = getDb()
  const existingLogs = db
    .select()
    .from(notificationLogs)
    .where(and(eq(notificationLogs.itemId, item.id), eq(notificationLogs.scheduledFor, scheduledFor)))
    .all()

  const logByChannel = new Map(existingLogs.map((log) => [log.channelId, log]))
  const message = formatItemNotificationMessage(item, timezone)

  const outcomes = await Promise.all(
    enabledChannels.map(async (channel) =>
      deliverToChannel(item, channel, scheduledFor, message, logByChannel.get(channel.id)),
    ),
  )

  let sent = 0
  let failed = 0
  let allChannelsSettled = true

  for (const outcome of outcomes) {
    if (outcome === 'sent') {
      sent += 1
    } else if (outcome === 'failed-final') {
      failed += 1
    } else if (outcome === 'failed-retryable') {
      failed += 1
      allChannelsSettled = false
    }
  }

  if (allChannelsSettled) {
    const updatedAt = new Date().toISOString()
    if (item.recurrence === 'none') {
      db.update(items)
        .set({
          nextNotifyAt: null,
          updatedAt,
        })
        .where(eq(items.id, item.id))
        .run()
    } else {
      const nextCycle = advancePastNow(item.dueAt, item.recurrence, item.remindDaysBefore, now)
      if (nextCycle) {
        db.update(items)
          .set({
            dueAt: nextCycle.dueAt,
            nextNotifyAt: nextCycle.nextNotifyAt,
            updatedAt,
          })
          .where(eq(items.id, item.id))
          .run()
      }
    }
  }

  return { sent, failed }
}

/**
 * Processes all active items whose `nextNotifyAt` is at or before `now`,
 * deduplicating per `(itemId, channelId, scheduledFor)` and retrying failed deliveries
 * up to `MAX_RETRY_ATTEMPTS` before advancing or clearing the schedule.
 */
export async function processDueItems(now: Date = new Date()): Promise<SchedulerRunSummary> {
  const db = getDb()
  const nowIso = now.toISOString()

  const settings = db.select().from(appSettings).where(eq(appSettings.id, 1)).get()
  const timezone = settings?.timezone ?? DEFAULT_TIMEZONE

  const enabledChannels = db.select().from(notificationChannels).where(eq(notificationChannels.enabled, true)).all()
  if (enabledChannels.length === 0) {
    return { processed: 0, sent: 0, failed: 0, skippedNoChannels: true }
  }

  const dueItems = db
    .select()
    .from(items)
    .where(and(eq(items.status, 'active'), isNotNull(items.nextNotifyAt), lte(items.nextNotifyAt, nowIso)))
    .all()

  const results = await Promise.all(
    dueItems.map(async (item) => processSingleItem(item, enabledChannels, timezone, now)),
  )

  let sent = 0
  let failed = 0
  for (const result of results) {
    sent += result.sent
    failed += result.failed
  }

  return {
    processed: dueItems.length,
    sent,
    failed,
    skippedNoChannels: false,
  }
}

async function runScheduledTick(label: string): Promise<void> {
  try {
    await processDueItems()
  } catch (error) {
    console.error(`[nudge-scheduler] ${label} failed:`, error)
  }
}

/**
 * Starts the minute-level background reminder scheduler once per server process.
 */
export function ensureSchedulerStarted(): void {
  if (globalForScheduler.__nudgeSchedulerStarted) {
    return
  }

  globalForScheduler.__nudgeSchedulerStarted = true

  cron.schedule(
    '* * * * *',
    () => {
      void runScheduledTick('Scheduled tick')
    },
    { noOverlap: true },
  )

  // Run an initial catch-up check shortly after boot so missed notifications during downtime fire promptly.
  const catchupTimer = setTimeout(() => {
    void runScheduledTick('Initial catch-up check')
  }, 2000)
  catchupTimer.unref()
}
