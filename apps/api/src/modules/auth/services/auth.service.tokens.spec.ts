import { ConfigService } from '@nestjs/config';
import { CryptoService } from '@libs/shared';
import { AuthService } from './auth.service';

// SEC-002: OAuth tokens must never be written to `users` in plaintext.
describe('AuthService token storage', () => {
  const crypto = new CryptoService({
    get: (name: string) => ({ ENCRYPTION_KEY: 'k', ENCRYPTION_SALT: 's' })[name],
  } as unknown as ConfigService);

  const discordTokens = { accessToken: 'discord-access', refreshToken: 'discord-refresh', expiresIn: 3600 };
  const discordMe = { id: 'discord-1', email: 'user@example.com', globalName: 'User' };

  const build = (existingUser: any) => {
    const usersRepository = {
      findOne: jest.fn().mockResolvedValue(existingUser),
      create: jest.fn((data: any) => ({ id: 'new-user', ...data })),
      save: jest.fn((data: any) => Promise.resolve({ id: 'new-user', ...data })),
      update: jest.fn().mockResolvedValue(undefined),
    };
    const service = new AuthService(
      { exchangeCodeForTokens: jest.fn().mockResolvedValue(discordTokens) } as any,
      { fetchMeUserByToken: jest.fn().mockResolvedValue(discordMe) } as any,
      {} as any,
      { hash: jest.fn().mockResolvedValue('hash') } as any,
      { signAsync: jest.fn().mockResolvedValue('jwt') } as any,
      { toAuthResponse: jest.fn().mockReturnValue({}) } as any,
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
    return { service, usersRepository };
  };

  const expectEncrypted = (stored: string, plain: string) => {
    expect(stored).not.toBe(plain);
    expect(crypto.isEncrypted(stored)).toBe(true);
    expect(crypto.decrypt(stored)).toBe(plain);
  };

  it('encrypts tokens for a new Discord user', async () => {
    const { service, usersRepository } = build(null);
    await service.authByDiscordCode('code');
    const created = usersRepository.create.mock.calls[0][0];
    expectEncrypted(created.discordAccessToken, 'discord-access');
    expectEncrypted(created.discordRefreshToken, 'discord-refresh');
  });

  it('encrypts tokens for an existing user logging in with Discord', async () => {
    const { service, usersRepository } = build({ id: 'u1', status: 'active', discordId: 'discord-1', roles: [] });
    await service.authByDiscordCode('code');
    const saved = usersRepository.save.mock.calls[0][0];
    expectEncrypted(saved.discordAccessToken, 'discord-access');
    expectEncrypted(saved.discordRefreshToken, 'discord-refresh');
  });

  it('encrypts tokens when linking Discord', async () => {
    const { service, usersRepository } = build(null);
    await service.linkDiscord('u1', 'code');
    const [, update] = usersRepository.update.mock.calls[0];
    expectEncrypted(update.discordAccessToken, 'discord-access');
    expectEncrypted(update.discordRefreshToken, 'discord-refresh');
    expect(update.discordTokenExpiresAt).toBeInstanceOf(Date);
  });
});
