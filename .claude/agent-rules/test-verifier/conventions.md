# Test conventions

Load when: writing or changing tests or test configuration.

## Levels, locations and names

| Level | Location | File name | Runner config |
|---|---|---|---|
| Unit | next to the code | `<name>.spec.ts` | root `jest` config in `package.json` (`testRegex: .*\.spec\.ts$`) |
| Integration | next to the code, or `test/integration/<area>/` at the repo root for cross-module tests | `<name>.int-spec.ts` | `test/jest-integration.json` |
| E2E | `test/e2e/<flow>/` at the repo root | `<flow>.e2e-spec.ts` | `test/jest-e2e.json` |
| Shared helpers | `test/helpers/` (builders, signers, stub servers, app factories) | — | — |
| Fixtures | `test/fixtures/<provider>/` (recorded or documented API payloads) | `*.json` | — |

Migration tests stay in `libs/database/src/__tests__/` (see `docs/infrastructure.md`); never put specs in `migrations/`.

The legacy `apps/discord-bot/test/` scaffold can be replaced when the root `test/` setup exists.

## npm scripts (create them if missing)

```
test              → unit only (fast, no infrastructure)
test:unit         → same as test
test:integration  → jest -c test/jest-integration.json
test:e2e          → jest -c test/jest-e2e.json --runInBand
test:cov          → unit tests with coverage
test:all          → unit + integration + e2e
```

Integration and e2e configs must reuse the root `moduleNameMapper` (the `@libs/*` and `apps/*` aliases).

## Writing tests

- Use the AAA layout (arrange, act, assert). One behaviour per `it`. Names read as behaviour: `it('rejects a signature older than 10 minutes')`.
- Use `@nestjs/testing` `Test.createTestingModule` with provider overrides. Mock at the boundary (repositories, `HttpService`, `QueueService`, `RpcService`, `RedisService`, discord.js `Client`), not deep internals.
- Unit tests must pass without a `.env` and without infrastructure. Check new specs with `env -i PATH=$PATH HOME=$HOME npx jest <file> --ci`. If a spec crashes with `Config validation failed`, the code under test is importing a value from the `@libs/config` barrel. That is a code defect for the developer (see `docs/libs.md`), not something to mock around.
- For integration and e2e tests that boot `AppConfigModule`, Jest's `NODE_ENV=test` is a valid value. Supply the rest of the env in the jest setup file.
- Make time deterministic: `jest.useFakeTimers()` / `setSystemTime` for TTLs, expiries and timestamps.
- Generate crypto material in tests (`crypto.randomBytes`). Never copy keys or tokens from `.env`.
- No real network. Unit tests must not open sockets. Integration and e2e tests allow only localhost (test infrastructure and stub servers).
- Each test cleans up after itself: close Nest apps and connections in `afterAll`, and truncate or recreate DB state between e2e cases.
- Don't change production code to make it easier to test. If something is hard to test, note it in the report as a testability issue for the developer.
- Comments follow global rule C1: explain *why* a scenario exists (e.g. "Twitch retries the challenge with the same id"), not what the assertion does.

## Adding dependencies

Only test devDependencies, and only when existing tools can't do the job (`jest`, `ts-jest`, `@nestjs/testing` and `supertest` are installed). Before adding one, check its docs for compatibility with the project's versions (Jest 30, Node 20, native `fetch`, axios). List every added package in the hand-back.
