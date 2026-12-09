import type { ChannelType, NotificationChannel } from '@/server/db/schema'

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
import { Switch } from '@/components/ui/switch'
import { toast } from '@/components/ui/toast'
import { createChannelFn, updateChannelFn } from '@/features/settings/functions'
import { CHANNEL_TYPE_LABELS, CHANNEL_TYPES } from '@/lib/items'
import { m } from '@/paraglide/messages'

const CHANNEL_TYPE_OPTIONS = CHANNEL_TYPES.map((value) => ({
  value,
  label: CHANNEL_TYPE_LABELS[value],
}))

type ChannelFormDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  channel?: NotificationChannel | null
}

type ChannelFormContentProps = {
  onClose: () => void
  channel?: NotificationChannel | null
}

function parseExistingConfig(channel: NotificationChannel | null | undefined) {
  if (!channel) {
    return { webhookUrl: '', botToken: '', chatId: '' }
  }
  try {
    const raw = JSON.parse(channel.configJson) as Record<string, unknown>
    return {
      webhookUrl: typeof raw.webhookUrl === 'string' ? raw.webhookUrl : '',
      botToken: typeof raw.botToken === 'string' ? raw.botToken : '',
      chatId: typeof raw.chatId === 'string' ? raw.chatId : '',
    }
  } catch {
    return { webhookUrl: '', botToken: '', chatId: '' }
  }
}

function ChannelFormContent(props: ChannelFormContentProps) {
  const { onClose, channel } = props
  const router = useRouter()
  const isEditing = Boolean(channel)
  const [initialConfig] = useState(() => parseExistingConfig(channel))

  const [name, setName] = useState(channel?.name ?? '')
  const [type, setType] = useState<ChannelType>(channel?.type ?? 'discord')
  const [enabled, setEnabled] = useState(channel?.enabled ?? true)
  const [webhookUrl, setWebhookUrl] = useState(initialConfig.webhookUrl)
  const [botToken, setBotToken] = useState(initialConfig.botToken)
  const [chatId, setChatId] = useState(initialConfig.chatId)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  async function saveChannel(trimmedName: string) {
    if (type === 'discord') {
      const config = { webhookUrl: webhookUrl.trim() }
      return channel
        ? updateChannelFn({ data: { id: channel.id, name: trimmedName, type: 'discord', enabled, config } })
        : createChannelFn({ data: { name: trimmedName, type: 'discord', enabled, config } })
    }

    const config = { botToken: botToken.trim(), chatId: chatId.trim() }
    return channel
      ? updateChannelFn({ data: { id: channel.id, name: trimmedName, type: 'telegram', enabled, config } })
      : createChannelFn({ data: { name: trimmedName, type: 'telegram', enabled, config } })
  }

  async function handleSubmit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage(null)

    const trimmedName = name.trim()
    if (!trimmedName) {
      setErrorMessage(m.channel_name_required())
      return
    }

    setIsSubmitting(true)
    try {
      await saveChannel(trimmedName)
      toast.add({
        title: isEditing ? m.channel_toast_updated() : m.channel_toast_added(),
        type: 'success',
      })
      onClose()
      await router.invalidate()
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : m.channel_save_failed())
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <DialogContent className='sm:max-w-md'>
      <DialogHeader>
        <DialogTitle>{isEditing ? m.channel_edit_title() : m.channel_add_title()}</DialogTitle>
        <DialogDescription>{m.channel_description()}</DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSubmit} className='flex flex-col gap-5'>
        <FieldGroup className='gap-4'>
          <Field>
            <FieldLabel htmlFor='channel-name'>{m.channel_name()}</FieldLabel>
            <Input
              id='channel-name'
              value={name}
              onChange={(event) => {
                setName(event.target.value)
              }}
              placeholder={m.channel_name_placeholder()}
              required
            />
          </Field>

          <Field>
            <FieldLabel htmlFor='channel-type'>{m.channel_provider()}</FieldLabel>
            <Select
              items={CHANNEL_TYPE_OPTIONS}
              value={type}
              onValueChange={(value) => {
                if (value) {
                  setType(value)
                }
              }}
            >
              <SelectTrigger id='channel-type' className='w-full'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {CHANNEL_TYPE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>

          {type === 'discord' ? (
            <Field>
              <FieldLabel htmlFor='channel-webhook-url'>{m.channel_webhook_url()}</FieldLabel>
              <Input
                id='channel-webhook-url'
                type='url'
                value={webhookUrl}
                onChange={(event) => {
                  setWebhookUrl(event.target.value)
                }}
                placeholder={m.channel_webhook_url_placeholder()}
                required
              />
              <FieldDescription>{m.channel_webhook_description()}</FieldDescription>
            </Field>
          ) : (
            <>
              <Field>
                <FieldLabel htmlFor='channel-bot-token'>{m.channel_bot_token()}</FieldLabel>
                <Input
                  id='channel-bot-token'
                  type='password'
                  value={botToken}
                  onChange={(event) => {
                    setBotToken(event.target.value)
                  }}
                  placeholder={m.channel_bot_token_placeholder()}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor='channel-chat-id'>{m.channel_chat_id()}</FieldLabel>
                <Input
                  id='channel-chat-id'
                  value={chatId}
                  onChange={(event) => {
                    setChatId(event.target.value)
                  }}
                  placeholder={m.channel_chat_id_placeholder()}
                  required
                />
              </Field>
            </>
          )}

          <Field orientation='horizontal'>
            <FieldLabel htmlFor='channel-enabled'>{m.channel_enabled()}</FieldLabel>
            <Switch id='channel-enabled' checked={enabled} onCheckedChange={setEnabled} />
          </Field>
        </FieldGroup>

        {errorMessage && <FieldError>{errorMessage}</FieldError>}

        <DialogFooter>
          <Button type='button' variant='outline' onClick={onClose} disabled={isSubmitting}>
            {m.common_cancel()}
          </Button>
          <Button type='submit' disabled={isSubmitting}>
            {isSubmitting && <Spinner data-icon='inline-start' />}
            {isEditing ? m.channel_save_edit() : m.channel_save_add()}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}

export function ChannelFormDialog(props: ChannelFormDialogProps) {
  const { open, onOpenChange, channel } = props

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <ChannelFormContent
          key={channel?.id ?? 'new'}
          onClose={() => {
            onOpenChange(false)
          }}
          channel={channel}
        />
      )}
    </Dialog>
  )
}
