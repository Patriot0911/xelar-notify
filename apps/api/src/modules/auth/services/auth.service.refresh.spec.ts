import { createHash } from 'crypto';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CryptoService } from '@libs/shared';
import { JwtRefreshStrategy } from '../strategies/jwt-refresh.strategy';
import { TokenType } from '../models';
import { AuthService } from './auth.service';

// SEC-005: refresh tokens are single-use; replaying an old one revokes the session.
describe('AuthService refresh-token rotation', () => {
  const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
  const future = () => new Date(Date.now() + 60_000);

  type Session = { id: string; userId: string; refreshTokenHash: string; expiresAt: Date };

  const build = (opts: { session?: Session | null; user?: Record<string, unknown> | null; casAffected?: number } = {}) => {
    let session: Session | null = opts.session === undefined
      ? { id: 's1', userId: 'u1', refreshTokenHash: sha256('jti-current'), expiresAt: future() }
      : opts.session;
    const redisKeys = new Set<string>();

    const sessionsRepository = {
      findOne: jest.fn(() => Promise.resolve(session ? { ...session } : null)),
      update: jest.fn((criteria: Partial<Session>, patch: Partial<Session>) => {
        const matches = session && Object.entries(criteria).every(([k, v]) => (session as any)[k] === v);
        if (opts.casAffected !== undefined) return Promise.resolve({ affected: opts.casAffected });
        if (matches) session = { ...session!, ...patch };
        return Promise.resolve({ affected: matches ? 1 : 0 });
      }),
      delete: jest.fn(() => {
        session = null;
        return Promise.resolve({ affected: 1 });
      }),
      create: jest.fn((d: Session) => d),
      save: jest.fn((d: Session) => {
        session = d;
        return Promise.resolve(d);
      }),
    };
    const redisService = {
      set: jest.fn((key: string) => {
        redisKeys.add(key);
        return Promise.resolve();
      }),
      exists: jest.fn((key: string) => Promise.resolve(redisKeys.has(key))),
    };
    const signAsync = jest.fn((payload: Record<string, unknown>) => Promise.resolve(JSON.stringify(payload)));
    const passwordService = { hash: jest.fn(), verify: jest.fn() };
    const sessionRevocationService = {
      revokeSessions: jest.fn((ids: string[]) => {
        if (session && ids.includes(session.id)) session = null;
        return Promise.resolve();
      }),
    };
    const user = opts.user === undefined ? { id: 'u1', status: 'active', roles: [] } : opts.user;

    const service = new AuthService(
      {} as any,
      {} as any,
      {} as any,
      passwordService as any,
      { signAsync } as any,
      { toAuthResponse: jest.fn((_u: unknown, tokens: unknown) => ({ tokens })) } as any,
      { rolesToAccess: jest.fn(() => ({ permissions: [], roles: [] })) } as any,
      { getRolesAccessesForUser: jest.fn().mockResolvedValue({ permissions: [], roles: [] }) } as any,
      redisService as any,
      { jwt: { ttl: { [TokenType.Access]: 60, [TokenType.Refresh]: 3600 }, secret: {} } } as any,
      new CryptoService({ get: (n: string) => ({ ENCRYPTION_KEY: 'k', ENCRYPTION_SALT: 's' })[n] } as unknown as ConfigService),
      {} as any,
      {} as any,
      {} as any,
      {
        findOne: jest.fn().mockResolvedValue(user),
        create: jest.fn((d: any) => ({ id: 'u1', ...d })),
        save: jest.fn((d: any) => Promise.resolve({ id: 'u1', ...d })),
      } as any,
      sessionsRepository as any,
      {} as any,
      sessionRevocationService as any,
    );
    return {
      service, sessionsRepository, redisService, signAsync, passwordService, sessionRevocationService,
      getSession: () => session,
    };
  };

  const refreshPayloadOf = (signAsync: jest.Mock) =>
    signAsync.mock.calls.map(([p]) => p).find((p) => p.use === TokenType.Refresh);

  describe('session creation', () => {
    it('stores sha256 of a random refresh jti, not a bcrypt of the JWT', async () => {
      const { service, signAsync, passwordService, getSession } = build({ session: null, user: null });

      await service.registerByEmail({ email: 'a@example.com', password: 'pw', displayName: 'A' } as any);

      const refreshPayload = refreshPayloadOf(signAsync);
      expect(refreshPayload.jti).toEqual(expect.any(String));
      expect(getSession()!.refreshTokenHash).toBe(sha256(refreshPayload.jti));
      expect(passwordService.hash).toHaveBeenCalledTimes(1); // the password only
    });

    it('gives every refresh token a different jti', async () => {
      const { service } = build();
      const a = await service.generateTokens('u1', [], [], 's1');
      const b = await service.generateTokens('u1', [], [], 's1');
      expect(a.refreshJti).not.toBe(b.refreshJti);
    });
  });

  describe('refresh', () => {
    it('rotates: issues a new pair and stores the new jti hash', async () => {
      const { service, signAsync, getSession } = build();

      await service.refreshToken('u1', 's1', 'jti-current');

      const next = refreshPayloadOf(signAsync);
      expect(getSession()!.refreshTokenHash).toBe(sha256(next.jti));
    });

    it('swaps the hash with a compare-and-set on the presented hash', async () => {
      const { service, sessionsRepository } = build();

      await service.refreshToken('u1', 's1', 'jti-current');

      expect(sessionsRepository.update).toHaveBeenCalledWith(
        { id: 's1', refreshTokenHash: sha256('jti-current') },
        { refreshTokenHash: expect.any(String) },
      );
    });

    // The core defect of SEC-005: with bcrypt over the JWT every old token kept working.
    it('refuses the previous token after a rotation', async () => {
      const { service } = build();
      await service.refreshToken('u1', 's1', 'jti-current');

      await expect(service.refreshToken('u1', 's1', 'jti-current')).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('treats an old token right after a rotation as a race: refuses but keeps the session', async () => {
      const { service, sessionRevocationService, getSession } = build();
      await service.refreshToken('u1', 's1', 'jti-current');

      await expect(service.refreshToken('u1', 's1', 'jti-current')).rejects.toBeInstanceOf(UnauthorizedException);
      expect(sessionRevocationService.revokeSessions).not.toHaveBeenCalled();
      expect(getSession()).not.toBeNull();
    });

    // Revoked through SessionRevocationService so the session's access tokens stop working too.
    it('revokes the session when a token that was never recently rotated is replayed', async () => {
      const { service, sessionRevocationService, getSession } = build();

      await expect(service.refreshToken('u1', 's1', 'jti-stolen-old')).rejects.toBeInstanceOf(UnauthorizedException);
      expect(sessionRevocationService.revokeSessions).toHaveBeenCalledWith(['s1']);
      expect(getSession()).toBeNull();
    });

    it('refuses when a concurrent refresh already swapped the hash', async () => {
      const { service, redisService } = build({ casAffected: 0 });

      await expect(service.refreshToken('u1', 's1', 'jti-current')).rejects.toBeInstanceOf(UnauthorizedException);
      expect(redisService.set).not.toHaveBeenCalled();
    });

    it('refuses an expired session', async () => {
      const { service } = build({
        session: { id: 's1', userId: 'u1', refreshTokenHash: sha256('jti-current'), expiresAt: new Date(Date.now() - 1000) },
      });

      await expect(service.refreshToken('u1', 's1', 'jti-current')).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('refuses a blocked account', async () => {
      const { service } = build({ user: { id: 'u1', status: 'blocked', roles: [] } });

      await expect(service.refreshToken('u1', 's1', 'jti-current')).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('JwtRefreshStrategy', () => {
    const strategy = new JwtRefreshStrategy({ get: () => 'test-refresh-secret' } as any);

    // Tokens issued before this change have no jti and cannot be matched to a session.
    it('rejects a refresh token without jti', () => {
      expect(() => strategy.validate({ use: TokenType.Refresh, sub: 'u1', sessionId: 's1' } as any))
        .toThrow(UnauthorizedException);
    });

    it('rejects an access token used as a refresh token', () => {
      expect(() => strategy.validate({ use: TokenType.Access, sub: 'u1', sessionId: 's1', jti: 'j' } as any))
        .toThrow(UnauthorizedException);
    });

    it('accepts a refresh token with jti and session', () => {
      const payload = { use: TokenType.Refresh, sub: 'u1', sessionId: 's1', jti: 'j' } as const;
      expect(strategy.validate(payload as any)).toEqual(payload);
    });
  });
});
