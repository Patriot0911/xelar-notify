# api

Read when: working on any REST endpoint, RPC handler, or business rule. Then open only the module doc you need.

**Role:** the business core — REST for the frontend/admin, TCP RPC for the bot and receiver, RMQ consumer for subscription status, owner of all writes to PostgreSQL (except worker logs/suspensions), all Twitch Helix and Discord API calls.

## Bootstrap (`apps/api/src/main.ts`)

- HTTP on `API_PORT`; TCP microservice on `API_TCP_PORT`; RMQ microservice on queue `twitch.subscriptions` (`wildcards: true`).
- Global: `ValidationPipe({ transform, whitelist })`, `RpcResponseInterceptor` + `ResponseInterceptor`, `RpcExceptionFilter` + `AllExceptionsFilter`.
- Swagger at `/api/docs` outside production. CORS `origin: '*'`.
- All HTTP routes are prefixed `api/...` in each controller (no global prefix).

## Module map

| Module (`apps/api/src/modules/`) | Responsibility | Doc |
|---|---|---|
| `auth` | email + Discord login, JWT access/refresh, sessions, `/me`, link/unlink Discord & Twitch | [api/auth-and-access.md](api/auth-and-access.md) |
| `roles`, `users` | RBAC roles with priority, admin user management (roles, status, balance) | [api/auth-and-access.md](api/auth-and-access.md) |
| `discord` | Discord OAuth/token refresh, user guilds, guild access rules, bot RPC client, webhook validation | [api/discord.md](api/discord.md) |
| `twitch` | Twitch Helix client, app pool & tokens, user OAuth, game names, `twitch.get-channel-info` RPC | [api/twitch.md](api/twitch.md) |
| `twitch-subscriptions` | EventSub subscription lifecycle, app assignment, crons | [api/twitch.md](api/twitch.md) |
| `streamer-events` | RMQ consumer: verified/revoked → status update | [api/twitch.md](api/twitch.md) |
| `admin` | admin endpoints over subscriptions (local + raw Twitch) | [api/twitch.md](api/twitch.md) |
| `notifications` | CRUD of bot/webhook notifications, pricing, charging, access checks | [api/notifications.md](api/notifications.md) |
| `notification-payload` | Zod validation of Discord bot/webhook payloads | [api/notifications.md](api/notifications.md) |
| `notification-logs` | log listing (admin / mine / guild) | [api/notifications.md](api/notifications.md) |
| `discord-handler` | RPC handlers for the bot (`discord.*`) | [api/notifications.md](api/notifications.md) |
| `statistics`, `public`, `streamers` | dashboard stats, public showcase, admin streamer management | [api/reporting.md](api/reporting.md) |
| `shared/` (not a module) | response envelope, filters, `@Feature` + `FeatureGuard`, `SearchPaginationDto`, `applySearch`, `ApiGenericResponses` | below |

## Module anatomy (convention)

```
modules/<name>/
  <name>.module.ts
  index.ts
  controllers/   thin; HTTP (@Controller('api/...')) or RPC (@MessagePattern / @EventPattern)
  handlers/      RPC handlers (discord-handler only)
  services/      business logic
  dto/           class-validator DTOs (+ Swagger decorators)
  models/        TS interfaces (I*Model), response shapes
  mappers/       entity ↔ model
  repositories/  custom repositories (twitch only)
  guards/ strategies/ decorator/ exceptions/ utils/  as needed
```

## Shared HTTP building blocks (`apps/api/src/shared`)

- Lists: extend `SearchPaginationDto` (`page`, `pageSize` ≤ 100, `search`), return `IGenericListPayloadResponse<T>` = `{ items, meta: { count } }`, use `applySearch(qb, columns, search)` for ILIKE search with escaped wildcards.
- Auth on routes: `@UseGuards(JwtAccessGuard)`; admin: add `PermissionsGuard` + `@Permissions(Permission.X, ...)` (any-of match); guild-scoped Discord routes add `DiscordGuard` and call `DiscordGuildAccessService.assertAccess/assertAccessAdmin`.
- Read the current user from `req.user` as `IAccessTokenPayload` (`sub` = user id, `permissions`, `roles`, `sessionId`, `jti`).
- Feature flags: `@Feature('register-email')` + `@UseGuards(FeatureGuard)`.
