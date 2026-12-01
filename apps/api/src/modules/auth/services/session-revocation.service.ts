import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Not, Repository } from 'typeorm';
import { authConfig } from '@libs/config/configs';
import { UserSessionEntity } from '@libs/database/entities';
import { RedisService, revokedSession } from '@libs/redis';

/** Covers clock skew between issuing and checking an access token. */
const REVOKED_MARKER_MARGIN_SECONDS = 30;

/**
 * Ends sessions immediately. Deleting a `user_sessions` row stops refreshes, but access tokens already
 * issued for it stay valid until they expire, so each revoked session id is also marked in Redis for one
 * access-token lifetime; `JwtAccessStrategy` refuses tokens of a marked session.
 */
@Injectable()
export class SessionRevocationService {
  private readonly logger = new Logger(SessionRevocationService.name);

  constructor(
    private readonly redis: RedisService,
    @Inject(authConfig.KEY)
    private readonly authConfigService: ConfigType<typeof authConfig>,
    @InjectRepository(UserSessionEntity)
    private readonly sessionsRepository: Repository<UserSessionEntity>,
  ) {}

  async revokeSessions(sessionIds: string[]): Promise<void> {
    if (!sessionIds.length) return;

    // Mark first: if the delete fails, the tokens are still refused.
    const ttl = this.authConfigService.jwt.ttl.access + REVOKED_MARKER_MARGIN_SECONDS;
    await Promise.all(sessionIds.map((id) => this.redis.set(revokedSession(id), 1, ttl)));
    await this.sessionsRepository.delete({ id: In(sessionIds) });
  }

  /** Revokes every session of the user, optionally keeping the one the request came from. */
  async revokeAllForUser(userId: string, exceptSessionId?: string): Promise<number> {
    const sessions = await this.sessionsRepository.find({
      where: exceptSessionId ? { userId, id: Not(exceptSessionId) } : { userId },
      select: { id: true },
    });
    await this.revokeSessions(sessions.map((s) => s.id));
    if (sessions.length) {
      this.logger.log(`Revoked ${sessions.length} session(s) of user ${userId}`);
    }
    return sessions.length;
  }

  async isRevoked(sessionId: string): Promise<boolean> {
    return this.redis.exists(revokedSession(sessionId));
  }
}
