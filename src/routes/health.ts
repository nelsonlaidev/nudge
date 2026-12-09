import { createFileRoute } from '@tanstack/react-router'
import { sql } from 'drizzle-orm'

import { getDb } from '@/server/db'

export const Route = createFileRoute('/health')({
  server: {
    handlers: {
      GET: () => {
        try {
          getDb().get(sql`SELECT 1`)
          return Response.json({ ok: true })
        } catch (error) {
          console.error('[nudge-health] Database check failed:', error)
          return Response.json({ ok: false }, { status: 503 })
        }
      },
    },
  },
})
