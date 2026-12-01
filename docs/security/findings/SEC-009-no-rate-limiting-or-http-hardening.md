# SEC-009: No rate limiting, brute-force protection or security headers

| Severity | Likelihood | Impact | Confidence | Status | CWE | OWASP |
|---|---|---|---|---|---|---|
| Medium | High | Low | Confirmed | Open | CWE-307, CWE-770 | API4:2023 Unrestricted Resource Consumption |

## Summary
No throttling is configured anywhere: there is no `@nestjs/throttler` and grep finds no `Throttle`. That covers `POST /api/auth/login/email` (bcrypt cost 12 per attempt, so it is also a CPU DoS vector), `register/email`, the `api/public/*` endpoints and the receiver. No account lockout exists, `helmet` is not used, and the receiver has no explicit body size limit (Express defaults to 100 kB for JSON).

## Location
`apps/api/src/main.ts` (no throttler/helmet), `apps/webhook-receiver/src/main.ts`, `apps/api/src/modules/auth/controllers/auth.controller.ts:53-65`.

## Threat scenario
An anonymous attacker runs credential stuffing against `login/email` (one error message for both cases, so there is no user enumeration, but no limit either). The same attacker can saturate api CPU with parallel bcrypt compares, or flood the receiver with requests for unknown clientIds. Each one costs a DB query (SEC-013).

## Reference solution
- Add `@nestjs/throttler` (v6, compatible with Nest 11) with a Redis storage, so limits are shared across replicas:
  - global default (for example 100 requests/min per IP)
  - strict limits on `login`, `register` and `refresh` (5–10/min per IP and per email)
- Take the client IP from `cf-connecting-ip` only when the request really comes from Cloudflare (`app.set('trust proxy', …)` plus Cloudflare IP ranges).
- Add a Cloudflare WAF rate-limit rule on `/twitch/*`.
- Add `helmet()` to the api.

## Verification
An e2e test: the 11th login within a minute returns 429.

## Rollout notes
Adds the throttler dependency. Confirm the trusted-proxy setup so all users do not share one IP bucket.

## References
[1] NestJS Rate limiting — https://docs.nestjs.com/security/rate-limiting — not fetched in this session
[2] OWASP Authentication Cheat Sheet (login throttling) — not fetched in this session
