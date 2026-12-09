import { createFileRoute } from '@tanstack/react-router'
import { PlusIcon } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { listItemsFn } from '@/features/items/functions'
import { ItemFormDialog } from '@/features/items/item-form-dialog'
import { ItemList } from '@/features/items/item-list'
import { calculateSubscriptionSpend, convertCentsToBase, convertSubscriptionSpend, formatCurrency } from '@/lib/items'

export const Route = createFileRoute('/_main/subscriptions')({
  loader: async () => listItemsFn({ data: { type: 'subscription' } }),
  component: RouteComponent,
})

function RouteComponent() {
  const { items, settings, exchangeRates } = Route.useLoaderData()
  const [createOpen, setCreateOpen] = useState(false)

  const spendSummary = calculateSubscriptionSpend(items)
  const convertedSpend = convertSubscriptionSpend(spendSummary, settings.defaultCurrency, exchangeRates)
  const showBreakdownCards =
    spendSummary.length > 1 || (spendSummary.length === 1 && convertedSpend.convertedCurrencies.length > 0)

  return (
    <div className='flex flex-col gap-6'>
      <div className='flex flex-wrap items-center justify-between gap-4'>
        <div className='flex flex-col gap-1'>
          <h1 className='text-2xl font-semibold tracking-tight'>Subscriptions</h1>
          <p className='text-sm text-muted-foreground'>Monitor renewal dates, billing cycles, and recurring spend.</p>
        </div>

        <Button
          onClick={() => {
            setCreateOpen(true)
          }}
        >
          <PlusIcon data-icon='inline-start' />
          New Subscription
        </Button>
      </div>

      {spendSummary.length > 0 && (
        <div className='grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3'>
          <Card size='sm'>
            <CardHeader>
              <CardDescription>Total ({convertedSpend.baseCurrency})</CardDescription>
              <CardTitle className='text-2xl tabular-nums'>
                {formatCurrency(convertedSpend.monthlyCents, convertedSpend.baseCurrency)} / mo
              </CardTitle>
            </CardHeader>
            <CardContent className='text-xs text-muted-foreground'>
              Estimated {formatCurrency(convertedSpend.yearlyCents, convertedSpend.baseCurrency)} / year
              {convertedSpend.rateDate ? ` · Rates ${convertedSpend.rateDate}` : ''}
              {convertedSpend.stale ? ' (cached)' : ''}
            </CardContent>
          </Card>

          {showBreakdownCards &&
            spendSummary.map((summary) => {
              const convertedMonthly =
                summary.currency === settings.defaultCurrency
                  ? null
                  : convertCentsToBase(summary.monthlyCents, summary.currency, settings.defaultCurrency, exchangeRates)

              return (
                <Card key={summary.currency} size='sm'>
                  <CardHeader>
                    <CardDescription>
                      {summary.currency} ({summary.count} active)
                    </CardDescription>
                    <CardTitle className='text-2xl tabular-nums'>
                      {formatCurrency(summary.monthlyCents, summary.currency)} / mo
                    </CardTitle>
                  </CardHeader>
                  <CardContent className='text-xs text-muted-foreground'>
                    {convertedMonthly === null
                      ? `Estimated ${formatCurrency(summary.yearlyCents, summary.currency)} / year`
                      : `≈ ${formatCurrency(convertedMonthly, settings.defaultCurrency)} / mo · ${formatCurrency(summary.yearlyCents, summary.currency)} / year`}
                  </CardContent>
                </Card>
              )
            })}
        </div>
      )}

      <ItemList
        items={items}
        settings={settings}
        exchangeRates={exchangeRates}
        defaultType='subscription'
        showAmountColumn
        emptyTitle='No subscriptions yet'
        emptyDescription='Add recurring services to track renewal reminders and monthly spend.'
        onCreateClick={() => {
          setCreateOpen(true)
        }}
      />

      <ItemFormDialog open={createOpen} onOpenChange={setCreateOpen} settings={settings} defaultType='subscription' />
    </div>
  )
}
