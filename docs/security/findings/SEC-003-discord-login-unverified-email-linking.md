# SEC-003: Discord login merges accounts by unverified email (account takeover)

| Severity | Likelihood | Impact | Confidence | Status | CWE | OWASP |
|---|---|---|---|---|---|---|
| High | Medium | High | Confirmed | Fixed (pending review) | CWE-287, CWE-640 | A07:2021 / API2:2023 |

## Summary
`authByDiscordCode` looks up the local user with `email = discordMe.email OR discordId = discordMe.id`. When it finds a user, it attaches the Discord id and issues a session for that user. It never checks Discord's `verified` flag; the mapper reads it, but nothing uses it. Email registration has no email verification either. Together these allow two attacks:
- **Takeover.** An attacker whose Discord account carries the victim's (unverified) email logs in as the victim.
- **Pre-account hijack.** An attacker registers by email with the victim's address. When the victim later logs in with Discord, the victim is merged into the attacker's account, whose password the attacker knows.

## Location
- `apps/api/src/modules/auth/services/auth.service.ts:67-85` (match by email, link, create session)
- `apps/api/src/modules/auth/services/auth.service.ts:224-233` (`linkDiscord` conflict check also uses the email)
- `apps/api/src/modules/discord/mappers/discord-auth.mapper.ts:12` (`verified` mapped, unused)
- `apps/api/src/modules/auth/services/auth.service.ts:127-145` (`registerByEmail`, no email ownership proof)

## Threat scenario
1. **Attacker**: anonymous user with a Discord account.
2. **Preconditions**: knows the victim's email; the victim has an email/password account (takeover). Or the victim has not signed up yet and `register-email` is enabled (pre-hijack).
3. **Steps (takeover)**: set the Discord account email to the victim's address without verifying it, then complete `GET /api/auth/discord/authorize?code=…`.
4. **Result**: a session for the victim's account. That gives access to balances, notifications, linked Twitch, and admin functions if the victim has roles. In the pre-hijack variant, the attacker keeps password access to the victim's merged account.
5. **Detection**: only `discordId` changing on an existing user. Nothing alerts on it.

## Evidence
```ts
where: [{ email: discordMe.email }, { discordId: discordMe.id }]
...
if (userData.discordId !== discordMe.id) userData.discordId = discordMe.id;   // silent re-link
```

## Applied fix (2026-12-01, pending review)
- `authByDiscordCode` (`apps/api/src/modules/auth/services/auth.service.ts`) looks the user up by `discordId` only and never re-links or merges.
- With no linked account, a **verified** Discord email that already belongs to another account → `409 Conflict` ("sign in with email and password, then link Discord in your profile settings"). No session, no write.
- An **unverified** Discord email is never matched or stored: a new account is created with `email = null`.
- `linkDiscord` conflicts only on the Discord id; the Discord email no longer blocks linking.
- Frontend: no change needed. The Discord callback page shows the API error message as is.
- Not done (separate work): email verification for `registerByEmail`. With no auto-merge, a pre-registered victim email can no longer hijack anything, but it can block that person from creating an account via Discord with the same verified email (they get the 409).
- Tests: `apps/api/src/modules/auth/services/auth.service.discord-login.spec.ts` (7 cases), see [verification report](../../verification/reports/2026-12-01-sec-003-sec-006.md).
- Manual: run the read-only audit from "Rollout notes" for accounts that were merged before the fix.

## Reference solution
- Look up by `discordId` only.
- Only consider an email match when `discordMe.verified === true` **and** the local account's email is verified.
- Even then, do not auto-merge. Require the user to log in to the existing account and link Discord from settings (`/discord/link`).
- Never overwrite an existing, different `discordId`.
```ts
let user = await repo.findOne({ where: { discordId: me.id } });
if (!user && me.email) {
  const byEmail = await repo.findOne({ where: { email: me.email } });
  if (byEmail) throw new ConflictException('Account exists — sign in with email and link Discord in settings');
}
if (!user) user = repo.create({ email: me.verified ? me.email : null, discordId: me.id, ... });
```
- Add email verification to `registerByEmail`, or block login on unverified emails.

## Alternatives considered
- Auto-merge only when Discord `verified` is true. That still leaves the pre-hijack path open as long as local emails are unverified.

## Verification
Unit tests on `authByDiscordCode`:
- an unverified Discord email that matches an existing user → 409, no session
- the same Discord id → logs in
- an existing user with a different `discordId` → no overwrite

## Rollout notes
- The frontend's Discord callback must handle the new 409 and show "sign in and link".
- Audit existing users whose `discord_id` was set on an account created by email. Read-only check: users with both `password` and `discord_id` set.

## References
[1] OWASP Authentication Cheat Sheet — https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html — not fetched in this session
[2] Discord OAuth2 user object (`verified`) — https://discord.com/developers/docs/resources/user#user-object — not fetched in this session
[3] Sudhodanan & Paverd, "Pre-hijacked accounts" (USENIX Security 2022) — third-party
