import { UnauthorizedException } from '@nestjs/common';
import { AccountStatus } from '@libs/database';
import { JwtAccessStrategy } from '../strategies/jwt-access.strategy';
import { TokenType } from '../models';
import { SessionRevocationService } from './session-revocation.service';
import { MeService } from './me.service';
import { UsersService } from '../../users/services/users.service';

// Revoking a session must end it at once: no refresh, and no use of access tokens already issued for it.
describe('Session revocation', () => {
  const ACCESS_TTL = 900;

  const buildRevocation = (sessionIds: string[] = ['s1', 's2', 's3']) => {
    const redisKeys = new Map<string, number>();
    const redis = {
      set: jest.fn((key: string, _v: unknown, ttl: number) => {
        redisKeys.set(key, ttl);
        return Promise.resolve();
      }),
      exists: jest.fn((key: string) => Promise.resolve(redisKeys.has(key))),
    };
    const sessionsRepository = {
      find: jest.fn(({ where }: { where: { id?: { _value?: string } } }) => {
        const except = where.id?._value;
        return Promise.resolve(sessionIds.filter((id) => id !== except).map((id) => ({ id })));
      }),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    const service = new SessionRevocationService(
      redis as any,
      { jwt: { ttl: { access: ACCESS_TTL, refresh: 3600 } } } as any,
      sessionsRepository as any,
    );
    return { service, redis, redisKeys, sessionsRepository };
  };

  describe('SessionRevocationService', () => {
    it('marks each session revoked for longer than an access token lives, then deletes the rows', async () => {
      const { service, redis, redisKeys, sessionsRepository } = buildRevocation();

      await service.revokeSessions(['s1', 's2']);

      expect([...redisKeys.keys()]).toEqual([expect.stringContaining('s1'), expect.stringContaining('s2')]);
      for (const ttl of redisKeys.values()) expect(ttl).toBeGreaterThanOrEqual(ACCESS_TTL);
      expect(redis.set.mock.invocationCallOrder[0]).toBeLessThan(sessionsRepository.delete.mock.invocationCallOrder[0]);
      expect(sessionsRepository.delete).toHaveBeenCalledTimes(1);
    });

    it('does nothing for an empty list', async () => {
      const { service, redis, sessionsRepository } = buildRevocation();

      await service.revokeSessions([]);

      expect(redis.set).not.toHaveBeenCalled();
      expect(sessionsRepository.delete).not.toHaveBeenCalled();
    });

    it('revokes every session of a user', async () => {
      const { service } = buildRevocation();

      await expect(service.revokeAllForUser('u1')).resolves.toBe(3);
      await expect(service.isRevoked('s1')).resolves.toBe(true);
      await expect(service.isRevoked('s3')).resolves.toBe(true);
    });

    it('can keep the session the request came from', async () => {
      const { service } = buildRevocation();

      await expect(service.revokeAllForUser('u1', 's2')).resolves.toBe(2);
      await expect(service.isRevoked('s2')).resolves.toBe(false);
      await expect(service.isRevoked('s1')).resolves.toBe(true);
    });
  });

  describe('JwtAccessStrategy', () => {
    const payload = { use: TokenType.Access, sub: 'u1', jti: 'a1', sessionId: 's1', permissions: [], roles: [] };

    const buildStrategy = async (revokedIds: string[]) => {
      const { service } = buildRevocation();
      await service.revokeSessions(revokedIds);
      const redis = { exists: jest.fn().mockResolvedValue(false) };
      return new JwtAccessStrategy({ get: () => 'test-access-secret' } as any, redis as any, service);
    };

    it('refuses an access token of a revoked session', async () => {
      const strategy = await buildStrategy(['s1']);
      await expect(strategy.validate(payload as any)).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('accepts an access token of a live session', async () => {
      const strategy = await buildStrategy(['other']);
      await expect(strategy.validate(payload as any)).resolves.toEqual(payload);
    });
  });

  describe('password change (MeService)', () => {
    const build = (user: Record<string, unknown>) => {
      const revocation = { revokeAllForUser: jest.fn().mockResolvedValue(1) };
      const usersRepository = {
        findOne: jest.fn().mockResolvedValue({ ...user }),
        save: jest.fn().mockResolvedValue(undefined),
      };
      const passwordService = {
        verify: jest.fn((hash: string, plain: string) => Promise.resolve(hash === `hash:${plain}`)),
        hash: jest.fn((plain: string) => Promise.resolve(`hash:${plain}`)),
      };
      const service = new MeService({} as any, passwordService as any, revocation as any, usersRepository as any);
      return { service, revocation, usersRepository };
    };

    it('revokes every other session after the password changes', async () => {
      const { service, revocation, usersRepository } = build({ id: 'u1', password: 'hash:old' });

      await service.updateProfile('u1', { oldPassword: 'old', newPassword: 'new' } as any, 'current');

      expect(usersRepository.save).toHaveBeenCalled();
      expect(revocation.revokeAllForUser).toHaveBeenCalledWith('u1', 'current');
    });

    // A Discord-only account setting its first password is also a credential change.
    it('revokes other sessions when a first password is set', async () => {
      const { service, revocation } = build({ id: 'u1', password: null });

      await service.updateProfile('u1', { newPassword: 'new' } as any, 'current');

      expect(revocation.revokeAllForUser).toHaveBeenCalledWith('u1', 'current');
    });

    it('keeps sessions when only the display name changes', async () => {
      const { service, revocation } = build({ id: 'u1', password: 'hash:old' });

      await service.updateProfile('u1', { displayName: 'New name' } as any, 'current');

      expect(revocation.revokeAllForUser).not.toHaveBeenCalled();
    });

    it('keeps sessions when the old password is wrong', async () => {
      const { service, revocation } = build({ id: 'u1', password: 'hash:old' });

      await expect(service.updateProfile('u1', { oldPassword: 'bad', newPassword: 'new' } as any, 'current'))
        .rejects.toThrow('Invalid old password');
      expect(revocation.revokeAllForUser).not.toHaveBeenCalled();
    });
  });

  describe('admin actions (UsersService)', () => {
    const build = () => {
      const revocation = {
        revokeAllForUser: jest.fn().mockResolvedValue(2),
        revokeSessions: jest.fn().mockResolvedValue(undefined),
      };
      const usersRepository = {
        findOne: jest.fn().mockResolvedValue({ id: 'u1' }),
        update: jest.fn().mockResolvedValue(undefined),
      };
      const sessionsRepository = {
        findOne: jest.fn().mockResolvedValue({ id: 's1', userId: 'u1' }),
        remove: jest.fn(),
      };
      const service = new UsersService(
        {} as any,
        revocation as any,
        usersRepository as any,
        sessionsRepository as any,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
      );
      return { service, revocation, usersRepository, sessionsRepository };
    };

    it('revokes all sessions when an account is blocked', async () => {
      const { service, revocation, usersRepository } = build();

      await service.updateUserStatus('u1', AccountStatus.BLOCKED);

      expect(usersRepository.update).toHaveBeenCalledWith('u1', { status: AccountStatus.BLOCKED });
      expect(revocation.revokeAllForUser).toHaveBeenCalledWith('u1');
    });

    it('does not revoke sessions when an account is unblocked', async () => {
      const { service, revocation } = build();

      await service.updateUserStatus('u1', AccountStatus.ACTIVE);

      expect(revocation.revokeAllForUser).not.toHaveBeenCalled();
    });

    it('revokes (not just deletes) a session removed by an admin', async () => {
      const { service, revocation, sessionsRepository } = build();

      await service.deleteUserSession('u1', 's1');

      expect(revocation.revokeSessions).toHaveBeenCalledWith(['s1']);
      expect(sessionsRepository.remove).not.toHaveBeenCalled();
    });
  });
});
