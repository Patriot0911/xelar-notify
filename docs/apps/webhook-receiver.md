# webhook-receiver

Read when: changing how Twitch EventSub calls are received, verified or forwarded, or adding a new inbound webhook source (e.g. YouTube WebSub).

**Role:** the only public ingestion endpoint. Verifies, deduplicates and forwards; holds no business logic.

## Layout

```
apps/webhook-receiver/src/
  main.ts                      Nest HTTP app with rawBody: true, listens on process.env.port ?? 3001
  webhook-receiver.module.ts   Config, Database (TwitchAppEntity only), Crypto, Redis, Queue (receiver user), Rpc (→ api)
  modules/twitch-receiver/
    controllers/twitch-receiver.controller.ts   POST /twitch/:clientId/:eventId
    services/
      twitch-secret.service.ts        HMAC-SHA256 verification
      twitch-secret-cache.service.ts  decrypted secret cache in Redis (4 h)
      twitch-dedup.service.ts         SET NX twitch:webhook:log:{messageId} (20 min)
      twitch-receiver.service.ts      publish to RabbitMQ, enrich via RPC
```

## Request handling

`POST /twitch/:clientId/:eventId` — `clientId` selects the Twitch app (webhook secret); `eventId` is our `twitch_streamer_events.id`.

1. Reject if raw body or params are missing.
2. `await TwitchSecretService.verify()` → `TwitchVerificationResult`. Anything other than `Valid` → **403**, with no side effects. Checks:
   - `Twitch-Eventsub-Message-Id`, `-Timestamp` and a `sha256=<64 hex>` signature are all present
   - the timestamp is at most 10 min old and at most 60 s in the future (replay window)
   - the secret is known: Redis cache → `twitch_apps.webhook_secret` (decrypted; an unknown or undecryptable secret becomes `UnknownApp`)
   - `HMAC-SHA256(secret, messageId + timestamp + rawBody)` matches, compared with a length check and `timingSafeEqual`
3. Dedup **every** message type: `SET NX twitch:webhook:log:{messageId}` (20 min). Then by `Twitch-Eventsub-Message-Type`:
   - `webhook_callback_verification` → if new, publish `twitch.subscriptions.verified {eventId}`. Always respond with `body.challenge` (Twitch retries with the same id).
   - duplicate (other types) → `{status: 'duplicate'}`.
   - `revocation` → publish `twitch.subscriptions.revoked {eventId}`.
   - `notification` → for `stream.online`, call RPC `twitch.get-channel-info` (title, game; a failure is tolerated) and publish `stream.events.online` (`IStreamOnlineMessage`). Other types are logged as unhandled.
   - If a publish fails, the dedup key is released so the Twitch retry is processed.
4. Logs every step with a `clientId/eventId msg=` reference; client IP taken from `cf-connecting-ip` (Cloudflare) or `req.ip`.

## Gotchas

- See [known-issues.md](../known-issues.md): the listen port ignores `WEBHOOK_RECEIVER_PORT`.
- Security: [SEC-001](../security/findings/SEC-001-eventsub-signature-not-awaited.md) (fixed). Open: SEC-011 (decrypted secret cached in Redis), SEC-013, SEC-017.
- Verification must stay awaited and come before any side effect; covered by `twitch-receiver.controller.spec.ts`.
- Adding a new source: add a separate module/controller with its own verification and dedup key prefix; keep the receiver stateless and publish to a queue — do not call business logic here.
