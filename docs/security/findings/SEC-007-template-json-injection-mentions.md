# SEC-007: Template interpolation injects raw strings into JSON; no `allowed_mentions`

| Severity | Likelihood | Impact | Confidence | Status | CWE | OWASP |
|---|---|---|---|---|---|---|
| Medium | Medium | Medium | Confirmed | Open | CWE-74, CWE-116 | A03:2021 Injection |

## Summary
`interpolatePayload` runs `JSON.stringify(payload)`, replaces each `${var}` with the raw variable value, and then calls `JSON.parse`. The values are not JSON-escaped. They include streamer-controlled data: `streamTitle`, `gameName`, and (before the SEC-001 fix) every forged `event` field. Two things follow:
- A `"` or `\` in a stream title breaks parsing. The worker throws, and delivery to all destinations of that event fails or is retried.
- A crafted title can inject JSON members, for example `x","content":"@everyone …` or `allowed_mentions` overrides.

Neither the bot `channel.send()` nor the Discord webhook payload sets `allowed_mentions`, so mentions in titles such as `@everyone`, `<@&role>` or `<@user>` are delivered as real pings.

## Location
- `apps/notification-worker/src/interpolation.ts:24-30`
- `apps/api/src/modules/notification-payload/services/discord-payload.service.ts:41-47` (same pattern)
- `apps/discord-bot/src/modules/notifications/handlers/send-notification.handler.ts:32` (no `allowedMentions`)
- `apps/notification-worker/src/handlers/stream-online.handler.ts:125-130` (webhook body)

## Threat scenario
1. **Attacker**: a Twitch streamer whom other users follow through Xelar. Before SEC-001, also anyone on the internet.
2. **Steps**: set the stream title to `hi @everyone` (mention abuse), or to `a","embeds":[{"title":"Free nitro","url":"https://phish"}],"x":"` (structure injection), then go live.
3. **Result**: mass pings or spoofed content in every subscribed Discord channel. A title with an unbalanced `"` causes a DoS of that event's deliveries.
4. **Detection**: `notification_logs.requestPayload` stores the result, and parse errors show up in worker logs.

## Reference solution
Interpolate on the object tree, never on serialized JSON. Then enforce mention policy:
```ts
function interpolate(value: unknown, vars: Record<string,string>): unknown {
  if (typeof value === 'string') return value.replace(/\$\{(\w+)\}/g, (_, k) => vars[k] ?? `\${${k}}`);
  if (Array.isArray(value)) return value.map(v => interpolate(v, vars));
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, interpolate(v, vars)]));
  return value;
}
```
- Set `allowed_mentions` server-side and override whatever the user sends. For the bot: `{ allowedMentions: { parse: [] , roles: <explicit ids from template>, users: [] } }`. For Discord webhooks: `allowed_mentions: { parse: [] }`.
- If owners need mentions, allow them only from the owner-authored template, never from variables. Escape `@` in variable values (`@​`).
- Apply length limits after interpolation: content 2000, embed fields as in the zod schema.

## Alternatives considered
JSON-escaping the values (`JSON.stringify(v).slice(1,-1)`) before substitution. This fixes injection, but string-level templating stays fragile.

## Verification
Unit tests with titles containing `"`, `\`, `@everyone` and `${streamTitle}`. The output must have the same structure as the template and `allowed_mentions.parse` must be empty.

## Rollout notes
Behaviour change: an `@everyone` written by the owner in a template stops pinging unless it is explicitly allowed. Communicate this to users.

## References
[1] Discord API, Allowed Mentions object — https://discord.com/developers/docs/resources/message#allowed-mentions-object — not fetched in this session
[2] OWASP Injection Prevention Cheat Sheet — https://cheatsheetseries.owasp.org/cheatsheets/Injection_Prevention_Cheat_Sheet.html — not fetched in this session
