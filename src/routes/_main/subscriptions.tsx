import { createFileRoute } from '@tanstack/react-router'
import { PlusIcon } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { listItemsFn } from '@/features/items/functions'
import { ItemFormDialog } from '@/features/items/item-form-dialog'
import { ItemList } from '@/features/items/item-list'
import { calculateSubscriptionSpend, convertCentsToBase, convertSubscriptionSpend, formatCurrency } from '@/lib/items'
import { m } from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'

export const Route = createFileRoute('/_main/subscriptions')({
  loader: async () => listItemsFn({ data: { type: 'subscription' } }),
  component: RouteComponent,
})

function RouteComponent() {
  const { items, settings, exchangeRates } = Route.useLoaderData()
  const locale = getLocale()
  const [createOpen, setCreateOpen] = useState(false)

  const spendSummary = calculateSubscriptionSpend(items)
  const convertedSpend = convertSubscriptionSpend(spendSummary, settings.defaultCurrency, exchangeRates)
  const showBreakdownCards =
    spendSummary.length > 1 || (spendSummary.length === 1 && convertedSpend.convertedCurrencies.length > 0)

  return (
    <div className='flex flex-col gap-6'>
      <div className='flex flex-wrap items-center justify-between gap-4'>
        <div className='flex flex-col gap-1'>
          <h1 className='text-2xl font-semibold tracking-tight'>{m.subscriptions_title()}</h1>
          <p className='text-sm text-muted-foreground'>{m.subscriptions_description()}</p>
        </div>

        <Button
          onClick={() => {
            setCreateOpen(true)
          }}
        >
          <PlusIcon data-icon='inline-start' />
          {m.subscriptions_new()}
        </Button>
      </div>

      {spendSummary.length > 0 && (
        <div className='grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3'>
          <Card size='sm'>
            <CardHeader>
              <CardDescription>
                {m.subscriptions_total_currency({ currency: convertedSpend.baseCurrency })}
              </CardDescription>
              <CardTitle className='text-2xl tabular-nums'>
                {m.subscriptions_per_month({
                  amount: formatCurrency(convertedSpend.monthlyCents, convertedSpend.baseCurrency, locale),
                })}
              </CardTitle>
            </CardHeader>
            <CardContent className='text-xs text-muted-foreground'>
              {m.subscriptions_estimated_yearly({
                amount: formatCurrency(convertedSpend.yearlyCents, convertedSpend.baseCurrency, locale),
              })}
              {convertedSpend.rateDate ? m.overview_spend_rate_date({ date: convertedSpend.rateDate }) : ''}
              {convertedSpend.stale ? m.overview_spend_cached() : ''}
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
                      {m.subscriptions_active_count({ currency: summary.currency, count: summary.count })}
                    </CardDescription>
                    <CardTitle className='text-2xl tabular-nums'>
                      {m.subscriptions_per_month({
                        amount: formatCurrency(summary.monthlyCents, summary.currency, locale),
                      })}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className='text-xs text-muted-foreground'>
                    {convertedMonthly === null
                      ? m.subscriptions_estimated_yearly({
                          amount: formatCurrency(summary.yearlyCents, summary.currency, locale),
                        })
                      : m.subscriptions_converted_yearly({
                          monthly: formatCurrency(convertedMonthly, settings.defaultCurrency, locale),
                          yearly: formatCurrency(summary.yearlyCents, summary.currency, locale),
                        })}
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
        emptyTitle={m.subscriptions_empty_title()}
        emptyDescription={m.subscriptions_empty_description()}
        onCreateClick={() => {
          setCreateOpen(true)
        }}
      />

      <ItemFormDialog open={createOpen} onOpenChange={setCreateOpen} settings={settings} defaultType='subscription' />
    </div>
  )
}
