# Architecture

Read when: a task crosses service boundaries, adds a service, or changes how services talk to each other.

## Monorepo

npm workspaces + Nest CLI monorepo (`nest-cli.json`), no Nx/Turborepo. One `package.json` at the root holds almost all dependencies.

```
apps/
  api/                  REST API + TCP RPC server + RMQ consumer (business core)
  webhook-receiver/     public Twitch EventSub endpoint
  notification-worker/  event → notifications fan-out
  discord-bot/          discord.js bot: delivery, slash commands, TCP RPC server
libs/                   shared code, imported via path aliases @libs/*
  config  database  queue  redis  rpc  shared
scripts/                migration generate/run, seed
rabbitmq/               custom RabbitMQ image that creates per-service users
```

Path aliases (`tsconfig.json`): `@libs/config`, `@libs/database`, `@libs/queue`, `@libs/redis`, `@libs/rpc`, `@libs/shared` (+ `/*`). Some files also import `apps/<app>/src/...` absolute paths.

## Services

| Service | Entry | Inbound | Outbound | Doc |
|---|---|---|---|---|
| `api` | `apps/api/src/main.ts` | HTTP `:3000` (`API_PORT`), TCP RPC `:3010` (`API_TCP_PORT`), RMQ queue `twitch.subscriptions` | PostgreSQL, Redis, Twitch Helix, Discord API, TCP → bot `:3011` | [apps/api.md](apps/api.md) |
| `webhook-receiver` | `apps/webhook-receiver/src/main.ts` | HTTP `:3001` `POST /twitch/:clientId/:eventId` | Redis, PostgreSQL (app secrets), RMQ publish, TCP → api | [apps/webhook-receiver.md](apps/webhook-receiver.md) |
| `notification-worker` | `apps/notification-worker/src/main.ts` | RMQ queue `stream.events` | PostgreSQL, RMQ publish `discord.notifications`, outgoing webhooks | [apps/notification-worker.md](apps/notification-worker.md) |
| `discord-bot` | `apps/discord-bot/src/main.ts` | Discord gateway, RMQ queue `discord.notifications`, TCP RPC `:3011` (`BOT_TCP_PORT`) | Discord API, Redis, TCP → api | [apps/discord-bot.md](apps/discord-bot.md) |
| `migrate` | `Dockerfile.migrate` | — | runs `migration:run` then `seed:run`, exits | [infrastructure.md](infrastructure.md) |

## Communication

- **Async — RabbitMQ.** Fire-and-forget pipeline steps. Each service has its own RMQ user with least privileges. Message format is Nest's `{ pattern, data }` JSON.
- **Sync — TCP RPC (Nest microservices).** Only where an immediate answer is needed: bot slash commands → api, receiver enrichment → api, api → bot for guild data.
- **Shared state — Redis.** Dedup, caches, Discord guild/channel snapshots written by the bot and read by api.

Full tables of queues, patterns, RPC calls and Redis keys: [messaging.md](messaging.md).

```mermaid
graph LR
  TW[Twitch EventSub] -->|HTTPS POST| WR[webhook-receiver]
  WR -->|twitch.subscriptions| API[api]
  WR -->|stream.events| NW[notification-worker]
  WR -.->|RPC twitch.get-channel-info| API
  NW -->|discord.notifications| BOT[discord-bot]
  NW -->|HTTP POST| WH[external webhooks]
  BOT -.->|RPC discord.*| API
  API -.->|RPC bot.*| BOT
  API --> TWAPI[Twitch Helix]
  API --> DAPI[Discord API]
  BOT --> DAPI
  FE[xelar-front] -->|REST| API
```

## Key design decisions

- **Receiver is separate from api** so only a minimal, stateless surface is public and can absorb bursts.
- **Worker is separate from api** so fan-out and outgoing HTTP don't load the admin API.
- **Shared subscription per streamer+event** keeps Twitch cost proportional to streamers, not to notifications.
- **Twitch app pool** spreads EventSub cost across several Twitch apps (`findLeastLoaded`); one `internal` app handles user OAuth and user-authorized subscriptions.
- **Fail-fast config** — Zod-validated env at boot (`libs/config`).
- **Migrations as a deploy step** — `migrate` container must complete before `api` starts.

## Request/response envelopes

- HTTP success: `{ status: true, data }` (`ResponseInterceptor`); error: `{ status: false, message, data }` (`AllExceptionsFilter`).
- RPC success: `{ status: true, data }` (`RpcResponseInterceptor`); business error: `{ status: false, rpcError, message, data }` via `RpcBusinessException` + `RpcExceptionFilter`. Callers use `RpcService.callSafe()` which never throws.
