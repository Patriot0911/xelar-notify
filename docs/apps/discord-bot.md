# discord-bot

Read when: changing slash commands, Discord delivery, guild/channel sync, or bot-side RPC.

**Role:** discord.js client that (1) delivers queued notifications, (2) serves slash commands by calling api over RPC, (3) keeps guild/channel snapshots in Redis and answers api's `bot.*` RPC.

## Layout

```
apps/discord-bot/src/
  main.ts                 Nest app + RMQ consumer (discord.notifications) + TCP server :BOT_TCP_PORT
  discord-bot.module.ts   Config, Redis, Rpc (→ api), Account/Discord/Notifications modules
  modules/
    discord/              client provider, DiscordExplorer, guild/channel sync, bot.* RPC handlers
    account/commands/     /authorize, /profile
    notifications/
      commands/           /add-destination (+ modal, buttons, autocomplete)
      handlers/send-notification.handler.ts   queue consumer
      helpers/            embed draft model, modal builder, payload builder, preview vars
      services/pending-destination.store.ts   in-memory wizard state (15 min TTL)
  shared/                 decorators, DISCORD_CLIENT token, RPC error → embed helper
```

## Handler registration (decorators)

`DiscordExplorer` scans all providers on init and wires:

| Decorator | Purpose | Routing key |
|---|---|---|
| `@Command(meta)` | slash command (meta from a `*.meta.ts` `SlashCommandBuilder`) | command name; all commands are registered globally via REST on startup |
| `@ModalSubmit(prefix)` | modal submit | `customId` up to the last `:` |
| `@ButtonClick(prefix)` | button | `customId` up to the last `:` |
| `@Autocomplete(command)` | autocomplete | command name |
| `@OnDiscordEvent(event)` | gateway event listener | event name |

Convention for stateful flows: `customId = "<feature>:<action>:<token>"`, token = key in a store.

A new command = provider class with a decorated method + a `*.meta.ts`, added to a module's `providers`. Reply ephemerally, `deferReply` before RPC calls, render RPC errors with `buildRpcErrorReply()`.

## Commands

| Command | Flow |
|---|---|
| `/authorize` | RPC `discord.authenticate` → "already connected" or a link button to the web sign-in page (it starts Discord OAuth with a `state`) |
| `/profile` | RPC `discord.get-profile` → user balance/subscriptions (+ guild's if in a guild) |
| `/add-destination broadcaster channel [type]` | Admin-only. Autocomplete via RPC `discord.search-streamers` (≥3 chars). Opens an embed modal → preview with Accept/Edit buttons → RPC `discord.add-destination` (personal cost). Only `stream.online` is offered. The `channel` option is limited to text and announcement channels, the same types api accepts. |

## Delivery (`discord.notifications.send`)

Fetch channel → must be text-based → must not be a DM and `channel.guildId` must equal the message's `discordGuildId` (SEC-006) → `channel.send(messagePayload)`. On any failure call RPC `discord.notifications.suspend` (api marks it suspended and logs `failed`).

## Guild/channel sync

- `GuildSyncService` writes the bot's guild IDs to `discord:bot:guild_ids` on ready and on guild join/leave.
- `ChannelSyncService` writes text + announcement channels per guild to `discord:guild:{id}:channels` (24 h TTL) on ready and on channel create/update/delete.
- api reads these keys first and falls back to `bot.*` RPC.

## Gotchas

- Intents: `Guilds` only (no member/message intents).
- `PendingDestinationStore` is in-memory → the bot must run as a single replica (compose enforces `replicas: 1`).
