# Verification: `@libs/config` value imports moved to `@libs/config/configs` (api)

- **Date / verifier:** 2026-12-01 / test-verifier
- **Scope:** stage. A local import-path change in 4 api files, with no contract change. It touches auth (`auth.service.ts`), so the related baseline unit tests and the full unit regression set were run.
- **Change under test:** developer: main session, uncommitted. Value imports moved from the `@libs/config` barrel to `@libs/config/configs` in:
  - `apps/api/src/shared/guards/features.guard.ts` (`featureConfig`)
  - `apps/api/src/modules/discord/services/discord-auth.service.ts` (`discordConfig`)
  - `apps/api/src/modules/auth/services/auth.service.ts` (`authConfig`)
  - `apps/api/src/modules/twitch/services/twitch-user-auth.service.ts` (`twitchAuthConfig`)

  Reason: the barrel re-exports `AppConfigModule`, whose `ConfigModule.forRoot({ validate })` runs at import time and crashes Jest workers when there is no `.env` (see [failures.md, 2026-12-01](../failures.md)). The diff matches the hand-back. Other uncommitted files (docs, rule files, the `test` script in `package.json`) come from earlier work and are outside this change.
- **Verdict:** PASS

## Plan

1. Full unit suite in a CI-like environment (`env -i`, no `.env`, no RabbitMQ/Redis/Postgres).
2. Remove the temporary `jest.mock('@libs/config', …)` from `auth.service.tokens.spec.ts`, rerun it with `env -i`, and keep it removed if the spec passes.
3. Token identity (barrel vs `/configs`): reason from the module structure. No test added (see below).
4. Grep the remaining `from '@libs/config'` imports.

## Results

| Level | Command | Passed | Failed | Skipped / not run |
|---|---|---|---|---|
| Unit (full, mock still present) | `env -i PATH="$PATH" HOME="$HOME" npx jest --ci` | 5 suites / 38 tests | 0 | 0 |
| Unit (auth spec, mock removed) | `env -i PATH="$PATH" HOME="$HOME" npx jest apps/api/src/modules/auth/services/auth.service.tokens.spec.ts --ci` | 1 / 3 | 0 | 0 |
| Unit (auth spec, mock removed, probe) | same, with temporary `jest.mock` factories that throw if `@libs/config` or `libs/config/src/app-config.module` is required | 1 / 3 | 0 | 0 |
| Unit (full, mock removed, run twice) | `env -i PATH="$PATH" HOME="$HOME" npx jest --ci` | 5 / 38 (both runs) | 0 | 0 |
| Integration / e2e | none exist yet | — | — | not run (no configs, see test-matrix.md) |

Probe result: neither factory ran, so the spec's import graph no longer reaches the barrel or `AppConfigModule`. It is not a lucky race with the async `forRoot` rejection. The probe lines were removed afterwards.

## Findings

### 2. `jest.mock` in `auth.service.tokens.spec.ts`: redundant, removed

The spec passes without the mock, and the probe confirms that the barrel is no longer loaded. The mock and its comment were removed, so the spec now matches its committed version.

### 3. Injection tokens resolve the same at runtime: yes (no test added)

- `libs/config/src/index.ts` has `export * from './configs'`. Jest's `moduleNameMapper` (`^@libs/(config|…)/(.*)$` → `libs/$1/src/$2`), the tsconfig `paths` (`@libs/config/*` → `libs/config/src/*`) and the Nest webpack build (tsconfig paths, with `@libs/*` allowlisted from `nodeExternals`, so it is bundled) all resolve `@libs/config/configs` and the barrel's `./configs` to the same file, `libs/config/src/configs/index.ts`. There is one module instance, so `registerAs` runs once and `require('@libs/config').authConfig === require('@libs/config/configs').authConfig`.
- Even with two module instances, injection would still match. `registerAs(...).KEY` is the string `CONFIGURATION(<name>)` (`@nestjs/config/dist/utils/get-config-token.util.js`), so `@Inject(authConfig.KEY)` matches by string value, not by object identity. `ConfigModule.forFeature(authConfig)` registers under the same string.
- An identity test would also need to import the barrel, which crashes without an env, so it would cost more than it proves. Not added.
- Not run: `nest build api` (webpack). The developer ran `tsc --noEmit` for api.

### 4. Remaining `from '@libs/config'` imports: none carry config values

All remaining imports are the type `AppConfig` (`export type AppConfig = z.infer<…>`, used only in type positions such as `ConfigService<AppConfig>`, so TS elides it) or `AppConfigModule` in root modules (`api.module.ts`, `notification-worker.module.ts`, `discord-bot.module.ts`, `webhook-receiver.module.ts`). Files with a non-`import type` `AppConfig` import: `main.ts`, `twitch-subscriptions.service.ts`, `jwt-access/refresh.strategy.ts`, `discord.explorer.ts`, `discord.provider.ts`, `libs/{database,redis,queue,rpc}`, and `crypto.service.ts`. These are elided at compile time, as `crypto.service.spec.ts` passing with `env -i` shows. Optional hardening for the developer: switch them to `import type`, so that a future value use can't silently reintroduce the side effect. This is not a defect.

## Failures

None. The 2026-12-01 entry in [failures.md](../failures.md) was updated with this verification.

## Gaps and testability issues

- Still open, from the 2026-12-01 entry: the `NODE_ENV` schema enum (`development | production`) has no `test`, so any test that does import the barrel or boot `AppConfigModule` (future integration/e2e) fails validation even with a full env.
- `conventions.md` still tells verifiers to add the `jest.mock` workaround when code under test imports a value from the barrel. That still applies to code that imports from the barrel, but the 4 api services no longer do.
- No integration or e2e setup yet (test-matrix.md, infrastructure gaps).

## Changes made by the verifier

- `apps/api/src/modules/auth/services/auth.service.tokens.spec.ts`: removed the `jest.mock('@libs/config', …)` workaround and its comment (now matches its committed version).
- `docs/verification/reports/2026-12-01-libs-config-imports.md` (this report).
- `docs/verification/test-matrix.md`: last-run results.
- `docs/verification/failures.md`: the 2026-12-01 entry, with the option 2 verification.
