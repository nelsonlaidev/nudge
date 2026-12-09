import { createServerFn } from '@tanstack/react-start'
import { desc, eq } from 'drizzle-orm'

import { ENV } from '@/env'
import {
  channelIdSchema,
  createChannelSchema,
  DEFAULT_CURRENCY,
  updateChannelSchema,
  updateSettingsSchema,
} from '@/lib/items'
import { getDb } from '@/server/db'
import { appSettings, notificationChannels, notificationLogs } from '@/server/db/schema'
import { sendTestNotification } from '@/server/notifications'
import { processDueItems } from '@/server/scheduler'

export const getSettingsDataFn = createServerFn({ method: 'GET' }).handler(() => {
  const db = getDb()
  const settings = db.select().from(appSettings).where(eq(appSettings.id, 1)).get()
  const channels = db.select().from(notificationChannels).orderBy(desc(notificationChannels.id)).all()
  const logs = db.select().from(notificationLogs).orderBy(desc(notificationLogs.id)).limit(50).all()

  return {
    settings: settings ?? {
      id: 1,
      timezone: ENV.TZ,
      defaultRemindTime: '09:00',
      defaultCurrency: DEFAULT_CURRENCY,
      updatedAt: new Date().toISOString(),
    },
    channels,
    logs,
  }
})

export const updateSettingsFn = createServerFn({ method: 'POST' })
  .validator(updateSettingsSchema)
  .handler(({ data }) => {
    const db = getDb()
    const now = new Date().toISOString()
    return db
      .insert(appSettings)
      .values({
        id: 1,
        timezone: data.timezone,
        defaultRemindTime: data.defaultRemindTime,
        defaultCurrency: data.defaultCurrency,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: appSettings.id,
        set: {
          timezone: data.timezone,
          defaultRemindTime: data.defaultRemindTime,
          defaultCurrency: data.defaultCurrency,
          updatedAt: now,
        },
      })
      .returning()
      .get()
  })

export const createChannelFn = createServerFn({ method: 'POST' })
  .validator(createChannelSchema)
  .handler(({ data }) => {
    const db = getDb()
    const now = new Date().toISOString()

    return db
      .insert(notificationChannels)
      .values({
        name: data.name,
        type: data.type,
        enabled: data.enabled,
        configJson: JSON.stringify(data.config),
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get()
  })

export const updateChannelFn = createServerFn({ method: 'POST' })
  .validator(updateChannelSchema)
  .handler(({ data }) => {
    const db = getDb()
    const existing = db.select().from(notificationChannels).where(eq(notificationChannels.id, data.id)).get()
    if (!existing) {
      throw new Error('Notification channel not found')
    }

    const now = new Date().toISOString()
    return db
      .update(notificationChannels)
      .set({
        name: data.name,
        type: data.type,
        enabled: data.enabled,
        configJson: JSON.stringify(data.config),
        updatedAt: now,
      })
      .where(eq(notificationChannels.id, data.id))
      .returning()
      .get()
  })

export const deleteChannelFn = createServerFn({ method: 'POST' })
  .validator(channelIdSchema)
  .handler(({ data }) => {
    const db = getDb()
    db.delete(notificationChannels).where(eq(notificationChannels.id, data.id)).run()
    return { ok: true }
  })

export const testChannelFn = createServerFn({ method: 'POST' })
  .validator(channelIdSchema)
  .handler(async ({ data }) => {
    const db = getDb()
    const channel = db.select().from(notificationChannels).where(eq(notificationChannels.id, data.id)).get()
    if (!channel) {
      throw new Error('Notification channel not found')
    }

    return sendTestNotification(channel)
  })

export const runSchedulerNowFn = createServerFn({ method: 'POST' }).handler(async () => {
  return processDueItems(new Date())
})
