# SEC-011: Decrypted Twitch webhook secrets cached in Redis; Redis has no AUTH

| Severity | Likelihood | Impact | Confidence | Status | CWE | OWASP |
|---|---|---|---|---|---|---|
| Low | Low | High | Confirmed | Open | CWE-312, CWE-306 | A02:2021 / A05:2021 |

## Summary
The receiver caches the **decrypted** webhook secret at `twitch:webhook:secret:{clientId}` for 4 hours. The ioredis clients connect without a password or username, even though `redisConfig` reads `REDIS_PASSWORD`, and the prod Redis runs without `requirepass` or ACLs. Anything that can reach Redis can read every webhook secret, which re-enables forging EventSub messages despite the SEC-001 fix. It can also tamper with dedup keys, the access-token blacklist and guild access caches.

## Location
- `apps/webhook-receiver/src/modules/twitch-receiver/services/twitch-secret.service.ts` (`getSecret` → `setSecret(clientId, secret)`)
- `libs/redis/src/redis.module.ts:16-29` (no credentials)
- `docker-compose.prod.yml` (`redis` service: no auth, no ACL)

## Threat scenario
An attacker with network access to Redis (a compromised container, as in SEC-008) reads the secrets and forges signed webhooks. The same access lets them delete access-token blacklist keys to revive revoked access tokens, or write guild-access cache entries to grant themselves guild access.

## Reference solution
- Cache the encrypted value (or keep an in-process LRU with a TTL in the receiver) and decrypt per request. AES-GCM costs microseconds.
- Turn on Redis AUTH/ACL: `requirepass` or `users.acl`, with one user per service limited to its key prefixes. Pass `username`/`password` from config into both ioredis clients.

## Verification
`redis-cli GET twitch:webhook:secret:<id>` shows an `enc:` envelope (or the key does not exist). Unauthenticated `redis-cli PING` fails.

## Rollout notes
Flush the existing `twitch:webhook:secret:*` keys after deploy. Add the Redis password env to every service.

## References
[1] Redis ACL documentation — https://redis.io/docs/latest/operate/oss_and_stack/management/security/acl/ — not fetched in this session
