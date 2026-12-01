# SEC-014: Encryption key management (no strength check, static salt, no rotation path)

| Severity | Likelihood | Impact | Confidence | Status | CWE | OWASP |
|---|---|---|---|---|---|---|
| Low | Low | Medium | Confirmed | Open | CWE-326, CWE-321 | A02:2021 |

## Summary
`ENCRYPTION_KEY` and `ENCRYPTION_SALT` are validated only as `z.string()`, so a short or guessable passphrase is accepted. The key is derived once with scrypt and a static salt, which is acceptable for a single symmetric key, but its strength depends entirely on the passphrase. Envelopes carry no key id, so the key cannot be rotated without a flag-day re-encryption. The fix for SEC-002 makes `CryptoService` refuse empty key material but does not enforce a minimum strength.

## Location
`libs/config/src/schemas/config.schema.ts:12-13`, `libs/shared/src/modules/crypto/aes-gcm.ts` (`deriveEncryptionKey`).

## Threat scenario
If a DB dump leaks and `ENCRYPTION_KEY` is weak, the attacker can brute-force the passphrase offline: scrypt with default parameters (N=16384) slows this down but does not prevent it. That would decrypt every token and secret.

## Reference solution
- Require `ENCRYPTION_KEY` to be 32 random bytes (base64, `z.string().min(43)`) and use it directly as the AES key, which removes the need for scrypt.
- Version the envelope (`enc:v2:<kid>:…`), keep a keyring `{kid → key}`, and use the newest key for writes. A background job (or a migration like `EncryptStoredTokens`) re-encrypts old rows.

## Verification
Config validation fails on a short key. Unit tests decrypt `v1` and `v2` envelopes.

## Rollout notes
Manual: generate a new strong key (`openssl rand -base64 32`), store it in the secret manager, and deploy with keyring support before switching writes.

## References
[1] OWASP Key Management Cheat Sheet — https://cheatsheetseries.owasp.org/cheatsheets/Key_Management_Cheat_Sheet.html — not fetched in this session
