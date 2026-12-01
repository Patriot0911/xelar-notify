import { TokenType } from './token-type.enum';

export interface IRefreshTokenPayload {
  use: TokenType.Refresh,
  sub: string;
  sessionId: string;
  /** Random per issued refresh token; the session stores only its SHA-256 (see AuthService.refreshToken). */
  jti: string;
};
