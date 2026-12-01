# SEC-008: Unauthenticated TCP RPC bound to 0.0.0.0 trusts caller-supplied `discordId`

| Severity | Likelihood | Impact | Confidence | Status | CWE | OWASP |
|---|---|---|---|---|---|---|
| Medium | Low | High | Needs verification | Open | CWE-306, CWE-284 | API2:2023 / A01:2021 |

## Summary
The api (`API_TCP_PORT`, default 3010) and the bot (`BOT_TCP_PORT`, default 3011) listen for Nest TCP microservice traffic on `0.0.0.0` with no authentication. Handlers such as `discord.add-destination`, `remove-destination`, `authenticate` and `get-profile` act as whatever `discordId` the payload names: they create notifications, charge balances and return profile data. `docker-compose.prod.yml` does not publish these ports, so only containers on the compose network can reach them. Any compromise of a co-located container (worker, receiver, rabbit, redis) or a host firewall or compose misconfiguration exposes them.

## Location
- `apps/api/src/main.ts:25-31`, `apps/discord-bot/src/main.ts:31-37`
- `apps/api/src/modules/discord-handler/handlers/*.ts` (for example `add-destination.handler.ts:23-48`)

## Threat scenario
1. **Attacker**: anything with network reach to api:3010, such as an exploited `webhook-receiver` (the internet-facing service) or a misconfigured host.
2. **Steps**: send the Nest TCP frame `{"pattern":"discord.add-destination","data":{"discordId":"<victim>","discordGuildId":…,"channelId":…}}`.
3. **Result**: actions as any user: spending their balance, creating notifications in arbitrary channels (compare SEC-006), and reading profiles.
4. **Detection**: none. Nothing logs the RPC caller.

## Reference solution
- Bind TCP to the internal interface only, or move RPC to RabbitMQ RPC with per-service credentials (already in place for queues).
- Authenticate RPC. Use a shared HMAC on every message (`RPC_SHARED_SECRET`, sign `pattern + data + ts` and verify in a global guard or interceptor in `@libs/rpc`), or mTLS with `tlsOptions` (supported by the Nest TCP transport in v11).
- Restrict per caller: the receiver may only call `twitch.get-channel-info`, and the bot may only call `discord.*`.
- Docker: put the internet-facing receiver on a separate network that reaches only RabbitMQ, Redis and the specific RPC it needs.

## Alternatives considered
Relying on the docker network alone (current state): acceptable short-term, but it gives no defense in depth.

## Verification
An RPC without a valid signature is rejected. `docker compose config` shows that no TCP RPC port is published.

## Rollout notes
The new secret env var must reach all services, and they must deploy together (or verification must be optional first).

## References
[1] NestJS microservices TCP transport (`tlsOptions`) — https://docs.nestjs.com/microservices/basics — not fetched in this session
[2] OWASP Microservices Security Cheat Sheet — https://cheatsheetseries.owasp.org/cheatsheets/Microservices_Security_Cheat_Sheet.html — not fetched in this session
