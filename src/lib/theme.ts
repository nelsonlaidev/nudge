const THEMES = ['light', 'dark', 'system'] as const

export type Theme = (typeof THEMES)[number]

export const THEME_STORAGE_KEY = 'nudge-theme'

export const THEME_INIT_SCRIPT = `(function(){try{var k='${THEME_STORAGE_KEY}';var t=localStorage.getItem(k);var d=t==='dark'||(t!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);var r=document.documentElement;r.classList.toggle('dark',d);r.style.colorScheme=d?'dark':'light';}catch(e){}})()`

const listeners = new Set<() => void>()

export function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark' || value === 'system'
}

export function getThemeSnapshot(): Theme {
  if (typeof document === 'undefined') {
    return 'system'
  }
  try {
    const stored = globalThis.localStorage.getItem(THEME_STORAGE_KEY)
    return isTheme(stored) ? stored : 'system'
  } catch {
    return 'system'
  }
}

export function getServerThemeSnapshot(): Theme {
  return 'system'
}

export function resolveIsDark(theme: Theme): boolean {
  if (theme === 'dark') {
    return true
  }
  if (theme === 'light') {
    return false
  }
  if (typeof globalThis.matchMedia !== 'function') {
    return false
  }
  return globalThis.matchMedia('(prefers-color-scheme: dark)').matches
}

export function applyTheme(theme: Theme): void {
  if (typeof document === 'undefined') {
    return
  }
  const isDark = resolveIsDark(theme)
  const root = document.documentElement
  root.classList.toggle('dark', isDark)
  root.style.colorScheme = isDark ? 'dark' : 'light'
}

export function setTheme(theme: Theme): void {
  if (typeof document !== 'undefined') {
    try {
      globalThis.localStorage.setItem(THEME_STORAGE_KEY, theme)
    } catch {
      // Ignore storage write failures (e.g. private browsing restrictions).
    }
  }
  applyTheme(theme)
  for (const listener of listeners) {
    listener()
  }
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener)

  if (typeof globalThis.matchMedia !== 'function' || typeof globalThis.addEventListener !== 'function') {
    return () => {
      listeners.delete(listener)
    }
  }

  const mediaQuery = globalThis.matchMedia('(prefers-color-scheme: dark)')

  function handleMediaChange() {
    if (getThemeSnapshot() === 'system') {
      applyTheme('system')
    }
    listener()
  }

  function handleStorage(event: StorageEvent) {
    if (event.key === THEME_STORAGE_KEY || event.key === null) {
      applyTheme(getThemeSnapshot())
      listener()
    }
  }

  mediaQuery.addEventListener('change', handleMediaChange)
  globalThis.addEventListener('storage', handleStorage)

  return () => {
    listeners.delete(listener)
    mediaQuery.removeEventListener('change', handleMediaChange)
    globalThis.removeEventListener('storage', handleStorage)
  }
}
