# SEC-010: CORS `origin: '*'` with `credentials: true`

| Severity | Likelihood | Impact | Confidence | Status | CWE | OWASP |
|---|---|---|---|---|---|---|
| Low | Low | Low | Confirmed | Open | CWE-942 | A05:2021 |

## Summary
(Was known issue S3.) The api sends `Access-Control-Allow-Origin: *`. Browsers refuse credentialed requests under a wildcard, and auth uses bearer headers rather than cookies, so the direct impact is small. The configuration is still overly permissive and would become dangerous if cookie auth were added later.

## Location
`apps/api/src/main.ts:63-68`

## Threat scenario
Any website can make unauthenticated cross-origin reads of `api/public/*` (already public). Today a malicious site cannot use a victim's bearer token, because it lives in the frontend's JS context.

## Reference solution
Read an allow-list from env (`CORS_ORIGINS=https://app.example,…`) and use `origin: (o, cb) => cb(null, !o || allowed.includes(o))`. Drop `credentials: true` unless cookies are introduced.

## Verification
A request with `Origin: https://evil.example` gets no ACAO header.

## Rollout notes
New env var; it must include every frontend origin (prod, preview).

## References
[1] OWASP HTML5 Security Cheat Sheet, CORS — not fetched in this session
