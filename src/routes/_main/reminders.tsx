import { createFileRoute } from '@tanstack/react-router'
import { PlusIcon } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { listItemsFn } from '@/features/items/functions'
import { ItemFormDialog } from '@/features/items/item-form-dialog'
import { ItemList } from '@/features/items/item-list'

const STATUS_FILTER_OPTIONS = [
  { value: 'active', label: 'Active' },
  { value: 'paused', label: 'Paused' },
  { value: 'completed', label: 'Completed' },
  { value: 'all', label: 'All' },
]

export const Route = createFileRoute('/_main/reminders')({
  loader: async () => listItemsFn({ data: { type: 'reminder' } }),
  component: RouteComponent,
})

function RouteComponent() {
  const { items, settings } = Route.useLoaderData()
  const [statusFilter, setStatusFilter] = useState('active')
  const [createOpen, setCreateOpen] = useState(false)

  const filteredItems = statusFilter === 'all' ? items : items.filter((item) => item.status === statusFilter)

  return (
    <div className='flex flex-col gap-6'>
      <div className='flex flex-wrap items-center justify-between gap-4'>
        <div className='flex flex-col gap-1'>
          <h1 className='text-2xl font-semibold tracking-tight'>Reminders</h1>
          <p className='text-sm text-muted-foreground'>One-time and recurring tasks you want to be nudged about.</p>
        </div>

        <div className='flex items-center gap-2'>
          <Select
            items={STATUS_FILTER_OPTIONS}
            value={statusFilter}
            onValueChange={(value) => {
              if (value) {
                setStatusFilter(value)
              }
            }}
          >
            <SelectTrigger className='w-32' aria-label='Filter reminders by status'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {STATUS_FILTER_OPTIONS.map((option) => (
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
            New Reminder
          </Button>
        </div>
      </div>

      <ItemList
        items={filteredItems}
        settings={settings}
        defaultType='reminder'
        emptyTitle='No reminders found'
        emptyDescription='Add a one-time or recurring reminder so you never miss an important task.'
        onCreateClick={() => {
          setCreateOpen(true)
        }}
      />

      <ItemFormDialog open={createOpen} onOpenChange={setCreateOpen} settings={settings} defaultType='reminder' />
    </div>
  )
}
