import type { ChannelType, Item, ItemType, Recurrence } from '@/server/db/schema'

import { differenceInCalendarDays } from 'date-fns'
import * as z from 'zod'

export const ITEM_TYPES = ['reminder', 'expiration', 'subscription'] as const
export const ITEM_STATUSES = ['active', 'paused', 'completed'] as const
export const RECURRENCES = ['none', 'daily', 'weekly', 'monthly', 'yearly'] as const
export const CHANNEL_TYPES = ['discord', 'telegram'] as const

export const ITEM_TYPE_LABELS: Record<ItemType, string> = {
  reminder: 'Reminder',
  expiration: 'Expiration',
  subscription: 'Subscription',
}

export const RECURRENCE_LABELS: Record<Recurrence, string> = {
  none: 'One-time',
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
}

export const CHANNEL_TYPE_LABELS: Record<ChannelType, string> = {
  discord: 'Discord',
  telegram: 'Telegram',
}

export const DEFAULT_TIMEZONE = 'Asia/Hong_Kong'
export const DEFAULT_CURRENCY = 'HKD'

export const COMMON_CURRENCIES = ['HKD', 'USD', 'TWD', 'EUR', 'GBP', 'JPY', 'SGD'] as const

export const COMMON_TIMEZONES = [
  'Asia/Hong_Kong',
  'Asia/Taipei',
  'Asia/Tokyo',
  'Asia/Singapore',
  'UTC',
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
] as const

const isoDatetimeSchema = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), {
    message: 'Invalid ISO date/time',
  })
  .transform((value) => new Date(value).toISOString())

const itemFieldsBaseSchema = z.object({
  type: z.enum(ITEM_TYPES),
  title: z.string().trim().min(1, 'Title is required').max(160),
  notes: z
    .string()
    .trim()
    .max(2000)
    .nullable()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : null)),
  dueAt: isoDatetimeSchema,
  recurrence: z.enum(RECURRENCES).default('none'),
  remindDaysBefore: z.number().int().min(0).max(365).default(0),
  amountCents: z.number().int().min(0).nullable().optional(),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/i, 'Currency must be a 3-letter code')
    .transform((value) => value.toUpperCase())
    .nullable()
    .optional(),
})

export const createItemSchema = itemFieldsBaseSchema

export const updateItemSchema = itemFieldsBaseSchema.extend({
  id: z.number().int().positive(),
  status: z.enum(ITEM_STATUSES),
})

export const itemIdSchema = z.object({
  id: z.number().int().positive(),
})

export const toggleItemStatusSchema = z.object({
  id: z.number().int().positive(),
  status: z.enum(ITEM_STATUSES),
})

export const listItemsFilterSchema = z
  .object({
    type: z.enum(ITEM_TYPES).optional(),
    status: z.enum(ITEM_STATUSES).optional(),
  })
  .optional()

export const discordConfigSchema = z.object({
  webhookUrl: z
    .string()
    .trim()
    .pipe(z.url('Enter a valid Discord webhook URL'))
    .refine((value) => value.startsWith('https://') || value.startsWith('http://'), {
      message: 'Webhook URL must start with http:// or https://',
    }),
})

export const telegramConfigSchema = z.object({
  botToken: z.string().trim().min(10, 'Telegram bot token is required'),
  chatId: z.string().trim().min(1, 'Telegram chat ID is required'),
})

export const createChannelSchema = z.discriminatedUnion('type', [
  z.object({
    name: z.string().trim().min(1, 'Name is required').max(80),
    type: z.literal('discord'),
    enabled: z.boolean().default(true),
    config: discordConfigSchema,
  }),
  z.object({
    name: z.string().trim().min(1, 'Name is required').max(80),
    type: z.literal('telegram'),
    enabled: z.boolean().default(true),
    config: telegramConfigSchema,
  }),
])

export const updateChannelSchema = z.discriminatedUnion('type', [
  z.object({
    id: z.number().int().positive(),
    name: z.string().trim().min(1, 'Name is required').max(80),
    type: z.literal('discord'),
    enabled: z.boolean(),
    config: discordConfigSchema,
  }),
  z.object({
    id: z.number().int().positive(),
    name: z.string().trim().min(1, 'Name is required').max(80),
    type: z.literal('telegram'),
    enabled: z.boolean(),
    config: telegramConfigSchema,
  }),
])

export const channelIdSchema = z.object({
  id: z.number().int().positive(),
})

function isValidTimezone(timezone: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: timezone })
    return true
  } catch {
    return false
  }
}

export const updateSettingsSchema = z.object({
  timezone: z.string().trim().min(1).refine(isValidTimezone, {
    message: 'Enter a valid IANA timezone (e.g. Asia/Hong_Kong or UTC)',
  }),
  defaultRemindTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm 24-hour format (e.g. 09:00)'),
  defaultCurrency: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/i, 'Currency must be a 3-letter ISO code')
    .transform((value) => value.toUpperCase()),
})

/**
 * Resolves the day-of-month anchor (1-31) for monthly and yearly recurring items in `timezone`.
 */
export function resolveRecurrenceAnchorDay(
  dueAtIso: string,
  recurrence: Recurrence,
  timezone: string = DEFAULT_TIMEZONE,
  existingAnchorDay?: number | null,
): number | null {
  if (recurrence !== 'monthly' && recurrence !== 'yearly') {
    return null
  }
  if (typeof existingAnchorDay === 'number' && existingAnchorDay >= 1 && existingAnchorDay <= 31) {
    return existingAnchorDay
  }
  return getTimeZoneDateParts(new Date(dueAtIso), timezone).day
}

/**
 * Computes the next notification timestamp for an item based on its due date, lead days, and timezone.
 */
export function computeNextNotifyAt(
  dueAtIso: string,
  remindDaysBefore: number,
  timezone: string = DEFAULT_TIMEZONE,
): string {
  if (remindDaysBefore <= 0) {
    return new Date(dueAtIso).toISOString()
  }
  const parts = getTimeZoneDateParts(new Date(dueAtIso), timezone)
  const shifted = shiftCalendarDays(parts.year, parts.month, parts.day, -remindDaysBefore)
  return localPartsToUtcIso(shifted.year, shifted.month, shifted.day, parts.hour, parts.minute, parts.second, timezone)
}

/**
 * Advances a due timestamp by one recurrence interval in `timezone`, preserving anchor day for month-end dates,
 * or returns null for one-time items.
 */
export function advanceDueAt(
  dueAtIso: string,
  recurrence: Recurrence,
  timezone: string = DEFAULT_TIMEZONE,
  anchorDay?: number | null,
): string | null {
  if (recurrence === 'none') {
    return null
  }

  const parts = getTimeZoneDateParts(new Date(dueAtIso), timezone)

  switch (recurrence) {
    case 'daily': {
      const shifted = shiftCalendarDays(parts.year, parts.month, parts.day, 1)
      return localPartsToUtcIso(
        shifted.year,
        shifted.month,
        shifted.day,
        parts.hour,
        parts.minute,
        parts.second,
        timezone,
      )
    }
    case 'weekly': {
      const shifted = shiftCalendarDays(parts.year, parts.month, parts.day, 7)
      return localPartsToUtcIso(
        shifted.year,
        shifted.month,
        shifted.day,
        parts.hour,
        parts.minute,
        parts.second,
        timezone,
      )
    }
    case 'monthly': {
      const totalMonths = parts.year * 12 + (parts.month - 1) + 1
      const targetYear = Math.floor(totalMonths / 12)
      const targetMonth = (totalMonths % 12) + 1
      const desiredDay = resolveRecurrenceAnchorDay(dueAtIso, 'monthly', timezone, anchorDay) ?? parts.day
      const targetDay = Math.min(desiredDay, getDaysInMonth(targetYear, targetMonth))
      return localPartsToUtcIso(targetYear, targetMonth, targetDay, parts.hour, parts.minute, parts.second, timezone)
    }
    case 'yearly': {
      const targetYear = parts.year + 1
      const targetMonth = parts.month
      const desiredDay = resolveRecurrenceAnchorDay(dueAtIso, 'yearly', timezone, anchorDay) ?? parts.day
      const targetDay = Math.min(desiredDay, getDaysInMonth(targetYear, targetMonth))
      return localPartsToUtcIso(targetYear, targetMonth, targetDay, parts.hour, parts.minute, parts.second, timezone)
    }
  }
}

/**
 * Advances a recurring item forward until its due timestamp is strictly
 * in the future relative to `now`, avoiding notification bursts after downtime.
 */
export function advancePastNow(
  dueAtIso: string,
  recurrence: Recurrence,
  remindDaysBefore: number,
  now: Date = new Date(),
  timezone: string = DEFAULT_TIMEZONE,
  anchorDay?: number | null,
): { dueAt: string; nextNotifyAt: string; anchorDay: number | null } | null {
  if (recurrence === 'none') {
    return null
  }

  const resolvedAnchorDay = resolveRecurrenceAnchorDay(dueAtIso, recurrence, timezone, anchorDay)
  let currentDueAt = dueAtIso
  const nowMs = now.getTime()

  for (let guard = 0; guard < 1000; guard++) {
    const nextDue = advanceDueAt(currentDueAt, recurrence, timezone, resolvedAnchorDay)
    if (!nextDue) {
      return null
    }
    currentDueAt = nextDue
    if (new Date(currentDueAt).getTime() > nowMs) {
      return {
        dueAt: currentDueAt,
        nextNotifyAt: computeNextNotifyAt(currentDueAt, remindDaysBefore, timezone),
        anchorDay: resolvedAnchorDay,
      }
    }
  }

  return {
    dueAt: currentDueAt,
    nextNotifyAt: computeNextNotifyAt(currentDueAt, remindDaysBefore, timezone),
    anchorDay: resolvedAnchorDay,
  }
}

export type CurrencySpendSummary = {
  currency: string
  monthlyCents: number
  yearlyCents: number
  count: number
}

/**
 * Aggregates normalized monthly and yearly spend per currency across active subscriptions.
 */
export function calculateSubscriptionSpend(allItems: readonly Item[]): CurrencySpendSummary[] {
  const byCurrency = new Map<string, CurrencySpendSummary>()

  for (const item of allItems) {
    if (item.type !== 'subscription' || item.status !== 'active' || item.amountCents === null) {
      continue
    }

    const currency = (item.currency ?? DEFAULT_CURRENCY).toUpperCase()
    const entry = byCurrency.get(currency) ?? {
      currency,
      monthlyCents: 0,
      yearlyCents: 0,
      count: 0,
    }

    let monthlyCents = item.amountCents
    let yearlyCents = item.amountCents * 12

    switch (item.recurrence) {
      case 'daily': {
        monthlyCents = item.amountCents * 30
        yearlyCents = item.amountCents * 365
        break
      }
      case 'weekly': {
        monthlyCents = Math.round((item.amountCents * 52) / 12)
        yearlyCents = item.amountCents * 52
        break
      }
      case 'monthly': {
        monthlyCents = item.amountCents
        yearlyCents = item.amountCents * 12
        break
      }
      case 'yearly': {
        monthlyCents = Math.round(item.amountCents / 12)
        yearlyCents = item.amountCents
        break
      }
      case 'none': {
        monthlyCents = 0
        yearlyCents = item.amountCents
        break
      }
    }

    entry.monthlyCents += monthlyCents
    entry.yearlyCents += yearlyCents
    entry.count += 1
    byCurrency.set(currency, entry)
  }

  return [...byCurrency.values()].toSorted((a, b) => a.currency.localeCompare(b.currency))
}

export type ExchangeRatesData = {
  baseCurrency: string
  rates: Record<string, number>
  rateDate: string
  fetchedAt: string
  stale: boolean
}

export type ConvertedSpendSummary = {
  baseCurrency: string
  monthlyCents: number
  yearlyCents: number
  convertedCurrencies: string[]
  unconverted: CurrencySpendSummary[]
  rateDate: string | null
  stale: boolean
}

/**
 * Converts `cents` from `fromCurrency` into `baseCurrency` using `exchangeRates`,
 * where each rate represents `1 baseCurrency = rate quoteCurrency`.
 */
export function convertCentsToBase(
  cents: number,
  fromCurrency: string,
  baseCurrency: string,
  exchangeRates: ExchangeRatesData | null,
): number | null {
  const from = fromCurrency.trim().toUpperCase()
  const base = baseCurrency.trim().toUpperCase()

  if (from === base) {
    return cents
  }

  if (!exchangeRates || exchangeRates.baseCurrency !== base) {
    return null
  }

  const rate = exchangeRates.rates[from]
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
    return null
  }

  return Math.round(cents / rate)
}

/**
 * Converts per-currency subscription spend totals into `baseCurrency`, preserving any
 * currencies whose rate is unavailable under `unconverted`.
 */
export function convertSubscriptionSpend(
  spendByCurrency: readonly CurrencySpendSummary[],
  baseCurrency: string,
  exchangeRates: ExchangeRatesData | null,
): ConvertedSpendSummary {
  const base = baseCurrency.trim().toUpperCase()
  let monthlyCents = 0
  let yearlyCents = 0
  const convertedCurrencies: string[] = []
  const unconverted: CurrencySpendSummary[] = []

  for (const entry of spendByCurrency) {
    const convertedMonthly = convertCentsToBase(entry.monthlyCents, entry.currency, base, exchangeRates)
    const convertedYearly = convertCentsToBase(entry.yearlyCents, entry.currency, base, exchangeRates)

    if (convertedMonthly === null || convertedYearly === null) {
      unconverted.push(entry)
      continue
    }

    monthlyCents += convertedMonthly
    yearlyCents += convertedYearly
    if (entry.currency !== base) {
      convertedCurrencies.push(entry.currency)
    }
  }

  return {
    baseCurrency: base,
    monthlyCents,
    yearlyCents,
    convertedCurrencies,
    unconverted,
    rateDate: exchangeRates?.rateDate ?? null,
    stale: exchangeRates?.stale ?? false,
  }
}

export function formatCurrency(cents: number, currency: string, locale = 'en-US'): string {
  const normalizedCurrency = currency.toUpperCase()
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: normalizedCurrency,
    }).format(cents / 100)
  } catch {
    return `${(cents / 100).toFixed(2)} ${normalizedCurrency}`
  }
}

function getTimeZoneDateParts(date: Date, timezone: string) {
  const safeTz = isValidTimezone(timezone) ? timezone : DEFAULT_TIMEZONE
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)

  const map: Record<string, string> = {}
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value
    }
  }

  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour === '24' ? '0' : map.hour),
    minute: Number(map.minute),
    second: Number(map.second),
    dateKey: `${map.year}-${map.month}-${map.day}`,
    timeKey: `${map.hour === '24' ? '00' : map.hour}:${map.minute}`,
  }
}

function shiftCalendarDays(
  year: number,
  month: number,
  day: number,
  deltaDays: number,
): { year: number; month: number; day: number } {
  const shifted = new Date(Date.UTC(year, month - 1, day + deltaDays))
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  }
}

function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

const MS_PER_DAY = 86_400_000

function parseDateKey(dateKey: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey)
  if (!match) {
    return null
  }
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > getDaysInMonth(year, month)) {
    return null
  }
  return { year, month, day }
}

function formatDateKey(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function localPartsToUtcIso(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timezone: string,
): string {
  const targetWallMs = Date.UTC(year, month - 1, day, hour, minute, second, 0)

  let candidateMs = targetWallMs
  for (let pass = 0; pass < 2; pass++) {
    const wall = getTimeZoneDateParts(new Date(candidateMs), timezone)
    const wallMs = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second, 0)
    const diff = wallMs - targetWallMs
    if (diff === 0) {
      break
    }
    candidateMs -= diff
  }

  return new Date(candidateMs).toISOString()
}

/**
 * Converts a local `YYYY-MM-DD` and `HH:mm` in the specified IANA timezone into a UTC ISO string.
 */
export function localDateTimeToUtcIso(dateStr: string, timeStr: string, timezone: string): string {
  const [year = 1970, month = 1, day = 1] = dateStr.split('-').map(Number)
  const [hour = 0, minute = 0] = timeStr.split(':').map(Number)
  return localPartsToUtcIso(year, month, day, hour, minute, 0, timezone)
}

/**
 * Extracts `YYYY-MM-DD` and `HH:mm` in the given timezone from a UTC ISO string.
 */
export function utcIsoToLocalParts(isoString: string, timezone: string): { date: string; time: string } {
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) {
    return { date: '', time: '09:00' }
  }
  const parts = getTimeZoneDateParts(date, timezone)
  return { date: parts.dateKey, time: parts.timeKey }
}

export function formatDateTimeInTz(isoString: string, timezone: string, locale = 'en-US'): string {
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) {
    return isoString
  }
  const safeTz = isValidTimezone(timezone) ? timezone : DEFAULT_TIMEZONE
  return new Intl.DateTimeFormat(locale, {
    timeZone: safeTz,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date)
}

export function getDaysUntil(isoString: string, timezone: string = DEFAULT_TIMEZONE, now: Date = new Date()): number {
  const dueParts = getTimeZoneDateParts(new Date(isoString), timezone)
  const nowParts = getTimeZoneDateParts(now, timezone)
  const dueMidnight = new Date(Date.UTC(dueParts.year, dueParts.month - 1, dueParts.day))
  const nowMidnight = new Date(Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day))
  return differenceInCalendarDays(dueMidnight, nowMidnight)
}

export type CalendarOccurrence = {
  item: Item
  dueAt: string
  dateKey: string
  isProjected: boolean
}

function getItemOccurrencesInRange(
  item: Item,
  rangeStartDate: string,
  rangeEndDate: string,
  rangeStart: { year: number; month: number; day: number },
  rangeEnd: { year: number; month: number; day: number },
  timezone: string,
): CalendarOccurrence[] {
  if (item.status === 'completed') {
    return []
  }

  const dueDate = new Date(item.dueAt)
  if (Number.isNaN(dueDate.getTime())) {
    return []
  }

  const baseParts = getTimeZoneDateParts(dueDate, timezone)
  const baseDateKey = baseParts.dateKey
  if (baseDateKey > rangeEndDate) {
    return []
  }

  if (item.status !== 'active' || item.recurrence === 'none') {
    return baseDateKey >= rangeStartDate && baseDateKey <= rangeEndDate
      ? [{ item, dueAt: item.dueAt, dateKey: baseDateKey, isProjected: false }]
      : []
  }

  const occurrences: CalendarOccurrence[] = []

  switch (item.recurrence) {
    case 'daily':
    case 'weekly': {
      const stepDays = item.recurrence === 'daily' ? 1 : 7
      const baseMidnightUtc = Date.UTC(baseParts.year, baseParts.month - 1, baseParts.day)
      const rangeStartMidnightUtc = Date.UTC(rangeStart.year, rangeStart.month - 1, rangeStart.day)
      const rangeEndMidnightUtc = Date.UTC(rangeEnd.year, rangeEnd.month - 1, rangeEnd.day)
      const diffStartDays = Math.round((rangeStartMidnightUtc - baseMidnightUtc) / MS_PER_DAY)
      const diffEndDays = Math.round((rangeEndMidnightUtc - baseMidnightUtc) / MS_PER_DAY)
      const startStep = diffStartDays <= 0 ? 0 : Math.ceil(diffStartDays / stepDays)
      const endStep = Math.floor(diffEndDays / stepDays)

      for (let step = startStep; step <= endStep; step++) {
        const offsetDays = step * stepDays
        if (offsetDays === 0) {
          occurrences.push({ item, dueAt: item.dueAt, dateKey: baseDateKey, isProjected: false })
          continue
        }
        const shifted = shiftCalendarDays(baseParts.year, baseParts.month, baseParts.day, offsetDays)
        const dateKey = formatDateKey(shifted.year, shifted.month, shifted.day)
        const dueAt = localPartsToUtcIso(
          shifted.year,
          shifted.month,
          shifted.day,
          baseParts.hour,
          baseParts.minute,
          baseParts.second,
          timezone,
        )
        occurrences.push({ item, dueAt, dateKey, isProjected: true })
      }
      return occurrences
    }
    case 'monthly': {
      const anchorDay =
        resolveRecurrenceAnchorDay(item.dueAt, 'monthly', timezone, item.recurrenceAnchorDay) ?? baseParts.day
      const baseMonthIndex = baseParts.year * 12 + (baseParts.month - 1)
      const startMonthIndex = Math.max(baseMonthIndex, rangeStart.year * 12 + (rangeStart.month - 1))
      const endMonthIndex = rangeEnd.year * 12 + (rangeEnd.month - 1)

      for (let monthIndex = startMonthIndex; monthIndex <= endMonthIndex; monthIndex++) {
        if (monthIndex === baseMonthIndex) {
          if (baseDateKey >= rangeStartDate && baseDateKey <= rangeEndDate) {
            occurrences.push({ item, dueAt: item.dueAt, dateKey: baseDateKey, isProjected: false })
          }
          continue
        }
        const targetYear = Math.floor(monthIndex / 12)
        const targetMonth = (monthIndex % 12) + 1
        const targetDay = Math.min(anchorDay, getDaysInMonth(targetYear, targetMonth))
        const dateKey = formatDateKey(targetYear, targetMonth, targetDay)
        if (dateKey >= rangeStartDate && dateKey <= rangeEndDate) {
          const dueAt = localPartsToUtcIso(
            targetYear,
            targetMonth,
            targetDay,
            baseParts.hour,
            baseParts.minute,
            baseParts.second,
            timezone,
          )
          occurrences.push({ item, dueAt, dateKey, isProjected: true })
        }
      }
      return occurrences
    }
    case 'yearly': {
      const anchorDay =
        resolveRecurrenceAnchorDay(item.dueAt, 'yearly', timezone, item.recurrenceAnchorDay) ?? baseParts.day
      const startYear = Math.max(baseParts.year, rangeStart.year)

      for (let year = startYear; year <= rangeEnd.year; year++) {
        if (year === baseParts.year) {
          if (baseDateKey >= rangeStartDate && baseDateKey <= rangeEndDate) {
            occurrences.push({ item, dueAt: item.dueAt, dateKey: baseDateKey, isProjected: false })
          }
          continue
        }
        const targetDay = Math.min(anchorDay, getDaysInMonth(year, baseParts.month))
        const dateKey = formatDateKey(year, baseParts.month, targetDay)
        if (dateKey >= rangeStartDate && dateKey <= rangeEndDate) {
          const dueAt = localPartsToUtcIso(
            year,
            baseParts.month,
            targetDay,
            baseParts.hour,
            baseParts.minute,
            baseParts.second,
            timezone,
          )
          occurrences.push({ item, dueAt, dateKey, isProjected: true })
        }
      }
      return occurrences
    }
  }
}

/**
 * Maps each `YYYY-MM-DD` in `[rangeStartDate, rangeEndDate]` to item occurrences in `timezone`,
 * projecting active recurring items forward from their current `dueAt` while keeping paused items
 * on their stored `dueAt` only.
 */
export function getCalendarOccurrencesByDate(
  items: readonly Item[],
  rangeStartDate: string,
  rangeEndDate: string,
  timezone: string = DEFAULT_TIMEZONE,
): Map<string, CalendarOccurrence[]> {
  const byDate = new Map<string, CalendarOccurrence[]>()
  const rangeStart = parseDateKey(rangeStartDate)
  const rangeEnd = parseDateKey(rangeEndDate)
  if (!rangeStart || !rangeEnd || rangeStartDate > rangeEndDate) {
    return byDate
  }

  for (const item of items) {
    const occurrences = getItemOccurrencesInRange(item, rangeStartDate, rangeEndDate, rangeStart, rangeEnd, timezone)
    for (const occurrence of occurrences) {
      const list = byDate.get(occurrence.dateKey) ?? []
      list.push(occurrence)
      byDate.set(occurrence.dateKey, list)
    }
  }

  for (const [dateKey, list] of byDate) {
    byDate.set(
      dateKey,
      list.toSorted((a, b) => a.dueAt.localeCompare(b.dueAt) || a.item.id - b.item.id),
    )
  }

  return byDate
}
