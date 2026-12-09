import { mkdirSync } from 'node:fs'
import path from 'node:path'

import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'

import { ENV } from '@/env'
import { DEFAULT_CURRENCY } from '@/lib/items'

import * as schema from './schema'

type DatabaseInstance = ReturnType<typeof drizzle<typeof schema>>

type GlobalDbState = {
  db?: DatabaseInstance
  dbPath?: string
  sqlite?: Database.Database
}

const globalForDb = globalThis as typeof globalThis & {
  __nudgeDbState?: GlobalDbState
}

function resolveDatabasePath(): string {
  return ENV.DATABASE_PATH
}

/**
 * Returns the singleton Drizzle database instance, applying migrations and
 * seeding the default settings row on first initialization.
 */
export function getDb(): DatabaseInstance {
  const dbPath = resolveDatabasePath()
  const existing = globalForDb.__nudgeDbState

  if (existing?.db && existing.dbPath === dbPath) {
    return existing.db
  }

  if (existing?.sqlite) {
    existing.sqlite.close()
  }

  if (dbPath !== ':memory:') {
    mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true })
  }

  const sqlite = new Database(dbPath)
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('foreign_keys = ON')

  const db = drizzle(sqlite, { schema })
  migrate(db, { migrationsFolder: path.resolve(process.cwd(), 'drizzle') })

  const now = new Date().toISOString()
  db.insert(schema.appSettings)
    .values({
      id: 1,
      timezone: ENV.TZ,
      defaultRemindTime: '09:00',
      defaultCurrency: DEFAULT_CURRENCY,
      updatedAt: now,
    })
    .onConflictDoNothing()
    .run()

  globalForDb.__nudgeDbState = { db, dbPath, sqlite }
  return db
}

/**
 * Closes the active SQLite connection (primarily for test isolation).
 */
export function closeDb(): void {
  const existing = globalForDb.__nudgeDbState
  if (existing?.sqlite) {
    existing.sqlite.close()
  }
  globalForDb.__nudgeDbState = undefined
}
