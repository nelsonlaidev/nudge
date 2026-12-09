import { definePlugin } from 'nitro'

import { getDb } from '@/server/db'
import { ensureSchedulerStarted } from '@/server/scheduler'

export default definePlugin(() => {
  // Run migrations synchronously on startup so invalid DB paths or failed migrations fail fast.
  getDb()
  ensureSchedulerStarted()
})
