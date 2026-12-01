# api — Twitch integration and subscriptions

Read when: calling Twitch Helix, managing Twitch apps/tokens, or changing the EventSub subscription lifecycle. Also the reference pattern for adding another platform (e.g. YouTube).

Modules: `twitch`, `twitch-subscriptions`, `streamer-events`, `admin` in `apps/api/src/modules/`.

## `twitch` — Helix client and app pool

- `HttpModule` base URL `https://api.twitch.tv`. `TwitchAuthInterceptor` (axios interceptors) injects `Authorization`/`Client-Id` from the request config fields `twitchClientId` / `accessToken`, and on 401 retries once with a fresh app token or a refreshed user token (`twitchUserId`).
- `TwitchAppAuthService` + `TwitchAppTokenManager` — app access tokens (client credentials), in-memory with single-flight refresh, persisted to `twitch_apps.access_token`.
- `TwitchAppsRepository` — custom repository that **encrypts/decrypts** `clientSecret`, `webhookSecret`, `accessToken`. Use `findOne(opts, true, {field: true})` to get decrypted values; `findLeastLoaded()` (active, `currentCost < maxCost`, lowest cost first); `findInternalApp()`.
- `TwitchApiService` — search channels/categories, users, games, channel info, EventSub register/list/delete. Read calls use the least-loaded app.
- `TwitchUserAuthService` / `TwitchUserTokenService` — streamer OAuth through the internal app; tokens encrypted on `users`; refresh 5 min before expiry; 401 on refresh → `TwitchTokenRevokedException` → tokens cleared and `allowPersonalSubscriptions = false`.
- `TwitchGamesService` — game id → name with 7-day Redis cache.
- `TwitchAppService` — admin CRUD of apps (`api/twitch/apps`, `ADMIN` or `MANAGE_APPS`); fetches a token on create; generates a webhook secret if none; refuses to replace a secret while subscriptions use the app; `consumeAppCost` / `releaseAppCost`.
- RPC `twitch.get-channel-info` for the receiver.
- REST `api/twitch/channels`, `categories`, `games?ids=`, `:broadcasterId/allow-personal-subscriptions`.

## `twitch-subscriptions` — EventSub lifecycle

`TwitchSubscriptionService`:

- `getOrCreateEvent(broadcasterId, event)` — reuse the existing `twitch_streamer_events` row for streamer+event, otherwise `registerSubscription`.
- `registerSubscription`:
  1. upsert the streamer from Helix (refreshes the avatar);
  2. if the streamer is linked and allows personal subscriptions → try the **internal app with the streamer's user token** (cost 0);
  3. else pick an app: the one already used by this streamer's other subscriptions if it has capacity, otherwise least-loaded;
  4. save the row as `pending`, register on Twitch with callback `${TWITCH_WEBHOOK_URL}/{clientId}/{eventId}`, store `subscriptionId` + `appCost` with `update` (not `save`, to avoid overwriting a concurrent status change), `consumeAppCost`.
- `migrateToUserAuthorizedSubscriptions` / `downgradeUserAuthorizedSubscriptions` — move a streamer's subscriptions to/from the internal app when they link/unlink Twitch or toggle personal subscriptions. On downgrade, subscriptions that only have free (`credit`) notifications are **deactivated** and their notifications suspended; others move to a pool app.
- `deleteLocalSubscription` — delete on Twitch (errors ignored), release app cost, remove the row (cascades notifications).

### Status lifecycle

```
pending ──(callback verification via receiver)──► verified
   │                                                │
   │ hourly cron: pending > 24h checked on Twitch   │ revocation via receiver
   ├── enabled on Twitch ──────────────────────────►│
   └── failed/missing and > 1h old ──► revoked ◄────┘ (cost released by cron)
verified/pending ──(downgrade, only free notifications)──► deactivated
```

Crons (`@nestjs/schedule`): `TwitchSubscriptionsCronService` hourly; `TwitchUserTokenRefreshCronService` every 15 min refreshes user tokens expiring within an hour, downgrading on revocation.

## `streamer-events`

RMQ consumer on `twitch.subscriptions`: `verified` / `revoked` patterns → `changeEventStatus`.

## `admin` (`api/admin`, `Permission.ADMIN`)

Create a `stream.online` subscription for a broadcaster; list local subscriptions; delete local (and on Twitch); list raw Twitch subscriptions for an app with `isOrphaned`; delete an orphaned Twitch-only subscription.
