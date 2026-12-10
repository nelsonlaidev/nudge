import { createFileRoute } from '@tanstack/react-router'
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  startOfMonth,
  startOfWeek,
  subMonths,
} from 'date-fns'
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon, RepeatIcon } from 'lucide-react'
import { useMemo, useState } from 'react'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { listItemsFn } from '@/features/items/functions'
import { ItemFormDialog } from '@/features/items/item-form-dialog'
import { ItemList } from '@/features/items/item-list'
import { getItemTypeLabel } from '@/lib/i18n'
import { getCalendarOccurrencesByDate, utcIsoToLocalParts } from '@/lib/items'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'

export const Route = createFileRoute('/_main/calendar')({
  loader: async () => listItemsFn(),
  component: RouteComponent,
})

function RouteComponent() {
  const { items, settings, exchangeRates } = Route.useLoaderData()
  const locale = getLocale()
  const [todayKey] = useState(() => utcIsoToLocalParts(new Date().toISOString(), settings.timezone).date)

  const [currentMonth, setCurrentMonth] = useState(() => startOfMonth(new Date()))
  const [selectedDateKey, setSelectedDateKey] = useState(todayKey)
  const [createOpen, setCreateOpen] = useState(false)

  const weekdays = [
    m.calendar_weekday_sun(),
    m.calendar_weekday_mon(),
    m.calendar_weekday_tue(),
    m.calendar_weekday_wed(),
    m.calendar_weekday_thu(),
    m.calendar_weekday_fri(),
    m.calendar_weekday_sat(),
  ]

  const monthLabel = new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'long',
  }).format(currentMonth)

  const calendarDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(currentMonth))
    const end = endOfWeek(endOfMonth(currentMonth))
    return eachDayOfInterval({ start, end })
  }, [currentMonth])

  const firstGridDay = calendarDays[0]
  const lastGridDay = calendarDays.at(-1)
  const gridStartDate = firstGridDay ? format(firstGridDay, 'yyyy-MM-dd') : ''
  const gridEndDate = lastGridDay ? format(lastGridDay, 'yyyy-MM-dd') : gridStartDate

  const occurrencesByDate = useMemo(
    () => getCalendarOccurrencesByDate(items, gridStartDate, gridEndDate, settings.timezone),
    [items, gridStartDate, gridEndDate, settings.timezone],
  )

  const selectedDayOccurrences = useMemo(() => {
    if (selectedDateKey >= gridStartDate && selectedDateKey <= gridEndDate) {
      return occurrencesByDate.get(selectedDateKey) ?? []
    }
    return (
      getCalendarOccurrencesByDate(items, selectedDateKey, selectedDateKey, settings.timezone).get(selectedDateKey) ??
      []
    )
  }, [items, occurrencesByDate, gridStartDate, gridEndDate, selectedDateKey, settings.timezone])

  const selectedDayItems = useMemo(
    () => selectedDayOccurrences.map((occurrence) => occurrence.item),
    [selectedDayOccurrences],
  )

  const selectedOccurrenceByItemId = useMemo(
    () => new Map(selectedDayOccurrences.map((occurrence) => [occurrence.item.id, occurrence])),
    [selectedDayOccurrences],
  )

  return (
    <div className='flex flex-col gap-6'>
      <div className='flex flex-wrap items-center justify-between gap-4'>
        <div className='flex flex-col gap-1'>
          <h1 className='text-2xl font-semibold tracking-tight'>{m.calendar_title()}</h1>
          <p className='text-sm text-muted-foreground'>{m.calendar_description({ timezone: settings.timezone })}</p>
        </div>

        <div className='flex items-center gap-2'>
          <Button
            variant='outline'
            size='icon-sm'
            aria-label={m.calendar_previous_month()}
            onClick={() => {
              setCurrentMonth((month) => subMonths(month, 1))
            }}
          >
            <ChevronLeftIcon />
          </Button>
          <Button
            variant='outline'
            size='sm'
            onClick={() => {
              const now = new Date()
              setCurrentMonth(startOfMonth(now))
              setSelectedDateKey(todayKey)
            }}
          >
            {m.calendar_today()}
          </Button>
          <Button
            variant='outline'
            size='icon-sm'
            aria-label={m.calendar_next_month()}
            onClick={() => {
              setCurrentMonth((month) => addMonths(month, 1))
            }}
          >
            <ChevronRightIcon />
          </Button>

          <Button
            onClick={() => {
              setCreateOpen(true)
            }}
          >
            <PlusIcon data-icon='inline-start' />
            {m.calendar_add_on({ date: selectedDateKey })}
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{monthLabel}</CardTitle>
          <CardDescription>{m.calendar_grid_description()}</CardDescription>
        </CardHeader>
        <CardContent className='flex flex-col gap-2'>
          <div className='grid grid-cols-7 gap-1 text-center text-xs font-medium text-muted-foreground'>
            {weekdays.map((day) => (
              <div key={day} className='py-1'>
                {day}
              </div>
            ))}
          </div>

          <div className='grid grid-cols-7 gap-1'>
            {calendarDays.map((day) => {
              const dateKey = format(day, 'yyyy-MM-dd')
              const dayOccurrences = occurrencesByDate.get(dateKey) ?? []
              const inMonth = isSameMonth(day, currentMonth)
              const isSelected = dateKey === selectedDateKey
              const isToday = dateKey === todayKey

              return (
                <button
                  key={dateKey}
                  type='button'
                  onClick={() => {
                    setSelectedDateKey(dateKey)
                  }}
                  className={cn(
                    'flex min-h-24 flex-col items-start gap-1 rounded-md border p-1.5 text-left transition-colors hover:bg-accent/50',
                    !inMonth && 'opacity-45',
                    isSelected && 'border-primary bg-accent/40 ring-1 ring-primary',
                  )}
                >
                  <div className='flex w-full items-center justify-between'>
                    <span
                      className={cn(
                        'inline-flex size-6 items-center justify-center rounded-full text-xs font-medium',
                        isToday && 'bg-primary text-primary-foreground',
                      )}
                    >
                      {format(day, 'd')}
                    </span>
                    {dayOccurrences.length > 0 && (
                      <span className='text-[11px] text-muted-foreground tabular-nums'>{dayOccurrences.length}</span>
                    )}
                  </div>

                  <div className='flex w-full flex-col gap-1'>
                    {dayOccurrences.slice(0, 2).map((occurrence) => (
                      <Badge
                        key={occurrence.item.id}
                        variant={occurrence.isProjected ? 'outline' : 'secondary'}
                        className={cn(
                          'w-full justify-start text-[11px]',
                          occurrence.isProjected && 'border-dashed text-muted-foreground',
                        )}
                      >
                        {occurrence.isProjected && <RepeatIcon data-icon='inline-start' className='shrink-0' />}
                        <span className='truncate'>{occurrence.item.title}</span>
                      </Badge>
                    ))}
                    {dayOccurrences.length > 2 && (
                      <span className='px-1 text-[11px] text-muted-foreground'>
                        {m.calendar_more_items({ count: dayOccurrences.length - 2 })}
                      </span>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{m.calendar_items_on({ date: selectedDateKey })}</CardTitle>
          <CardDescription>
            {selectedDayItems.length === 0
              ? m.calendar_selected_day_empty()
              : m.calendar_selected_day_summary({
                  count: selectedDayItems.length,
                  types: selectedDayItems.map((i) => getItemTypeLabel(i.type)).join(', '),
                })}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ItemList
            items={selectedDayItems}
            settings={settings}
            exchangeRates={exchangeRates}
            showTypeColumn
            showAmountColumn
            occurrenceByItemId={selectedOccurrenceByItemId}
            emptyTitle={m.calendar_empty_title()}
            emptyDescription={m.calendar_empty_description()}
            onCreateClick={() => {
              setCreateOpen(true)
            }}
          />
        </CardContent>
      </Card>

      <ItemFormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        settings={settings}
        defaultDate={selectedDateKey}
      />
    </div>
  )
}
