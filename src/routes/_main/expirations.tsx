import { createFileRoute } from '@tanstack/react-router'
import { PlusIcon } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { listItemsFn } from '@/features/items/functions'
import { ItemFormDialog } from '@/features/items/item-form-dialog'
import { ItemList } from '@/features/items/item-list'
import { getDaysUntil } from '@/lib/items'

export const Route = createFileRoute('/_main/expirations')({
  loader: async () => listItemsFn({ data: { type: 'expiration' } }),
  component: RouteComponent,
})

function RouteComponent() {
  const { items, settings } = Route.useLoaderData()
  const [createOpen, setCreateOpen] = useState(false)

  const activeItems = items.filter((item) => item.status === 'active')
  const overdueCount = activeItems.filter((item) => getDaysUntil(item.dueAt, settings.timezone) < 0).length
  const expiringSoonCount = activeItems.filter((item) => {
    const days = getDaysUntil(item.dueAt, settings.timezone)
    return days >= 0 && days <= 30
  }).length

  return (
    <div className='flex flex-col gap-6'>
      <div className='flex flex-wrap items-center justify-between gap-4'>
        <div className='flex flex-col gap-1'>
          <h1 className='text-2xl font-semibold tracking-tight'>Expirations</h1>
          <p className='text-sm text-muted-foreground'>Track API tokens, certificates, domains, and IDs.</p>
        </div>

        <Button
          onClick={() => {
            setCreateOpen(true)
          }}
        >
          <PlusIcon data-icon='inline-start' />
          New Expiration
        </Button>
      </div>

      <div className='grid grid-cols-1 gap-4 sm:grid-cols-3'>
        <Card size='sm'>
          <CardHeader>
            <CardDescription>Active tracked</CardDescription>
            <CardTitle className='text-2xl tabular-nums'>{activeItems.length}</CardTitle>
          </CardHeader>
        </Card>
        <Card size='sm'>
          <CardHeader>
            <CardDescription>Expiring within 30d</CardDescription>
            <CardTitle className='text-2xl tabular-nums'>{expiringSoonCount}</CardTitle>
          </CardHeader>
        </Card>
        <Card size='sm'>
          <CardHeader>
            <CardDescription>Expired / Overdue</CardDescription>
            <CardTitle className='text-2xl tabular-nums'>{overdueCount}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <ItemList
        items={items}
        settings={settings}
        defaultType='expiration'
        emptyTitle='No expirations tracked'
        emptyDescription='Add API tokens, SSL certificates, or documents to get notified before they expire.'
        onCreateClick={() => {
          setCreateOpen(true)
        }}
      />

      <ItemFormDialog open={createOpen} onOpenChange={setCreateOpen} settings={settings} defaultType='expiration' />
    </div>
  )
}
