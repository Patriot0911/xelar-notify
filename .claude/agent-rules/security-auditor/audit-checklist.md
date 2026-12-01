# Audit checklist

Load when: performing a review. Cover the categories in scope; for each, record findings **and** "checked, no issue" notes so coverage is visible in the report.

Mapping: OWASP ASVS chapters / OWASP API Security Top 10 where relevant.

## 1. Authentication and sessions
- JWT: algorithm pinned, secrets strength/rotation, TTLs, `use` claim enforced, blacklist on logout, refresh rotation and reuse detection, session revocation on password change/block.
- Password hashing parameters (bcrypt cost), login brute-force protection, account enumeration in error messages.
- OAuth flows: `state` parameter, redirect URI fixed, PKCE where applicable, account linking by email (pre-account takeover), token storage encrypted.

## 2. Authorization
- Every route has the right guard; RBAC any-of semantics; role-priority rules on all role/user mutations.
- Object-level checks (IDOR) on every `:id` route: notifications, logs, sessions, guild resources.
- Guild access derivation (owner/admin/managerPermission), cache staleness after permission loss.
- RPC / internal handlers: what identity they trust from the caller, and whether network position alone is treated as authentication.

## 3. Input validation and injection
- `ValidationPipe` whitelist on all DTOs; `forbidNonWhitelisted`; nested DTO validation.
- TypeORM: raw SQL / string-built `where`, `orderBy` from user input, ILIKE escaping.
- User-controlled templates: how variables are interpolated (structure breaking, injection), and output-side controls such as Discord `allowed_mentions`.
- Log injection (headers, ids written to logs).

## 4. Webhooks (inbound and outbound)
- Inbound: signature verified and **awaited**, timing-safe compare, timestamp freshness / replay window, dedup before side effects, raw body handling, error codes.
- Outbound: SSRF (scheme/host allow-list, DNS rebinding, redirects, private IP ranges), timeouts, response size, retries.

## 5. Secrets and cryptography
- AES-GCM usage (IV length/uniqueness, key derivation via scrypt + static salt), key rotation story, plaintext fallbacks in `decrypt`.
- Secrets in logs, error messages, Swagger, git history (`git log -p` for `.env`-like files), Docker images/build args.

## 6. Transport, HTTP hardening, abuse
- CORS policy, security headers (helmet), cookie flags if any, HTTPS assumptions behind Cloudflare, trusted proxy / client IP handling.
- Rate limiting (auth, public, webhook endpoints), body size limits, pagination caps.

## 7. Messaging and internal services
- RabbitMQ per-user permissions (least privilege), vhost, TLS; Redis auth/ACL (configured and actually used by every client), Postgres exposure.
- TCP RPC authentication and binding addresses.

## 8. Infrastructure and supply chain
- Dockerfiles: non-root user, base image pinning, `npm install` vs `npm ci`, dev deps in runtime.
- `docker-compose.yml` port bindings; CI: action pinning by SHA, secrets usage, tests gating deploy.
- Dependencies: run `npm audit --omit=dev --json` (read-only) and check advisories for direct deps.

## 9. Privacy and data lifecycle
- PII in logs and `notification_logs`, retention, deletion on account removal, data returned by public endpoints.

## Useful read-only commands

`grep -rn` / Grep for patterns (`process.env`, `query(`, `fetch(`, `@Public`, `@UseGuards`), `npm audit --omit=dev`, `npm ls <pkg>`, `git log --oneline -- <path>`. Do not start services against real credentials.
