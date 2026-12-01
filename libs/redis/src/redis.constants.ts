export const REDIS_CLIENT = 'REDIS_CLIENT';
export const REDIS_CHANNEL_CLIENT = 'REDIS_CHANNEL_CLIENT';

export const twitchWebhookSecret = (clientId: string) =>
  `twitch:webhook:secret:${clientId}`;

export const twitchWebhookMessage = (messageId: string) =>
  `twitch:webhook:log:${messageId}`;

export const twitchGameName = (gameId: string) =>
  `twitch:game-name:${gameId}`;

export const accessTokenBlackList = (jti: string) =>
  `blacklist:access:${jti}`;

export const oauthState = (state: string) =>
  `auth:oauth-state:${state}`;

export const revokedSession = (sessionId: string) =>
  `auth:session-revoked:${sessionId}`;

export const refreshTokenRotated = (sessionId: string, refreshJtiHash: string) =>
  `auth:refresh-rotated:${sessionId}:${refreshJtiHash}`;

export const botGuildIds = () =>
  'discord:bot:guild_ids';

export const userGuilds = (userId: string) =>
  `discord:users:${userId}:guild_ids`;

export const discordUserGuildsRateLimit = (userId: string) =>
  `discord:users:${userId}:guilds_rate_limited`;

export const discordTokenRefreshLock = (userId: string) =>
  `discord:users:${userId}:token_refresh_lock`;

export const discordGuildChannels = (guildId: string) =>
  `discord:guild:${guildId}:channels`;

export const discordGuildRoles = (guildId: string) =>
  `discord:guild:${guildId}:roles`;

export const guildUserAccess = (guildId: string, userId: string) =>
  `discord:guild_access:${guildId}:${userId}`;

export const guildAdminAccess = (guildId: string, userId: string) =>
  `discord:guild_access:${guildId}:${userId}:admin`;

export const guildUserAccessPattern = (guildId: string) =>
  `discord:guild_access:${guildId}:*`;

export const platformStatistics = () =>
  `statistics:platform`;

export const dailyStatistics = () =>
  `statistics:daily`;

export const userStatistics = (userId: string) =>
  `statistics:user:${userId}`;

export const topStreamersStatistics = () =>
  `statistics:top-streamers`;

export const notificationSplitStatistics = () =>
  `statistics:notification-split`;

export const publicStreamersShowcase = () =>
  `public:streamers-showcase:v2`; // v2: per-streamer counters removed from the payload
