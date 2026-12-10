import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const items = sqliteTable(
  'items',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    type: text('type', { enum: ['reminder', 'expiration', 'subscription'] }).notNull(),
    title: text('title').notNull(),
    notes: text('notes'),
    status: text('status', { enum: ['active', 'paused', 'completed'] })
      .notNull()
      .default('active'),
    dueAt: text('due_at').notNull(),
    recurrence: text('recurrence', { enum: ['none', 'daily', 'weekly', 'monthly', 'yearly'] })
      .notNull()
      .default('none'),
    recurrenceAnchorDay: integer('recurrence_anchor_day'),
    remindDaysBefore: integer('remind_days_before').notNull().default(0),
    nextNotifyAt: text('next_notify_at'),
    amountCents: integer('amount_cents'),
    currency: text('currency'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('items_status_next_notify_idx').on(table.status, table.nextNotifyAt),
    index('items_status_due_at_idx').on(table.status, table.dueAt),
  ],
)

export const notificationChannels = sqliteTable('notification_channels', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  type: text('type', { enum: ['discord', 'telegram'] }).notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  configJson: text('config_json').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
})

export const notificationLogs = sqliteTable(
  'notification_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    itemId: integer('item_id').references(() => items.id, { onDelete: 'set null' }),
    channelId: integer('channel_id').references(() => notificationChannels.id, { onDelete: 'set null' }),
    itemTitle: text('item_title').notNull(),
    channelName: text('channel_name').notNull(),
    scheduledFor: text('scheduled_for').notNull(),
    status: text('status', { enum: ['sent', 'failed'] }).notNull(),
    attempts: integer('attempts').notNull().default(1),
    error: text('error'),
    sentAt: text('sent_at').notNull(),
  },
  (table) => [index('notification_logs_dedupe_idx').on(table.itemId, table.channelId, table.scheduledFor)],
)

export const appSettings = sqliteTable('app_settings', {
  id: integer('id').primaryKey(),
  timezone: text('timezone').notNull().default('Asia/Hong_Kong'),
  defaultRemindTime: text('default_remind_time').notNull().default('09:00'),
  defaultCurrency: text('default_currency').notNull().default('HKD'),
  updatedAt: text('updated_at').notNull(),
})

export const exchangeRates = sqliteTable('exchange_rates', {
  baseCurrency: text('base_currency').primaryKey(),
  ratesJson: text('rates_json').notNull(),
  rateDate: text('rate_date').notNull(),
  fetchedAt: text('fetched_at').notNull(),
})

export type Item = typeof items.$inferSelect
export type ItemType = Item['type']
export type ItemStatus = Item['status']
export type Recurrence = Item['recurrence']

export type NotificationChannel = typeof notificationChannels.$inferSelect
export type ChannelType = NotificationChannel['type']

export type NotificationLog = typeof notificationLogs.$inferSelect

export type AppSettings = typeof appSettings.$inferSelect
