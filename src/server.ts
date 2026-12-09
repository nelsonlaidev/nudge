import handler, { createServerEntry } from '@tanstack/react-start/server-entry'

import { getDb } from '@/server/db'
import { ensureSchedulerStarted } from '@/server/scheduler'

getDb()
ensureSchedulerStarted()

export default createServerEntry({
  async fetch(request, opts) {
    getDb()
    ensureSchedulerStarted()
    return handler.fetch(request, opts)
  },
})
