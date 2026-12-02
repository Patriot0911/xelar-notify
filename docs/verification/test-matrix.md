# Test matrix

Coverage of the mandatory baseline (`.claude/agent-rules/test-verifier/baseline.md`), maintained by `test-verifier`.

Status: `covered` · `partial` · `missing` · `unreviewed` (a test file exists, but the verifier has not yet checked it against the baseline).

## Unit (critical parts)

| # | Area | Test file(s) | Status | Last run |
|---|---|---|---|---|
| U1 | Encryption | `libs/shared/src/modules/crypto/services/crypto.service.spec.ts` | unreviewed | 2026-12-01 pass (no env, `env -i … npx jest --ci`, 5/5 suites, 38/38 tests) |
| U2 | EventSub signature | `apps/webhook-receiver/src/modules/twitch-receiver/services/twitch-secret.service.spec.ts` | unreviewed | 2026-12-01 pass (no env, `env -i … npx jest --ci`, 5/5 suites, 38/38 tests) |
| U3 | Receiver dedup and branching | `apps/webhook-receiver/src/modules/twitch-receiver/controllers/twitch-receiver.controller.spec.ts` | unreviewed | 2026-12-01 pass (no env, `env -i … npx jest --ci`, 5/5 suites, 38/38 tests) |
| U4 | Template interpolation | `libs/shared/src/utils/interpolate-template.spec.ts` (`interpolateTemplate`, used by the worker and `DiscordPayloadService`; `buildStreamOnlineVars` not covered) | partial | 2026-12-02 pass (no env, `env -i … npx jest --ci`, 14/14 suites, 119/119 tests) |
| U5 | Game filter and dispatch selection | — | missing | — |
| U6 | Billing | — | missing | — |
| U7 | Guild access | `apps/api/src/modules/notifications/services/twitch-notifications.service.channel.spec.ts` (notification update access and channel-to-guild binding only; `DiscordGuildAccessService` itself is not covered) | partial | 2026-12-02 pass (no env, `env -i … npx jest --ci`, 14/14 suites, 119/119 tests) |
| U8 | RBAC | — | missing | — |
| U9 | JWT strategies | `apps/api/src/modules/auth/services/auth.service.refresh.spec.ts` (refresh strategy and refresh rotation), `session-revocation.service.spec.ts` (access strategy: revoked session; blacklist path not covered) | partial | 2026-12-01 pass (no env, 12/12 suites, 97/97 tests) |
| U10 | Payload validation | `apps/api/src/modules/notification-payload/services/discord-payload.service.spec.ts` (bot and webhook schemas: valid payloads, stripping of keys outside the schema, rejections); `twitch-notifications.service.channel.spec.ts` (the sanitized payload is what gets stored, bot create/update) | covered | 2026-12-02 pass (no env, `env -i … npx jest --ci`, 14/14 suites, 119/119 tests) |

## Integration (external APIs)

| # | External API | Test file(s) | Status | Last run |
|---|---|---|---|---|
| I1 | Twitch Helix and EventSub management | — | missing | — |
| I2 | Twitch OAuth (app and user) | — | missing | — |
| I3 | Twitch EventSub inbound contract | — | missing | — |
| I4 | Discord OAuth and REST | — | missing | — |
| I5 | Discord delivery | — | missing | — |
| I6 | Outgoing webhooks | — | missing | — |

## End-to-end flows

| # | Flow | Test file(s) | Status | Last run |
|---|---|---|---|---|
| E1 | Stream goes live → notifications delivered | — | missing | — |
| E2 | User sets up a notification → subscription lifecycle | — | missing | — |

## Other tests (outside the baseline)

| Test file | Covers | Status |
|---|---|---|
| `apps/api/src/modules/auth/services/auth.service.tokens.spec.ts` | OAuth tokens encrypted on write (SEC-002) | unreviewed. 2026-12-01 pass (no env, 3/3) **without** the `@libs/config` mock, which was removed after the api services switched to `@libs/config/configs` (see failures.md, [report](reports/2026-12-01-libs-config-imports.md)) |
| `libs/database/src/__tests__/encrypt-stored-tokens.migration.spec.ts` | `EncryptStoredTokens` data migration | unreviewed. 2026-12-01 pass (no env) |
| `apps/api/src/modules/auth/services/auth.service.discord-login.spec.ts` | Discord login never merges accounts by email (SEC-003) | covered. 2026-12-01 pass (no env, 7/7) |
| `apps/discord-bot/src/modules/notifications/handlers/send-notification.handler.spec.ts` | Bot refuses to post outside the notification guild (SEC-006) | covered. 2026-12-01 pass (no env, 3/3) |
| `apps/api/src/modules/auth/services/oauth-state.service.spec.ts` | OAuth state is single-use and bound to provider, intent and user (SEC-004) | covered. 2026-12-01 pass (no env, 9/9) |
| `apps/api/src/modules/auth/controllers/auth.controller.oauth.spec.ts` | OAuth start endpoints issue a state; callbacks consume it before using the code (SEC-004) | covered. 2026-12-01 pass (no env, 7/7) |
| `apps/api/src/modules/auth/services/session-revocation.service.spec.ts` | Sessions end immediately on logout/revoke, password change (others) and block (all); access tokens of revoked sessions refused | covered. 2026-12-01 pass (no env, 13/13) |
| `apps/discord-bot/test/app.e2e-spec.ts` | Nest scaffold, not meaningful | to replace |

## Infrastructure gaps

- Only `npm test` (`jest`) exists. The `test:unit`, `test:integration` and `test:e2e` scripts, the integration and e2e jest configs, the root `test/` helpers and a test compose setup don't exist yet.
- CI runs no tests (`.github/workflows/deploy.yml`).
