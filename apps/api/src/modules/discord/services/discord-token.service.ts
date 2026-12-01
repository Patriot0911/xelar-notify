import { UserEntity } from '@libs/database';
import { DiscordNotConnectedException, DiscordTokenRevokedException } from '../../auth/exceptions';
import { InjectRepository } from '@nestjs/typeorm';
import { CryptoService } from '@libs/shared';
import { DiscordAuthService } from './discord-auth.service';
import { Repository } from 'typeorm';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { discordTokenRefreshLock, RedisService } from '@libs/redis';

const REFRESH_LOCK_TTL_SECONDS = 15;
const REFRESH_WAIT_MS = 10_000;
const REFRESH_POLL_MS = 200;

@Injectable()
export class DiscordTokenService {
  constructor(
    private readonly crypto: CryptoService,
    private readonly discordAuthService: DiscordAuthService,
    @InjectRepository(UserEntity)
    private readonly usersRepository: Repository<UserEntity>,
    private readonly redis: RedisService,
  ) {}

  async getValidToken(userId: string): Promise<string> {
    const user = await this.getUserWithTokens(userId);

    if (!this.isExpired(user.discordTokenExpiresAt!)) {
      return this.crypto.decrypt(user.discordAccessToken!);
    }

    return this.refreshOnce(userId);
  }

  async validateConnection(userId: string): Promise<void> {
    const user = await this.getUserWithTokens(userId);

    if (this.isExpired(user.discordTokenExpiresAt!)) {
      await this.refreshOnce(userId);
    }
  }

  /**
   * Discord refresh tokens are single-use: each refresh returns a new one and invalidates the old. A page
   * fires several requests at once, so without this lock each would refresh with the same token, all but
   * the first would get `invalid_grant`, and those requests would fail. One request refreshes; the others
   * wait for the new token to land in the database.
   */
  private async refreshOnce(userId: string): Promise<string> {
    const lockKey = discordTokenRefreshLock(userId);

    if (await this.redis.setNX(lockKey, '1', REFRESH_LOCK_TTL_SECONDS)) {
      try {
        const user = await this.getUserWithTokens(userId);
        if (!this.isExpired(user.discordTokenExpiresAt!)) {
          return this.crypto.decrypt(user.discordAccessToken!);
        }
        return await this.refresh(userId, user.discordRefreshToken!);
      } finally {
        await this.redis.delete(lockKey);
      }
    }

    const deadline = Date.now() + REFRESH_WAIT_MS;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, REFRESH_POLL_MS));
      const user = await this.getUserWithTokens(userId);
      if (!this.isExpired(user.discordTokenExpiresAt!)) {
        return this.crypto.decrypt(user.discordAccessToken!);
      }
      if (!(await this.redis.exists(lockKey))) {
        break;
      }
    }

    // The refreshing request failed or stalled: no second refresh here, the client retries the request.
    throw new ServiceUnavailableException('Discord token refresh did not complete, please retry');
  }


  async refresh(userId: string, encryptedRefreshToken: string): Promise<string> {
    const refreshToken = this.crypto.decrypt(encryptedRefreshToken);

    try {
      const data = await this.discordAuthService.refreshToken(refreshToken);

      await this.usersRepository.update(
        { id: userId },
        {
          discordAccessToken: this.crypto.encrypt(data.accessToken),
          discordRefreshToken: this.crypto.encrypt(data.refreshToken),
          discordTokenExpiresAt: new Date(Date.now() + data.expiresIn * 1000),
        },
      );

      return data.accessToken;
    } catch (e) {
      // Only a refused grant means the link is dead; a network error or Discord 5xx must not disconnect the user.
      if (!(e instanceof DiscordTokenRevokedException)) {
        throw e;
      }
      await this.usersRepository.update(
        { id: userId },
        {
          discordAccessToken: null,
          discordRefreshToken: null,
          discordTokenExpiresAt: null,
        },
      );
      throw e;
    }
  }

  isExpired(expiresAt: Date | null | string): boolean {
    if (!expiresAt) return true;
    const expireDate = new Date(expiresAt);
    return new Date() >= new Date(expireDate.getTime() - 5 * 60 * 1000);
  }

  private async getUserWithTokens(userId: string): Promise<UserEntity> {
    const user = await this.usersRepository.findOne({
      where: { id: userId },
      select: {
        id: true,
        discordId: true,
        discordAccessToken: true,
        discordRefreshToken: true,
        discordTokenExpiresAt: true,
      },
    });

    if (
      !user?.discordId
      || !user.discordAccessToken
      || !user.discordRefreshToken
      || !user.discordTokenExpiresAt
    ) {
      throw new DiscordNotConnectedException();
    }

    return user;
  }
}
