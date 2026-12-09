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
  getDaysUntil,
  localDateTimeToUtcIso,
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
})
