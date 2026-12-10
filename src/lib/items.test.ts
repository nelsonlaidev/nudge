import type { Item } from '@/server/db/schema'

import { describe, expect, it } from 'vitest'

import {
  advanceDueAt,
  advancePastNow,
  calculateSubscriptionSpend,
  computeNextNotifyAt,
  convertCentsToBase,
  convertSubscriptionSpend,
  createItemSchema,
  formatCurrency,
  formatDateTimeInTz,
  getCalendarOccurrencesByDate,
  getDaysUntil,
  localDateTimeToUtcIso,
  resolveRecurrenceAnchorDay,
  updateSettingsSchema,
  utcIsoToLocalParts,
} from '@/lib/items'

function makeSubscription(overrides: Partial<Item>): Item {
  const now = '2026-12-01T00:00:00.000Z'
  return {
    id: 1,
    type: 'subscription',
    title: 'Test Sub',
    notes: null,
    status: 'active',
    dueAt: '2026-12-15T00:00:00.000Z',
    recurrence: 'monthly',
    recurrenceAnchorDay: null,
    remindDaysBefore: 3,
    nextNotifyAt: '2026-12-12T00:00:00.000Z',
    amountCents: 1000,
    currency: 'USD',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

describe('items domain helpers', () => {
  it('computes nextNotifyAt by subtracting lead days', () => {
    expect(computeNextNotifyAt('2026-12-15T09:00:00.000Z', 3)).toBe('2026-12-12T09:00:00.000Z')
    expect(computeNextNotifyAt('2026-12-15T09:00:00.000Z', 0)).toBe('2026-12-15T09:00:00.000Z')
  })

  it('advances dueAt for each recurrence cadence', () => {
    expect(advanceDueAt('2026-12-10T09:00:00.000Z', 'none')).toBeNull()
    expect(advanceDueAt('2026-12-10T09:00:00.000Z', 'daily')).toBe('2026-12-11T09:00:00.000Z')
    expect(advanceDueAt('2026-12-10T09:00:00.000Z', 'weekly')).toBe('2026-12-17T09:00:00.000Z')
    expect(advanceDueAt('2026-12-10T09:00:00.000Z', 'monthly')).toBe('2027-01-10T09:00:00.000Z')
    expect(advanceDueAt('2026-12-10T09:00:00.000Z', 'yearly')).toBe('2027-12-10T09:00:00.000Z')
  })

  it('catches up missed recurring cycles past now', () => {
    const result = advancePastNow('2026-12-01T09:00:00.000Z', 'weekly', 1, new Date('2026-12-20T10:00:00.000Z'))
    expect(result).toEqual({
      dueAt: '2026-12-22T09:00:00.000Z',
      nextNotifyAt: '2026-12-21T09:00:00.000Z',
      anchorDay: null,
    })
  })

  it('preserves month-end anchor day across monthly cycles', () => {
    const tz = 'Asia/Hong_Kong'
    const jan31 = localDateTimeToUtcIso('2026-01-31', '09:00', tz)
    const feb = advanceDueAt(jan31, 'monthly', tz, 31) ?? ''
    expect(feb).toBe(localDateTimeToUtcIso('2026-02-28', '09:00', tz))

    const mar = advanceDueAt(feb, 'monthly', tz, 31) ?? ''
    expect(mar).toBe(localDateTimeToUtcIso('2026-03-31', '09:00', tz))

    const apr = advanceDueAt(mar, 'monthly', tz, 31) ?? ''
    expect(apr).toBe(localDateTimeToUtcIso('2026-04-30', '09:00', tz))

    const may = advanceDueAt(apr, 'monthly', tz, 31) ?? ''
    expect(may).toBe(localDateTimeToUtcIso('2026-05-31', '09:00', tz))
  })

  it('preserves leap-year anchor day across yearly cycles', () => {
    const tz = 'Asia/Hong_Kong'
    const feb29 = localDateTimeToUtcIso('2024-02-29', '09:00', tz)
    const y2025 = advanceDueAt(feb29, 'yearly', tz, 29) ?? ''
    expect(y2025).toBe(localDateTimeToUtcIso('2025-02-28', '09:00', tz))

    const y2026 = advanceDueAt(y2025, 'yearly', tz, 29) ?? ''
    const y2027 = advanceDueAt(y2026, 'yearly', tz, 29) ?? ''
    const y2028 = advanceDueAt(y2027, 'yearly', tz, 29) ?? ''
    expect(y2028).toBe(localDateTimeToUtcIso('2028-02-29', '09:00', tz))
  })

  it('advances early-morning local dates in target timezone without UTC day drift', () => {
    const tz = 'Asia/Hong_Kong'
    // 01:00 HKT on Jan 1 is 17:00 UTC on Dec 31.
    const jan1 = localDateTimeToUtcIso('2026-01-01', '01:00', tz)
    expect(jan1).toBe('2025-12-31T17:00:00.000Z')

    const feb1 = advanceDueAt(jan1, 'monthly', tz, 1) ?? ''
    expect(feb1).toBe(localDateTimeToUtcIso('2026-02-01', '01:00', tz))

    const mar1 = advanceDueAt(feb1, 'monthly', tz, 1) ?? ''
    expect(mar1).toBe(localDateTimeToUtcIso('2026-03-01', '01:00', tz))

    const apr1 = advanceDueAt(mar1, 'monthly', tz, 1) ?? ''
    expect(apr1).toBe(localDateTimeToUtcIso('2026-04-01', '01:00', tz))
  })

  it('preserves wall-clock time across DST transitions', () => {
    const tz = 'America/New_York'
    const feb15 = localDateTimeToUtcIso('2026-02-15', '09:00', tz)
    const mar15 = advanceDueAt(feb15, 'monthly', tz, 15)
    expect(mar15).toBe(localDateTimeToUtcIso('2026-03-15', '09:00', tz))

    const mar10 = localDateTimeToUtcIso('2026-03-10', '09:00', tz)
    const notifyAt = computeNextNotifyAt(mar10, 3, tz)
    expect(notifyAt).toBe(localDateTimeToUtcIso('2026-03-07', '09:00', tz))
  })

  it('stops advancePastNow at first future dueAt even when nextNotifyAt is already in the past', () => {
    const tz = 'Asia/Hong_Kong'
    const dueDec01 = localDateTimeToUtcIso('2026-12-01', '09:00', tz)
    // On Dec 27, monthly cycle due Dec 01 advances to Jan 01, even though remindDaysBefore=7 puts nextNotifyAt on Dec 25.
    const result = advancePastNow(dueDec01, 'monthly', 7, new Date('2026-12-27T10:00:00.000Z'), tz, 1)
    expect(result).toEqual({
      dueAt: localDateTimeToUtcIso('2027-01-01', '09:00', tz),
      nextNotifyAt: localDateTimeToUtcIso('2026-12-25', '09:00', tz),
      anchorDay: 1,
    })
  })

  it('calculates normalized monthly and yearly subscription spend per currency', () => {
    const summary = calculateSubscriptionSpend([
      makeSubscription({ id: 1, amountCents: 1500, currency: 'USD', recurrence: 'monthly' }),
      makeSubscription({ id: 2, amountCents: 12_000, currency: 'USD', recurrence: 'yearly' }),
      makeSubscription({ id: 3, amountCents: 30_000, currency: 'TWD', recurrence: 'monthly' }),
      makeSubscription({ id: 4, amountCents: 9999, currency: 'USD', status: 'paused' }),
    ])

    expect(summary).toEqual([
      { currency: 'TWD', monthlyCents: 30_000, yearlyCents: 360_000, count: 1 },
      { currency: 'USD', monthlyCents: 2500, yearlyCents: 30_000, count: 2 },
    ])
  })

  it('round-trips local date/time in Asia/Taipei timezone', () => {
    const utcIso = localDateTimeToUtcIso('2026-12-10', '09:00', 'Asia/Taipei')
    expect(utcIso).toBe('2026-12-10T01:00:00.000Z')
    expect(utcIsoToLocalParts(utcIso, 'Asia/Taipei')).toEqual({
      date: '2026-12-10',
      time: '09:00',
    })
  })

  it('calculates calendar day offsets in target timezone', () => {
    const now = new Date('2026-12-10T10:00:00.000Z')
    expect(getDaysUntil('2026-12-10T23:00:00.000Z', 'UTC', now)).toBe(0)
    expect(getDaysUntil('2026-12-12T01:00:00.000Z', 'UTC', now)).toBe(2)
    expect(getDaysUntil('2026-12-09T01:00:00.000Z', 'UTC', now)).toBe(-1)
  })

  it('validates item and settings schemas', () => {
    const parsedItem = createItemSchema.parse({
      type: 'expiration',
      title: '  GitHub Token  ',
      dueAt: '2026-12-20T09:00:00.000Z',
      recurrence: 'none',
      remindDaysBefore: 7,
      notes: '   ',
    })
    expect(parsedItem.title).toBe('GitHub Token')
    expect(parsedItem.notes).toBeNull()

    const parsedSettings = updateSettingsSchema.parse({
      timezone: 'Asia/Taipei',
      defaultRemindTime: '08:30',
      defaultCurrency: 'twd',
    })
    expect(parsedSettings.defaultCurrency).toBe('TWD')

    expect(() =>
      updateSettingsSchema.parse({
        timezone: 'Mars/Olympus_Mons',
        defaultRemindTime: '08:30',
        defaultCurrency: 'USD',
      }),
    ).toThrow()
  })

  it('converts foreign currencies into base currency and preserves unconverted entries', () => {
    const rates = {
      baseCurrency: 'HKD',
      rates: { HKD: 1, USD: 0.125, TWD: 4 },
      rateDate: '2026-12-09',
      fetchedAt: '2026-12-09T12:00:00.000Z',
      stale: false,
    }

    expect(convertCentsToBase(1000, 'HKD', 'HKD', rates)).toBe(1000)
    expect(convertCentsToBase(1000, 'USD', 'HKD', rates)).toBe(8000)
    expect(convertCentsToBase(4000, 'TWD', 'HKD', rates)).toBe(1000)
    expect(convertCentsToBase(1000, 'XYZ', 'HKD', rates)).toBeNull()
    expect(convertCentsToBase(1000, 'USD', 'HKD', null)).toBeNull()

    const summary = convertSubscriptionSpend(
      [
        { currency: 'HKD', monthlyCents: 5000, yearlyCents: 60_000, count: 1 },
        { currency: 'USD', monthlyCents: 1000, yearlyCents: 12_000, count: 1 },
        { currency: 'XYZ', monthlyCents: 900, yearlyCents: 10_800, count: 1 },
      ],
      'HKD',
      rates,
    )

    expect(summary).toEqual({
      baseCurrency: 'HKD',
      monthlyCents: 13_000,
      yearlyCents: 156_000,
      convertedCurrencies: ['USD'],
      unconverted: [{ currency: 'XYZ', monthlyCents: 900, yearlyCents: 10_800, count: 1 }],
      rateDate: '2026-12-09',
      stale: false,
    })
  })

  it('resolves recurrence anchor day based on recurrence type, validity, and timezone', () => {
    const utcMidnight = '2026-01-31T20:00:00.000Z'
    // In Asia/Hong_Kong (+08:00), 2026-01-31T20:00Z is 2026-02-01 04:00 -> day 1.
    expect(resolveRecurrenceAnchorDay(utcMidnight, 'monthly', 'Asia/Hong_Kong')).toBe(1)
    expect(resolveRecurrenceAnchorDay(utcMidnight, 'monthly', 'UTC')).toBe(31)
    expect(resolveRecurrenceAnchorDay(utcMidnight, 'yearly', 'UTC', 29)).toBe(29)
    expect(resolveRecurrenceAnchorDay(utcMidnight, 'monthly', 'UTC', 0)).toBe(31)
    expect(resolveRecurrenceAnchorDay(utcMidnight, 'monthly', 'UTC', 32)).toBe(31)
    expect(resolveRecurrenceAnchorDay(utcMidnight, 'none', 'UTC', 15)).toBeNull()
    expect(resolveRecurrenceAnchorDay(utcMidnight, 'daily', 'UTC', 15)).toBeNull()
    expect(resolveRecurrenceAnchorDay(utcMidnight, 'weekly', 'UTC', 15)).toBeNull()
  })

  it('normalizes offset ISO timestamps and rejects invalid ISO timestamps in createItemSchema', () => {
    const parsed = createItemSchema.parse({
      type: 'reminder',
      title: 'Offset due date',
      dueAt: '2026-12-28T09:00:00+08:00',
      recurrence: 'none',
      remindDaysBefore: 0,
    })
    expect(parsed.dueAt).toBe('2026-12-28T01:00:00.000Z')

    expect(() =>
      createItemSchema.parse({
        type: 'reminder',
        title: 'Bad date',
        dueAt: 'not-a-date',
        recurrence: 'none',
        remindDaysBefore: 0,
      }),
    ).toThrow()
  })

  it('calculates subscription spend for daily, weekly, one-time, null amount, and null currency', () => {
    const summary = calculateSubscriptionSpend([
      makeSubscription({ id: 1, amountCents: 100, currency: null, recurrence: 'daily' }),
      makeSubscription({ id: 2, amountCents: 1000, currency: 'HKD', recurrence: 'weekly' }),
      makeSubscription({ id: 3, amountCents: 5000, currency: 'HKD', recurrence: 'none' }),
      makeSubscription({ id: 4, amountCents: null, currency: 'HKD', recurrence: 'monthly' }),
      makeSubscription({ id: 5, type: 'reminder', amountCents: 9999, currency: 'HKD', recurrence: 'monthly' }),
    ])

    expect(summary).toEqual([
      {
        currency: 'HKD',
        monthlyCents: 100 * 30 + Math.round((1000 * 52) / 12) + 0,
        yearlyCents: 100 * 365 + 1000 * 52 + 5000,
        count: 3,
      },
    ])
  })

  it('formats currency and dates with graceful fallbacks for invalid inputs', () => {
    expect(formatCurrency(1234, 'USD', 'en-US')).toBe('$12.34')
    expect(formatCurrency(1234, 'INVALID', 'en-US')).toBe('12.34 INVALID')

    expect(formatDateTimeInTz('2026-12-28T01:00:00.000Z', 'Asia/Hong_Kong', 'en-US')).toContain('Dec 28, 2026')
    expect(formatDateTimeInTz('bad-iso', 'Asia/Hong_Kong', 'en-US')).toBe('bad-iso')
    expect(formatDateTimeInTz('2026-12-28T01:00:00.000Z', 'Invalid/Zone', 'en-US')).toContain('Dec 28, 2026')

    expect(utcIsoToLocalParts('bad-iso', 'Asia/Hong_Kong')).toEqual({ date: '', time: '09:00' })
  })

  it('projects monthly recurring items forward on the same day without projecting backward', () => {
    const tz = 'Asia/Hong_Kong'
    const item = makeSubscription({
      id: 10,
      type: 'reminder',
      title: 'Pay rent',
      dueAt: localDateTimeToUtcIso('2026-12-27', '09:00', tz),
      recurrence: 'monthly',
      recurrenceAnchorDay: 27,
    })

    const map = getCalendarOccurrencesByDate([item], '2026-11-01', '2027-03-05', tz)

    expect(map.get('2026-11-27')).toBeUndefined()
    expect(map.get('2026-12-27')).toEqual([
      {
        item,
        dueAt: item.dueAt,
        dateKey: '2026-12-27',
        isProjected: false,
      },
    ])
    expect(map.get('2027-01-27')).toEqual([
      {
        item,
        dueAt: localDateTimeToUtcIso('2027-01-27', '09:00', tz),
        dateKey: '2027-01-27',
        isProjected: true,
      },
    ])
    expect(map.get('2027-02-27')).toEqual([
      {
        item,
        dueAt: localDateTimeToUtcIso('2027-02-27', '09:00', tz),
        dateKey: '2027-02-27',
        isProjected: true,
      },
    ])
  })

  it('preserves month-end and leap-day anchor days when projecting monthly and yearly items', () => {
    const tz = 'Asia/Hong_Kong'
    const jan31Item = makeSubscription({
      id: 1,
      dueAt: localDateTimeToUtcIso('2026-01-31', '09:00', tz),
      recurrence: 'monthly',
      recurrenceAnchorDay: 31,
    })
    const rolledOverItem = makeSubscription({
      id: 2,
      dueAt: localDateTimeToUtcIso('2026-02-28', '09:00', tz),
      recurrence: 'monthly',
      recurrenceAnchorDay: 31,
    })
    const leapYearItem = makeSubscription({
      id: 3,
      dueAt: localDateTimeToUtcIso('2024-02-29', '09:00', tz),
      recurrence: 'yearly',
      recurrenceAnchorDay: 29,
    })

    const janMap = getCalendarOccurrencesByDate([jan31Item], '2026-01-01', '2026-05-31', tz)
    expect(janMap.get('2026-01-31')?.[0]?.isProjected).toBe(false)
    expect(janMap.get('2026-02-28')?.[0]?.isProjected).toBe(true)
    expect(janMap.get('2026-03-31')?.[0]?.isProjected).toBe(true)
    expect(janMap.get('2026-04-30')?.[0]?.isProjected).toBe(true)

    const leapFebMap = getCalendarOccurrencesByDate([jan31Item], '2028-02-01', '2028-02-29', tz)
    expect(leapFebMap.get('2028-02-29')?.[0]?.isProjected).toBe(true)

    const rolledMap = getCalendarOccurrencesByDate([rolledOverItem], '2026-02-01', '2026-03-31', tz)
    expect(rolledMap.get('2026-02-28')?.[0]?.isProjected).toBe(false)
    expect(rolledMap.get('2026-03-31')?.[0]?.isProjected).toBe(true)

    const yearlyMap = getCalendarOccurrencesByDate([leapYearItem], '2025-02-01', '2028-03-01', tz)
    expect(yearlyMap.get('2025-02-28')?.[0]?.isProjected).toBe(true)
    expect(yearlyMap.get('2026-02-28')?.[0]?.isProjected).toBe(true)
    expect(yearlyMap.get('2027-02-28')?.[0]?.isProjected).toBe(true)
    expect(yearlyMap.get('2028-02-29')?.[0]?.isProjected).toBe(true)
  })

  it('projects daily and weekly items over distant ranges without iteration caps', () => {
    const tz = 'UTC'
    const dailyItem = makeSubscription({
      id: 1,
      dueAt: localDateTimeToUtcIso('2026-01-01', '09:00', tz),
      recurrence: 'daily',
    })
    const weeklyItem = makeSubscription({
      id: 2,
      dueAt: localDateTimeToUtcIso('2026-12-03', '09:00', tz),
      recurrence: 'weekly',
    })

    // Over 1095 days after 2026-01-01 to verify O(1) jump into distant ranges.
    const distantDaily = getCalendarOccurrencesByDate([dailyItem], '2029-05-01', '2029-05-03', tz)
    expect([...distantDaily.keys()]).toEqual(['2029-05-01', '2029-05-02', '2029-05-03'])
    expect(distantDaily.get('2029-05-01')?.[0]?.isProjected).toBe(true)

    const weeklyMap = getCalendarOccurrencesByDate([weeklyItem], '2026-12-01', '2026-12-25', tz)
    expect([...weeklyMap.keys()]).toEqual(['2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24'])
    expect(weeklyMap.get('2026-12-03')?.[0]?.isProjected).toBe(false)
    expect(weeklyMap.get('2026-12-10')?.[0]?.isProjected).toBe(true)
    expect(weeklyMap.get('2026-12-24')?.[0]?.isProjected).toBe(true)

    const weeklyGap = getCalendarOccurrencesByDate([weeklyItem], '2026-12-18', '2026-12-20', tz)
    expect(weeklyGap.size).toBe(0)
  })

  it('preserves local dates and wall-clock time across timezone offsets and DST transitions', () => {
    const hktItem = makeSubscription({
      id: 1,
      dueAt: localDateTimeToUtcIso('2026-01-01', '01:00', 'Asia/Hong_Kong'),
      recurrence: 'monthly',
      recurrenceAnchorDay: 1,
    })
    const hktMap = getCalendarOccurrencesByDate([hktItem], '2026-01-01', '2026-03-05', 'Asia/Hong_Kong')
    expect([...hktMap.keys()]).toEqual(['2026-01-01', '2026-02-01', '2026-03-01'])
    expect(hktMap.get('2026-02-01')?.[0]?.dueAt).toBe(localDateTimeToUtcIso('2026-02-01', '01:00', 'Asia/Hong_Kong'))

    const nyItem = makeSubscription({
      id: 2,
      dueAt: localDateTimeToUtcIso('2026-02-15', '09:00', 'America/New_York'),
      recurrence: 'monthly',
      recurrenceAnchorDay: 15,
    })
    const nyMap = getCalendarOccurrencesByDate([nyItem], '2026-02-01', '2026-03-31', 'America/New_York')
    expect(nyMap.get('2026-03-15')?.[0]?.dueAt).toBe(localDateTimeToUtcIso('2026-03-15', '09:00', 'America/New_York'))
  })

  it('excludes completed items and keeps paused or one-time items on their stored dueAt only', () => {
    const tz = 'Asia/Hong_Kong'
    const completedItem = makeSubscription({
      id: 1,
      status: 'completed',
      dueAt: localDateTimeToUtcIso('2026-12-10', '09:00', tz),
      recurrence: 'monthly',
    })
    const pausedRecurring = makeSubscription({
      id: 2,
      status: 'paused',
      dueAt: localDateTimeToUtcIso('2026-12-27', '09:00', tz),
      recurrence: 'monthly',
      recurrenceAnchorDay: 27,
    })
    const oneTimeItem = makeSubscription({
      id: 3,
      status: 'active',
      dueAt: localDateTimeToUtcIso('2026-12-15', '09:00', tz),
      recurrence: 'none',
    })

    const map = getCalendarOccurrencesByDate(
      [completedItem, pausedRecurring, oneTimeItem],
      '2026-12-01',
      '2027-02-28',
      tz,
    )
    expect(map.get('2026-12-10')).toBeUndefined()
    expect(map.get('2026-12-15')?.[0]).toMatchObject({ item: oneTimeItem, isProjected: false })
    expect(map.get('2027-01-15')).toBeUndefined()
    expect(map.get('2026-12-27')?.[0]).toMatchObject({ item: pausedRecurring, isProjected: false })
    expect(map.get('2027-01-27')).toBeUndefined()
  })

  it('handles invalid ranges, invalid dueAt values, and sorts same-day occurrences by time then id', () => {
    const tz = 'UTC'
    const later = makeSubscription({
      id: 1,
      dueAt: '2026-12-27T14:00:00.000Z',
      recurrence: 'monthly',
    })
    const earlierId5 = makeSubscription({
      id: 5,
      dueAt: '2026-12-27T09:00:00.000Z',
      recurrence: 'monthly',
    })
    const earlierId2 = makeSubscription({
      id: 2,
      dueAt: '2026-12-27T09:00:00.000Z',
      recurrence: 'monthly',
    })
    const invalidDueAt = makeSubscription({
      id: 9,
      dueAt: 'not-a-date',
      recurrence: 'monthly',
    })

    expect(getCalendarOccurrencesByDate([later], '2026-12-31', '2026-12-01', tz).size).toBe(0)
    expect(getCalendarOccurrencesByDate([later], '2026-02-30', '2026-03-01', tz).size).toBe(0)
    expect(getCalendarOccurrencesByDate([later], 'bad', '2026-12-31', tz).size).toBe(0)

    const map = getCalendarOccurrencesByDate(
      [later, earlierId5, earlierId2, invalidDueAt],
      '2027-01-01',
      '2027-01-31',
      tz,
    )
    expect(map.get('2027-01-27')?.map((occurrence) => occurrence.item.id)).toEqual([2, 5, 1])
  })
})
