import { BadRequestException } from '@nestjs/common';
import { AuthController } from './auth.controller';

// SEC-004: the state is checked before the authorization code is exchanged or any account is touched.
describe('AuthController OAuth state', () => {
  const build = (consumeResult: 'ok' | 'reject' = 'ok') => {
    const authService = {
      authByDiscordCode: jest.fn().mockResolvedValue({ user: {} }),
      linkDiscord: jest.fn().mockResolvedValue(undefined),
      linkTwitch: jest.fn().mockResolvedValue(undefined),
    };
    const discordAuthService = {
      getDiscordAuthRedirectUri: jest.fn((state: string) => `https://discord.test/oauth2/authorize?state=${state}`),
    };
    const twitchUserAuthService = {
      getAuthRedirectUri: jest.fn((state: string) => Promise.resolve(`https://twitch.test/oauth2/authorize?state=${state}`)),
    };
    const oauthStateService = {
      issue: jest.fn().mockResolvedValue('issued-state'),
      consume: consumeResult === 'ok'
        ? jest.fn().mockResolvedValue(undefined)
        : jest.fn().mockRejectedValue(new BadRequestException()),
    };
    const controller = new AuthController(
      authService as any,
      discordAuthService as any,
      twitchUserAuthService as any,
      {} as any,
      oauthStateService as any,
    );
    return { controller, authService, oauthStateService };
  };

  const asUser = (sub: string) => ({ user: { sub } });

  describe('start endpoints', () => {
    it('issues a login state for Discord sign-in and returns it with the URL', async () => {
      const { controller, oauthStateService } = build();

      const res = await controller.startDiscordLogin();

      expect(oauthStateService.issue).toHaveBeenCalledWith('discord', 'login');
      expect(res).toEqual({ url: expect.stringContaining('state=issued-state'), state: 'issued-state' });
    });

    it('binds a Discord link state to the signed-in user', async () => {
      const { controller, oauthStateService } = build();

      await controller.startDiscordLink(asUser('u1'));

      expect(oauthStateService.issue).toHaveBeenCalledWith('discord', 'link', 'u1');
    });

    it('binds a Twitch link state to the signed-in user', async () => {
      const { controller, oauthStateService } = build();

      const res = await controller.startTwitchLink(asUser('u1'));

      expect(oauthStateService.issue).toHaveBeenCalledWith('twitch', 'link', 'u1');
      expect(res.url).toContain('state=issued-state');
    });
  });

  describe('callbacks', () => {
    it('signs in with Discord only after the login state is consumed', async () => {
      const { controller, authService, oauthStateService } = build();

      await controller.authByDiscord({ code: 'c', state: 's' });

      expect(oauthStateService.consume).toHaveBeenCalledWith('s', 'discord', 'login');
      expect(authService.authByDiscordCode).toHaveBeenCalledWith('c');
    });

    it('does not exchange the Discord code when the state is rejected', async () => {
      const { controller, authService } = build('reject');

      await expect(controller.authByDiscord({ code: 'c', state: 'forged' })).rejects.toBeInstanceOf(BadRequestException);
      expect(authService.authByDiscordCode).not.toHaveBeenCalled();
    });

    it('links Discord only with a link state of the same user', async () => {
      const { controller, authService, oauthStateService } = build();

      await controller.linkDiscord(asUser('u1'), { code: 'c', state: 's' });

      expect(oauthStateService.consume).toHaveBeenCalledWith('s', 'discord', 'link', 'u1');
      expect(authService.linkDiscord).toHaveBeenCalledWith('u1', 'c');
    });

    it('does not link Twitch when the state is rejected', async () => {
      const { controller, authService, oauthStateService } = build('reject');

      await expect(controller.linkTwitch(asUser('victim'), { code: 'c', state: 'attacker-state' }))
        .rejects.toBeInstanceOf(BadRequestException);
      expect(oauthStateService.consume).toHaveBeenCalledWith('attacker-state', 'twitch', 'link', 'victim');
      expect(authService.linkTwitch).not.toHaveBeenCalled();
    });
  });
});
