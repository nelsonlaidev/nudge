import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { closeDb } from '@/server/db'
import { getExchangeRates } from '@/server/exchange-rates'

describe('getExchangeRates with SQLite cache', () => {
  beforeEach(() => {
    closeDb()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    closeDb()
  })

  it('fetches from Frankfurter v2 on cache miss and reuses cache within 12 hours', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json([
        { date: '2026-12-09', base: 'HKD', quote: 'USD', rate: 0.1276 },
        { date: '2026-12-09', base: 'HKD', quote: 'TWD', rate: 4.2082 },
      ]),
    )
    vi.stubGlobal('fetch', fetchMock)

    const t0 = new Date('2026-12-09T10:00:00.000Z')
    const first = await getExchangeRates('HKD', t0)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(first).toEqual({
      baseCurrency: 'HKD',
      rates: { HKD: 1, USD: 0.1276, TWD: 4.2082 },
      rateDate: '2026-12-09',
      fetchedAt: '2026-12-09T10:00:00.000Z',
      stale: false,
    })

    // 6 hours later: still inside 12-hour TTL -> no fetch call.
    const t6h = new Date('2026-12-09T16:00:00.000Z')
    const cached = await getExchangeRates('HKD', t6h)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(cached?.stale).toBe(false)
    expect(cached?.rates.USD).toBe(0.1276)
  })

  it('fetches again after 12 hours and falls back to stale cache if API fails', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json([{ date: '2026-12-09', base: 'HKD', quote: 'USD', rate: 0.1276 }]))
      .mockResolvedValueOnce(new Response('Upstream Error', { status: 503 }))
      .mockResolvedValueOnce(Response.json([{ date: '2026-12-10', base: 'HKD', quote: 'USD', rate: 0.1285 }]))
    vi.stubGlobal('fetch', fetchMock)

    const t0 = new Date('2026-12-09T10:00:00.000Z')
    await getExchangeRates('HKD', t0)

    // 13 hours later with API failure -> returns cached rate marked stale.
    const t13h = new Date('2026-12-09T23:00:00.000Z')
    const staleResult = await getExchangeRates('HKD', t13h)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(staleResult?.stale).toBe(true)
    expect(staleResult?.rates.USD).toBe(0.1276)

    // Next attempt succeeds -> updates cache and clears stale flag.
    const t14h = new Date('2026-12-10T00:00:00.000Z')
    const refreshed = await getExchangeRates('HKD', t14h)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(refreshed?.stale).toBe(false)
    expect(refreshed?.rateDate).toBe('2026-12-10')
    expect(refreshed?.rates.USD).toBe(0.1285)
  })
})
