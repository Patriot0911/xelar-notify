# Security findings register

The index of all security findings. One row per root cause; details are in `findings/SEC-NNN-*.md`. IDs are sequential and never reused. Sorted by severity, then ID.

| ID | Title | Severity | Confidence | Status | Area | Updated |
|---|---|---|---|---|---|---|
| [SEC-001](findings/SEC-001-eventsub-signature-not-awaited.md) | Twitch EventSub signature check not awaited (forged webhooks accepted) | Critical | Confirmed | Fixed (pending review) | webhook-receiver | 2026-12-01 |
| [SEC-003](findings/SEC-003-discord-login-unverified-email-linking.md) | Discord login merges accounts by unverified email (account takeover) | High | Confirmed | Fixed (pending review) | api / auth | 2026-12-01 |
| [SEC-006](findings/SEC-006-cross-guild-channel-idor.md) | Bot notifications can target any channel in any guild | High | Confirmed | Fixed (pending review) | api / notifications, discord-bot | 2026-12-01 |
| [SEC-002](findings/SEC-002-plaintext-oauth-tokens.md) | OAuth tokens stored in plaintext; `decrypt()` plaintext fallback | Medium | Confirmed | Fixed (pending review) | api / auth, libs/shared, database | 2026-12-01 |
| [SEC-004](findings/SEC-004-oauth-missing-state.md) | OAuth flows have no `state` (login CSRF / forced linking) | Medium | Confirmed | Open | api / auth, frontend | 2026-12-01 |
| [SEC-005](findings/SEC-005-refresh-token-hash-truncated.md) | Refresh-token rotation ineffective (bcrypt 72-byte truncation) | Medium | Confirmed | Open | api / auth | 2026-12-01 |
| [SEC-007](findings/SEC-007-template-json-injection-mentions.md) | Template interpolation JSON injection; no `allowed_mentions` | Medium | Confirmed | Open | notification-worker, discord-bot | 2026-12-01 |
| [SEC-008](findings/SEC-008-unauthenticated-tcp-rpc.md) | Unauthenticated TCP RPC trusts caller `discordId` | Medium | Needs verification | Open | api, discord-bot, libs/rpc | 2026-12-01 |
| [SEC-009](findings/SEC-009-no-rate-limiting-or-http-hardening.md) | No rate limiting, brute-force protection or security headers | Medium | Confirmed | Open | api, webhook-receiver | 2026-12-01 |
| [SEC-010](findings/SEC-010-cors-wildcard.md) | CORS `*` with `credentials: true` | Low | Confirmed | Open | api | 2026-12-01 |
| [SEC-011](findings/SEC-011-plaintext-secrets-in-redis.md) | Decrypted webhook secrets cached in Redis; Redis has no AUTH | Low | Confirmed | Open | webhook-receiver, libs/redis, infra | 2026-12-01 |
| [SEC-012](findings/SEC-012-rabbitmq-api-overbroad-permissions.md) | RabbitMQ `api` user has full permissions; no AMQP TLS | Low | Confirmed | Open | infra | 2026-12-01 |
| [SEC-013](findings/SEC-013-receiver-log-injection-unknown-app-dos.md) | Receiver log injection; unknown clientId costs a DB query | Low | Confirmed | Open | webhook-receiver | 2026-12-01 |
| [SEC-014](findings/SEC-014-encryption-key-management.md) | Encryption key strength / rotation | Low | Confirmed | Open | libs/shared, config | 2026-12-01 |
| [SEC-016](findings/SEC-016-internal-error-messages-leak.md) | Non-HTTP exception messages returned to clients | Low | Likely | Open | api | 2026-12-01 |
| [SEC-015](findings/SEC-015-outbound-webhook-ssrf.md) | Outbound webhook SSRF (mitigated by Discord-only allow-list) | Info | Confirmed | Not applicable | notification-worker | 2026-12-01 |
| [SEC-017](findings/SEC-017-receiver-eventid-not-bound.md) | Receiver path `eventId` not bound to signed subscription | Info | Confirmed | Open | webhook-receiver | 2026-12-01 |

Audit runs: [audits/2026-12-01-full.md](audits/2026-12-01-full.md).
