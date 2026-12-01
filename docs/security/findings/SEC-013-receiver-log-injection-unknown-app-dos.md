# SEC-013: Receiver logs unsanitized headers/params; unknown clientId costs a DB query

| Severity | Likelihood | Impact | Confidence | Status | CWE | OWASP |
|---|---|---|---|---|---|---|
| Low | Medium | Low | Confirmed | Open | CWE-117, CWE-400 | A09:2021 |

## Summary
The receiver logs `clientId`, `eventId`, `Twitch-Eventsub-Message-Id` and `-Type` straight from the request, before verification. Values containing CR/LF or very long strings can forge log lines or bloat logs. For each unknown `clientId`, `TwitchSecretService` checks Redis and then queries Postgres; there is no negative cache, so random clientIds turn into one DB query per request.

## Location
`apps/webhook-receiver/src/modules/twitch-receiver/controllers/twitch-receiver.controller.ts:32-36`, `.../services/twitch-secret.service.ts` (`getSecret`).

## Threat scenario
An anonymous attacker floods `POST /twitch/<random>/<random>` with newline-laden headers. The result is misleading log entries and extra DB load. The SEC-001 fix still rejects these requests with 403, but only after the lookup.

## Reference solution
- Validate the shape of the path params before logging or lookup: `clientId` against `/^[a-z0-9]{1,64}$/`, `eventId` with `ParseUUIDPipe`.
- Sanitize logged header values: strip control characters and truncate to 128 characters.
- Cache unknown clientIds negatively in Redis or in memory for 60 s.

## Verification
Unit test: a non-UUID `eventId` returns 400 without any lookup. A logged value containing `\n` is escaped.

## Rollout notes
None.

## References
[1] OWASP Logging Cheat Sheet — https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html — not fetched in this session
