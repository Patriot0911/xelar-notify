# SEC-015: Outbound webhook SSRF (checked: mitigated by Discord-only allow-list)

| Severity | Likelihood | Impact | Confidence | Status | CWE | OWASP |
|---|---|---|---|---|---|---|
| Info | Low | Low | Confirmed | Not applicable | CWE-918 | API7:2023 SSRF |

## Summary
The worker sends `fetch(n.webhookUrl)` to user-provided URLs. On create, `NotificationsService.detectWebhookType` accepts only `^https://discord\.com/api/webhooks/\d+/[\w-]+$`. On update, the URL is only changed for guild webhooks, after `validateDiscordWebhook`, which applies the same regex. No path lets a user store an arbitrary host, so SSRF to internal services is not possible today.

The remaining notes are minor:
- `fetch` follows redirects; Discord does not redirect webhooks.
- No timeout or response-size cap is set (`AbortSignal.timeout`).
- Updating a personal (non-guild) webhook's URL is silently ignored. That is a functional bug, not a security one.

## Location
`apps/api/src/modules/notifications/services/notifications.service.ts:10-15`, `apps/api/src/modules/discord/services/discord-webhook.service.ts:13-34`, `apps/notification-worker/src/handlers/stream-online.handler.ts:123-131`, `apps/api/src/modules/notifications/services/twitch-notifications.service.ts:273-281`.

## Threat scenario
None today. The risk returns if generic webhooks (non-Discord) are allowed.

## Reference solution (for when generic webhooks are added)
- Allow only `https`.
- Resolve DNS and block private, loopback, link-local and metadata ranges, and re-check after redirects. Better: set `redirect: 'error'` and pin the resolved IP.
- Apply `AbortSignal.timeout(5000)` and a response size cap.
- Send from an egress proxy.

## Verification
The regex unit tests reject `http://`, other hosts and userinfo tricks (`https://discord.com@evil/`).

## Rollout notes
None.

## References
[1] OWASP SSRF Prevention Cheat Sheet — https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html — not fetched in this session
