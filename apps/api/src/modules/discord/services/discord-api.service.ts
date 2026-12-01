import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { DiscordTokenService } from './discord-token.service';
import { firstValueFrom } from 'rxjs';
import { IDiscordApiGuildModel, IDiscordApiMeModel, IDiscordGuildModel, IDiscordMeModel } from '../models';
import { HttpService } from '@nestjs/axios';
import { DiscordAuthMapper, DiscordGuildMapper } from '../mappers';
import { discordUserGuildsRateLimit, RedisService, userGuilds } from '@libs/redis';
import { DiscordApiBaseService } from './discord-api-base.service';
import { isAxiosError } from 'axios';

const DISCORD_API_CACHE = 30 * 60; // 30 minutes
// One retry after a short cooldown; further retries are the client's (react-query retries 503).
const RATE_LIMIT_MAX_ATTEMPTS = 2;
const RATE_LIMIT_MAX_WAIT_MS = 5_000;

@Injectable()
export class DiscordApiService {
  constructor(
    private readonly httpService: HttpService,
    private readonly discordTokenService: DiscordTokenService,
    private readonly discordGuildMapper: DiscordGuildMapper,
    private readonly discordAuthMapper: DiscordAuthMapper,
    private readonly discordBaseService: DiscordApiBaseService,
    private readonly redis: RedisService,
  ) {}

  /**
   * The page fires several requests at once and each needs this list, so concurrent cache misses share
   * one Discord call (Redis lock in `getOrSet`, shared by all api replicas). `users/@me/guilds` has a tight
   * per-user rate limit (https://discord.com/developers/docs/topics/rate-limits): a 429 stores a cooldown
   * in Redis so no replica calls Discord again before `retry_after`. Ignoring it counts toward Discord's
   * invalid-request limit (10 000 per 10 min), past which Cloudflare bans the server IP.
   */
  fetchUserGuilds(userId: string): Promise<IDiscordGuildModel[]> {
    return this.redis.getOrSet(
      userGuilds(userId),
      () => this.requestUserGuilds(userId),
      DISCORD_API_CACHE,
    );
  }

  private async requestUserGuilds(userId: string, attempt = 1): Promise<IDiscordGuildModel[]> {
    await this.waitForRateLimitCooldown(userId);
    const token = await this.discordTokenService.getValidToken(userId);

    try {
      const { data } = await firstValueFrom(
        this.httpService.get<IDiscordApiGuildModel[]>(
          'https://discord.com/api/users/@me/guilds',
          {
            params: { with_counts: true, },
            headers: { Authorization: `Bearer ${token}` }
          },
        ),
      );
      return data.map(g => this.discordGuildMapper.ApiToGuildModel(g));
    } catch (e) {
      const retryAfterMs = this.getRetryAfterMs(e);
      if (retryAfterMs === null) {
        throw e;
      }
      await this.redis.setForMs(discordUserGuildsRateLimit(userId), '1', retryAfterMs);
      if (attempt >= RATE_LIMIT_MAX_ATTEMPTS) {
        throw this.rateLimitedException();
      }
      return this.requestUserGuilds(userId, attempt + 1);
    }
  }

  private async waitForRateLimitCooldown(userId: string): Promise<void> {
    const remainingMs = await this.redis.pttl(discordUserGuildsRateLimit(userId));
    if (remainingMs <= 0) {
      return;
    }
    if (remainingMs > RATE_LIMIT_MAX_WAIT_MS) {
      throw this.rateLimitedException();
    }
    await new Promise((resolve) => setTimeout(resolve, remainingMs));
  }

  private rateLimitedException(): ServiceUnavailableException {
    return new ServiceUnavailableException('Discord is rate limiting requests, please retry in a moment');
  }

  private getRetryAfterMs(error: unknown): number | null {
    if (!isAxiosError(error) || error.response?.status !== 429) {
      return null;
    }
    const body = error.response.data as { retry_after?: number } | undefined;
    const header = Number(error.response.headers?.['retry-after']);
    const seconds = body?.retry_after ?? (Number.isFinite(header) ? header : 1);
    return Math.max(Math.ceil(seconds * 1000), 1);
  }

  async fetchUserGuildById(userId: string, guildId: string): Promise<IDiscordGuildModel> {
    const guilds = await this.fetchUserGuilds(userId);
    if (!guilds || guilds.length < 1) {
      throw new NotFoundException('User has no guilds');
    }
    const guild = guilds.find(
      (g) => g.id === guildId
    );
    if (!guild) {
      throw new NotFoundException('Cannot find specified guild');
    }
    return guild;
  }

  async fetchMeUser(userId: string): Promise<IDiscordMeModel> {
    const token = await this.discordTokenService.getValidToken(userId);
    return this.fetchMeUserByToken(token);
  }

  async fetchMeUserByToken(token: string): Promise<IDiscordMeModel> {
    const { data, } = await firstValueFrom(
      this.httpService.get<IDiscordApiMeModel>(
        'users/@me',
        this.discordBaseService.getRequestHeadersWithDiscordToken(token)
      ),
    );
    return this.discordAuthMapper.apiToMeModel(data);
  }
}
