# Attack surface and assets

Load when: starting a review or mapping trust boundaries. Verify against code; this map can drift — if it does, note it and update `docs/` accordingly.

Architecture details: `docs/architecture.md`, `docs/messaging.md`, `docs/apps/*.md`.

## Entry points

| Entry point | Exposure | Auth | Primary risks |
|---|---|---|---|
| `webhook-receiver` `POST /twitch/:clientId/:eventId` | **Public internet** (behind Cloudflare) | HMAC signature per Twitch app | forged events, replay, DoS, log injection, secret lookup abuse |
| `api` HTTP `:API_PORT` (`api/...`) | Public | JWT access/refresh, RBAC permissions, guild access | broken access control (IDOR), privilege escalation via roles, auth/session flaws, mass assignment, injection, missing rate limits |
| `api` `api/public/*` | Public, unauthenticated | none | data leakage, cache poisoning, DoS |
| OAuth callbacks (Discord, Twitch) | Public | `code` exchange | missing `state` (CSRF/login CSRF), account takeover via email linking, open redirect |
| `api` TCP RPC `:API_TCP_PORT` | Docker network / `127.0.0.1` | **none** (trusts network) | anyone on the network can call `discord.*` handlers as any `discordId` |
| `discord-bot` TCP RPC `:BOT_TCP_PORT` | internal | none | same trust-the-network issue |
| Discord slash commands / interactions | Discord users | Discord user id, member permissions | authorization by Discord permissions, interaction spoofing (handled by Discord gateway) |
| RabbitMQ queues | internal | per-service users | message injection, over-broad permissions (api has `.*`) |
| Outgoing webhooks (worker `fetch`) | user-supplied URLs | — | **SSRF**, response handling, timeouts |
| Swagger `/api/docs` | non-production only | — | exposure if `NODE_ENV` misconfigured |

## Assets

- Twitch app `clientSecret`, `webhookSecret`, app tokens (encrypted in `twitch_apps`).
- User OAuth tokens (Discord, Twitch) on `users`; refresh-token hashes in `user_sessions`.
- `JWT_SECRET_*`, `ENCRYPTION_KEY`/`ENCRYPTION_SALT`, `DISCORD_TOKEN`, RabbitMQ/DB/Redis credentials (env).
- Balances (users, guilds) — financial-like integrity.
- Notification payloads and webhook URLs (Discord webhook URLs are bearer secrets).
- PII: emails, Discord ids, notification logs.

## Trust boundaries

Internet ↔ receiver/api; api ↔ Twitch/Discord APIs; services ↔ RabbitMQ/Redis/Postgres; bot ↔ api over unauthenticated TCP; user-controlled data (payload templates, webhook URLs, search strings) ↔ queries, HTTP clients, Discord messages.

## Known starting points

`docs/known-issues.md` (Security section) — confirm, rate and move each into the findings register.
