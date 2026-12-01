# SEC-002: OAuth tokens stored in plaintext; `decrypt()` silently passes plaintext through

| Severity | Likelihood | Impact | Confidence | Status | CWE | OWASP |
|---|---|---|---|---|---|---|
| Medium | Low | High | Confirmed | Fixed (pending review) | CWE-312, CWE-311 | A02:2021 Cryptographic Failures |

## Summary
Several write paths stored Discord user tokens in `users` unencrypted, while others encrypted them:
- Discord login (new and existing users) stored `discord_access_token` and `discord_refresh_token` in plaintext.
- Discord link stored a plaintext access token (and never stored the refresh token or expiry, so the link was not usable either).
- Only the refresh flows encrypted tokens.

`CryptoService.decrypt()` returned any value without the `enc:` prefix unchanged, which hid the problem. `encrypt()` skipped any value starting with `enc:`, even plaintext. One dead helper (`DiscordApiBaseService.getUserDiscordAccessToken`) returned the stored token without decrypting it.

Twitch user tokens and `twitch_apps` secrets were already encrypted on every application path. Rows created by hand, by older code, or by seed scripts may still be plaintext.

## Location
- `apps/api/src/modules/auth/services/auth.service.ts:82-83, 91-93` (Discord login), `:237` (Discord link) — before the fix
- `libs/shared/src/modules/crypto/services/crypto.service.ts` `decrypt()` / `encrypt()` prefix shortcuts — before the fix
- `apps/api/src/modules/discord/services/discord-api-base.service.ts:25` — returned the stored value as is (unused)
- Columns: `users.discord_access_token`, `users.discord_refresh_token`, `users.twitch_access_token`, `users.twitch_refresh_token`, `twitch_apps.client_secret`, `twitch_apps.webhook_secret`, `twitch_apps.access_token`

## Threat scenario
1. **Attacker**: anyone with read access to DB data. Examples: a leaked `pg_dump` or volume backup, a compromised DB credential, a future SQL injection, or an insider.
2. **Preconditions**: read access to `users`.
3. **Steps**: read the Discord access and refresh tokens, then call the Discord API as each user with scopes `identify email guilds guilds.members.read connections`. The refresh tokens keep that access alive.
4. **Result**: user impersonation on Discord (within the granted scopes) and exposure of PII (email, guild list, connections) for every Discord-login user.
5. **Detection**: none in the app. Discord-side use would not show up in our logs.

## Evidence
```ts
userData.discordAccessToken = accessToken;          // plaintext
...
if (!this.isEncrypted(ciphertext)) return ciphertext; // decrypt(): plaintext fallback
```

## Reference solution (applied)
- **Single crypto primitive.** `libs/shared/src/modules/crypto/aes-gcm.ts` holds the dependency-free AES-256-GCM functions: `deriveEncryptionKey`, `encryptValue`, `decryptValue`, `isEncryptedValue`. The format is unchanged: `enc:` + base64(iv16 | tag16 | ct). `CryptoService` and the migration both use it.
- **Strict `decrypt()`.** It throws on anything that is not an encrypted envelope or fails the GCM tag check. There is no plaintext fallback any more, and the unused `skipEncryptionCheck` flags were removed.
- **Idempotent `encrypt()`.** It now checks the envelope shape (prefix, valid base64, length > iv+tag) instead of the bare prefix. A plaintext value that only starts with `enc:` gets encrypted.
- **Key material check.** The constructor fails fast when `ENCRYPTION_KEY` or `ENCRYPTION_SALT` is empty.
- **Write paths.** Every token write path in `AuthService` (Discord login for new and existing users, Discord link) now encrypts. Discord link also stores the encrypted refresh token and the expiry. Discord unlink also clears `discord_token_expires_at`. `DiscordApiBaseService.getUserDiscordAccessToken` now decrypts.
- **Receiver.** A secret that cannot be decrypted is treated as an unknown app (403), not a 500.
- **Migration `EncryptStoredTokens1783500000000`** (`libs/database/src/migrations/1783500000000-encrypt-stored-tokens.ts`):
  - encrypts every non-empty plaintext value in the 7 columns above
  - is idempotent: envelopes are skipped
  - test-decrypts each existing envelope and aborts (rolling back the transaction) if it was made with a different key
  - its `down()` is intentionally a no-op: rolling back to older code still works, because that code can read envelopes.

Read and write paths covered (grep `discordAccessToken|discordRefreshToken|twitchAccessToken|twitchRefreshToken|clientSecret|webhookSecret|accessToken`):

| Column | Writes | Reads |
|---|---|---|
| `users.discord_*` | `AuthService.authByDiscordCode`, `AuthService.linkDiscord`, `DiscordTokenService.refresh` (all encrypt) | `DiscordTokenService.getValidToken/refresh`, `DiscordApiBaseService.getUserDiscordAccessToken` (decrypt) |
| `users.twitch_*` | `AuthService.linkTwitch`, `TwitchUserTokenService.refresh` (encrypt) | `TwitchUserTokenService.getValidToken/refresh`, `TwitchUserTokenCron` → `refresh` (decrypt) |
| `twitch_apps.*` | `TwitchAppsRepository.saveApp/updateApp/updateToken` (encrypt) | `TwitchAppsRepository.decryptFields`, receiver `TwitchSecretService` (decrypt) |

## Alternatives considered
- **TypeORM `ValueTransformer` on the columns.** This makes encryption automatic. Transformers are static, though, and would need a module-level key singleton outside DI. They would also double-handle `twitch_apps`, which `TwitchAppsRepository` already encrypts, and they run on `FindOperator` values in `where` clauses. It is the better long-term design. Revisit it together with key rotation (SEC-014).
- **Keep the plaintext fallback with a warning log.** Rejected: it keeps hiding regressions like this one.

## Defense in depth
- Mark token columns `select: false` so that a stray `findOne()` cannot return them to a mapper.
- Add a key id to the envelope (`enc:v1:`) so the key can be rotated (SEC-014).
- Restrict DB backups and encrypt them. Never put `ENCRYPTION_KEY` in the same place as the backups.

## Verification
- `crypto.service.spec.ts`: round trip, fresh IV, idempotence, `enc:`-prefixed plaintext, strict decrypt, tamper and wrong-key rejection, missing key material.
- `auth.service.tokens.spec.ts`: Discord login (new and existing user) and Discord link store envelopes that decrypt to the original tokens.
- `libs/database/src/__tests__/encrypt-stored-tokens.migration.spec.ts`: encrypts plaintext, leaves envelopes alone, a second run changes nothing, aborts on a foreign-key envelope, aborts without a key.
- After the prod migration, the count from this read-only SQL should be 0: `SELECT count(*) FROM users WHERE discord_access_token NOT LIKE 'enc:%' OR discord_refresh_token NOT LIKE 'enc:%' OR twitch_access_token NOT LIKE 'enc:%' OR twitch_refresh_token NOT LIKE 'enc:%';` (repeat for `twitch_apps`).

## Rollout notes (manual steps, not performed)
1. Back up `users` and `twitch_apps`.
2. Make sure the `migrate` container gets the **same** `ENCRYPTION_KEY` / `ENCRYPTION_SALT` as the services. It uses `env_file: .env` in `docker-compose.prod.yml`. Otherwise the migration aborts by design.
3. Deploy order. Because `decrypt()` is now strict, plaintext rows written by the *old* api after the migration but before the new api starts would fail to decrypt.
   - Stop `api` (`docker compose stop api`), run `migrate`, then start the new `api`, `webhook-receiver` and the other services.
   - Alternatively accept the small window: an affected user only needs to log in with Discord again.
4. Flush the receiver's Redis secret cache (`twitch:webhook:secret:*`) only if `webhook_secret` values change. The migration does not change any secret value.
5. Optional and recommended, given past plaintext storage: ask Discord-login users to re-authorize, or revoke and refresh the stored Discord tokens, if any DB backup could have leaked.
6. Do not reuse `ENCRYPTION_KEY` for anything else. Store it outside the DB host's backups.

## References
[1] NIST SP 800-38D (GCM) — https://csrc.nist.gov/pubs/sp/800/38/d/final — not fetched in this session
[2] OWASP Cryptographic Storage Cheat Sheet — https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html — not fetched in this session
[3] CWE-312 Cleartext Storage of Sensitive Information — https://cwe.mitre.org/data/definitions/312.html
