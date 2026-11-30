# Known issues and quirks

Read when: debugging unexpected behaviour, or before changing the code listed here. Found during the documentation pass on 2026-11-30; not yet fixed. "Likely" = inferred from code, not reproduced.

Remove an entry when it is fixed.

## Security

| # | Issue | Where | Impact |
|---|---|---|---|
| S1 | **Twitch signature check is not awaited.** `TwitchSecretService.verify()` is `async`, but the controller does `const isValid = this.twitchSecretService.verify(...)` without `await`, so `isValid` is a Promise (always truthy). An unknown `clientId` also becomes an unhandled rejection instead of a 4xx. | `apps/webhook-receiver/src/modules/twitch-receiver/controllers/twitch-receiver.controller.ts:43` | Anyone can POST forged EventSub messages: fake `stream.online` (spam notifications to every destination), fake verification/revocation (flip subscription status). |
| S2 | Discord OAuth tokens are stored **unencrypted** on Discord login and link (only refreshed tokens are encrypted; `decrypt` passes plaintext through). | `apps/api/src/modules/auth/services/auth.service.ts:91`, `:237` | Inconsistent at-rest protection of user tokens. |
| S3 | CORS `origin: '*'` together with `credentials: true`. | `apps/api/src/main.ts:63` | Overly permissive; browsers ignore credentials with `*`, so it is mostly ineffective, but should be an explicit allow-list. |

## Correctness

| # | Issue | Where |
|---|---|---|
| C1 | Receiver listens on `process.env.port` (lowercase) — `WEBHOOK_RECEIVER_PORT` is ignored; always 3001 unless `port` is set. | `apps/webhook-receiver/src/main.ts:9` |
| C2 | `TwitchAppTokenManager.getOrRefresh` passes a **millisecond timestamp** as `expiresIn` (seconds) to `setToken`, so a token loaded from the DB never expires in memory; recovery relies on the 401-retry interceptor. | `apps/api/src/modules/twitch/twitch-token.manager.ts:57` |
| C3 | Likely: `SuspendNotificationHandler` loads relation `'guild.discordGuildId'` (a column, not a relation), which TypeORM rejects → suspension fails and the bot only logs the RPC error. | `apps/api/src/modules/discord-handler/handlers/suspend-notification.handler.ts:32` |
| C4 | Likely: the hourly subscription cron calls `repository.update([] , …)` when `toEnable`/`toDelete` is empty; TypeORM rejects empty criteria, aborting the run (and the cost release after it). | `apps/api/src/modules/twitch-subscriptions/services/twitch-subscriptions.cron.ts:76-80` |
| C5 | A webhook notification is suspended on its **first** failed delivery (README says "repeatedly"). | `apps/notification-worker/src/handlers/stream-online.handler.ts:149` |
| C6 | Worker `nack` + requeue after a partial run can deliver duplicates to destinations already processed. | `stream-online.handler.ts` |
| C7 | Several fire-and-forget promises (receiver `acknowledgeEvent`/`revokeTwitchSubscription`, `StreamerEventsService.markAs*`): errors are lost. | receiver service, `streamer-events.service.ts` |
| C8 | `updateWebhookNotification` assigns `costType` twice (harmless duplicate); changing `costType` never re-charges or refunds. | `twitch-notifications.service.ts:270-271` |

## Operational

- `RedisService.deleteByPattern` uses `KEYS` (blocking, O(N)).
- No unit tests and no CI test/lint job; deploys go straight from the `production` branch.
- `discord-bot` must stay single-replica (in-memory wizard state).
- RPC pattern `discord.get-credits` is declared without a handler; `remove-destination` / `list-destinations` have handlers but no bot command yet.
