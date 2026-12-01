import { BadRequestException } from '@nestjs/common';
import { OAuthStateService } from './oauth-state.service';

// SEC-004: an OAuth callback is accepted only with the single-use state issued for that exact flow.
describe('OAuthStateService', () => {
  const buildRedis = () => {
    const store = new Map<string, string>();
    return {
      store,
      set: jest.fn((key: string, value: unknown) => {
        store.set(key, JSON.stringify(value));
        return Promise.resolve();
      }),
      getDel: jest.fn((key: string) => {
        const raw = store.get(key);
        store.delete(key);
        return Promise.resolve(raw ? JSON.parse(raw) : null);
      }),
    };
  };

  it('issues a long random state with a 10-minute TTL', async () => {
    const redis = buildRedis();
    const service = new OAuthStateService(redis as any);

    const a = await service.issue('discord', 'login');
    const b = await service.issue('discord', 'login');

    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(redis.set).toHaveBeenCalledWith(expect.stringContaining(a), { provider: 'discord', intent: 'login', userId: null }, 600);
  });

  it('accepts the matching state exactly once', async () => {
    const service = new OAuthStateService(buildRedis() as any);
    const state = await service.issue('discord', 'login');

    await expect(service.consume(state, 'discord', 'login')).resolves.toBeUndefined();
    await expect(service.consume(state, 'discord', 'login')).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['unknown', 'never-issued'],
  ])('rejects a %s state', async (_label, state) => {
    const service = new OAuthStateService(buildRedis() as any);
    await expect(service.consume(state, 'discord', 'login')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a state issued for another provider', async () => {
    const service = new OAuthStateService(buildRedis() as any);
    const state = await service.issue('twitch', 'link', 'u1');

    await expect(service.consume(state, 'discord', 'link', 'u1')).rejects.toBeInstanceOf(BadRequestException);
  });

  // A login state must not be usable to link an account, and vice versa.
  it('rejects a state issued for another intent', async () => {
    const service = new OAuthStateService(buildRedis() as any);
    const state = await service.issue('discord', 'login');

    await expect(service.consume(state, 'discord', 'link', 'u1')).rejects.toBeInstanceOf(BadRequestException);
  });

  // Forced linking: a link flow started by one user must not complete in another user's session.
  it('rejects a link state issued to another user', async () => {
    const service = new OAuthStateService(buildRedis() as any);
    const state = await service.issue('twitch', 'link', 'attacker');

    await expect(service.consume(state, 'twitch', 'link', 'victim')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('consumes the state even when the check fails, so it cannot be retried', async () => {
    const service = new OAuthStateService(buildRedis() as any);
    const state = await service.issue('twitch', 'link', 'u1');

    await expect(service.consume(state, 'twitch', 'link', 'other')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.consume(state, 'twitch', 'link', 'u1')).rejects.toBeInstanceOf(BadRequestException);
  });
});
