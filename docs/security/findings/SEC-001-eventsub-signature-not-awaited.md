# SEC-001: Twitch EventSub signature check not awaited (forged webhooks accepted)

| Severity | Likelihood | Impact | Confidence | Status | CWE | OWASP |
|---|---|---|---|---|---|---|
| Critical | High | High | Confirmed | Fixed (pending review) | CWE-345, CWE-347, CWE-294 | A07:2021 / API2:2023 |

## Summary
`TwitchSecretService.verify()` is `async`, but the receiver controller called it without `await`. The returned Promise is always truthy, so `if (!isValid)` never rejected anything: every POST to the public `webhook-receiver` was treated as a genuine Twitch message. There was also no timestamp freshness check, dedup only covered `notification` messages, a failed check returned HTTP 200, and an unknown `clientId` became an unhandled 500.

## Location
- `apps/webhook-receiver/src/modules/twitch-receiver/controllers/twitch-receiver.controller.ts:43` (before the fix): `const isValid = this.twitchSecretService.verify(...)` with no `await`
- `apps/webhook-receiver/src/modules/twitch-receiver/services/twitch-secret.service.ts:27` (before the fix): unknown app → `InternalServerErrorException`; no timestamp check
- Grep: no other inbound signature checks exist (Discord interactions arrive over the gateway, not over HTTP).

## Threat scenario
1. **Attacker**: anonymous internet user.
2. **Preconditions**: knows the URL shape `POST /twitch/:clientId/:eventId`. Our `twitch_streamer_events.id` UUIDs appear in callback URLs registered with Twitch. A valid `clientId` is public (it is in OAuth URLs). Any non-empty JSON body is enough.
3. **Steps**: send `Twitch-Eventsub-Message-Type: notification` with a fabricated `stream.online` body for any `broadcaster_user_id` (or `revocation` / `webhook_callback_verification` for any `eventId`). Repeat with new message ids.
4. **Result**: notifications fan out to every Discord channel and webhook subscribed to that streamer. That means spam in the platform's name to many servers and log/credit usage. Attacker-controlled `event` fields (`broadcaster_user_login`, etc.) flow into templates (see SEC-007). A forged `revocation` flips a subscription to revoked and a forged verification flips it to enabled, which corrupts subscription state.
5. **Detection**: the logs say `[verified] signature=ok` for forged requests, so nothing distinguishes them.

## Evidence
```ts
const isValid = this.twitchSecretService.verify(clientId, messageId, timestamp, req.rawBody, signature);
if (!isValid) { ... return { status: 'invalid signature' }; }   // never taken: isValid is a Promise
```

## Reference solution (applied)
- The controller `await`s verification and throws `403 Forbidden` unless the result is `Valid`. That check comes before dedup, queue publishing or any other side effect.
- `TwitchSecretService.verify()` now returns a `TwitchVerificationResult` enum instead of throwing:
  - it requires `Twitch-Eventsub-Message-Id`, `-Timestamp` and a well-formed `sha256=<64 hex>` signature
  - it rejects messages older than 10 minutes or more than 60 s in the future (Twitch replay guidance)
  - an unknown or undecryptable app returns `UnknownApp`, which becomes a 403
  - the HMAC runs over the raw bytes `id + timestamp + rawBody`, with an explicit length check before `crypto.timingSafeEqual`
- Dedup by message id now applies to every message type, after verification and before side effects. A duplicate `webhook_callback_verification` still gets its challenge back, because Twitch retries with the same id, but nothing is published again.
- When forwarding fails, the dedup key is released so that the Twitch retry is processed rather than dropped. Queue `emit`s in `TwitchReceiverService` are now awaited (this also fixes part of known issue C7).

Changed files:
`apps/webhook-receiver/src/modules/twitch-receiver/controllers/twitch-receiver.controller.ts`,
`.../services/twitch-secret.service.ts`, `.../services/twitch-dedup.service.ts`, `.../services/twitch-receiver.service.ts`.

## Alternatives considered
- A Nest guard that verifies the signature: cleaner layering, but it needs raw-body access and secret lookup inside a guard. The controller change was the smallest correct fix. A guard is worth adding when a second source (YouTube WebSub) arrives.
- Return 200 on a bad signature (old behaviour): this hides attacks and goes against Twitch guidance, which asks for a 4xx.

## Defense in depth
- Rate limit the receiver per IP at Cloudflare/WAF (SEC-009).
- Negative-cache unknown `clientId`s for a short time, so that random ids do not each cost a DB query (SEC-013).
- Bind the path `eventId` to the signed `body.subscription.id` (via `twitch_streamer_events.subscription_id`). The signature does not cover the URL (SEC-017).

## Verification
- `twitch-secret.service.spec.ts`: valid, wrong secret, modified body, missing or malformed headers, stale or future timestamp, unknown app, undecryptable secret.
- `twitch-receiver.controller.spec.ts`: every non-valid result gives a 403 with no dedup or publish. A pending verification is not acted on. Duplicate handling works. The dedup key is released on failure.
- Manual check (local dev only): `curl -X POST localhost:3001/twitch/<clientId>/<eventId> -H 'Content-Type: application/json' -d '{}'` now returns 403.

## Rollout notes
- No schema change. Deploy `webhook-receiver`.
- Behaviour change: invalid requests now get 403 instead of 200. Twitch only sends signed requests, so real traffic is not affected.
- Clock: the receiver host must be NTP-synced (10-minute window).
- Manual step: review logs from before the deploy for `[verified]` lines from non-Twitch IPs, to see whether anyone exploited this. Consider re-validating subscription statuses against Twitch (`GET /eventsub/subscriptions`) in case forged revocations or verifications changed them.

## References
[1] Twitch: Handling webhook events, verifying the event message — https://dev.twitch.tv/docs/eventsub/handling-webhook-events/ — not fetched in this session (static audit); re-check before closing
[2] OWASP ASVS 5.0, V4/V10 (webhook authenticity) and OWASP Cheat Sheet "Webhook security" — https://cheatsheetseries.owasp.org/ — not fetched in this session
[3] CWE-347 Improper Verification of Cryptographic Signature — https://cwe.mitre.org/data/definitions/347.html
