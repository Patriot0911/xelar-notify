# Messaging: RabbitMQ, TCP RPC, Redis keys

Read when: adding or changing a queue, pattern, RPC call, cache key, or RMQ permissions.

## RabbitMQ

Publishing goes through `QueueService.emit(queue, pattern, data)` (`libs/queue`): asserts a durable queue and sends a persistent `{ pattern, data }` message. Consumers are Nest RMQ microservices bound to one queue each.

| Queue (`Queues`) | Pattern (`QueuePatterns`) | Publisher | Consumer | Payload |
|---|---|---|---|---|
| `twitch.subscriptions` | `twitch.subscriptions.verified` | webhook-receiver | api `StreamerInternalEventsController` | `{ eventId }` |
| `twitch.subscriptions` | `twitch.subscriptions.revoked` | webhook-receiver | api | `{ eventId }` |
| `stream.events` | `stream.events.online` | webhook-receiver | notification-worker `StreamOnlineHandler` (manual ack) | `IStreamOnlineMessage` |
| `discord.notifications` | `discord.notifications.send` | notification-worker | discord-bot `SendNotificationHandler` | `IDiscordNotificationMessage` |

Payload types: `libs/queue/src/payloads.ts`.

### Per-service RMQ users

Created by `rabbitmq/init-users.sh` (configure / write / read regexes on the vhost):

| User env | Service | Configure | Write | Read |
|---|---|---|---|---|
| `RABBIT_RECEIVER_*` | webhook-receiver | `stream.events*`, `twitch.subscriptions*` | same + `amq.default` | — |
| `RABBIT_API_*` | api | `.*` | `.*` | `.*` |
| `RABBIT_WORKER_*` | notification-worker | `discord.notifications*`, `stream.events*` | `discord.notifications*`, `amq.default` | `stream.events*` |
| `RABBIT_DISCORD_*` | discord-bot | `discord.notifications*` | — | `discord.notifications*` |

**Adding a queue** = add to `Queues`/`QueuePatterns`, add the payload interface, extend the regexes in `init-users.sh` for every user that touches it, and add a user/env vars if a new service is involved (also `libs/config` schema, `docker-compose.yml` healthcheck).

## TCP RPC

Patterns: `libs/rpc/src/patterns/index.ts`. Payload/result types: `libs/shared/src/models/rpc/`.

### Served by `api` (`:3010`) — clients use `RpcService` (`libs/rpc`, `API_RPC_CLIENT`)

| Pattern | Caller | Handler |
|---|---|---|
| `discord.authenticate` | bot `/authorize` | `discord-handler/handlers/authenticate.handler.ts` |
| `discord.add-destination` | bot `/add-destination` | `add-destination.handler.ts` (creates a personal-cost bot notification) |
| `discord.remove-destination` | bot (not wired to a command yet) | `remove-destination.handler.ts` |
| `discord.list-destinations` | bot (not wired yet) | `list-destinations.handler.ts` |
| `discord.get-profile` | bot `/profile` | `get-profile.handler.ts` |
| `discord.notifications.suspend` | bot after a failed send | `suspend-notification.handler.ts` |
| `discord.search-streamers` | bot autocomplete | `search-streamers.handler.ts` |
| `discord.get-credits` | — (declared, no handler) | — |
| `twitch.get-channel-info` | webhook-receiver | `twitch/controllers/twitch-rpc.controller.ts` |

Handlers validate input with `@RpcPayload()` (ValidationPipe) and signal business errors with `RpcBusinessException(RpcError.X, message, data)`.

### Served by `discord-bot` (`:3011`) — client in api: `BOT_RPC_CLIENT` (`DiscordBotService`)

| Pattern | Returns | Note |
|---|---|---|
| `bot.discord.guild-ids` | guild IDs the bot is in | api reads Redis first |
| `bot.discord.guild-channels` | text/announcement channels | api reads Redis first |
| `bot.discord.guild-roles` | roles | api caches 10 min |
| `bot.discord.guild-member-roles` | member roles + isAdministrator | — |

## Redis keys

Defined in `libs/redis/src/redis.constants.ts`. Always add new keys there as builder functions.

| Key | Writer | TTL | Purpose |
|---|---|---|---|
| `twitch:webhook:secret:{clientId}` | receiver | 4 h | decrypted webhook secret cache |
| `twitch:webhook:log:{messageId}` | receiver | 20 min | EventSub dedup (`SET NX`) |
| `twitch:game-name:{gameId}` | api | 7 d | game name cache |
| `blacklist:access:{jti}` | api | until token exp | revoked access tokens |
| `auth:oauth-state:{state}` | api | 10 min | pending OAuth flow `{provider, intent, userId}`; consumed with `GETDEL` (`RedisService.getDel`) |
| `auth:session-revoked:{sessionId}` | api | access TTL + 30 s | revoked session: `JwtAccessStrategy` refuses its access tokens |
| `auth:refresh-rotated:{sessionId}:{sha256(jti)}` | api | 60 s | refresh token just rotated: a replay within the window is a concurrent refresh, not reuse |
| `discord:bot:guild_ids` | bot | none | guilds the bot is in |
| `discord:guild:{guildId}:channels` | bot | 24 h | text channel snapshot |
| `discord:guild:{guildId}:roles` | api | 10 min | roles from bot |
| `discord:users:{userId}:guild_ids` | api | 30 min | user's guilds from Discord OAuth (filled via `getOrSet`, one Discord call per miss) |
| `discord:users:{userId}:guilds_rate_limited` | api | Discord `retry_after` | cooldown after a 429 on `users/@me/guilds`: no replica calls Discord until it expires |
| `discord:users:{userId}:token_refresh_lock` | api | 15 s | one Discord OAuth refresh per user at a time (refresh tokens are single-use) |
| `discord:guild_access:{guildId}:{userId}[:admin]` | api | 2 h | resolved guild access |
| `statistics:*` | api | 20 min | dashboard stats |
| `public:streamers-showcase:v2` | api | 10 min | public showcase (bump version when payload shape changes) |

`RedisService.getOrSet()` implements a lock + polling stampede guard (`lock:{key}`): only the lock holder runs the resolver; concurrent misses poll up to 10 s. If the holder fails with a non-4xx error it sets `failed:{key}` for 1 s and callers get a retryable 503 instead of repeating the call; past the deadline waiters get a retryable 503 (never an unlocked resolver call).
