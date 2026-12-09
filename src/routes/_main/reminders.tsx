import { createFileRoute } from '@tanstack/react-router'
import { PlusIcon } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { listItemsFn } from '@/features/items/functions'
import { ItemFormDialog } from '@/features/items/item-form-dialog'
import { ItemList } from '@/features/items/item-list'
import { m } from '@/paraglide/messages'

export const Route = createFileRoute('/_main/reminders')({
  loader: async () => listItemsFn({ data: { type: 'reminder' } }),
  component: RouteComponent,
})

function RouteComponent() {
  const { items, settings } = Route.useLoaderData()
  const [statusFilter, setStatusFilter] = useState('active')
  const [createOpen, setCreateOpen] = useState(false)

  const statusFilterOptions = [
    { value: 'active', label: m.status_active() },
    { value: 'paused', label: m.status_paused() },
    { value: 'completed', label: m.status_completed() },
    { value: 'all', label: m.reminders_filter_all() },
  ]

  const filteredItems = statusFilter === 'all' ? items : items.filter((item) => item.status === statusFilter)

  return (
    <div className='flex flex-col gap-6'>
      <div className='flex flex-wrap items-center justify-between gap-4'>
        <div className='flex flex-col gap-1'>
          <h1 className='text-2xl font-semibold tracking-tight'>{m.reminders_title()}</h1>
          <p className='text-sm text-muted-foreground'>{m.reminders_description()}</p>
        </div>

        <div className='flex items-center gap-2'>
          <Select
            items={statusFilterOptions}
            value={statusFilter}
            onValueChange={(value) => {
              if (value) {
                setStatusFilter(value)
              }
            }}
          >
            <SelectTrigger className='w-32' aria-label={m.reminders_filter_aria()}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {statusFilterOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>

          <Button
            onClick={() => {
              setCreateOpen(true)
            }}
          >
            <PlusIcon data-icon='inline-start' />
            {m.reminders_new()}
          </Button>
        </div>
      </div>

      <ItemList
        items={filteredItems}
        settings={settings}
        defaultType='reminder'
        emptyTitle={m.reminders_empty_title()}
        emptyDescription={m.reminders_empty_description()}
        onCreateClick={() => {
          setCreateOpen(true)
        }}
      />

      <ItemFormDialog open={createOpen} onOpenChange={setCreateOpen} settings={settings} defaultType='reminder' />
    </div>
  )
}
