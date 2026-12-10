import type { CalendarOccurrence, ExchangeRatesData } from '@/lib/items'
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
import { getItemStatusLabel, getItemTypeLabel, getLocalizedDueBadgeLabel, getRecurrenceLabel } from '@/lib/i18n'
import { convertCentsToBase, DEFAULT_CURRENCY, formatCurrency, formatDateTimeInTz, getDaysUntil } from '@/lib/items'
import { m } from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'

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
  const locale = getLocale()
  const convertedCents =
    currency.toUpperCase() === defaultCurrency.toUpperCase()
      ? null
      : convertCentsToBase(amountCents, currency, defaultCurrency, exchangeRates)

  return (
    <div className='flex flex-col gap-0.5'>
      <span className='font-medium'>{formatCurrency(amountCents, currency, locale)}</span>
      {convertedCents !== null && (
        <span className='text-xs text-muted-foreground'>
          ≈ {formatCurrency(convertedCents, defaultCurrency, locale)}
        </span>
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
  occurrenceByItemId?: ReadonlyMap<number, CalendarOccurrence>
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
    occurrenceByItemId,
    onCreateClick,
  } = props

  const router = useRouter()
  const locale = getLocale()
  const [editingItem, setEditingItem] = useState<Item | null>(null)
  const [deletingItem, setDeletingItem] = useState<Item | null>(null)
  const [busyItemId, setBusyItemId] = useState<number | null>(null)

  async function handleCompleteOrAdvance(item: Item) {
    setBusyItemId(item.id)
    try {
      await completeOrAdvanceItemFn({ data: { id: item.id } })
      toast.add({
        title:
          item.recurrence === 'none'
            ? m.item_toast_completed({ title: item.title })
            : m.item_toast_advanced({ title: item.title }),
        type: 'success',
      })
      await router.invalidate()
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : m.item_error_action_failed(),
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
        title:
          nextStatus === 'paused'
            ? m.item_toast_paused({ title: item.title })
            : m.item_toast_resumed({ title: item.title }),
        type: 'success',
      })
      await router.invalidate()
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : m.item_error_status_failed(),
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
      toast.add({ title: m.item_toast_deleted({ title: target.title }), type: 'success' })
      await router.invalidate()
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : m.item_delete_failed(),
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
              {m.item_empty_add({ type: getItemTypeLabel(defaultType) })}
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
              <TableHead>{m.item_col_item()}</TableHead>
              {showTypeColumn && <TableHead>{m.item_col_type()}</TableHead>}
              <TableHead>{m.item_col_due()}</TableHead>
              <TableHead>{m.item_col_repeat()}</TableHead>
              {showAmountColumn && <TableHead>{m.item_col_amount()}</TableHead>}
              <TableHead>{m.item_col_status()}</TableHead>
              <TableHead className='text-right'>{m.common_actions()}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => {
              const occurrence = occurrenceByItemId?.get(item.id)
              const displayDueAt = occurrence?.dueAt ?? item.dueAt
              const isProjected = occurrence?.isProjected ?? false
              const daysUntil = getDaysUntil(displayDueAt, settings.timezone)
              const isBusy = busyItemId === item.id
              const completeActionLabel =
                item.recurrence === 'none' ? m.item_action_complete() : m.item_action_advance()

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
                      <Badge variant='outline'>{getItemTypeLabel(item.type)}</Badge>
                    </TableCell>
                  )}

                  <TableCell className='whitespace-nowrap'>
                    <div className='flex flex-col gap-0.5'>
                      <span className='text-sm'>{formatDateTimeInTz(displayDueAt, settings.timezone, locale)}</span>
                      {item.remindDaysBefore > 0 && (
                        <span className='text-xs text-muted-foreground'>
                          {m.item_notify_before({ days: item.remindDaysBefore })}
                        </span>
                      )}
                    </div>
                  </TableCell>

                  <TableCell className='whitespace-nowrap'>
                    <div className='flex items-center gap-1.5'>
                      <span className='text-sm text-muted-foreground'>{getRecurrenceLabel(item.recurrence)}</span>
                      {isProjected && (
                        <Badge variant='outline' className='border-dashed text-[11px] text-muted-foreground'>
                          {m.calendar_projected_badge()}
                        </Badge>
                      )}
                    </div>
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
                      <Badge variant={getDueBadgeVariant(daysUntil)}>{getLocalizedDueBadgeLabel(daysUntil)}</Badge>
                    ) : (
                      <Badge variant='outline'>{getItemStatusLabel(item.status)}</Badge>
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
                          title={item.status === 'paused' ? m.common_resume() : m.common_pause()}
                          aria-label={item.status === 'paused' ? m.common_resume() : m.common_pause()}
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
                        title={m.common_edit()}
                        aria-label={m.item_edit_aria({ title: item.title })}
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
                        title={m.common_delete()}
                        aria-label={m.item_delete_aria({ title: item.title })}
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
            <AlertDialogTitle>{m.item_delete_title()}</AlertDialogTitle>
            <AlertDialogDescription>
              {m.item_delete_description({ title: deletingItem?.title ?? '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{m.common_cancel()}</AlertDialogCancel>
            <AlertDialogAction
              variant='destructive'
              onClick={() => {
                void handleConfirmDelete()
              }}
            >
              {m.common_delete()}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
