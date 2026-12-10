import { describe, expect, it } from 'vitest'

import { getItemStatusLabel, getItemTypeLabel, getLocalizedDueBadgeLabel, getRecurrenceLabel } from '@/lib/i18n'

describe('i18n label helpers', () => {
  it('returns localized labels for item types, statuses, and recurrences', () => {
    expect(getItemTypeLabel('reminder')).toBe('Reminder')
    expect(getItemTypeLabel('expiration')).toBe('Expiration')
    expect(getItemTypeLabel('subscription')).toBe('Subscription')

    expect(getItemStatusLabel('active')).toBe('Active')
    expect(getItemStatusLabel('paused')).toBe('Paused')
    expect(getItemStatusLabel('completed')).toBe('Completed')

    expect(getRecurrenceLabel('none')).toBe('One-time')
    expect(getRecurrenceLabel('daily')).toBe('Daily')
    expect(getRecurrenceLabel('weekly')).toBe('Weekly')
    expect(getRecurrenceLabel('monthly')).toBe('Monthly')
    expect(getRecurrenceLabel('yearly')).toBe('Yearly')
  })

  it('formats due badge labels for overdue, today, tomorrow, and future days', () => {
    expect(getLocalizedDueBadgeLabel(-3)).toBe('Overdue 3d')
    expect(getLocalizedDueBadgeLabel(0)).toBe('Due today')
    expect(getLocalizedDueBadgeLabel(1)).toBe('Tomorrow')
    expect(getLocalizedDueBadgeLabel(5)).toBe('In 5d')
  })
})
