import type { NotificationChannel } from '@/server/db/schema'

import { createFileRoute, useRouter } from '@tanstack/react-router'
import { BellRingIcon, PencilIcon, PlayIcon, PlusIcon, SendIcon, TrashIcon } from 'lucide-react'
import { useState } from 'react'

import { LocaleSwitcher } from '@/components/locale-switcher'
import { ThemeToggle } from '@/components/theme-toggle'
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldTitle } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { Spinner } from '@/components/ui/spinner'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { toast } from '@/components/ui/toast'
import { ChannelFormDialog } from '@/features/settings/channel-form-dialog'
import {
  deleteChannelFn,
  getSettingsDataFn,
  runSchedulerNowFn,
  testChannelFn,
  updateChannelFn,
  updateSettingsFn,
} from '@/features/settings/functions'
import { CHANNEL_TYPE_LABELS, COMMON_CURRENCIES, COMMON_TIMEZONES, formatDateTimeInTz } from '@/lib/items'
import { m } from '@/paraglide/messages'
import { getLocale } from '@/paraglide/runtime'

export const Route = createFileRoute('/_main/settings')({
  loader: async () => getSettingsDataFn(),
  component: RouteComponent,
})

function RouteComponent() {
  const { settings, channels, logs } = Route.useLoaderData()
  const router = useRouter()
  const locale = getLocale()

  const [timezone, setTimezone] = useState(settings.timezone)
  const [defaultRemindTime, setDefaultRemindTime] = useState(settings.defaultRemindTime)
  const [defaultCurrency, setDefaultCurrency] = useState(settings.defaultCurrency)
  const [settingsError, setSettingsError] = useState<string | null>(null)
  const [savingSettings, setSavingSettings] = useState(false)

  const [channelDialogOpen, setChannelDialogOpen] = useState(false)
  const [editingChannel, setEditingChannel] = useState<NotificationChannel | null>(null)
  const [deletingChannel, setDeletingChannel] = useState<NotificationChannel | null>(null)
  const [busyChannelId, setBusyChannelId] = useState<number | null>(null)
  const [runningScheduler, setRunningScheduler] = useState(false)

  async function handleSaveSettings(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setSettingsError(null)
    setSavingSettings(true)
    try {
      await updateSettingsFn({
        data: {
          timezone: timezone.trim(),
          defaultRemindTime: defaultRemindTime.trim(),
          defaultCurrency: defaultCurrency.trim().toUpperCase(),
        },
      })
      toast.add({ title: m.settings_save_toast(), type: 'success' })
      await router.invalidate()
    } catch (error) {
      setSettingsError(error instanceof Error ? error.message : m.settings_save_failed())
    } finally {
      setSavingSettings(false)
    }
  }

  async function handleToggleChannel(channel: NotificationChannel, checked: boolean) {
    setBusyChannelId(channel.id)
    try {
      const parsed = JSON.parse(channel.configJson) as Record<string, string>
      const payload =
        channel.type === 'discord'
          ? {
              id: channel.id,
              name: channel.name,
              type: 'discord' as const,
              enabled: checked,
              config: { webhookUrl: parsed.webhookUrl ?? '' },
            }
          : {
              id: channel.id,
              name: channel.name,
              type: 'telegram' as const,
              enabled: checked,
              config: { botToken: parsed.botToken ?? '', chatId: parsed.chatId ?? '' },
            }

      await updateChannelFn({ data: payload })
      toast.add({
        title: checked
          ? m.settings_channel_toast_enabled({ name: channel.name })
          : m.settings_channel_toast_disabled({ name: channel.name }),
        type: 'success',
      })
      await router.invalidate()
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : m.settings_channel_update_failed(),
        type: 'error',
      })
    } finally {
      setBusyChannelId(null)
    }
  }

  async function handleTestChannel(channel: NotificationChannel) {
    setBusyChannelId(channel.id)
    try {
      const result = await testChannelFn({ data: { id: channel.id } })
      if (result.ok) {
        toast.add({ title: m.settings_channel_toast_tested({ name: channel.name }), type: 'success' })
      } else {
        toast.add({ title: result.error ?? m.settings_channel_test_failed(), type: 'error' })
      }
      await router.invalidate()
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : m.settings_channel_test_failed(),
        type: 'error',
      })
    } finally {
      setBusyChannelId(null)
    }
  }

  async function handleConfirmDeleteChannel() {
    if (!deletingChannel) {
      return
    }
    const target = deletingChannel
    setBusyChannelId(target.id)
    try {
      await deleteChannelFn({ data: { id: target.id } })
      setDeletingChannel(null)
      toast.add({ title: m.settings_channel_toast_deleted({ name: target.name }), type: 'success' })
      await router.invalidate()
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : m.settings_channel_delete_failed(),
        type: 'error',
      })
    } finally {
      setBusyChannelId(null)
    }
  }

  async function handleRunSchedulerNow() {
    setRunningScheduler(true)
    try {
      const summary = await runSchedulerNowFn()
      if (summary.skippedNoChannels) {
        if (summary.advanced > 0) {
          toast.add({
            title: m.settings_scheduler_advanced_no_channels({ advanced: summary.advanced }),
            type: 'success',
          })
        } else {
          toast.add({ title: m.settings_scheduler_no_channels(), type: 'warning' })
        }
      } else {
        toast.add({
          title: m.settings_scheduler_summary({
            processed: summary.processed,
            sent: summary.sent,
            failed: summary.failed,
            advanced: summary.advanced,
          }),
          type: summary.failed > 0 ? 'warning' : 'success',
        })
      }
      await router.invalidate()
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : m.settings_scheduler_failed(),
        type: 'error',
      })
    } finally {
      setRunningScheduler(false)
    }
  }

  return (
    <div className='flex flex-col gap-6'>
      <div className='flex flex-col gap-1'>
        <h1 className='text-2xl font-semibold tracking-tight'>{m.settings_title()}</h1>
        <p className='text-sm text-muted-foreground'>{m.settings_description()}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{m.settings_general_title()}</CardTitle>
          <CardDescription>{m.settings_general_description()}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveSettings} className='flex flex-col gap-5'>
            <FieldGroup className='grid grid-cols-1 gap-4 sm:grid-cols-3'>
              <Field>
                <FieldLabel htmlFor='settings-timezone'>{m.settings_timezone()}</FieldLabel>
                <Input
                  id='settings-timezone'
                  list='nudge-timezones'
                  value={timezone}
                  onChange={(event) => {
                    setTimezone(event.target.value)
                  }}
                  placeholder={m.settings_timezone_placeholder()}
                  required
                />
                <datalist id='nudge-timezones'>
                  {COMMON_TIMEZONES.map((tz) => (
                    <option key={tz} value={tz} />
                  ))}
                </datalist>
                <FieldDescription>{m.settings_timezone_description()}</FieldDescription>
              </Field>

              <Field>
                <FieldLabel htmlFor='settings-remind-time'>{m.settings_remind_time()}</FieldLabel>
                <Input
                  id='settings-remind-time'
                  type='time'
                  value={defaultRemindTime}
                  onChange={(event) => {
                    setDefaultRemindTime(event.target.value)
                  }}
                  required
                />
                <FieldDescription>{m.settings_remind_time_description()}</FieldDescription>
              </Field>

              <Field>
                <FieldLabel htmlFor='settings-currency'>{m.settings_currency()}</FieldLabel>
                <Input
                  id='settings-currency'
                  list='nudge-default-currencies'
                  maxLength={3}
                  value={defaultCurrency}
                  onChange={(event) => {
                    setDefaultCurrency(event.target.value.toUpperCase())
                  }}
                  placeholder={m.settings_currency_placeholder()}
                  required
                />
                <datalist id='nudge-default-currencies'>
                  {COMMON_CURRENCIES.map((code) => (
                    <option key={code} value={code} />
                  ))}
                </datalist>
                <FieldDescription>{m.settings_currency_description()}</FieldDescription>
              </Field>
            </FieldGroup>

            {settingsError && <FieldError>{settingsError}</FieldError>}

            <div className='flex justify-end'>
              <Button type='submit' disabled={savingSettings}>
                {savingSettings && <Spinner data-icon='inline-start' />}
                {m.settings_save_preferences()}
              </Button>
            </div>
          </form>

          <Separator className='my-5' />

          <div className='flex flex-col gap-4'>
            <Field orientation='horizontal' className='justify-between'>
              <div className='flex flex-col gap-1'>
                <FieldTitle id='appearance-theme-label'>{m.settings_appearance_title()}</FieldTitle>
                <FieldDescription>{m.settings_appearance_description()}</FieldDescription>
              </div>
              <ThemeToggle aria-labelledby='appearance-theme-label' />
            </Field>

            <Field orientation='horizontal' className='justify-between'>
              <div className='flex flex-col gap-1'>
                <FieldTitle id='appearance-language-label'>{m.settings_language_title()}</FieldTitle>
                <FieldDescription>{m.settings_language_description()}</FieldDescription>
              </div>
              <LocaleSwitcher aria-labelledby='appearance-language-label' size='default' />
            </Field>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className='flex flex-row flex-wrap items-center justify-between gap-4'>
          <div className='flex flex-col gap-1'>
            <CardTitle>{m.settings_channels_title()}</CardTitle>
            <CardDescription>{m.settings_channels_description()}</CardDescription>
          </div>
          <Button
            onClick={() => {
              setEditingChannel(null)
              setChannelDialogOpen(true)
            }}
          >
            <PlusIcon data-icon='inline-start' />
            {m.settings_add_channel()}
          </Button>
        </CardHeader>
        <CardContent>
          {channels.length === 0 ? (
            <Empty className='border py-8'>
              <EmptyHeader>
                <EmptyMedia variant='icon'>
                  <BellRingIcon />
                </EmptyMedia>
                <EmptyTitle>{m.settings_channels_empty_title()}</EmptyTitle>
                <EmptyDescription>{m.settings_channels_empty_description()}</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button
                  onClick={() => {
                    setEditingChannel(null)
                    setChannelDialogOpen(true)
                  }}
                >
                  <PlusIcon data-icon='inline-start' />
                  {m.settings_add_channel()}
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <div className='flex flex-col gap-3'>
              {channels.map((channel) => {
                const isBusy = busyChannelId === channel.id
                return (
                  <div
                    key={channel.id}
                    className='flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3'
                  >
                    <div className='flex items-center gap-3'>
                      <Switch
                        checked={channel.enabled}
                        disabled={isBusy}
                        aria-label={m.settings_channel_enable_aria({ name: channel.name })}
                        onCheckedChange={(checked) => {
                          void handleToggleChannel(channel, checked)
                        }}
                      />
                      <div className='flex flex-col gap-0.5'>
                        <div className='flex items-center gap-2'>
                          <span className='font-medium'>{channel.name}</span>
                          <Badge variant='outline'>{CHANNEL_TYPE_LABELS[channel.type]}</Badge>
                        </div>
                        <span className='text-xs text-muted-foreground'>
                          {channel.enabled ? m.settings_channel_active() : m.settings_channel_paused()}
                        </span>
                      </div>
                    </div>

                    <div className='flex items-center gap-1'>
                      <Button
                        variant='outline'
                        size='sm'
                        disabled={isBusy}
                        onClick={() => {
                          void handleTestChannel(channel)
                        }}
                      >
                        {isBusy ? <Spinner data-icon='inline-start' /> : <SendIcon data-icon='inline-start' />}
                        {m.settings_send_test()}
                      </Button>

                      <Button
                        variant='ghost'
                        size='icon-sm'
                        disabled={isBusy}
                        aria-label={m.settings_channel_edit_aria({ name: channel.name })}
                        onClick={() => {
                          setEditingChannel(channel)
                          setChannelDialogOpen(true)
                        }}
                      >
                        <PencilIcon />
                      </Button>

                      <Button
                        variant='ghost'
                        size='icon-sm'
                        disabled={isBusy}
                        aria-label={m.settings_channel_delete_aria({ name: channel.name })}
                        onClick={() => {
                          setDeletingChannel(channel)
                        }}
                      >
                        <TrashIcon />
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className='flex flex-row flex-wrap items-center justify-between gap-4'>
          <div className='flex flex-col gap-1'>
            <CardTitle>{m.settings_logs_title()}</CardTitle>
            <CardDescription>{m.settings_logs_description()}</CardDescription>
          </div>
          <Button
            variant='outline'
            disabled={runningScheduler}
            onClick={() => {
              void handleRunSchedulerNow()
            }}
          >
            {runningScheduler ? <Spinner data-icon='inline-start' /> : <PlayIcon data-icon='inline-start' />}
            {m.settings_run_scheduler()}
          </Button>
        </CardHeader>
        <CardContent>
          {logs.length === 0 ? (
            <Empty className='border py-8'>
              <EmptyHeader>
                <EmptyTitle>{m.settings_logs_empty_title()}</EmptyTitle>
                <EmptyDescription>{m.settings_logs_empty_description()}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className='rounded-lg border'>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{m.settings_logs_col_status()}</TableHead>
                    <TableHead>{m.settings_logs_col_item()}</TableHead>
                    <TableHead>{m.settings_logs_col_channel()}</TableHead>
                    <TableHead>{m.settings_logs_col_attempts()}</TableHead>
                    <TableHead>{m.settings_logs_col_sent_at()}</TableHead>
                    <TableHead>{m.settings_logs_col_error()}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell>
                        <Badge variant={log.status === 'sent' ? 'secondary' : 'destructive'}>{log.status}</Badge>
                      </TableCell>
                      <TableCell className='font-medium'>{log.itemTitle}</TableCell>
                      <TableCell>{log.channelName}</TableCell>
                      <TableCell className='tabular-nums'>{log.attempts}</TableCell>
                      <TableCell className='whitespace-nowrap text-muted-foreground'>
                        {formatDateTimeInTz(log.sentAt, settings.timezone, locale)}
                      </TableCell>
                      <TableCell className='max-w-xs truncate text-xs text-muted-foreground'>
                        {log.error ?? '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <ChannelFormDialog
        open={channelDialogOpen}
        onOpenChange={(nextOpen) => {
          setChannelDialogOpen(nextOpen)
          if (!nextOpen) {
            setEditingChannel(null)
          }
        }}
        channel={editingChannel}
      />

      <AlertDialog
        open={Boolean(deletingChannel)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) {
            setDeletingChannel(null)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{m.settings_channel_delete_title()}</AlertDialogTitle>
            <AlertDialogDescription>
              {m.settings_channel_delete_description({ name: deletingChannel?.name ?? '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{m.common_cancel()}</AlertDialogCancel>
            <AlertDialogAction
              variant='destructive'
              onClick={() => {
                void handleConfirmDeleteChannel()
              }}
            >
              {m.common_delete()}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
