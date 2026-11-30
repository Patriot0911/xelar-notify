# Overview — domain and glossary

Read when: you need to understand what the product does, or a domain term is unclear.

## What Xelar Notify does

A notification platform that turns streamer events (today: Twitch `stream.online`) into messages delivered to Discord channels (via the Xelar bot) or to webhooks (currently Discord incoming webhooks only). A user configures once *which streamer event* goes *where* and *with what message template*; the system then reacts to push events from Twitch, with no polling.

Users manage everything through the web frontend (`xelar-front`, separate repo) via the REST API, or through Discord slash commands handled by the bot.

Planned sources/targets: YouTube (see `docs/research/youtube/`), Telegram.

## Glossary

| Term | Meaning | Code |
|---|---|---|
| **User** | Platform account. Logs in by email/password or Discord OAuth. Has a personal credit `balance`, roles, optional linked Discord and Twitch accounts. | `UserEntity` |
| **Streamer** | A Twitch channel known to the platform (`broadcasterId`, login). May be linked to one User (the streamer's own account). | `TwitchStreamerEntity` |
| **Streamer event / subscription** | One Twitch EventSub subscription for one event type of one streamer. **Shared** by every notification that targets that streamer+event (unique on `event, streamerId`). Created lazily when the first notification needs it, deleted when the last one is removed. | `TwitchStreamerEventEntity` |
| **Notification** (destination) | What a user configured: a streamer event → a target + message payload + optional game filters. Two kinds: **bot** (Discord channel via the Xelar bot) and **webhook** (outgoing HTTP POST). | `DiscordNotificationEntity`, `WebhookNotificationEntity` |
| **Guild** | A Discord server known to the platform. Has its own credit `balance` and an optional `managerPermission` that lets non-admin members manage it. | `DiscordGuildEntity` |
| **Twitch app** | A registered Twitch developer application whose credentials are used to create EventSub subscriptions. The platform holds a **pool** of them. | `TwitchAppEntity` |
| **App cost** | Twitch's EventSub cost units. Each app has `currentCost`/`maxCost` (default 9500); subscriptions are spread over the pool by least load. | `TwitchAppEntity.currentCost` |
| **Credits / balance** | Internal currency. A user starts with 10, a guild with 5. Creating a paid notification costs 1 credit, charged **once** at creation (no refund on delete). | `NotificationPrice`, `BASE_BALANCE` |
| **Cost type** | Who pays for a notification: `personal` (user balance), `guild` (guild balance), `credit` (free — allowed only for streamers who linked Twitch and enabled personal subscriptions). | `NotificationCostType` |
| **Personal subscriptions** | When a streamer links their Twitch account and allows it, their EventSub subscriptions move to the **internal** Twitch app using the streamer's own user token (cost 0) and free (`credit`) notifications become available for them. | `allowPersonalSubscriptions` |
| **Message payload** | JSON template for the Discord message, with `${var}` placeholders filled at send time (`streamerName`, `streamTitle`, `gameName`, `thumbnailUrl`, …). | `notification-worker/src/interpolation.ts` |
| **Game filters** | Optional list of Twitch game IDs; a notification fires only if the stream's game is in the list. Empty = always. | `gameFilters` |
| **Notification log** | Audit row per delivery attempt (sent/failed, payload, error). | `NotificationLogEntity` |
| **Suspended** | A notification that failed delivery and is no longer sent until the owner edits it (any update re-activates it). | `NotificationStatus.Suspended` |

## End-to-end flow (stream goes live)

1. Twitch POSTs `stream.online` to `webhook-receiver` → signature check, Redis dedup.
2. Receiver asks `api` (TCP RPC) for channel info (title, game), publishes to queue `stream.events`.
3. `notification-worker` loads the subscription with its active notifications, applies game filters, interpolates payloads, writes logs:
   - bot notifications → queue `discord.notifications` → `discord-bot` posts to the channel;
   - webhook notifications → POSTed directly by the worker.
4. Failed deliveries suspend the notification.

Details: [architecture.md](architecture.md).
