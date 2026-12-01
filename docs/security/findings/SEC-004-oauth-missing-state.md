# SEC-004: OAuth flows have no `state` parameter (login CSRF / forced account linking)

| Severity | Likelihood | Impact | Confidence | Status | CWE | OWASP |
|---|---|---|---|---|---|---|
| Medium | Medium | Medium | Confirmed | Open | CWE-352 | A01:2021 / API2:2023 |

## Summary
The Discord login, Discord link and Twitch link authorize URLs are built without a `state` value, and the callbacks do not check one. The frontend callback pages (`xelar-front/src/app/auth/{discord,twitch}/callback`) pass on any `?code=` they receive. A link-vs-login intent flag in `localStorage` decides which call to make.

## Location
- `apps/api/src/modules/discord/services/discord-auth.service.ts:21-30` (`getDiscordAuthRedirectUri`, no `state`)
- `apps/api/src/modules/twitch/services/twitch-user-auth.service.ts:22-31` (`getAuthRedirectUri`, no `state`)
- `apps/api/src/modules/auth/controllers/auth.controller.ts` `discord/authorize`, `discord/link`, `twitch/link`
- Frontend: `xelar-front/src/app/auth/discord/callback/_content.tsx:35`, `xelar-front/src/app/auth/twitch/callback/_content.tsx:26`

## Threat scenario
1. **Attacker**: any user.
2. **Preconditions**: the victim opens a link chosen by the attacker.
3. **Steps**:
   - **Login CSRF.** The attacker starts a Discord authorization with their own account, stops before the callback, and sends the victim `https://<front>/auth/discord/callback?code=<attacker code>`. The victim is now signed in to the attacker's account and may link their own Twitch to it, or add credits and webhooks to it.
   - **Forced link.** The same trick on `/auth/twitch/callback` links the attacker's Twitch to the victim's account (`GET /api/auth/twitch/link`).
4. **Result**: account confusion, data planted in or leaked to the attacker's account, and Twitch personal subscriptions moved to the wrong owner.
5. **Detection**: none.

## Reference solution
- Generate a random `state` (32 bytes, base64url) per authorization.
- Bind it to the browser (an HttpOnly, SameSite=Lax cookie, or a short-lived Redis key `oauth:state:{state}` → `{intent, userId?}` with TTL 10 min). Redirect with `state=…`.
- On callback, the frontend sends `code` and `state`. The api consumes the Redis key atomically (`GETDEL`) and rejects a missing or mismatched value. Take the intent (login or link) from the stored state, not from `localStorage`.
- Add PKCE (`code_challenge` S256) where the provider supports it.
- Also change `GET /api/auth/twitch/link` to `POST`: it causes state changes.

## Alternatives considered
- Checking `Referer`/`Origin` only: unreliable, and the attack goes through the legitimate frontend anyway.

## Verification
- A callback without `state`, or with a reused `state`, gets 400.
- An e2e test of the full flow with a mocked provider.

## Rollout notes
This needs coordinated frontend and backend deploys. Ship the backend accepting a missing `state` first (with a warning log), then enforce it.

## References
[1] RFC 6749 §10.12 (CSRF, `state`) and RFC 9700 (OAuth 2.0 Security BCP) — https://www.rfc-editor.org/rfc/rfc9700 — not fetched in this session
[2] OWASP OAuth2 Cheat Sheet — https://cheatsheetseries.owasp.org/cheatsheets/OAuth2_Cheat_Sheet.html — not fetched in this session
