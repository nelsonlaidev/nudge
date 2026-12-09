import type { ConvertedSpendSummary } from '@/lib/items'

import { createFileRoute, Link } from '@tanstack/react-router'
import { AlertTriangleIcon, BellRingIcon, PlusIcon } from 'lucide-react'
import { useState } from 'react'

import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { getOverviewFn } from '@/features/items/functions'
import { ItemFormDialog } from '@/features/items/item-form-dialog'
import { ItemList } from '@/features/items/item-list'
import {
  calculateSubscriptionSpend,
  convertSubscriptionSpend,
  formatCurrency,
  formatDateTimeInTz,
  getDaysUntil,
} from '@/lib/items'
import { m } from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'

function formatSpendMeta(converted: ConvertedSpendSummary, period: 'monthly' | 'yearly', locale: string): string {
  const parts: string[] = []
  if (converted.convertedCurrencies.length > 0) {
    const rate = converted.rateDate ? m.overview_spend_rate_date({ date: converted.rateDate }) : ''
    const stale = converted.stale ? m.overview_spend_cached() : ''
    parts.push(
      m.overview_spend_includes({
        currencies: converted.convertedCurrencies.join(', '),
        rate,
        stale,
      }),
    )
  }
  if (converted.unconverted.length > 0) {
    const extra = converted.unconverted
      .map((entry) =>
        formatCurrency(period === 'monthly' ? entry.monthlyCents : entry.yearlyCents, entry.currency, locale),
      )
      .join(', ')
    parts.push(m.overview_spend_unconverted({ extra }))
  }
  if (parts.length > 0) {
    return parts.join(' · ')
  }
  return period === 'monthly' ? m.overview_spend_monthly_fallback() : m.overview_spend_yearly_fallback()
}

export const Route = createFileRoute('/_main/')({
  loader: async () => getOverviewFn(),
  component: RouteComponent,
})

function RouteComponent() {
  const { items, settings, exchangeRates, channelCount, recentLogs } = Route.useLoaderData()
  const locale = getLocale()
  const [createOpen, setCreateOpen] = useState(false)

  const activeItems = items.filter((item) => item.status === 'active')
  const dueSoonItems = activeItems.filter((item) => getDaysUntil(item.dueAt, settings.timezone) <= 7)
  const overdueCount = activeItems.filter((item) => getDaysUntil(item.dueAt, settings.timezone) < 0).length
  const upcomingItems = activeItems.slice(0, 10)
  const spendSummary = calculateSubscriptionSpend(items)
  const convertedSpend = convertSubscriptionSpend(spendSummary, settings.defaultCurrency, exchangeRates)

  return (
    <div className='flex flex-col gap-6'>
      <div className='flex flex-wrap items-center justify-between gap-4'>
        <div className='flex flex-col gap-1'>
          <h1 className='text-2xl font-semibold tracking-tight'>{m.overview_title()}</h1>
          <p className='text-sm text-muted-foreground'>{m.overview_description({ timezone: settings.timezone })}</p>
        </div>

        <Button
          onClick={() => {
            setCreateOpen(true)
          }}
        >
          <PlusIcon data-icon='inline-start' />
          {m.common_new_item()}
        </Button>
      </div>

      {channelCount === 0 && (
        <Alert>
          <AlertTriangleIcon />
          <AlertTitle>{m.overview_no_channels_title()}</AlertTitle>
          <AlertDescription>{m.overview_no_channels_description()}</AlertDescription>
          <AlertAction>
            <Button variant='outline' size='sm' render={<Link to='/settings' />} nativeButton={false}>
              {m.overview_no_channels_action()}
            </Button>
          </AlertAction>
        </Alert>
      )}

      <div className='grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4'>
        <Card size='sm'>
          <CardHeader>
            <CardDescription>{m.overview_due_within_7d()}</CardDescription>
            <CardTitle className='text-2xl tabular-nums'>{dueSoonItems.length}</CardTitle>
          </CardHeader>
          <CardContent className='text-xs text-muted-foreground'>
            {overdueCount > 0 ? m.overview_due_overdue_count({ count: overdueCount }) : m.overview_due_none_overdue()}
          </CardContent>
        </Card>

        <Card size='sm'>
          <CardHeader>
            <CardDescription>{m.overview_active_items()}</CardDescription>
            <CardTitle className='text-2xl tabular-nums'>{activeItems.length}</CardTitle>
          </CardHeader>
          <CardContent className='text-xs text-muted-foreground'>
            {m.overview_active_breakdown({
              reminders: activeItems.filter((i) => i.type === 'reminder').length,
              expirations: activeItems.filter((i) => i.type === 'expiration').length,
              subscriptions: activeItems.filter((i) => i.type === 'subscription').length,
            })}
          </CardContent>
        </Card>

        <Card size='sm'>
          <CardHeader>
            <CardDescription>{m.overview_monthly_spend()}</CardDescription>
            <CardTitle className='text-2xl tabular-nums'>
              {formatCurrency(convertedSpend.monthlyCents, convertedSpend.baseCurrency, locale)}
            </CardTitle>
          </CardHeader>
          <CardContent className='text-xs text-muted-foreground'>
            {formatSpendMeta(convertedSpend, 'monthly', locale)}
          </CardContent>
        </Card>

        <Card size='sm'>
          <CardHeader>
            <CardDescription>{m.overview_yearly_spend()}</CardDescription>
            <CardTitle className='text-2xl tabular-nums'>
              {formatCurrency(convertedSpend.yearlyCents, convertedSpend.baseCurrency, locale)}
            </CardTitle>
          </CardHeader>
          <CardContent className='text-xs text-muted-foreground'>
            {formatSpendMeta(convertedSpend, 'yearly', locale)}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{m.overview_upcoming_title()}</CardTitle>
          <CardDescription>{m.overview_upcoming_description()}</CardDescription>
        </CardHeader>
        <CardContent>
          <ItemList
            items={upcomingItems}
            settings={settings}
            exchangeRates={exchangeRates}
            showTypeColumn
            showAmountColumn
            emptyTitle={m.overview_upcoming_empty_title()}
            emptyDescription={m.overview_upcoming_empty_description()}
            onCreateClick={() => {
              setCreateOpen(true)
            }}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{m.overview_recent_notifications_title()}</CardTitle>
          <CardDescription>{m.overview_recent_notifications_description()}</CardDescription>
        </CardHeader>
        <CardContent>
          {recentLogs.length === 0 ? (
            <Empty className='border py-8'>
              <EmptyHeader>
                <EmptyMedia variant='icon'>
                  <BellRingIcon />
                </EmptyMedia>
                <EmptyTitle>{m.overview_recent_empty_title()}</EmptyTitle>
                <EmptyDescription>{m.overview_recent_empty_description()}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className='flex flex-col gap-2'>
              {recentLogs.map((log) => (
                <div
                  key={log.id}
                  className='flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm'
                >
                  <div className='flex min-w-0 items-center gap-2'>
                    <Badge variant={log.status === 'sent' ? 'secondary' : 'destructive'}>{log.status}</Badge>
                    <span className='truncate font-medium'>{log.itemTitle}</span>
                    <span className='text-muted-foreground'>{m.overview_recent_via({ channel: log.channelName })}</span>
                  </div>
                  <span className='text-xs text-muted-foreground'>
                    {formatDateTimeInTz(log.sentAt, settings.timezone, locale)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <ItemFormDialog open={createOpen} onOpenChange={setCreateOpen} settings={settings} />
    </div>
  )
}
