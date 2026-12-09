import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  applyTheme,
  getServerThemeSnapshot,
  getThemeSnapshot,
  isTheme,
  resolveIsDark,
  setTheme,
  THEME_INIT_SCRIPT,
  THEME_STORAGE_KEY,
} from '@/lib/theme'

describe('theme utilities', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('validates supported theme values', () => {
    expect(isTheme('light')).toBe(true)
    expect(isTheme('dark')).toBe(true)
    expect(isTheme('system')).toBe(true)
    expect(isTheme('midnight')).toBe(false)
    expect(isTheme(null)).toBe(false)
  })

  it('resolves dark mode state for light, dark, and system', () => {
    expect(resolveIsDark('dark')).toBe(true)
    expect(resolveIsDark('light')).toBe(false)
    expect(getServerThemeSnapshot()).toBe('system')

    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: true })),
    )
    expect(resolveIsDark('system')).toBe(true)
  })

  it('includes storage key and dark class toggle in init script', () => {
    expect(THEME_INIT_SCRIPT).toContain(THEME_STORAGE_KEY)
    expect(THEME_INIT_SCRIPT).toContain("classList.toggle('dark'")
  })

  it('persists theme selection and updates document root', () => {
    const storage = new Map<string, string>()
    const toggle = vi.fn()
    const style = { colorScheme: '' }

    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value)
      },
    })
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: false })),
    )
    vi.stubGlobal('document', {
      documentElement: {
        classList: { toggle },
        style,
      },
    })

    setTheme('dark')
    expect(storage.get(THEME_STORAGE_KEY)).toBe('dark')
    expect(getThemeSnapshot()).toBe('dark')
    expect(toggle).toHaveBeenCalledWith('dark', true)
    expect(style.colorScheme).toBe('dark')

    applyTheme('light')
    expect(toggle).toHaveBeenCalledWith('dark', false)
    expect(style.colorScheme).toBe('light')
  })
})
