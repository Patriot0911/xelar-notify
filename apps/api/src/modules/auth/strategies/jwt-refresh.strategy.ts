import type { AppConfig } from '@libs/config';
import { Injectable, Scope, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy, ExtractJwt } from "passport-jwt";
import { TokenType } from '../models/token-type.enum';
import { IRefreshTokenPayload } from '../models';

/**
 * Checks the signature, expiry and `use` of a refresh token. Matching it against the session and rotating
 * it happen together in `AuthService.refreshToken`, so the check and the rotation cannot race.
 */
@Injectable({
  scope: Scope.DEFAULT,
})
export class JwtRefreshStrategy extends PassportStrategy(Strategy, 'jwt-refresh',) {
  constructor(
    private readonly configService: ConfigService<AppConfig, true>,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get('JWT_SECRET_REFRESH'),
    });
  }

  validate(payload: IRefreshTokenPayload): IRefreshTokenPayload {
    // Tokens issued before per-token `jti` existed cannot be matched to a session: the user signs in again.
    if (payload.use != TokenType.Refresh || !payload.jti || !payload.sessionId) {
      throw new UnauthorizedException('Refresh denied');
    }
    return payload;
  }
}
