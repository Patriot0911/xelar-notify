# Mandatory test baseline

Load when: checking coverage gaps or building the minimum suite. This is the floor, not the ceiling. Track status per item in `docs/verification/test-matrix.md`.

## 1. Unit tests: critical parts

Each item needs tests for the happy path, the failure path, and the edge case named.

| # | Area | Code | Must prove |
|---|---|---|---|
| U1 | Encryption | `libs/shared/.../crypto.service.ts`, `aes-gcm.ts` | encrypt→decrypt round trip; a fresh IV each time (ciphertexts differ); a tampered ciphertext or tag throws; non-`enc:` input handled per current contract; wrong key fails |
| U2 | EventSub signature | `webhook-receiver/.../twitch-secret.service.ts` | valid HMAC passes; wrong signature, wrong secret, modified body, stale or future timestamp, missing headers and unknown app are each rejected |
| U3 | Receiver dedup and branching | `twitch-dedup.service.ts`, `twitch-receiver.controller.ts` | duplicate message ids are not republished; no side effects before verification; challenge is echoed |
| U4 | Template interpolation | `notification-worker/src/interpolation.ts` | variables are filled; unknown variables are kept; values with quotes, backslashes or newlines don't break the JSON |
| U5 | Game filter and dispatch selection | `stream-online.handler.ts` | an empty filter always matches; a non-matching game is skipped; suspended and disabled notifications are excluded |
| U6 | Billing | `twitch-notifications.service.ts` (`assertCanAfford`, `applyCharge`, `assertCanCreate`) | personal, guild and credit cost types; insufficient balance; credit only when the streamer allows personal subscriptions; non-public events only for the owner |
| U7 | Guild access | `discord-guild-access.service.ts` | owner, administrator and managerPermission each grant access; the admin-only variant; no access otherwise |
| U8 | RBAC | `permission.guard.ts`, roles and users priority rules | any-of permissions; cannot assign or edit roles with equal or higher priority |
| U9 | JWT strategies | `jwt-access.strategy.ts`, `jwt-refresh.strategy.ts` | wrong `use` claim rejected; blacklisted `jti` rejected; refresh hash mismatch rejected |
| U10 | Payload validation | `discord-payload.service.ts` | valid bot and webhook payloads pass; payloads over the limits are rejected |

## 2. Integration tests: external APIs

The real client code runs against **stubbed HTTP** that follows the provider's documented contract (check the official docs for request and response shapes).

| # | External API | Client code | Must prove |
|---|---|---|---|
| I1 | Twitch Helix and EventSub management | `TwitchApiService`, `TwitchAuthInterceptor`, `TwitchAppTokenManager` | correct headers (`Client-Id`, Bearer); 401 → token refresh → one retry; subscription create, list and delete request shapes; error mapping |
| I2 | Twitch OAuth (app and user) | `TwitchAppAuthService`, `TwitchUserAuthService`, `TwitchUserTokenService` | client-credentials and auth-code exchange; refresh; revoked refresh (401) → tokens cleared and personal subscriptions disabled |
| I3 | Twitch EventSub inbound contract | receiver HTTP endpoint (Nest app + supertest) | real-format signed `webhook_callback_verification`, `notification` and `revocation` requests → correct HTTP responses and published messages |
| I4 | Discord OAuth and REST | `DiscordAuthService`, `DiscordTokenService`, `DiscordApiService`, `DiscordWebhookService` | code exchange; refresh with encrypted storage; guild list caching; webhook validation (bad format, inaccessible, wrong guild) |
| I5 | Discord delivery | bot `SendNotificationHandler` (mocked discord.js `Client`) | sends to a text channel; non-text or missing channel → suspend RPC; send error → suspend RPC |
| I6 | Outgoing webhooks | worker `dispatchWebhooks` (stubbed `fetch` or local HTTP server) | POST body is the interpolated payload; non-2xx or network error → failed log and suspended |

## 3. End-to-end flows (at least 2)

They run through the real services wired together with real PostgreSQL, Redis and RabbitMQ, and stub only external APIs. See `integration-and-e2e.md`.

| # | Flow | Path | Must prove |
|---|---|---|---|
| E1 | **Stream goes live → notifications delivered** | signed `stream.online` POST → receiver → RPC channel info (Twitch stubbed) → `stream.events` → worker → `discord.notifications` message + webhook POST to a local stub | right destinations only (game filter, suspended/disabled skipped); payload interpolated; `notification_logs` rows written; duplicate message id → no second delivery; invalid signature → 403 and nothing published |
| E2 | **User sets up a notification → subscription lifecycle** | login → `POST api/twitch-notifications/discord` (Twitch EventSub create stubbed) → balance charged and subscription `pending` → signed verification callback → `verified` → `DELETE` notification → Twitch delete called, subscription removed, app cost released, no refund | billing, shared subscription reuse (a second notification for the same streamer does not create a new subscription), access checks (another user cannot delete it) |

Add more e2e flows when a new cross-service feature appears (e.g. YouTube ingestion, the bot `/add-destination` flow).
