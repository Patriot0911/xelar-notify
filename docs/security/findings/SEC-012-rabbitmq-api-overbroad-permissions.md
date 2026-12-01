# SEC-012: RabbitMQ `api` user has full permissions; no TLS on AMQP

| Severity | Likelihood | Impact | Confidence | Status | CWE | OWASP |
|---|---|---|---|---|---|---|
| Low | Low | Medium | Confirmed | Open | CWE-250, CWE-319 | A05:2021 |

## Summary
`rabbitmq/init-users.sh` grants the api user `.* .* .*` (configure, write, read on everything). The receiver, worker and discord users are scoped. The api only needs to consume `twitch.subscriptions*` and publish to a few queues. All AMQP uses plain `amqp://`, which is acceptable inside one docker network. The management plugin image is used, but its port is not published.

## Location
`rabbitmq/init-users.sh` (`create_user "$API_USER" … ".*" ".*" ".*"`), `apps/*/src/main.ts` (`amqp://`).

## Threat scenario
If the api is compromised, the attacker can publish forged `stream.events` or `discord.notifications` messages directly, bypassing every check, and can delete or purge queues.

## Reference solution
Scope the api user to the queues it really uses: configure/read on `twitch\.subscriptions.*`, write on `amq\.default` plus its target queues. Use `amqps://` if the broker ever leaves the host network.

## Verification
`rabbitmqctl list_permissions -p $RABBIT_VHOST` shows scoped regexes, and the api still works end to end in dev.

## Rollout notes
`init-users.sh` re-applies permissions on start. Build a new rabbitmq image and restart.

## References
[1] RabbitMQ Access Control — https://www.rabbitmq.com/docs/access-control — not fetched in this session
