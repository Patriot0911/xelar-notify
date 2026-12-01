# Shared libraries (`libs/`)

Read when: using or changing shared code. Import via `@libs/<name>`.

| Lib | Provides | Notes |
|---|---|---|
| `config` | `AppConfigModule` (global `ConfigModule` with Zod `validate`), `AppConfig` type, `registerAs` configs + model interfaces | See [infrastructure.md](infrastructure.md#configuration) for vars |
| `database` | `DatabaseModule` (TypeORM async, Postgres, `synchronize: false`), all entities and enums, `data-source.ts` for the CLI, migrations | Add new entities to `DatabaseModule.entities`. See [data-model.md](data-model.md) |
| `queue` | `QueueModule.forRootAsync({ useFactory → {user,password} })` (global), `QueueService.emit(queue, pattern, data)`, `Queues`, `QueuePatterns`, payload interfaces | Producer only; consumers are Nest RMQ microservices configured in each `main.ts` |
| `redis` | Global `RedisModule` (two ioredis clients: commands + subscriber), `RedisService` (`get/set/setNX/exists/delete/deleteByPattern/getOrSet/publish/subscribe`), key builder functions | All keys live in `redis.constants.ts`. `deleteByPattern` uses `KEYS` — avoid on hot paths |
| `rpc` | `RpcModule.forRootAsync({ useFactory → {host,port} })` registering the **api** TCP client, `RpcService.call/callSafe`, `RpcPatterns`, `RpcExceptionFilter`, `RpcResponseInterceptor`, `@RpcPayload()` | The api→bot client is registered separately in api's `DiscordModule` (`BOT_RPC_CLIENT`) |
| `shared` | `CryptoModule`/`CryptoService` (AES-256-GCM), dependency-free `aes-gcm.ts` primitives (also used by migrations), RPC payload/result interfaces, `RpcError`, `RpcBusinessException` | RPC contracts used by both sides live here. `CryptoService.decrypt()` is strict: it throws on non-`enc:` values. Encrypt every token/secret column on write (see [SEC-002](security/findings/SEC-002-plaintext-oauth-tokens.md)) |
