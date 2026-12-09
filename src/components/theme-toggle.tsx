import type { Theme } from '@/lib/theme'

import { MonitorIcon, MoonIcon, SunIcon } from 'lucide-react'

import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTheme } from '@/hooks/use-theme'
import { isTheme } from '@/lib/theme'
import { m } from '@/paraglide/messages'

type ThemeToggleProps = {
  'aria-labelledby'?: string
  size?: 'sm' | 'default'
}

export function ThemeToggle(props: ThemeToggleProps) {
  const { 'aria-labelledby': ariaLabelledBy, size = 'sm' } = props
  const { theme, setTheme } = useTheme()

  const themeOptions: Array<{ value: Theme; label: string; icon: typeof SunIcon }> = [
    { value: 'light', label: m.theme_light(), icon: SunIcon },
    { value: 'dark', label: m.theme_dark(), icon: MoonIcon },
    { value: 'system', label: m.theme_system(), icon: MonitorIcon },
  ]

  return (
    <ToggleGroup
      variant='outline'
      size={size}
      spacing={0}
      aria-label={ariaLabelledBy ? undefined : m.theme_aria_label()}
      aria-labelledby={ariaLabelledBy}
      value={[theme]}
      onValueChange={(nextValues) => {
        const nextTheme = nextValues.find((value) => isTheme(value))
        if (nextTheme) {
          setTheme(nextTheme)
        }
      }}
    >
      {themeOptions.map((option) => {
        const Icon = option.icon
        return (
          <ToggleGroupItem key={option.value} value={option.value} aria-label={option.label} title={option.label}>
            <Icon />
          </ToggleGroupItem>
        )
      })}
    </ToggleGroup>
  )
}
