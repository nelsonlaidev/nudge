import handler, { createServerEntry } from '@tanstack/react-start/server-entry'

import { getDb } from '@/server/db'
import { ensureSchedulerStarted } from '@/server/scheduler'

import { paraglideMiddleware } from './paraglide/server'

getDb()
ensureSchedulerStarted()

export default createServerEntry({
  async fetch(request, opts) {
    getDb()
    ensureSchedulerStarted()
    return paraglideMiddleware(request, async () => handler.fetch(request, opts))
  },
})
