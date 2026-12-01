# SEC-005: Refresh-token rotation is ineffective (bcrypt 72-byte truncation, no reuse detection)

| Severity | Likelihood | Impact | Confidence | Status | CWE | OWASP |
|---|---|---|---|---|---|---|
| Medium | Medium | Medium | Confirmed | Open | CWE-613, CWE-916 | A07:2021 / API2:2023 |

## Summary
Sessions store `bcrypt(refreshJwt)`. bcrypt only uses the first 72 bytes of its input. For these JWTs, those 72 bytes are the constant header (`eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.`) plus the start of the payload (`{"use":"refresh","sub":"<first 2 chars of the uuid>`). So the stored hash matches **every** refresh token of that user, old or new.

The "rotation" on `/api/auth/refresh` therefore never invalidates the previous refresh token. A stolen refresh token stays usable until the session expires or is revoked, and a reused token is never detected. (This was checked locally: the first 72 characters of two different refresh JWTs for the same user are identical.)

## Location
- `apps/api/src/modules/auth/services/password.service.ts:6-12` (bcrypt with arbitrary-length input)
- `apps/api/src/modules/auth/services/auth.service.ts:171-173, 353-360, 373`
- `apps/api/src/modules/auth/strategies/jwt-refresh.strategy.ts:27-39`

## Threat scenario
1. **Attacker**: someone who has obtained one refresh token (XSS on the frontend, a log leak, a shared device).
2. **Steps**: keep calling `POST /api/auth/refresh` with the stolen token after the victim has refreshed many times.
3. **Result**: access tokens for the victim until the refresh TTL ends, with no detection.
4. **Detection**: none. There is no reuse signal.

## Reference solution
- Put a random `jti` in each refresh token, and store `sha256(jti)` (or `sha256(token)`) in the session. A fast hash is fine because the input is high-entropy; bcrypt is not needed.
- On refresh, compare in constant time and rotate to a new `jti`.
- If an old `jti` is presented, treat it as reuse: delete the session (or all of the user's sessions) and log a security event.
```ts
const jti = randomUUID();
refreshPayload = { use: 'refresh', sub, sessionId, jti };
session.refreshTokenHash = createHash('sha256').update(jti).digest('hex');
```
- Also blacklist the previous access `jti` on refresh, and revoke all sessions when an account is blocked or its password changes.

## Alternatives considered
- Pre-hashing with SHA-256 before bcrypt: this fixes the truncation but keeps a slow hash on a hot path. A plain SHA-256 over a random `jti` is enough.

## Verification
Unit test: refresh twice; the first refresh token must then return 401 and the session must be gone.

## Rollout notes
Existing sessions' hashes become invalid, so users must log in again. Alternatively, accept the legacy bcrypt check once, then rotate.

## References
[1] OWASP JWT Cheat Sheet / Session Management Cheat Sheet — https://cheatsheetseries.owasp.org/ — not fetched in this session
[2] RFC 9700 §4.14 refresh token rotation and reuse detection — https://www.rfc-editor.org/rfc/rfc9700 — not fetched in this session
[3] bcryptjs README (72-byte limit; `truncates()` helper in v3) — https://github.com/dcodeIO/bcrypt.js — checked locally in `node_modules/bcryptjs/index.js`
