# Verification failures log

Failures found at the verification stage, newest first. Written by the verifier, following `.claude/project-rules/testing-and-verification.md`. Read it before working on an area that has had failures before.

<!-- Add entries below this line. -->

## 2026-12-01 — refresh rotation spec: registration mock always returned an existing user

- **Task:** single-use refresh tokens (SEC-005), verifying that a new session stores the hash of a random refresh `jti`.
- **Developer / verifier:** main session / main session (verifier phase)
- **Failed check:** `env -i PATH="$PATH" HOME="$HOME" npx jest apps/api/src/modules/auth/services/auth.service.refresh.spec.ts --ci`
  ```
  ● … session creation › stores sha256 of a random refresh jti, not a bcrypt of the JWT
    BadRequestException: Email is already in use   (auth.service.ts registerByEmail)
  ```
- **What happened:** the test drove session creation through `registerByEmail`, but the shared `usersRepository.findOne` mock returned the default user, so registration stopped at the duplicate-email check.
- **Root cause:** test defect. The builder's default user is right for the refresh cases and wrong for registration.
- **Fix:** the case now builds with `user: null` (`auth.service.refresh.spec.ts`). Rerun: 11/11 suites, 84/84 tests.
- **Lesson:** when a spec builder has a default fixture, check every path that reads it; registration-style flows need "not found" first.

## 2026-12-01 — auth.service.tokens.spec crashes without a full env (CI-blocking)

- **Task:** SEC-002 (encrypt OAuth tokens on write); checking whether its unit test can run in GitHub Actions without infrastructure.
- **Developer / verifier:** security-auditor / main session (verifier role)
- **Failed check:** `env -i PATH=$PATH HOME=$HOME npx jest apps/api/src/modules/auth/services/auth.service.tokens.spec.ts --ci`
  ```
  libs/config/src/validate.ts:9  throw new Error(`Config validation failed: …`)
  NODE_ENV, ENCRYPTION_KEY, …, DB_*, REDIS_HOST, RABBIT_* : expected string, received undefined
  Node.js v21.7.3   (worker process crashed, suite reported as FAIL)
  ```
  The other 4 suites (35 tests) pass in the same environment.
- **What happened:** the test mocks every `AuthService` dependency and never connects to RabbitMQ, Redis or Postgres, but importing the module crashes the Jest worker. No live service is needed. What is needed is the complete set of env variables. The suite also fails locally, because the repo has only `.env.example` and no `.env`.
- **Root cause:** test defect, triggered by an import side effect in the code. `auth.service.ts` imports `authConfig` from the `@libs/config` barrel. `libs/config/src/index.ts` re-exports `app-config.module.ts`, whose `@Module({ imports: [ConfigModule.forRoot({ validate })] })` runs at import time. `@nestjs/config` 4.x `forRoot` is async and runs the Zod schema immediately, so the missing variables become an unhandled rejection that kills the worker. Even with every variable set, Jest's `NODE_ENV=test` is not in the schema enum (`development | production`). Pure unit tests, such as `crypto.service.spec.ts` (type-only import), are unaffected.
- **Fix:** applied on 2026-12-01 by the verifier (option 1, test-level). The spec now has `jest.mock('@libs/config', () => jest.requireActual('@libs/config/configs'))` (typed), so only the `registerAs` configs load and not `AppConfigModule`. Re-run with `env -i … npx jest --ci`: 5/5 suites, 38/38 tests passed. No new lint errors on the added lines. The file's other `no-unsafe-*` errors come from `any` mocks and were already there.
  - Option 2, partly done on 2026-12-01 (developer: main session). The 4 value imports in api (`features.guard.ts`, `discord-auth.service.ts`, `auth.service.ts`, `twitch-user-auth.service.ts`) now use `@libs/config/configs`. `tsc` for api passes, and no new lint errors. Verified on 2026-12-01 by test-verifier ([report](reports/2026-12-01-libs-config-imports.md)): `env -i PATH="$PATH" HOME="$HOME" npx jest --ci` gives 5/5 suites, 38/38 tests passed (run twice). The spec's `jest.mock('@libs/config', …)` is now redundant and **was removed**. The spec passes without it (3/3), and a probe that throws if `@libs/config` or `app-config.module` is required confirmed that neither is loaded any more. Injection tokens are unchanged: both specifiers resolve to `libs/config/src/configs/index.ts`, and `KEY` is the string `CONFIGURATION(<name>)`. The remaining `@libs/config` imports are type-only `AppConfig` or `AppConfigModule` in root modules. Follow-up, done on 2026-12-01 (developer: main session; not yet verified by tests): `test` was added to the `NODE_ENV` enum, and every `AppConfig` import was switched to type-only. `tsc` passes for all 4 apps.
- **Lesson:** unit tests must run with no `.env` and no infrastructure. Any service that imports a value from `@libs/config` pulls in `ConfigModule.forRoot` validation. Verify new specs with `env -i PATH=$PATH HOME=$HOME npx jest <file> --ci`, which simulates CI.
