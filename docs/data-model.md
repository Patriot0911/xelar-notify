# Data model

Read when: touching entities, migrations, queries, or anything stored in PostgreSQL.

Entities: `libs/database/src/entities/`. Migrations: `libs/database/src/migrations/`. `synchronize: false` — **every schema change needs a migration** (see [infrastructure.md](infrastructure.md#migrations)).

## ER diagram

```mermaid
erDiagram
  users ||--o{ user_sessions : has
  users }o--o{ roles : "user_roles"
  users |o--o| twitch_streamer : "linked Twitch account"
  twitch_streamer ||--o{ twitch_streamer_events : has
  twitch_apps ||--o{ twitch_streamer_events : "registered via"
  twitch_streamer_events ||--o{ discord_notifications : triggers
  twitch_streamer_events ||--o{ webhook_notifications : triggers
  users ||--o{ discord_notifications : owns
  users ||--o{ webhook_notifications : owns
  discord_guilds ||--o{ discord_notifications : "posted in"
  discord_guilds ||--o{ webhook_notifications : "optional"
```

`notification_logs` has no FKs: it stores `notification_id`, `owner_id`, `guild_id` (Discord guild snowflake), `streamer_login`, `event_type` as plain values so logs survive deletions.

## Tables

| Table | Entity | Key columns / notes |
|---|---|---|
| `users` | `UserEntity` | `balance` decimal(3,1); `email`, `discord_id` unique nullable; `password` bcrypt (nullable for Discord-only); `status` active/blocked; Discord + Twitch OAuth tokens (**encrypted**, `enc:` envelope) and expiry |
| `user_sessions` | `UserSessionEntity` | one row per login; `refresh_token_hash` (bcrypt), `expires_at`; cascade on user delete |
| `roles` | `RoleEntity` | `name` unique, `rolePriority` int, `permissions` enum array |
| `twitch_apps` | `TwitchAppEntity` | `client_id` unique; `client_secret`, `webhook_secret`, `access_token` **encrypted**; `current_cost`/`max_cost`; `status` |
| `twitch_streamer` | `TwitchStreamerEntity` | `broadcaster_id`, `twitch_login` unique, profile image, `is_partner`, `is_internal`, `user_id` (linked user), `allow_personal_subscriptions` |
| `twitch_streamer_events` | `TwitchStreamerEventEntity` | unique (`event`, `streamer_id`); `subscription_id` unique (Twitch id); `twitch_app_id`; `app_cost`; `event_status` |
| `discord_guilds` | `DiscordGuildEntity` | `guild_id` unique (snowflake); `balance`; `manager_permission` |
| `discord_notifications` | `DiscordNotificationEntity` | `owner_id`, `guild_id` (FK to `discord_guilds.id`), `channel_id`, `message_payload` jsonb, `game_filters` jsonb, `cost`, `cost_type`, `status`, `is_disabled` |
| `webhook_notifications` | `WebhookNotificationEntity` | like above, plus `type` (`discord`), `webhook_url` (`select: false` — add `.addSelect('webhook.webhookUrl')` when you need it), optional `discord_guild_id` |
| `notification_logs` | `NotificationLogEntity` | `notification_type` discord/webhook, `status` sent/failed, `request_payload`, `error_message`; indexes on (owner, created), (guild, created), (notification, status, created) |

**Naming quirk:** the property for `owner_id` on both notification entities is spelled `onwerId`. Keep using it (queries and DTOs depend on it); a rename needs a coordinated change.

## Enums

| Enum | Values | Meaning |
|---|---|---|
| `TwitchAppStatus` | `active`, `internal`, `locked` | active = in the least-loaded pool; internal = the single app for user OAuth and user-token subscriptions; locked = kept but excluded from new assignments |
| `TwitchStreamerEvents` | `stream.online`, `stream.offline`, `channel.update`, `channel.raid`, `channel.subscribe`, `channel.cheer` | only `stream.online` is processed end-to-end; non-public events require the owner's own linked Twitch account |
| `TwitchEventStatuses` | `pending`, `verified`, `revoked`, `deactivated` | see lifecycle in [apps/api/twitch.md](apps/api/twitch.md) |
| `NotificationCostType` | `personal`, `credit`, `guild` | who pays, see [apps/api/notifications.md](apps/api/notifications.md) |
| `NotificationStatus` | `active`, `suspended` | suspended after a failed delivery; `is_disabled` is the user's manual on/off switch |
| `Permission` | `admin`, `read_apps`, `manage_apps`, `read_roles`, `manage_roles` | RBAC |
| `AccountStatus` | `active`, `blocked` | blocked users cannot log in or refresh |
| `DiscordPermissionFlag` | Discord permission bit values as strings | used for guild `manager_permission` |

## Encrypted columns

`CryptoService` (`libs/shared`, AES-256-GCM, values prefixed `enc:`; `decrypt` is strict and throws on non-envelope values). Encrypted: Twitch app secrets/tokens (via `TwitchAppsRepository`), all user Discord and Twitch tokens (every write path). Migration `EncryptStoredTokens1783500000000` encrypted legacy plaintext rows. Never read these columns with plain repository calls and expect plaintext — go through the owning service/repository. See [SEC-002](security/findings/SEC-002-plaintext-oauth-tokens.md).
