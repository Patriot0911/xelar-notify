# api — auth, roles, users

Read when: touching login/registration, JWT/sessions, account linking, RBAC, admin user management.

Modules: `apps/api/src/modules/auth`, `roles`, `users`.

## Authentication (`auth`)

| Endpoint (`api/auth/...`) | Guard | What it does |
|---|---|---|
| `POST login/email` | — | bcrypt check, blocked users rejected |
| `POST register/email` | `@Feature('register-email')` | creates user with balance 10 |
| `POST discord` → `GET discord/authorize?code=` | `@Feature('register-discord')` | Discord OAuth (`identify email guilds guilds.members.read connections`); finds user by `discordId` only, never by email (SEC-003). No linked account: if the Discord email is verified and already used by another account → 409 "sign in and link Discord in settings"; otherwise creates a user (balance 10) with the email only if Discord marks it verified |
| `POST refresh` | `JwtRefreshGuard` | rotates tokens within the same session |
| `POST refresh/discord` | access | refreshes Discord token if expired |
| `POST logout` | access | deletes session, blacklists access `jti` in Redis until expiry |
| `GET/PATCH me` | access | profile; password change requires the old one if a password exists |
| `GET sessions`, `DELETE sessions/:id` | access | list (expired ones are skipped) / revoke |
| `POST discord/link`, `DELETE discord/unlink` | access | link fails only if the Discord id is linked to another account (the Discord email is ignored, SEC-003); unlink requires a password to be set |
| `GET twitch` → `GET twitch/link?code=` | access for link | Twitch OAuth via the **internal** app (scopes `channel:read:subscriptions bits:read`); links streamer → user, enables personal subscriptions, migrates subscriptions to user token |
| `DELETE twitch/unlink` | access | downgrades subscriptions back to the pool, clears tokens |
| `PATCH twitch/authorization {enabled}` | access | toggles `allowPersonalSubscriptions` and migrates/downgrades |

### Tokens and sessions

- Access JWT payload: `{ use: 'access', sub, jti, sessionId, permissions[], roles[] }`; refresh: `{ use: 'refresh', sub, sessionId }`. Separate secrets and TTLs (`JWT_*`).
- Each login creates a `user_sessions` row with a bcrypt hash of the refresh token; the refresh strategy re-verifies the raw token against it.
- Permissions are **baked into the access token** at issue time — role changes apply on the next refresh.
- `JwtAccessStrategy` rejects blacklisted `jti`s (Redis).

## RBAC (`roles`, `auth/guards/permission.guard.ts`)

- `Permission`: `admin`, `read_apps`, `manage_apps`, `read_roles`, `manage_roles`.
- `@Permissions(a, b)` passes if the user has **any** of them.
- Roles have `rolePriority`. A user may create/edit/delete/assign only roles with priority **lower** than their own highest role, and may not edit users whose highest priority is equal or higher.
- Seed creates role `super admin` (priority 100, all permissions).

## Admin user management (`users`, `api/users`, `Permission.ADMIN`)

List/search users, view one, sessions (list/delete), set roles (priority rules above), block/unblock, set balance, list a user's bot/webhook notifications and logs.

## Rules of thumb

- Reuse `JwtAccessGuard` / `PermissionsGuard` / `@Permissions`; never trust ids from the body for the acting user — use `req.user.sub`.
- External OAuth tokens: store encrypted via `CryptoService`, refresh through `DiscordTokenService` / `TwitchUserTokenService`.
