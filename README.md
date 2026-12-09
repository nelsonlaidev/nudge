# nudge

A self-hosted personal tracker for reminders, expirations, and recurring subscriptions with Discord and Telegram notifications.

## Features

- **Reminders, Expirations & Subscriptions**: Track one-time or recurring items (`none`, `daily`, `weekly`, `monthly`, `yearly`) with configurable lead-time reminders.
- **Calendar & Cost Overview**: View upcoming due dates on a calendar and convert subscription costs across currencies using cached exchange rates.
- **Notifications**: Built-in background scheduler sends due alerts to configured Discord webhooks and Telegram bots with deduplication and retries.
- **SQLite Storage**: Single-file SQLite database with automatic Drizzle migrations on startup.

## Tech Stack

- **Framework**: TanStack Start, React 19, Nitro
- **UI**: Tailwind CSS, Base UI, shadcn/ui
- **Database**: SQLite (`better-sqlite3`) + Drizzle ORM
- **Config**: Varlock (`.env.schema`)

## Development

Prerequisites: Node.js `>=24.15.0` and `pnpm`.

```sh
pnpm install
pnpm env:generate
pnpm dev
```

Useful scripts:

```sh
pnpm test          # Run Vitest unit tests (in-memory SQLite)
pnpm typecheck     # Run TypeScript check
pnpm lint          # Run oxlint
pnpm format:check  # Check formatting with oxfmt
pnpm knip          # Find unused files, exports, and dependencies
pnpm build         # Build production bundle
```

## Environment Variables

Defaults are defined in `.env.schema` and loaded via Varlock:

| Variable        | Default           | Description                                  |
| --------------- | ----------------- | -------------------------------------------- |
| `DATABASE_PATH` | `./data/nudge.db` | Path to the SQLite database file             |
| `TZ`            | `Asia/Hong_Kong`  | Default timezone for scheduling and settings |

## Deployment

### Docker

Build and run with a persistent volume mounted at `/app/data`:

```sh
docker build -t nudge .
docker run -d \
  --name nudge \
  -p 3000:3000 \
  -v nudge_data:/app/data \
  nudge
```

## License

[MIT](./LICENSE)
