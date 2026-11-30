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
2. Verify `Twitch-Eventsub-Message-Signature` = `sha256=HMAC(secret, messageId + timestamp + rawBody)` with `timingSafeEqual`. Secret: Redis cache → `twitch_apps.webhook_secret` (decrypted).
3. By `Twitch-Eventsub-Message-Type`:
   - `webhook_callback_verification` → publish `twitch.subscriptions.verified {eventId}`, respond with `body.challenge`.
   - `revocation` → publish `twitch.subscriptions.revoked {eventId}`.
   - `notification` → dedup by message id; for `stream.online` call RPC `twitch.get-channel-info` (title, game; failure is tolerated) and publish `stream.events.online` (`IStreamOnlineMessage`). Other types are logged as unhandled.
4. Logs every step with a `clientId/eventId msg=` reference; client IP taken from `cf-connecting-ip` (Cloudflare) or `req.ip`.

## Gotchas

- See [known-issues.md](../known-issues.md): signature verification result is not awaited, and the listen port ignores `WEBHOOK_RECEIVER_PORT`.
- Dedup runs only for `notification` messages, after verification.
- Adding a new source: add a separate module/controller with its own verification and dedup key prefix; keep the receiver stateless and publish to a queue — do not call business logic here.
