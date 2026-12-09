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
import {
  COMMON_CURRENCIES,
  ITEM_STATUS_LABELS,
  ITEM_STATUSES,
  ITEM_TYPE_LABELS,
  ITEM_TYPES,
  localDateTimeToUtcIso,
  RECURRENCE_LABELS,
  RECURRENCES,
  utcIsoToLocalParts,
} from '@/lib/items'

const TYPE_OPTIONS = ITEM_TYPES.map((value) => ({ value, label: ITEM_TYPE_LABELS[value] }))
const STATUS_OPTIONS = ITEM_STATUSES.map((value) => ({ value, label: ITEM_STATUS_LABELS[value] }))
const RECURRENCE_OPTIONS = RECURRENCES.map((value) => ({ value, label: RECURRENCE_LABELS[value] }))

const TITLE_PLACEHOLDERS: Record<ItemType, string> = {
  subscription: 'e.g. Hetzner VPS, ChatGPT Plus',
  expiration: 'e.g. GitHub PAT, Passport, TLS Cert',
  reminder: 'e.g. Pay credit card bill',
}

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

  async function handleSubmit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage(null)

    const trimmedTitle = title.trim()
    if (!trimmedTitle) {
      setErrorMessage('Title is required.')
      return
    }
    if (!dueDate || !dueTime) {
      setErrorMessage('Due date and time are required.')
      return
    }

    const parsedLeadDays = Number.parseInt(remindDaysBefore || '0', 10)
    if (Number.isNaN(parsedLeadDays) || parsedLeadDays < 0 || parsedLeadDays > 365) {
      setErrorMessage('Lead days must be between 0 and 365.')
      return
    }

    let amountCents: number | null = null
    let normalizedCurrency: string | null = null

    if (type === 'subscription') {
      const parsedAmount = Number.parseFloat(amountInput || '0')
      if (Number.isNaN(parsedAmount) || parsedAmount < 0) {
        setErrorMessage('Enter a valid subscription amount.')
        return
      }
      amountCents = Math.round(parsedAmount * 100)
      const upperCurrency = currency.trim().toUpperCase()
      normalizedCurrency = upperCurrency.length > 0 ? upperCurrency : settings.defaultCurrency
      if (!/^[A-Z]{3}$/.test(normalizedCurrency)) {
        setErrorMessage('Currency must be a 3-letter ISO code (e.g. HKD, USD).')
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
        toast.add({ title: 'Item updated.', type: 'success' })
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
        toast.add({ title: 'Item created.', type: 'success' })
      }

      onClose()
      await router.invalidate()
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Failed to save item.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <DialogContent className='sm:max-w-lg'>
      <DialogHeader>
        <DialogTitle>{isEditing ? 'Edit Item' : 'New Item'}</DialogTitle>
        <DialogDescription>
          Schedule in {settings.timezone}. Notifications are sent {remindDaysBefore || '0'} day(s) before due date.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className='flex flex-col gap-5'>
        <FieldGroup className='gap-4'>
          <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
            <Field>
              <FieldLabel htmlFor='item-type'>Type</FieldLabel>
              <Select
                items={TYPE_OPTIONS}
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
                    {TYPE_OPTIONS.map((option) => (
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
                <FieldLabel htmlFor='item-status'>Status</FieldLabel>
                <Select
                  items={STATUS_OPTIONS}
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
                      {STATUS_OPTIONS.map((option) => (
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
                <FieldLabel htmlFor='item-recurrence'>Repeat</FieldLabel>
                <Select
                  items={RECURRENCE_OPTIONS}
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
                      {RECURRENCE_OPTIONS.map((option) => (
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
            <FieldLabel htmlFor='item-title'>Title</FieldLabel>
            <Input
              id='item-title'
              value={title}
              onChange={(event) => {
                setTitle(event.target.value)
              }}
              placeholder={TITLE_PLACEHOLDERS[type]}
              required
            />
          </Field>

          <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
            <Field>
              <FieldLabel htmlFor='item-due-date'>Due Date</FieldLabel>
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
              <FieldLabel htmlFor='item-due-time'>Time ({settings.timezone})</FieldLabel>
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
                <FieldLabel htmlFor='item-recurrence-edit'>Repeat</FieldLabel>
                <Select
                  items={RECURRENCE_OPTIONS}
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
                      {RECURRENCE_OPTIONS.map((option) => (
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
              <FieldLabel htmlFor='item-lead-days'>Remind Days Before</FieldLabel>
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
              <FieldDescription>0 sends at the due date/time.</FieldDescription>
            </Field>
          </div>

          {type === 'subscription' && (
            <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
              <Field>
                <FieldLabel htmlFor='item-amount'>Amount</FieldLabel>
                <Input
                  id='item-amount'
                  type='number'
                  step='0.01'
                  min={0}
                  value={amountInput}
                  onChange={(event) => {
                    setAmountInput(event.target.value)
                  }}
                  placeholder='0.00'
                />
              </Field>
              <Field>
                <FieldLabel htmlFor='item-currency'>Currency</FieldLabel>
                <Input
                  id='item-currency'
                  list='nudge-currencies'
                  maxLength={3}
                  value={currency}
                  onChange={(event) => {
                    setCurrency(event.target.value.toUpperCase())
                  }}
                  placeholder='HKD'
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
            <FieldLabel htmlFor='item-notes'>Notes</FieldLabel>
            <Textarea
              id='item-notes'
              rows={2}
              value={notes}
              onChange={(event) => {
                setNotes(event.target.value)
              }}
              placeholder='Optional details or renewal URL...'
            />
          </Field>
        </FieldGroup>

        {errorMessage && <FieldError>{errorMessage}</FieldError>}

        <DialogFooter>
          <Button type='button' variant='outline' onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type='submit' disabled={isSubmitting}>
            {isSubmitting && <Spinner data-icon='inline-start' />}
            {isEditing ? 'Save Changes' : 'Create Item'}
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
