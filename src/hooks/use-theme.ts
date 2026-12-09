import { useSyncExternalStore } from 'react'

import { getServerThemeSnapshot, getThemeSnapshot, setTheme, subscribeTheme } from '@/lib/theme'

export function useTheme() {
  const theme = useSyncExternalStore(subscribeTheme, getThemeSnapshot, getServerThemeSnapshot)

  return {
    theme,
    setTheme,
  }
}
