# Integration and E2E tests

Load when: writing integration tests against external-API stubs or infrastructure, or e2e flows.

## Stubbing external APIs

- **Contract first.** Build stub responses from the provider's official docs, or from fixtures in `test/fixtures/<provider>/`. Note the doc URL and access date in a header comment of the fixture or helper. A stub that disagrees with the real API proves nothing.
- **axios clients** (`HttpService` in api, for Twitch and Discord): stub at the HTTP level so interceptors (auth headers, 401 retry) really run. Use a local stub HTTP server, or an HTTP-mocking library verified to work with axios, with the base URL pointed at it. Mocking `HttpService` methods directly is for unit tests only.
- **Native `fetch`** (worker outgoing webhooks): use a local HTTP server on an ephemeral port as the target URL. This also proves the real request shape.
- **Twitch EventSub inbound**: sign requests with the same algorithm Twitch uses (`HMAC-SHA256(secret, id + timestamp + rawBody)`, header `sha256=…`), via a shared helper `test/helpers/twitch-eventsub.ts`.
- **discord.js**: don't connect to the gateway. Provide a fake `Client` through the `DISCORD_CLIENT` token, exposing just what the code uses (`channels.fetch`, `guilds.cache`, `send`).
- **Unexpected calls fail the test.** Configure stubs to reject unmatched requests, and assert that the expected calls were made.

## Infrastructure for integration and e2e

- Use real PostgreSQL, Redis and RabbitMQ, started with `docker-compose.dev.yml` (or a dedicated `docker-compose.test.yml` with separate ports and volumes, so local dev data is untouched).
- Use a dedicated database or schema for tests. Run migrations (`migration:run`) before the suite, so tests also cover the real schema.
- RabbitMQ: use a dedicated vhost or unique queue names per run, and purge queues between e2e cases.
- Redis: use a dedicated DB index, and `FLUSHDB` between cases.
- If the infrastructure is unavailable (no Docker), **do not fake a pass**. Mark integration/e2e as `NOT RUN (environment)` in the report and say what is needed.

## E2E harness

- Boot the real Nest apps in-process (`Test.createTestingModule` of `ApiModule`, `WebhookReceiverModule`, `NotificationWorkerModule`, with their microservice transports on test ports), or as child processes. Override only external-API providers and config.
- Supply test config through env set in the jest setup file (`test/e2e/setup.ts`): generated JWT secrets, encryption key and salt, test ports, the stub base URLs.
- Seed data through the API or repositories, not raw SQL, unless you are testing migrations.
- Wait on observable outcomes (DB row, queue message, stub received a request) with a bounded polling helper (`waitFor(condition, timeoutMs)`), never with fixed sleeps.
- Each e2e file covers one flow from `baseline.md` §3, with its happy path plus the listed negative cases.
