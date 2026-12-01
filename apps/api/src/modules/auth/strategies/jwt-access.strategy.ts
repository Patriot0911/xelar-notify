import type { AppConfig } from '@libs/config';
import { Injectable, Scope, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy, ExtractJwt } from "passport-jwt";
import { IAccessTokenPayload, TokenType } from '../models';
import { accessTokenBlackList, RedisService } from '@libs/redis';
import { SessionRevocationService } from '../services/session-revocation.service';

@Injectable({
  scope: Scope.DEFAULT,
})
export class JwtAccessStrategy extends PassportStrategy(Strategy, 'jwt-access',) {
  constructor(
    private readonly configService: ConfigService<AppConfig, true>,
    private readonly redisService: RedisService,
    private readonly sessionRevocationService: SessionRevocationService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: configService.get('JWT_SECRET_ACCESS'),
      ignoreExpiration: false,
    });
  }

  async validate(payload: IAccessTokenPayload): Promise<IAccessTokenPayload> {
    if (payload.use != TokenType.Access) {
      throw new UnauthorizedException('Access denied');
    }
    const [isBlacklisted, isSessionRevoked] = await Promise.all([
      this.redisService.exists(accessTokenBlackList(payload.jti)),
      this.sessionRevocationService.isRevoked(payload.sessionId),
    ]);
    if (isBlacklisted || isSessionRevoked) {
      throw new UnauthorizedException('Token has been revoked');
    }
    return payload;
  }
}
