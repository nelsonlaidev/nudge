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

function formatSpendMeta(converted: ConvertedSpendSummary, period: 'monthly' | 'yearly'): string {
  const parts: string[] = []
  if (converted.convertedCurrencies.length > 0) {
    const rateLabel = converted.rateDate ? ` · Rates ${converted.rateDate}` : ''
    const staleLabel = converted.stale ? ' (cached)' : ''
    parts.push(`Includes ${converted.convertedCurrencies.join(', ')}${rateLabel}${staleLabel}`)
  }
  if (converted.unconverted.length > 0) {
    const extra = converted.unconverted
      .map((entry) => formatCurrency(period === 'monthly' ? entry.monthlyCents : entry.yearlyCents, entry.currency))
      .join(', ')
    parts.push(`Unconverted: ${extra}`)
  }
  if (parts.length > 0) {
    return parts.join(' · ')
  }
  return period === 'monthly' ? 'Normalized across active subs' : 'Estimated annual total'
}

export const Route = createFileRoute('/_main/')({
  loader: async () => getOverviewFn(),
  component: RouteComponent,
})

function RouteComponent() {
  const { items, settings, exchangeRates, channelCount, recentLogs } = Route.useLoaderData()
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
          <h1 className='text-2xl font-semibold tracking-tight'>Overview</h1>
          <p className='text-sm text-muted-foreground'>
            Upcoming reminders, expirations, and subscription spend ({settings.timezone}).
          </p>
        </div>

        <Button
          onClick={() => {
            setCreateOpen(true)
          }}
        >
          <PlusIcon data-icon='inline-start' />
          New Item
        </Button>
      </div>

      {channelCount === 0 && (
        <Alert>
          <AlertTriangleIcon />
          <AlertTitle>No notification channel enabled</AlertTitle>
          <AlertDescription>
            Add a Discord webhook or Telegram bot in Settings to start receiving reminder notifications.
          </AlertDescription>
          <AlertAction>
            <Button variant='outline' size='sm' render={<Link to='/settings' />} nativeButton={false}>
              Configure
            </Button>
          </AlertAction>
        </Alert>
      )}

      <div className='grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4'>
        <Card size='sm'>
          <CardHeader>
            <CardDescription>Due within 7 days</CardDescription>
            <CardTitle className='text-2xl tabular-nums'>{dueSoonItems.length}</CardTitle>
          </CardHeader>
          <CardContent className='text-xs text-muted-foreground'>
            {overdueCount > 0 ? `${overdueCount} overdue` : 'Nothing overdue'}
          </CardContent>
        </Card>

        <Card size='sm'>
          <CardHeader>
            <CardDescription>Active items</CardDescription>
            <CardTitle className='text-2xl tabular-nums'>{activeItems.length}</CardTitle>
          </CardHeader>
          <CardContent className='text-xs text-muted-foreground'>
            {activeItems.filter((i) => i.type === 'reminder').length} reminders ·{' '}
            {activeItems.filter((i) => i.type === 'expiration').length} expirations ·{' '}
            {activeItems.filter((i) => i.type === 'subscription').length} subs
          </CardContent>
        </Card>

        <Card size='sm'>
          <CardHeader>
            <CardDescription>Monthly spend</CardDescription>
            <CardTitle className='text-2xl tabular-nums'>
              {formatCurrency(convertedSpend.monthlyCents, convertedSpend.baseCurrency)}
            </CardTitle>
          </CardHeader>
          <CardContent className='text-xs text-muted-foreground'>
            {formatSpendMeta(convertedSpend, 'monthly')}
          </CardContent>
        </Card>

        <Card size='sm'>
          <CardHeader>
            <CardDescription>Yearly spend</CardDescription>
            <CardTitle className='text-2xl tabular-nums'>
              {formatCurrency(convertedSpend.yearlyCents, convertedSpend.baseCurrency)}
            </CardTitle>
          </CardHeader>
          <CardContent className='text-xs text-muted-foreground'>
            {formatSpendMeta(convertedSpend, 'yearly')}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Upcoming</CardTitle>
          <CardDescription>Active reminders, expirations, and subscriptions sorted by due date.</CardDescription>
        </CardHeader>
        <CardContent>
          <ItemList
            items={upcomingItems}
            settings={settings}
            exchangeRates={exchangeRates}
            showTypeColumn
            showAmountColumn
            emptyTitle='Nothing scheduled yet'
            emptyDescription='Create your first reminder, expiration, or subscription to start tracking.'
            onCreateClick={() => {
              setCreateOpen(true)
            }}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent Notifications</CardTitle>
          <CardDescription>Latest delivery attempts from the background scheduler and channel tests.</CardDescription>
        </CardHeader>
        <CardContent>
          {recentLogs.length === 0 ? (
            <Empty className='border py-8'>
              <EmptyHeader>
                <EmptyMedia variant='icon'>
                  <BellRingIcon />
                </EmptyMedia>
                <EmptyTitle>No deliveries yet</EmptyTitle>
                <EmptyDescription>Notification delivery logs will appear here once nudges are sent.</EmptyDescription>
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
                    <span className='text-muted-foreground'>via {log.channelName}</span>
                  </div>
                  <span className='text-xs text-muted-foreground'>
                    {formatDateTimeInTz(log.sentAt, settings.timezone)}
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
