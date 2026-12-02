# notification-worker

Read when: changing how events are matched to notifications, message templating/variables, delivery logging, or webhook dispatch.

**Role:** consumes stream events, fans out to every active notification of that subscription, logs each attempt.

## Layout

```
apps/notification-worker/src/
  main.ts                         RMQ microservice on queue stream.events (noAck: false — manual ack)
  notification-worker.module.ts   Config, Database, Queue (worker user), repositories
  handlers/stream-online.handler.ts
  interpolation.ts                buildStreamOnlineVars(), interpolatePayload()
```

## `StreamOnlineHandler` (`stream.events.online`)

1. Load `TwitchStreamerEventEntity` by `subscriptionId` with streamer, **active and not disabled** bot + webhook notifications, their guilds, and `webhook.webhookUrl` (explicit `addSelect`, the column is `select: false`). Unknown subscription → ack and drop.
2. Build template variables from the event + channel info + streamer avatar.
3. **Bot notifications:** game filter → interpolate payload → `emit` to `discord.notifications` → save a `notification_logs` row (`sent`, or `failed` if the emit threw).
4. **Webhook notifications:** game filter → `fetch` POST in parallel (`Promise.allSettled`) → log each; every failed one (network error or non-2xx) is set to `suspended` immediately.
5. Ack on success; on an unexpected error `nack` with requeue.

## Template variables

`streamerName`, `streamerLogin`, `streamerId`, `streamType`, `startedAt`, `startedAtTimestamp` (unix seconds), `streamUrl`, `thumbnailUrl` (1280×720 preview), `avatarUrl`, `streamTitle`, `gameName`, `gameId`.

Syntax `${name}`; unknown names are left as-is. Interpolation (`interpolateTemplate` from `@libs/shared`) walks the payload and replaces placeholders inside string values only, so values with quotes, backslashes or newlines (stream titles) can't break the payload; object keys are not interpolated. The bot's preview uses a separate copy of sample values (`discord-bot/.../preview-vars.ts`) — keep both in sync when adding variables.

## Gotchas

- "Sent" for bot notifications means *queued for the bot*; actual Discord failures are reported back by the bot via RPC `discord.notifications.suspend`, which writes a `failed` log.
- Only `stream.online` is handled. A new event type needs: a queue pattern, a payload type, a handler here, a variables builder, and receiver forwarding.
- Requeue on error can re-deliver to destinations already processed in that run (no per-destination idempotency).
