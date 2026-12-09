import type { AppSettings, Item, ItemStatus, ItemType, Recurrence } from '@/server/db/schema'

import { useRouter } from '@tanstack/react-router'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { toast } from '@/components/ui/toast'
import { createItemFn, updateItemFn } from '@/features/items/functions'
import { getItemStatusLabel, getItemTypeLabel, getRecurrenceLabel } from '@/lib/i18n'
import {
  COMMON_CURRENCIES,
  ITEM_STATUSES,
  ITEM_TYPES,
  localDateTimeToUtcIso,
  RECURRENCES,
  utcIsoToLocalParts,
} from '@/lib/items'
import { m } from '@/paraglide/messages'

type ItemFormDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  settings: AppSettings
  defaultType?: ItemType
  defaultDate?: string
  item?: Item | null
}

type ItemFormContentProps = {
  onClose: () => void
  settings: AppSettings
  defaultType: ItemType
  defaultDate?: string
  item?: Item | null
}

function getInitialFormState(
  settings: AppSettings,
  defaultType: ItemType,
  defaultDate: string | undefined,
  item: Item | null | undefined,
) {
  if (item) {
    const localParts = utcIsoToLocalParts(item.dueAt, settings.timezone)
    return {
      type: item.type,
      title: item.title,
      dueDate: localParts.date,
      dueTime: localParts.time,
      recurrence: item.recurrence,
      remindDaysBefore: String(item.remindDaysBefore),
      status: item.status,
      amountInput: item.amountCents === null ? '' : (item.amountCents / 100).toFixed(2),
      currency: item.currency ?? settings.defaultCurrency,
      notes: item.notes ?? '',
    }
  }

  const todayLocal = utcIsoToLocalParts(new Date().toISOString(), settings.timezone)
  return {
    type: defaultType,
    title: '',
    dueDate: defaultDate && defaultDate.length > 0 ? defaultDate : todayLocal.date,
    dueTime: settings.defaultRemindTime,
    recurrence: (defaultType === 'subscription' ? 'monthly' : 'none') as Recurrence,
    remindDaysBefore: defaultType === 'expiration' ? '7' : '0',
    status: 'active' as ItemStatus,
    amountInput: '',
    currency: settings.defaultCurrency,
    notes: '',
  }
}

function ItemFormContent(props: ItemFormContentProps) {
  const { onClose, settings, defaultType, defaultDate, item } = props
  const router = useRouter()
  const isEditing = Boolean(item)
  const [initial] = useState(() => getInitialFormState(settings, defaultType, defaultDate, item))

  const [type, setType] = useState<ItemType>(initial.type)
  const [title, setTitle] = useState(initial.title)
  const [dueDate, setDueDate] = useState(initial.dueDate)
  const [dueTime, setDueTime] = useState(initial.dueTime)
  const [recurrence, setRecurrence] = useState<Recurrence>(initial.recurrence)
  const [remindDaysBefore, setRemindDaysBefore] = useState(initial.remindDaysBefore)
  const [status, setStatus] = useState<ItemStatus>(initial.status)
  const [amountInput, setAmountInput] = useState(initial.amountInput)
  const [currency, setCurrency] = useState(initial.currency)
  const [notes, setNotes] = useState(initial.notes)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const typeOptions = ITEM_TYPES.map((value) => ({ value, label: getItemTypeLabel(value) }))
  const statusOptions = ITEM_STATUSES.map((value) => ({ value, label: getItemStatusLabel(value) }))
  const recurrenceOptions = RECURRENCES.map((value) => ({ value, label: getRecurrenceLabel(value) }))
  const titlePlaceholders: Record<ItemType, string> = {
    subscription: m.item_placeholder_subscription(),
    expiration: m.item_placeholder_expiration(),
    reminder: m.item_placeholder_reminder(),
  }

  async function handleSubmit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage(null)

    const trimmedTitle = title.trim()
    if (!trimmedTitle) {
      setErrorMessage(m.item_error_title())
      return
    }
    if (!dueDate || !dueTime) {
      setErrorMessage(m.item_error_due())
      return
    }

    const parsedLeadDays = Number.parseInt(remindDaysBefore || '0', 10)
    if (Number.isNaN(parsedLeadDays) || parsedLeadDays < 0 || parsedLeadDays > 365) {
      setErrorMessage(m.item_error_lead_days())
      return
    }

    let amountCents: number | null = null
    let normalizedCurrency: string | null = null

    if (type === 'subscription') {
      const parsedAmount = Number.parseFloat(amountInput || '0')
      if (Number.isNaN(parsedAmount) || parsedAmount < 0) {
        setErrorMessage(m.item_error_amount())
        return
      }
      amountCents = Math.round(parsedAmount * 100)
      const upperCurrency = currency.trim().toUpperCase()
      normalizedCurrency = upperCurrency.length > 0 ? upperCurrency : settings.defaultCurrency
      if (!/^[A-Z]{3}$/.test(normalizedCurrency)) {
        setErrorMessage(m.item_error_currency())
        return
      }
    }

    const dueAtIso = localDateTimeToUtcIso(dueDate, dueTime, settings.timezone)

    setIsSubmitting(true)
    try {
      if (item) {
        await updateItemFn({
          data: {
            id: item.id,
            type,
            title: trimmedTitle,
            notes,
            status,
            dueAt: dueAtIso,
            recurrence,
            remindDaysBefore: parsedLeadDays,
            amountCents,
            currency: normalizedCurrency,
          },
        })
        toast.add({ title: m.item_toast_updated(), type: 'success' })
      } else {
        await createItemFn({
          data: {
            type,
            title: trimmedTitle,
            notes,
            dueAt: dueAtIso,
            recurrence,
            remindDaysBefore: parsedLeadDays,
            amountCents,
            currency: normalizedCurrency,
          },
        })
        toast.add({ title: m.item_toast_created(), type: 'success' })
      }

      onClose()
      await router.invalidate()
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : m.item_error_save_failed())
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <DialogContent className='sm:max-w-lg'>
      <DialogHeader>
        <DialogTitle>{isEditing ? m.item_dialog_edit_title() : m.item_dialog_new_title()}</DialogTitle>
        <DialogDescription>
          {m.item_dialog_description({ timezone: settings.timezone, days: remindDaysBefore || '0' })}
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className='flex flex-col gap-5'>
        <FieldGroup className='gap-4'>
          <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
            <Field>
              <FieldLabel htmlFor='item-type'>{m.item_type()}</FieldLabel>
              <Select
                items={typeOptions}
                value={type}
                onValueChange={(value) => {
                  if (value) {
                    setType(value)
                  }
                }}
              >
                <SelectTrigger id='item-type' className='w-full'>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {typeOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>

            {isEditing ? (
              <Field>
                <FieldLabel htmlFor='item-status'>{m.item_status()}</FieldLabel>
                <Select
                  items={statusOptions}
                  value={status}
                  onValueChange={(value) => {
                    if (value) {
                      setStatus(value)
                    }
                  }}
                >
                  <SelectTrigger id='item-status' className='w-full'>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {statusOptions.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            ) : (
              <Field>
                <FieldLabel htmlFor='item-recurrence'>{m.item_repeat()}</FieldLabel>
                <Select
                  items={recurrenceOptions}
                  value={recurrence}
                  onValueChange={(value) => {
                    if (value) {
                      setRecurrence(value)
                    }
                  }}
                >
                  <SelectTrigger id='item-recurrence' className='w-full'>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {recurrenceOptions.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            )}
          </div>

          <Field>
            <FieldLabel htmlFor='item-title'>{m.item_title()}</FieldLabel>
            <Input
              id='item-title'
              value={title}
              onChange={(event) => {
                setTitle(event.target.value)
              }}
              placeholder={titlePlaceholders[type]}
              required
            />
          </Field>

          <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
            <Field>
              <FieldLabel htmlFor='item-due-date'>{m.item_due_date()}</FieldLabel>
              <Input
                id='item-due-date'
                type='date'
                value={dueDate}
                onChange={(event) => {
                  setDueDate(event.target.value)
                }}
                required
              />
            </Field>
            <Field>
              <FieldLabel htmlFor='item-due-time'>{m.item_due_time({ timezone: settings.timezone })}</FieldLabel>
              <Input
                id='item-due-time'
                type='time'
                value={dueTime}
                onChange={(event) => {
                  setDueTime(event.target.value)
                }}
                required
              />
            </Field>
          </div>

          <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
            {isEditing && (
              <Field>
                <FieldLabel htmlFor='item-recurrence-edit'>{m.item_repeat()}</FieldLabel>
                <Select
                  items={recurrenceOptions}
                  value={recurrence}
                  onValueChange={(value) => {
                    if (value) {
                      setRecurrence(value)
                    }
                  }}
                >
                  <SelectTrigger id='item-recurrence-edit' className='w-full'>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {recurrenceOptions.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            )}

            <Field>
              <FieldLabel htmlFor='item-lead-days'>{m.item_lead_days()}</FieldLabel>
              <Input
                id='item-lead-days'
                type='number'
                min={0}
                max={365}
                value={remindDaysBefore}
                onChange={(event) => {
                  setRemindDaysBefore(event.target.value)
                }}
              />
              <FieldDescription>{m.item_lead_days_description()}</FieldDescription>
            </Field>
          </div>

          {type === 'subscription' && (
            <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
              <Field>
                <FieldLabel htmlFor='item-amount'>{m.item_amount()}</FieldLabel>
                <Input
                  id='item-amount'
                  type='number'
                  step='0.01'
                  min={0}
                  value={amountInput}
                  onChange={(event) => {
                    setAmountInput(event.target.value)
                  }}
                  placeholder={m.item_amount_placeholder()}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor='item-currency'>{m.item_currency()}</FieldLabel>
                <Input
                  id='item-currency'
                  list='nudge-currencies'
                  maxLength={3}
                  value={currency}
                  onChange={(event) => {
                    setCurrency(event.target.value.toUpperCase())
                  }}
                  placeholder={m.item_currency_placeholder()}
                />
                <datalist id='nudge-currencies'>
                  {COMMON_CURRENCIES.map((code) => (
                    <option key={code} value={code} />
                  ))}
                </datalist>
              </Field>
            </div>
          )}

          <Field>
            <FieldLabel htmlFor='item-notes'>{m.item_notes()}</FieldLabel>
            <Textarea
              id='item-notes'
              rows={2}
              value={notes}
              onChange={(event) => {
                setNotes(event.target.value)
              }}
              placeholder={m.item_notes_placeholder()}
            />
          </Field>
        </FieldGroup>

        {errorMessage && <FieldError>{errorMessage}</FieldError>}

        <DialogFooter>
          <Button type='button' variant='outline' onClick={onClose} disabled={isSubmitting}>
            {m.common_cancel()}
          </Button>
          <Button type='submit' disabled={isSubmitting}>
            {isSubmitting && <Spinner data-icon='inline-start' />}
            {isEditing ? m.item_save_edit() : m.item_save_create()}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}

export function ItemFormDialog(props: ItemFormDialogProps) {
  const { open, onOpenChange, settings, defaultType = 'reminder', defaultDate, item } = props

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <ItemFormContent
          key={`${item?.id ?? 'new'}-${defaultType}-${defaultDate ?? ''}`}
          onClose={() => {
            onOpenChange(false)
          }}
          settings={settings}
          defaultType={defaultType}
          defaultDate={defaultDate}
          item={item}
        />
      )}
    </Dialog>
  )
}
