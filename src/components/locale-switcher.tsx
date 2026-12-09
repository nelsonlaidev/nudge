import type { Locale } from '@/paraglide/runtime'

import { LanguagesIcon } from 'lucide-react'

import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { m } from '@/paraglide/messages'
import { getLocale, isLocale, locales, setLocale } from '@/paraglide/runtime'

const LOCALE_LABELS: Record<Locale, string> = {
  en: 'English',
  'zh-TW': '繁體中文',
}

const LOCALE_ITEMS = locales.map((value) => ({
  value,
  label: LOCALE_LABELS[value],
}))

type LocaleSwitcherProps = {
  'aria-labelledby'?: string
  size?: 'sm' | 'default'
}

export function LocaleSwitcher(props: LocaleSwitcherProps) {
  const { 'aria-labelledby': ariaLabelledBy, size = 'sm' } = props
  const locale = getLocale()

  return (
    <Select
      items={LOCALE_ITEMS}
      value={locale}
      onValueChange={(value) => {
        if (isLocale(value) && value !== locale) {
          void setLocale(value)
        }
      }}
    >
      <SelectTrigger
        size={size}
        aria-label={ariaLabelledBy ? undefined : `${m.nav_change_language()}: ${LOCALE_LABELS[locale]}`}
        aria-labelledby={ariaLabelledBy}
      >
        <LanguagesIcon className='size-3.5 text-muted-foreground' />
        <SelectValue />
      </SelectTrigger>
      <SelectContent align='start'>
        <SelectGroup>
          {LOCALE_ITEMS.map((option) => (
            <SelectItem key={option.value} value={option.value} lang={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}
