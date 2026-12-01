import { ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CryptoService } from '@libs/shared';
import { AuthService } from './auth.service';

// SEC-003: Discord login and linking must never resolve to another account by email.
describe('AuthService Discord login account resolution', () => {
  const crypto = new CryptoService({
    get: (name: string) => ({ ENCRYPTION_KEY: 'k', ENCRYPTION_SALT: 's' })[name],
  } as unknown as ConfigService);

  const discordTokens = { accessToken: 'discord-access', refreshToken: 'discord-refresh', expiresIn: 3600 };

  type User = { id: string; email?: string | null; discordId?: string | null; status?: string; roles?: unknown[] };

  const build = (users: User[], discordMe: { id: string; email: string | null; verified: boolean; globalName?: string }) => {
    const findOne = jest.fn(({ where }: { where: Partial<User> }) => {
      const found = users.find((u) =>
        Object.entries(where).every(([key, value]) => (u as Record<string, unknown>)[key] === value),
      );
      return Promise.resolve(found ? { roles: [], ...found } : null);
    });
    const usersRepository = {
      findOne,
      create: jest.fn((data: any) => ({ id: 'new-user', ...data })),
      save: jest.fn((data: any) => Promise.resolve({ id: data.id ?? 'new-user', ...data })),
      update: jest.fn().mockResolvedValue(undefined),
    };
    const authMapper = { toAuthResponse: jest.fn((user: User) => ({ userId: user.id })) };
    const service = new AuthService(
      { exchangeCodeForTokens: jest.fn().mockResolvedValue(discordTokens) } as any,
      { fetchMeUserByToken: jest.fn().mockResolvedValue(discordMe) } as any,
      {} as any,
      { hash: jest.fn().mockResolvedValue('hash') } as any,
      { signAsync: jest.fn().mockResolvedValue('jwt') } as any,
      authMapper as any,
      {} as any,
      { getRolesAccessesForUser: jest.fn().mockResolvedValue({ permissions: [], roles: [] }) } as any,
      {} as any,
      { jwt: { ttl: { access: 60, refresh: 60 }, secret: {} } } as any,
      crypto,
      {} as any,
      {} as any,
      {} as any,
      usersRepository as any,
      { create: jest.fn((d: any) => d), save: jest.fn().mockResolvedValue(undefined) } as any,
      {} as any,
    );
    return { service, usersRepository, authMapper };
  };

  const victim: User = { id: 'victim', email: 'victim@example.com', discordId: null, status: 'active' };

  describe('authByDiscordCode', () => {
    it('logs in the account already linked to the Discord id', async () => {
      const linked: User = { id: 'u1', email: 'other@example.com', discordId: 'discord-1', status: 'active' };
      const { service, usersRepository } = build([linked], { id: 'discord-1', email: 'x@example.com', verified: true });

      const res = await service.authByDiscordCode('code');

      expect(res).toEqual({ userId: 'u1' });
      expect(usersRepository.create).not.toHaveBeenCalled();
      expect(usersRepository.save.mock.calls[0][0]).toMatchObject({ id: 'u1', discordId: 'discord-1' });
    });

    it('rejects a verified Discord email that belongs to an existing account, without merging', async () => {
      const { service, usersRepository } = build([victim], {
        id: 'attacker-discord',
        email: 'victim@example.com',
        verified: true,
      });

      await expect(service.authByDiscordCode('code')).rejects.toBeInstanceOf(ConflictException);
      expect(usersRepository.save).not.toHaveBeenCalled();
      expect(usersRepository.update).not.toHaveBeenCalled();
    });

    it('never matches by an unverified Discord email: creates a separate account without the email', async () => {
      const { service, usersRepository } = build([victim], {
        id: 'attacker-discord',
        email: 'victim@example.com',
        verified: false,
      });

      const res = await service.authByDiscordCode('code');

      expect(res).toEqual({ userId: 'new-user' });
      const created = usersRepository.create.mock.calls[0][0];
      expect(created.discordId).toBe('attacker-discord');
      expect(created.email).toBeNull();
      const savedVictim = usersRepository.save.mock.calls.some(([u]: [User]) => u.id === 'victim');
      expect(savedVictim).toBe(false);
    });

    it('stores a verified email on a brand-new account', async () => {
      const { service, usersRepository } = build([], { id: 'discord-new', email: 'new@example.com', verified: true });

      await service.authByDiscordCode('code');

      expect(usersRepository.create.mock.calls[0][0]).toMatchObject({
        email: 'new@example.com',
        discordId: 'discord-new',
      });
    });

    it('never overwrites the discordId of an account found by email', async () => {
      const linkedElsewhere: User = { id: 'u2', email: 'victim@example.com', discordId: 'discord-original', status: 'active' };
      const { service, usersRepository } = build([linkedElsewhere], {
        id: 'attacker-discord',
        email: 'victim@example.com',
        verified: true,
      });

      await expect(service.authByDiscordCode('code')).rejects.toBeInstanceOf(ConflictException);
      expect(usersRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('linkDiscord', () => {
    it('rejects a Discord id already linked to another account', async () => {
      const other: User = { id: 'other', discordId: 'discord-1' };
      const { service, usersRepository } = build([other], { id: 'discord-1', email: null, verified: true });

      await expect(service.linkDiscord('me', 'code')).rejects.toThrow('already linked to another user');
      expect(usersRepository.update).not.toHaveBeenCalled();
    });

    // Before SEC-003 the Discord email of another account blocked linking; it is not an ownership signal.
    it('links even if the Discord email matches a different account', async () => {
      const { service, usersRepository } = build([victim], { id: 'discord-1', email: 'victim@example.com', verified: true });

      await service.linkDiscord('me', 'code');

      const [criteria, update] = usersRepository.update.mock.calls[0];
      expect(criteria).toEqual({ id: 'me' });
      expect(update.discordId).toBe('discord-1');
    });
  });
});
