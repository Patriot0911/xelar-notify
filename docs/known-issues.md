# Known issues and quirks

Read when: debugging unexpected behaviour, or before changing the code listed here. Found during the documentation pass on 2026-11-30; not yet fixed. "Likely" = inferred from code, not reproduced.

Remove an entry when it is fixed.

## Security

Tracked in the security findings register: [docs/security/findings.md](security/findings.md). Former entries S1 and S2 were fixed as SEC-001 and SEC-002 (pending review). S3 is now SEC-010.

## Correctness

| # | Issue | Where |
|---|---|---|
| C1 | Receiver listens on `process.env.port` (lowercase) — `WEBHOOK_RECEIVER_PORT` is ignored; always 3001 unless `port` is set. | `apps/webhook-receiver/src/main.ts:9` |
| C2 | `TwitchAppTokenManager.getOrRefresh` passes a **millisecond timestamp** as `expiresIn` (seconds) to `setToken`, so a token loaded from the DB never expires in memory; recovery relies on the 401-retry interceptor. | `apps/api/src/modules/twitch/twitch-token.manager.ts:57` |
| C3 | Likely: `SuspendNotificationHandler` loads relation `'guild.discordGuildId'` (a column, not a relation), which TypeORM rejects → suspension fails and the bot only logs the RPC error. | `apps/api/src/modules/discord-handler/handlers/suspend-notification.handler.ts:32` |
| C4 | Likely: the hourly subscription cron calls `repository.update([] , …)` when `toEnable`/`toDelete` is empty; TypeORM rejects empty criteria, aborting the run (and the cost release after it). | `apps/api/src/modules/twitch-subscriptions/services/twitch-subscriptions.cron.ts:76-80` |
| C5 | A webhook notification is suspended on its **first** failed delivery (README says "repeatedly"). | `apps/notification-worker/src/handlers/stream-online.handler.ts:149` |
| C6 | Worker `nack` + requeue after a partial run can deliver duplicates to destinations already processed. | `stream-online.handler.ts` |
| C7 | Fire-and-forget promises in `StreamerEventsService.markAs*`: errors are lost. (The receiver's `acknowledgeEvent`/`revokeTwitchSubscription` are now awaited, see SEC-001.) | `streamer-events.service.ts` |
| C8 | `updateWebhookNotification` assigns `costType` twice (harmless duplicate); changing `costType` never re-charges or refunds. | `twitch-notifications.service.ts:270-271` |

## Operational

- `RedisService.deleteByPattern` uses `KEYS` (blocking, O(N)).
- No unit tests and no CI test/lint job; deploys go straight from the `production` branch.
- `discord-bot` must stay single-replica (in-memory wizard state).
- RPC pattern `discord.get-credits` is declared without a handler; `remove-destination` / `list-destinations` have handlers but no bot command yet.
