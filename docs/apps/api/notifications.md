# api — notifications, billing, payloads, logs, bot RPC

Read when: creating/updating/deleting notifications, changing prices or charging, validating message payloads, listing logs, or changing what the bot can do over RPC.

Modules: `notifications`, `notification-payload`, `notification-logs`, `discord-handler` in `apps/api/src/modules/`.

## `notifications`

Core service: `TwitchNotificationsService` (`services/twitch-notifications.service.ts`). Helpers: `NotificationsService` (price, webhook type detection), constants `NotificationPrice` (`FREE = 0`, `STANDARD = 1`) and `NOTIFICATION_SEARCH_COLUMNS`.

### Create (bot or webhook)

1. `assertCanCreate` — events other than `stream.online` require the streamer to allow personal subscriptions **and** the user to be that streamer.
2. `assertCanAfford` — by cost type:
   - `credit` → allowed only if the streamer allows personal subscriptions; cost 0;
   - `personal` → user balance ≥ 1;
   - `guild` → guild balance ≥ 1 (guild id required).
3. `getOrCreateEvent` — get or register the shared Twitch subscription.
4. Validate payload (Zod, see below); webhooks: only `https://discord.com/api/webhooks/{id}/{token}` URLs; guild-bound webhooks are fetched to check they belong to the guild.
5. `applyCharge` — atomic `UPDATE ... SET balance = balance - :amount WHERE balance >= :amount` (user or guild); fails with "Insufficient balance".
6. Save (guild row auto-created via `getOrCreateGuild`).

Charges are one-time; deleting a notification does not refund. Changing `costType` on update does not re-charge.

### Update / delete

- Owner can always edit/delete; others need guild **admin** access (`assertAccessAdmin`). Webhook notifications without a guild are owner-only.
- Any update sets `status = active` (un-suspends).
- After delete, `cleanupSubscriptionIfUnused` removes the Twitch subscription when no bot/webhook notification references it.

### Endpoints (`api/twitch-notifications`, `JwtAccessGuard`)

| Method | Path | Notes |
|---|---|---|
| GET | `bot`, `webhook` | current user's notifications, paginated + search, each with `lastSentAt` |
| GET | `discord/:discordGuildId/bot`, `.../webhook` | guild's notifications (`DiscordGuard` + access) |
| POST | `discord` | bot notification (body `guildId`, `channelId`, `broadcasterId`, `event`, `payload`, `costType`, `gameFilters`). `channelId` must be a text/announcement channel of `guildId` per the bot snapshot (`DiscordBotService.getGuildTextChannels`), else 400 (SEC-006). Same check on PATCH when `channelId` changes; PATCH re-checks guild access for the owner too |
| POST | `discord/:guildId/webhook` | guild-bound webhook |
| POST | `webhook` | personal webhook (no guild) |
| PATCH/DELETE | `discord/:id`, `webhook/:id` | update / delete |

## `notification-payload`

`DiscordPayloadService.validateBotPayload` / `validateWebhookPayload` — Zod schemas in `notification-payload/schemas/` (Discord message/embeds limits). Validation errors return a tree (`z.treeifyError`). Both methods return the parsed payload with every key outside the schema stripped, and the notification services store that result, not the raw `dto.payload` (non-Discord webhooks keep their payload as sent). The schema is therefore the allow-list of message fields: extend it when the frontend/bot can produce new ones, or they will be silently dropped on save. `interpolate*Payload` use `interpolateTemplate` from `@libs/shared`.

## `notification-logs` (`api/notification-logs`)

`GET /` (admin, all), `GET my`, `GET guild/:guildId` (guild access). Paginated, newest first. Logs are written by the worker and by the suspend RPC handler, never by the frontend.

## `discord-handler` — RPC for the bot

Handlers in `discord-handler/handlers/`, one class per `RpcPatterns.discord.*` pattern (see [messaging.md](../../messaging.md#tcp-rpc)). Conventions:

- Resolve the platform user by `discordId`; if missing throw `RpcBusinessException(NOT_REGISTERED, ..., { authUrl })` so the bot can show a connect button. `authUrl` is the frontend sign-in page (`DiscordAuthService.getSignInPageUrl()`), not a Discord authorize URL.
- Reuse `TwitchNotificationsService` instead of duplicating business rules (e.g. `add-destination` creates a `personal` bot notification; "Insufficient" errors map to `INSUFFICIENT_CREDITS`).
- Guild-scoped operations check `DiscordGuildAccessService.canAccessGuild`.
- `suspend` marks a bot notification suspended and writes a `failed` log.
