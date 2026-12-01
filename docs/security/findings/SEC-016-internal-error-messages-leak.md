# SEC-016: Non-HTTP exception messages returned to API clients

| Severity | Likelihood | Impact | Confidence | Status | CWE | OWASP |
|---|---|---|---|---|---|---|
| Low | Medium | Low | Likely | Open | CWE-209 | A05:2021 |

## Summary
For exceptions that are not `HttpException`s, `AllExceptionsFilter` returns `exception.message`. Examples: TypeORM `QueryFailedError` (table and constraint names, sometimes values), axios errors, and crypto errors. These messages reach the client as the 500 body. They disclose internals that help with SQL or logic probing.

## Location
`apps/api/src/shared/filters/exception.filter.ts:20-23`

## Threat scenario
An authenticated user triggers a unique-constraint violation or a bad UUID cast and reads schema details in the response.

## Reference solution
For non-`HttpException` errors, return a generic `"Internal server error"` with a correlation id, and log the full error server-side.

## Verification
Unit test on the filter: a `new Error('secret detail')` is answered with the generic message.

## Rollout notes
None.

## References
[1] OWASP Error Handling Cheat Sheet — https://cheatsheetseries.owasp.org/cheatsheets/Error_Handling_Cheat_Sheet.html — not fetched in this session
