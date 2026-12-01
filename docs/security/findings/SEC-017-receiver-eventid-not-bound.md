# SEC-017: Receiver path `eventId` is not bound to the signed subscription

| Severity | Likelihood | Impact | Confidence | Status | CWE | OWASP |
|---|---|---|---|---|---|---|
| Info | Low | Low | Confirmed | Open | CWE-345 | — |

## Summary
The HMAC covers `messageId + timestamp + body` but not the URL. After the SEC-001 fix, the remaining gap is this: a captured genuine message, re-sent within the 10-minute window to a different `/:clientId/:eventId` that shares the same app secret, would be accepted, for example to flip another event's status with a `revocation`. Dedup by message id now blocks re-sends of the same message id, which makes this practically unexploitable. Capturing Twitch traffic also requires breaking TLS.

## Location
`apps/webhook-receiver/src/modules/twitch-receiver/controllers/twitch-receiver.controller.ts` (`eventId` used as is for `verified` and `revoked`).

## Threat scenario
Theoretical. It needs a captured, signed Twitch message.

## Reference solution
In the api's `verified`/`revoked` handlers (or in the receiver payload), also pass `body.subscription.id` and check that it equals `twitch_streamer_events.subscription_id` for `eventId`.

## Verification
Unit test: a mismatched subscription id is ignored.

## Rollout notes
None.

## References
[1] Twitch EventSub webhook docs — https://dev.twitch.tv/docs/eventsub/handling-webhook-events/ — not fetched in this session
