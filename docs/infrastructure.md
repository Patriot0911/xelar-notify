# Infrastructure, configuration and workflow

Read when: running the project, adding env vars, changing Docker/CI, or writing migrations.

## Local development

```bash
npm install
npm run start:dev:docker      # postgres, redis, rabbitmq (docker-compose.dev.yml)
npm run migration:run
npm run seed:run              # default "super admin" role (+ admin user if SEED_ADMIN_EMAIL/PASSWORD set)
npm run start:dev             # all four apps with --watch
npm run start:dev:<app>       # api | webhook-receiver | notification-worker | discord-bot
```

Swagger: `http://localhost:3000/api/docs` (non-production only).

Quality: `npm run lint`, `npm run format` (Prettier: single quotes, trailing commas). Jest is configured (`*.spec.ts`). Tests are owned by the `test-verifier` agent (global rule T1). Coverage status: [verification/test-matrix.md](verification/test-matrix.md). Test layout and scripts: `.claude/agent-rules/test-verifier/conventions.md`.

## Configuration

All env vars are validated at boot by the Zod schema `libs/config/src/schemas/config.schema.ts`; typed groups are exposed via `registerAs` configs (`auth`, `database`, `redis`, `rabbit`, `features`, `discord`, `twitchAuth`). Use `ConfigService<AppConfig, true>` or inject a `ConfigType<typeof xConfig>`.

| Group | Vars |
|---|---|
| General | `NODE_ENV` (`development` \| `production` \| `test`; anything other than `production` turns on Swagger and SQL logging), `API_PORT`, `API_TCP_PORT`, `API_HOST`, `BOT_TCP_PORT`, `BOT_HOST`, `WEBHOOK_RECEIVER_PORT` |
| Crypto | `ENCRYPTION_KEY`, `ENCRYPTION_SALT` |
| Twitch | `TWITCH_WEBHOOK_URL` (public base; callbacks are `${TWITCH_WEBHOOK_URL}/{clientId}/{eventId}`), `TWITCH_AUTH_REDIRECT_URI` |
| Auth | `JWT_SECRET_ACCESS`, `JWT_SECRET_REFRESH`, `JWT_TTL_ACCESS` (3600), `JWT_TTL_REFRESH` (86400) |
| Discord | `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_API_URL`, `DISCORD_REDIRECT_URI` (read by `discordConfig`, not in the schema) |
| Postgres | `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` |
| Redis | `REDIS_HOST`, `REDIS_PORT` |
| RabbitMQ | `RABBIT_HOST`, `RABBIT_PORT`, `RABBIT_VHOST`, `RABBIT_USER`, `RABBIT_PASSWORD`, `RABBIT_{API,RECEIVER,DISCORD,WORKER}_{USER,PASSWORD}` |
| Features | `FEATURE_REGISTER_EMAIL`, `FEATURE_REGISTER_DISCORD` (gate endpoints via `@Feature()` + `FeatureGuard`) |
| Seed | `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` (seed script only) |

**Adding an env var:** add it to the Zod schema (+ default if optional), to the relevant `registerAs` config and its model interface, to `.env.example`, and to `docker-compose*.yml` if a container needs it.

## Migrations

- Generate: `npm run migration:generate <PascalName>` → `libs/database/src/migrations/<timestamp>-...ts` (diffs entities against the DB in `.env`).
- Run / revert: `npm run migration:run` / `npm run migration:revert`.
- The data source is `libs/database/src/data-source.ts`. Entities must also be listed in `DatabaseModule` (`libs/database/src/database.module.ts`).
- In production the `migrate` container runs `migration:run && seed:run` before `api` starts.
- `migration:run` uses `typeorm-ts-node-commonjs` without path aliases: migrations must import shared code by relative path (e.g. `../../../shared/src/modules/crypto/aes-gcm`). Do not put `*.spec.ts` in `migrations/`, because the glob would load it. Put migration tests in `libs/database/src/__tests__/`.
- Data migrations that touch encrypted columns (e.g. `EncryptStoredTokens1783500000000`) need `ENCRYPTION_KEY`/`ENCRYPTION_SALT` in the migrate environment.

## Docker

- `Dockerfile` — multi-stage, parameterised by `ARG APP` (deps → build `npm run build:${APP}` → runtime `node dist/main`).
- `Dockerfile.migrate` — runs migrations and seed.
- `docker-compose.yml` (prod): postgres, redis, rabbitmq (custom image, healthcheck waits for all RMQ users), migrate, api, notification-worker, webhook-receiver, discord-bot (`replicas: 1` — the bot keeps in-memory state). DB/Redis/RMQ and the api TCP port bind to `127.0.0.1` only; public ports are `API_PORT` and `WEBHOOK_RECEIVER_PORT`.
- `docker-compose.dev.yml` — infrastructure only.

## CI/CD

`.github/workflows/deploy.yml`: on push to `production` (or manual), builds images for every app + migrate + rabbitmq, pushes to GHCR (`ghcr.io/<owner>/xelar-notify/<app>:latest`), then SSHes to the server and runs `docker compose pull && up -d`. There is no test/lint job.
