# api — auth, roles, users

Read when: touching login/registration, JWT/sessions, account linking, RBAC, admin user management.

Modules: `apps/api/src/modules/auth`, `roles`, `users`.

## Authentication (`auth`)

| Endpoint (`api/auth/...`) | Guard | What it does |
|---|---|---|
| `POST login/email` | — | bcrypt check, blocked users rejected |
| `POST register/email` | `@Feature('register-email')` | creates user with balance 10 |
| `POST discord/start` → `{url, state}`, then `GET discord/authorize?code=&state=` | `@Feature('register-discord')` | Discord OAuth (`identify email guilds guilds.members.read connections`); finds user by `discordId` only, never by email (SEC-003). No linked account: if the Discord email is verified and already used by another account → 409 "sign in and link Discord in settings"; otherwise creates a user (balance 10) with the email only if Discord marks it verified |
| `POST refresh` | `JwtRefreshGuard` | single-use rotation within the same session, see below |
| `POST refresh/discord` | access | refreshes Discord token if expired |
| `POST logout` | access | revokes the session (see *Session revocation*), blacklists the access `jti` |
| `GET/PATCH me` | access | profile; password change requires the old one if a password exists. Setting or changing the password revokes every **other** session of the user |
| `GET sessions`, `DELETE sessions/:id` | access | list (expired ones are skipped) / revoke (session revocation) |
| `POST discord/link/start` → `{url, state}`, then `POST discord/link {code, state}`; `DELETE discord/unlink` | access | link fails only if the Discord id is linked to another account (the Discord email is ignored, SEC-003); unlink requires a password to be set |
| `POST twitch/link/start` → `{url, state}`, then `POST twitch/link {code, state}` | access | Twitch OAuth via the **internal** app (scopes `channel:read:subscriptions bits:read`); links streamer → user, enables personal subscriptions, migrates subscriptions to user token |
| `DELETE twitch/unlink` | access | downgrades subscriptions back to the pool, clears tokens |
| `PATCH twitch/authorization {enabled}` | access | toggles `allowPersonalSubscriptions` and migrates/downgrades |

### Tokens and sessions

- Access JWT payload: `{ use: 'access', sub, jti, sessionId, permissions[], roles[] }`; refresh: `{ use: 'refresh', sub, sessionId, jti }` (its own random `jti`). Separate secrets and TTLs (`JWT_*`).
- Each login creates a `user_sessions` row whose `refresh_token_hash` is `sha256(refresh jti)`. `JwtRefreshStrategy` only checks signature, expiry, `use` and that `jti` is present; matching and rotation happen in `AuthService.refreshToken` (SEC-005):
  - match → new token pair, hash swapped with a compare-and-set on the old hash; `auth:refresh-rotated:{sessionId}:{oldHash}` is set for 60 s;
  - an older token of the session within those 60 s (e.g. two tabs refreshing at once) → 401, session kept;
  - any other mismatch → the session is deleted and a warning is logged → 401.
- Refresh tokens without `jti` (issued before this scheme) are refused; the user signs in again. The session's absolute expiry does not move on rotation.

### Session revocation

`SessionRevocationService` (auth module, exported) is the only way to end sessions. `revokeSessions(ids)` first sets `auth:session-revoked:{sessionId}` for the access-token TTL + 30 s, then deletes the rows; `revokeAllForUser(userId, exceptSessionId?)` does it for all of a user's sessions. `JwtAccessStrategy` refuses access tokens whose `sessionId` is marked, so revocation takes effect immediately instead of when the access token expires. Used by: logout, `DELETE sessions/:id`, password change (all other sessions), blocking a user (all sessions), admin session delete, refresh-token reuse detection. Don't delete `user_sessions` rows directly.

### OAuth `state` (SEC-004)

- Every OAuth flow starts with a `.../start` call that returns the provider URL and its `state`. `OAuthStateService` stores `auth:oauth-state:{state}` → `{provider, intent: login|link, userId}` for 10 min.
- The callback endpoint consumes it with `GETDEL` **before** exchanging the code; provider, intent and (for linking) the calling user must match, else 400. A state is usable once.
- Binding to the browser is the frontend's job: it keeps the state in `sessionStorage` and refuses a callback whose `state` differs (see `xelar-front/src/lib/oauth.ts`). Login vs link is decided by the stored state, not by the URL.
- Links shown outside the web app (bot `authUrl`) point to the frontend sign-in page (`DiscordAuthService.getSignInPageUrl()`, same origin as `DISCORD_REDIRECT_URI`), never to a provider URL, because a state must be started by the browser that completes it.
- Permissions are **baked into the access token** at issue time — role changes apply on the next refresh.
- `JwtAccessStrategy` rejects blacklisted `jti`s (Redis).

## RBAC (`roles`, `auth/guards/permission.guard.ts`)

- `Permission`: `admin`, `read_apps`, `manage_apps`, `read_roles`, `manage_roles`.
- `@Permissions(a, b)` passes if the user has **any** of them.
- Roles have `rolePriority`. A user may create/edit/delete/assign only roles with priority **lower** than their own highest role, and may not edit users whose highest priority is equal or higher.
- Seed creates role `super admin` (priority 100, all permissions).

## Admin user management (`users`, `api/users`, `Permission.ADMIN`)

List/search users, view one, sessions (list/delete — delete revokes), set roles (priority rules above), block/unblock (blocking revokes all of the user's sessions), set balance, list a user's bot/webhook notifications and logs.

## Rules of thumb

- Reuse `JwtAccessGuard` / `PermissionsGuard` / `@Permissions`; never trust ids from the body for the acting user — use `req.user.sub`.
- External OAuth tokens: store encrypted via `CryptoService`, refresh through `DiscordTokenService` / `TwitchUserTokenService`.
