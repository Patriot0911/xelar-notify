# SEC-006: Bot notifications can target any channel in any guild (channelId not bound to guildId)

| Severity | Likelihood | Impact | Confidence | Status | CWE | OWASP |
|---|---|---|---|---|---|---|
| High | High | Medium | Confirmed | Fixed (pending review) | CWE-639, CWE-284 | API1:2023 BOLA |

## Summary
`POST /api/twitch-notifications/discord` checks that the caller can access `body.guildId`, but it stores `body.channelId` without checking that the channel belongs to that guild. `PATCH /discord/:id` lets an owner change `channelId` freely, and does not re-check guild access when the caller is the owner.

The bot later runs `client.channels.fetch(channelId)` and `send(...)`. That works for **any** channel in **any** server the bot is in, as long as the bot has send permission there.

## Location
- `apps/api/src/modules/notifications/controllers/twitch-notifications.controller.ts:64-69`
- `apps/api/src/modules/notifications/services/twitch-notifications.service.ts:64-73` (create), `:220-230` (update: no channel/guild check, and no access re-check for the owner)
- `apps/discord-bot/src/modules/notifications/handlers/send-notification.handler.ts:24-32`

## Threat scenario
1. **Attacker**: a registered user who owns or administers any guild where the bot is installed.
2. **Preconditions**: the target channel id (visible with Discord developer mode in any server the attacker is a member of).
3. **Steps**: create a bot notification with `guildId=<own guild>` and `channelId=<victim channel>`, with content such as `@everyone …` or a phishing link. Alternatively, PATCH an existing notification's `channelId`.
4. **Result**: the bot posts in other communities in the platform's name, including mass mentions if the bot has the permission there. This is reputational damage and can get the bot banned or flagged by Discord.
5. **Detection**: delivery logs show the channelId, but nothing alerts on it.

## Applied fix (2026-12-01, pending review)
- api, `TwitchNotificationsService` (`apps/api/src/modules/notifications/services/twitch-notifications.service.ts`): new `assertChannelInGuild` checks that `channelId` is in the guild's text/announcement channels from the bot snapshot (`DiscordBotService.getGuildTextChannels`, Redis cache, RPC `bot.discord.guild-channels` on miss), else `400`. It runs on create before any charge, and on update when `channelId` changes. This also covers the bot's `/add-destination` (its RPC handler calls `createDiscordNotification`).
- Update now re-checks guild access for the owner (`assertAccess`, same level as create); non-owners still need admin.
- Bot, `SendNotificationHandler`: suspends instead of sending when the channel is a DM or `channel.guildId !== discordGuildId` (the field was already in the queue payload, so no contract change and no new RPC).
- Bot, `/add-destination`: the `channel` option is limited to text and announcement channels, so Discord filters the picker the same way api does.
- Chosen over a new `discord.get-channel` RPC: the existing channel snapshot already answers "is this a text channel of this guild", with no new pattern.
- Tests: `twitch-notifications.service.channel.spec.ts` (7), `send-notification.handler.spec.ts` (3), see [verification report](../../verification/reports/2026-12-01-sec-003-sec-006.md).
- Manual: existing notifications pointing to a foreign channel are now suspended by the bot on their next delivery. The backfill script from "Rollout notes" is optional.
- Behaviour change: thread, voice and forum channels are no longer accepted as targets (they were never offered by the frontend picker).

## Reference solution
- On create and update, resolve the channel through the bot (new RPC `discord.get-channel` → `{guildId, type, botCanSend}`) or through the Discord REST API with the bot token. Reject when `channel.guild_id !== guildId`.
- Re-check guild access on every update, including for the owner, using the guild stored on the notification.
- In the bot, check before sending as well (defense in depth): `if (channel.guildId !== data.discordGuildId) suspend`. This means carrying `discordGuildId` in `IDiscordNotificationMessage`.

## Alternatives considered
Trusting that frontend channel pickers only list the guild's channels: rejected, because the API is directly callable.

## Verification
Unit test: a channel from another guild returns 400. A bot handler test: a mismatched guild is not sent.

## Rollout notes
Backfill check: find existing notifications whose channel is not in their guild (needs a bot-side script). Suspend those.

## References
[1] OWASP API Security Top 10 2023, API1 Broken Object Level Authorization — https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/ — not fetched in this session
