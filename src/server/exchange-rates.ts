import type { ExchangeRatesData } from '@/lib/items'

import { eq } from 'drizzle-orm'
import * as z from 'zod'

import { getDb } from '@/server/db'
import { exchangeRates } from '@/server/db/schema'

const EXCHANGE_RATE_CACHE_TTL_MS = 12 * 60 * 60 * 1000
const FRANKFURTER_BASE_URL = 'https://api.frankfurter.dev/v2/rates'

const frankfurterRatesSchema = z.array(
  z.object({
    date: z.string(),
    base: z.string(),
    quote: z.string(),
    rate: z.number().positive(),
  }),
)

function parseCachedRates(
  baseCurrency: string,
  ratesJson: string,
  rateDate: string,
  fetchedAt: string,
  stale: boolean,
): ExchangeRatesData | null {
  try {
    const parsed = JSON.parse(ratesJson) as Record<string, unknown>
    const rates: Record<string, number> = { [baseCurrency]: 1 }
    for (const [quote, rate] of Object.entries(parsed)) {
      if (typeof rate === 'number' && Number.isFinite(rate) && rate > 0) {
        rates[quote.toUpperCase()] = rate
      }
    }
    return {
      baseCurrency,
      rates,
      rateDate,
      fetchedAt,
      stale,
    }
  } catch {
    return null
  }
}

/**
 * Returns exchange rates relative to `baseCurrency` using the Frankfurter v2 API,
 * cached in SQLite for 12 hours with graceful stale-cache fallback on network failure.
 */
export async function getExchangeRates(
  baseCurrency: string,
  now: Date = new Date(),
): Promise<ExchangeRatesData | null> {
  const base = baseCurrency.trim().toUpperCase()
  const db = getDb()
  const cachedRow = db.select().from(exchangeRates).where(eq(exchangeRates.baseCurrency, base)).get()

  if (cachedRow) {
    const fetchedAtMs = Date.parse(cachedRow.fetchedAt)
    const isFresh = !Number.isNaN(fetchedAtMs) && now.getTime() - fetchedAtMs < EXCHANGE_RATE_CACHE_TTL_MS
    if (isFresh) {
      const fresh = parseCachedRates(base, cachedRow.ratesJson, cachedRow.rateDate, cachedRow.fetchedAt, false)
      if (fresh) {
        return fresh
      }
    }
  }

  try {
    const url = `${FRANKFURTER_BASE_URL}?base=${encodeURIComponent(base)}`
    const response = await fetch(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    })

    if (!response.ok) {
      throw new Error(`Frankfurter HTTP ${response.status}`)
    }

    const rawJson: unknown = await response.json()
    const quotes = frankfurterRatesSchema.parse(rawJson)

    const rates: Record<string, number> = { [base]: 1 }
    let latestDate = ''
    for (const entry of quotes) {
      rates[entry.quote.toUpperCase()] = entry.rate
      if (entry.date > latestDate) {
        latestDate = entry.date
      }
    }

    const rateDate = latestDate || now.toISOString().slice(0, 10)
    const fetchedAt = now.toISOString()

    db.insert(exchangeRates)
      .values({
        baseCurrency: base,
        ratesJson: JSON.stringify(rates),
        rateDate,
        fetchedAt,
      })
      .onConflictDoUpdate({
        target: exchangeRates.baseCurrency,
        set: {
          ratesJson: JSON.stringify(rates),
          rateDate,
          fetchedAt,
        },
      })
      .run()

    return {
      baseCurrency: base,
      rates,
      rateDate,
      fetchedAt,
      stale: false,
    }
  } catch (error) {
    console.warn(`[nudge-fx] Failed to fetch rates for ${base}:`, error)
    if (cachedRow) {
      return parseCachedRates(base, cachedRow.ratesJson, cachedRow.rateDate, cachedRow.fetchedAt, true)
    }
    return null
  }
}
