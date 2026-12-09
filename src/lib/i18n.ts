import type { ItemStatus, ItemType, Recurrence } from '@/server/db/schema'

import { m } from '@/paraglide/messages'

export function getItemTypeLabel(type: ItemType): string {
  switch (type) {
    case 'reminder': {
      return m.type_reminder()
    }
    case 'expiration': {
      return m.type_expiration()
    }
    case 'subscription': {
      return m.type_subscription()
    }
  }
}

export function getItemStatusLabel(status: ItemStatus): string {
  switch (status) {
    case 'active': {
      return m.status_active()
    }
    case 'paused': {
      return m.status_paused()
    }
    case 'completed': {
      return m.status_completed()
    }
  }
}

export function getRecurrenceLabel(recurrence: Recurrence): string {
  switch (recurrence) {
    case 'none': {
      return m.recurrence_none()
    }
    case 'daily': {
      return m.recurrence_daily()
    }
    case 'weekly': {
      return m.recurrence_weekly()
    }
    case 'monthly': {
      return m.recurrence_monthly()
    }
    case 'yearly': {
      return m.recurrence_yearly()
    }
  }
}

export function getLocalizedDueBadgeLabel(daysUntil: number): string {
  if (daysUntil < 0) {
    return m.due_overdue_days({ days: Math.abs(daysUntil) })
  }
  if (daysUntil === 0) {
    return m.due_today()
  }
  if (daysUntil === 1) {
    return m.due_tomorrow()
  }
  return m.due_in_days({ days: daysUntil })
}
