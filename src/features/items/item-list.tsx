import type { ExchangeRatesData } from '@/lib/items'
import type { AppSettings, Item, ItemType } from '@/server/db/schema'

import { useRouter } from '@tanstack/react-router'
import { CheckIcon, PauseIcon, PencilIcon, PlayIcon, PlusIcon, RotateCwIcon, TrashIcon } from 'lucide-react'
import { useState } from 'react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Spinner } from '@/components/ui/spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { toast } from '@/components/ui/toast'
import { completeOrAdvanceItemFn, deleteItemFn, toggleItemStatusFn } from '@/features/items/functions'
import { ItemFormDialog } from '@/features/items/item-form-dialog'
import {
  convertCentsToBase,
  DEFAULT_CURRENCY,
  formatCurrency,
  formatDateTimeInTz,
  formatDueBadgeLabel,
  getDaysUntil,
  ITEM_STATUS_LABELS,
  ITEM_TYPE_LABELS,
  RECURRENCE_LABELS,
} from '@/lib/items'

function getDueBadgeVariant(daysUntil: number): 'destructive' | 'default' | 'secondary' {
  if (daysUntil < 0) {
    return 'destructive'
  }
  if (daysUntil <= 7) {
    return 'default'
  }
  return 'secondary'
}

function renderCompleteActionIcon(isBusy: boolean, recurrence: Item['recurrence']) {
  if (isBusy) {
    return <Spinner />
  }
  if (recurrence === 'none') {
    return <CheckIcon />
  }
  return <RotateCwIcon />
}

type AmountCellProps = {
  amountCents: number
  currency: string
  defaultCurrency: string
  exchangeRates: ExchangeRatesData | null
}

function AmountCell(props: AmountCellProps) {
  const { amountCents, currency, defaultCurrency, exchangeRates } = props
  const convertedCents =
    currency.toUpperCase() === defaultCurrency.toUpperCase()
      ? null
      : convertCentsToBase(amountCents, currency, defaultCurrency, exchangeRates)

  return (
    <div className='flex flex-col gap-0.5'>
      <span className='font-medium'>{formatCurrency(amountCents, currency)}</span>
      {convertedCents !== null && (
        <span className='text-xs text-muted-foreground'>≈ {formatCurrency(convertedCents, defaultCurrency)}</span>
      )}
    </div>
  )
}

type ItemListProps = {
  items: Item[]
  settings: AppSettings
  exchangeRates?: ExchangeRatesData | null
  emptyTitle: string
  emptyDescription: string
  defaultType?: ItemType
  showTypeColumn?: boolean
  showAmountColumn?: boolean
  onCreateClick?: () => void
}

export function ItemList(props: ItemListProps) {
  const {
    items,
    settings,
    exchangeRates = null,
    emptyTitle,
    emptyDescription,
    defaultType = 'reminder',
    showTypeColumn = false,
    showAmountColumn = false,
    onCreateClick,
  } = props

  const router = useRouter()
  const [editingItem, setEditingItem] = useState<Item | null>(null)
  const [deletingItem, setDeletingItem] = useState<Item | null>(null)
  const [busyItemId, setBusyItemId] = useState<number | null>(null)

  async function handleCompleteOrAdvance(item: Item) {
    setBusyItemId(item.id)
    try {
      await completeOrAdvanceItemFn({ data: { id: item.id } })
      toast.add({
        title: item.recurrence === 'none' ? `Completed "${item.title}".` : `Advanced "${item.title}" to next cycle.`,
        type: 'success',
      })
      await router.invalidate()
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : 'Action failed.',
        type: 'error',
      })
    } finally {
      setBusyItemId(null)
    }
  }

  async function handleTogglePause(item: Item) {
    setBusyItemId(item.id)
    const nextStatus = item.status === 'paused' ? 'active' : 'paused'
    try {
      await toggleItemStatusFn({ data: { id: item.id, status: nextStatus } })
      toast.add({
        title: nextStatus === 'paused' ? `Paused "${item.title}".` : `Resumed "${item.title}".`,
        type: 'success',
      })
      await router.invalidate()
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : 'Failed to update status.',
        type: 'error',
      })
    } finally {
      setBusyItemId(null)
    }
  }

  async function handleConfirmDelete() {
    if (!deletingItem) {
      return
    }
    const target = deletingItem
    setBusyItemId(target.id)
    try {
      await deleteItemFn({ data: { id: target.id } })
      setDeletingItem(null)
      toast.add({ title: `Deleted "${target.title}".`, type: 'success' })
      await router.invalidate()
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : 'Failed to delete item.',
        type: 'error',
      })
    } finally {
      setBusyItemId(null)
    }
  }

  if (items.length === 0) {
    return (
      <Empty className='border'>
        <EmptyHeader>
          <EmptyMedia variant='icon'>
            <PlusIcon />
          </EmptyMedia>
          <EmptyTitle>{emptyTitle}</EmptyTitle>
          <EmptyDescription>{emptyDescription}</EmptyDescription>
        </EmptyHeader>
        {onCreateClick && (
          <EmptyContent>
            <Button onClick={onCreateClick}>
              <PlusIcon data-icon='inline-start' />
              Add {ITEM_TYPE_LABELS[defaultType]}
            </Button>
          </EmptyContent>
        )}
      </Empty>
    )
  }

  return (
    <>
      <div className='rounded-lg border'>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Item</TableHead>
              {showTypeColumn && <TableHead>Type</TableHead>}
              <TableHead>Due</TableHead>
              <TableHead>Repeat</TableHead>
              {showAmountColumn && <TableHead>Amount</TableHead>}
              <TableHead>Status</TableHead>
              <TableHead className='text-right'>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => {
              const daysUntil = getDaysUntil(item.dueAt, settings.timezone)
              const isBusy = busyItemId === item.id
              const completeActionLabel = item.recurrence === 'none' ? 'Mark completed' : 'Advance to next cycle'

              return (
                <TableRow key={item.id}>
                  <TableCell className='max-w-xs'>
                    <div className='flex flex-col gap-0.5'>
                      <span className='truncate font-medium'>{item.title}</span>
                      {item.notes && <span className='truncate text-xs text-muted-foreground'>{item.notes}</span>}
                    </div>
                  </TableCell>

                  {showTypeColumn && (
                    <TableCell>
                      <Badge variant='outline'>{ITEM_TYPE_LABELS[item.type]}</Badge>
                    </TableCell>
                  )}

                  <TableCell className='whitespace-nowrap'>
                    <div className='flex flex-col gap-0.5'>
                      <span className='text-sm'>{formatDateTimeInTz(item.dueAt, settings.timezone)}</span>
                      {item.remindDaysBefore > 0 && (
                        <span className='text-xs text-muted-foreground'>Notify {item.remindDaysBefore}d before</span>
                      )}
                    </div>
                  </TableCell>

                  <TableCell className='whitespace-nowrap'>
                    <span className='text-sm text-muted-foreground'>{RECURRENCE_LABELS[item.recurrence]}</span>
                  </TableCell>

                  {showAmountColumn && (
                    <TableCell className='whitespace-nowrap'>
                      {item.amountCents === null ? (
                        <span className='text-muted-foreground'>—</span>
                      ) : (
                        <AmountCell
                          amountCents={item.amountCents}
                          currency={item.currency ?? DEFAULT_CURRENCY}
                          defaultCurrency={settings.defaultCurrency}
                          exchangeRates={exchangeRates}
                        />
                      )}
                    </TableCell>
                  )}

                  <TableCell className='whitespace-nowrap'>
                    {item.status === 'active' ? (
                      <Badge variant={getDueBadgeVariant(daysUntil)}>{formatDueBadgeLabel(daysUntil)}</Badge>
                    ) : (
                      <Badge variant='outline'>{ITEM_STATUS_LABELS[item.status]}</Badge>
                    )}
                  </TableCell>

                  <TableCell className='text-right whitespace-nowrap'>
                    <div className='inline-flex items-center justify-end gap-1'>
                      {item.status === 'active' && (
                        <Button
                          variant='ghost'
                          size='icon-sm'
                          disabled={isBusy}
                          title={completeActionLabel}
                          aria-label={completeActionLabel}
                          onClick={() => {
                            void handleCompleteOrAdvance(item)
                          }}
                        >
                          {renderCompleteActionIcon(isBusy, item.recurrence)}
                        </Button>
                      )}

                      {item.status !== 'completed' && (
                        <Button
                          variant='ghost'
                          size='icon-sm'
                          disabled={isBusy}
                          title={item.status === 'paused' ? 'Resume' : 'Pause'}
                          aria-label={item.status === 'paused' ? 'Resume' : 'Pause'}
                          onClick={() => {
                            void handleTogglePause(item)
                          }}
                        >
                          {item.status === 'paused' ? <PlayIcon /> : <PauseIcon />}
                        </Button>
                      )}

                      <Button
                        variant='ghost'
                        size='icon-sm'
                        disabled={isBusy}
                        title='Edit'
                        aria-label={`Edit ${item.title}`}
                        onClick={() => {
                          setEditingItem(item)
                        }}
                      >
                        <PencilIcon />
                      </Button>

                      <Button
                        variant='ghost'
                        size='icon-sm'
                        disabled={isBusy}
                        title='Delete'
                        aria-label={`Delete ${item.title}`}
                        onClick={() => {
                          setDeletingItem(item)
                        }}
                      >
                        <TrashIcon />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>

      <ItemFormDialog
        open={Boolean(editingItem)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setEditingItem(null)
          }
        }}
        settings={settings}
        item={editingItem}
      />

      <AlertDialog
        open={Boolean(deletingItem)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setDeletingItem(null)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete item?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes "{deletingItem?.title}". Past notification logs will be preserved.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant='destructive'
              onClick={() => {
                void handleConfirmDelete()
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
