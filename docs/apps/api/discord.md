# api — Discord module

Read when: working with Discord OAuth tokens, a user's guilds, guild access rules, guild balance, bot data, or Discord webhook validation.

Module: `apps/api/src/modules/discord`. HTTP client base URL `https://discord.com/api`.

## Services

| Service | Responsibility |
|---|---|
| `DiscordAuthService` | OAuth URL, code exchange, refresh (401 → `DiscordTokenRevokedException`) |
| `DiscordTokenService` | `getValidToken(userId)`, `validateConnection(userId)`; refreshes expired tokens under a per-user Redis lock (refresh tokens are single-use) and stores them encrypted; clears tokens only when Discord refuses the grant |
| `DiscordApiService` | `users/@me`, user guilds (cached 30 min in Redis, single-flight via Redis lock; a 429 sets a shared Redis cooldown for `retry_after`, waits ≤ 5 s, else answers 503) |
| `DiscordGuildService` | guild list for the UI, guild info, `getOrCreateGuild` (new guild balance 5), guild balance check/deduct, `managerPermission` |
| `DiscordGuildAccessService` | `canAccessGuild` / `canManageGuild` / `assert*` (cached 2 h) |
| `DiscordBotService` | bot data via Redis snapshot or `bot.*` RPC (`BOT_RPC_CLIENT`) |
| `DiscordWebhookService` | validates a Discord webhook URL (format + GET + `guild_id` match) |
| `DiscordGuard` | route guard: ensures the user's Discord connection is valid |

## Guild access rules

A user **can access** (view/manage notifications of) a guild if, based on their OAuth guild list:
1. they own it, or
2. they have `ADMINISTRATOR`, or
3. the guild has `managerPermission` set and the user has that permission bit.

**Admin access** (`canManageGuild`, e.g. editing others' notifications, setting `managerPermission`) = owner or `ADMINISTRATOR` only.

Results are cached per user+guild (`discord:guild_access:*`); `setManagerPermission` invalidates the guild's cache.

`GET api/discord/guilds` returns only guilds the user can access, with `hasBot`, balance, and notification count.

## Endpoints (`api/discord`, `JwtAccessGuard` + `DiscordGuard`)

`GET guilds`, `GET guilds/:guildId`, `GET guilds/:guildId/channels`, `GET guilds/:guildId/roles`, `PATCH guilds/:guildId/manager-permission`.
