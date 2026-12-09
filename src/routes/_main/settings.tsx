import type { NotificationChannel } from '@/server/db/schema'

import { createFileRoute, useRouter } from '@tanstack/react-router'
import { BellRingIcon, PencilIcon, PlayIcon, PlusIcon, SendIcon, TrashIcon } from 'lucide-react'
import { useState } from 'react'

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

export const Route = createFileRoute('/_main/settings')({
  loader: async () => getSettingsDataFn(),
  component: RouteComponent,
})

function RouteComponent() {
  const { settings, channels, logs } = Route.useLoaderData()
  const router = useRouter()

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
      toast.add({ title: 'Preferences saved.', type: 'success' })
      await router.invalidate()
    } catch (error) {
      setSettingsError(error instanceof Error ? error.message : 'Failed to save preferences.')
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
        title: checked ? `Enabled "${channel.name}".` : `Disabled "${channel.name}".`,
        type: 'success',
      })
      await router.invalidate()
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : 'Failed to update channel.',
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
        toast.add({ title: `Test sent to "${channel.name}".`, type: 'success' })
      } else {
        toast.add({ title: result.error ?? 'Failed to send test.', type: 'error' })
      }
      await router.invalidate()
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : 'Failed to send test.',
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
      toast.add({ title: `Deleted "${target.name}".`, type: 'success' })
      await router.invalidate()
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : 'Failed to delete channel.',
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
        toast.add({ title: 'No enabled notification channels.', type: 'warning' })
      } else {
        toast.add({
          title: `Processed ${summary.processed} item(s): ${summary.sent} sent, ${summary.failed} failed.`,
          type: summary.failed > 0 ? 'warning' : 'success',
        })
      }
      await router.invalidate()
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : 'Scheduler run failed.',
        type: 'error',
      })
    } finally {
      setRunningScheduler(false)
    }
  }

  return (
    <div className='flex flex-col gap-6'>
      <div className='flex flex-col gap-1'>
        <h1 className='text-2xl font-semibold tracking-tight'>Settings</h1>
        <p className='text-sm text-muted-foreground'>
          Configure timezone, defaults, Discord/Telegram channels, and inspect delivery logs.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>General Preferences</CardTitle>
          <CardDescription>Used for display formatting and default values when creating items.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveSettings} className='flex flex-col gap-5'>
            <FieldGroup className='grid grid-cols-1 gap-4 sm:grid-cols-3'>
              <Field>
                <FieldLabel htmlFor='settings-timezone'>Timezone</FieldLabel>
                <Input
                  id='settings-timezone'
                  list='nudge-timezones'
                  value={timezone}
                  onChange={(event) => {
                    setTimezone(event.target.value)
                  }}
                  placeholder='Asia/Hong_Kong'
                  required
                />
                <datalist id='nudge-timezones'>
                  {COMMON_TIMEZONES.map((tz) => (
                    <option key={tz} value={tz} />
                  ))}
                </datalist>
                <FieldDescription>IANA timezone (e.g. Asia/Hong_Kong).</FieldDescription>
              </Field>

              <Field>
                <FieldLabel htmlFor='settings-remind-time'>Default Reminder Time</FieldLabel>
                <Input
                  id='settings-remind-time'
                  type='time'
                  value={defaultRemindTime}
                  onChange={(event) => {
                    setDefaultRemindTime(event.target.value)
                  }}
                  required
                />
                <FieldDescription>Pre-filled time for new items.</FieldDescription>
              </Field>

              <Field>
                <FieldLabel htmlFor='settings-currency'>Default Currency</FieldLabel>
                <Input
                  id='settings-currency'
                  list='nudge-default-currencies'
                  maxLength={3}
                  value={defaultCurrency}
                  onChange={(event) => {
                    setDefaultCurrency(event.target.value.toUpperCase())
                  }}
                  placeholder='HKD'
                  required
                />
                <datalist id='nudge-default-currencies'>
                  {COMMON_CURRENCIES.map((code) => (
                    <option key={code} value={code} />
                  ))}
                </datalist>
                <FieldDescription>3-letter ISO currency code.</FieldDescription>
              </Field>
            </FieldGroup>

            {settingsError && <FieldError>{settingsError}</FieldError>}

            <div className='flex justify-end'>
              <Button type='submit' disabled={savingSettings}>
                {savingSettings && <Spinner data-icon='inline-start' />}
                Save Preferences
              </Button>
            </div>
          </form>

          <Separator className='my-5' />

          <Field orientation='horizontal' className='justify-between'>
            <div className='flex flex-col gap-1'>
              <FieldTitle id='appearance-theme-label'>Appearance</FieldTitle>
              <FieldDescription>Choose light, dark, or match your system preference.</FieldDescription>
            </div>
            <ThemeToggle aria-labelledby='appearance-theme-label' />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className='flex flex-row flex-wrap items-center justify-between gap-4'>
          <div className='flex flex-col gap-1'>
            <CardTitle>Notification Channels</CardTitle>
            <CardDescription>All enabled channels receive due reminders every minute.</CardDescription>
          </div>
          <Button
            onClick={() => {
              setEditingChannel(null)
              setChannelDialogOpen(true)
            }}
          >
            <PlusIcon data-icon='inline-start' />
            Add Channel
          </Button>
        </CardHeader>
        <CardContent>
          {channels.length === 0 ? (
            <Empty className='border py-8'>
              <EmptyHeader>
                <EmptyMedia variant='icon'>
                  <BellRingIcon />
                </EmptyMedia>
                <EmptyTitle>No channels configured</EmptyTitle>
                <EmptyDescription>Add a Discord webhook or Telegram bot to receive nudges.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button
                  onClick={() => {
                    setEditingChannel(null)
                    setChannelDialogOpen(true)
                  }}
                >
                  <PlusIcon data-icon='inline-start' />
                  Add Channel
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
                        aria-label={`Enable ${channel.name}`}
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
                          {channel.enabled ? 'Active for scheduled notifications' : 'Paused'}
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
                        Send Test
                      </Button>

                      <Button
                        variant='ghost'
                        size='icon-sm'
                        disabled={isBusy}
                        aria-label={`Edit ${channel.name}`}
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
                        aria-label={`Delete ${channel.name}`}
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
            <CardTitle>Notification Logs</CardTitle>
            <CardDescription>Recent 50 delivery attempts with status, retry count, and errors.</CardDescription>
          </div>
          <Button
            variant='outline'
            disabled={runningScheduler}
            onClick={() => {
              void handleRunSchedulerNow()
            }}
          >
            {runningScheduler ? <Spinner data-icon='inline-start' /> : <PlayIcon data-icon='inline-start' />}
            Run Scheduler Now
          </Button>
        </CardHeader>
        <CardContent>
          {logs.length === 0 ? (
            <Empty className='border py-8'>
              <EmptyHeader>
                <EmptyTitle>No logs recorded</EmptyTitle>
                <EmptyDescription>Test a channel or wait for a due item to see delivery history.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className='rounded-lg border'>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Status</TableHead>
                    <TableHead>Item</TableHead>
                    <TableHead>Channel</TableHead>
                    <TableHead>Attempts</TableHead>
                    <TableHead>Sent At</TableHead>
                    <TableHead>Error</TableHead>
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
                        {formatDateTimeInTz(log.sentAt, settings.timezone)}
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
            <AlertDialogTitle>Delete channel?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes "{deletingChannel?.name}". Existing delivery logs will remain intact.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant='destructive'
              onClick={() => {
                void handleConfirmDeleteChannel()
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
