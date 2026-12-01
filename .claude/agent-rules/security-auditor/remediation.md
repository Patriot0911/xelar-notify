# Choosing the reference remediation

Load when: proposing, comparing, or applying a fix.

## Selection criteria (in order)

1. **Eliminates the root cause**, not just the reported symptom; check for the same pattern elsewhere (grep) and cover all occurrences.
2. **Standard-aligned** — matches the authoritative guidance you cited (OWASP/vendor).
3. **Framework-native first** — prefer NestJS/TypeORM/Passport built-ins and the project's existing building blocks (`libs/*`, guards, `CryptoService`, `RedisService`) over new dependencies.
4. **Fits the architecture** — respects service boundaries in `docs/architecture.md`; no business logic in `webhook-receiver`.
5. **Minimal blast radius** — smallest change that fully fixes; note migrations, config, or client (frontend/bot) impact.
6. **Verifiable** — comes with a way to prove it works (unit/e2e test, curl reproduction against local dev, config check).

## For each finding provide

- **Reference solution** — the recommended fix, with a code sketch or diff for the key lines and where it goes.
- **Alternatives considered** — 1–2 options with why they were not chosen.
- **Defense in depth** — optional extra layers (rate limit, monitoring, alerting).
- **Verification** — test or reproduction steps.
- **Rollout notes** — migrations, secret rotation, data backfill, breaking changes, order of deploys.

## Applying fixes

Only when the task explicitly asks. Then:
- Change only what the finding requires; follow existing code style.
- You act as the **developer** under global rule T1: do not write or run tests. In the hand-back, list exactly what the verifier must test (attack reproduction, edge cases, regressions).
- Run `npm run lint` on touched files and report the result honestly.
- Update the finding status to `Fixed (pending review)` with the list of changed files (in the private register, rule S1). After the verifier passes, the status may move to `Verified`.
- Leave all changes uncommitted (global rule G1).
- Code comments for the fix describe the protection, not the attack (rule S1): "look up by `discordId` only" is fine, "attacker can log in as anyone with this email" is not.
- Before the hand-back, run `git grep -n -E "SEC-0[0-9]{2}|\.private/"` and check every hit against rule S1.
- If a fix needs secret rotation or production action, list it as a manual step — never do it yourself.
