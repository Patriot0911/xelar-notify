import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { NotificationCostType, TwitchStreamerEvents } from '@libs/database';
import { TwitchNotificationsService } from './twitch-notifications.service';

// SEC-006: a bot notification may only target a text channel of the guild the caller is authorized for.
describe('TwitchNotificationsService channel binding', () => {
  const guildChannels = [{ id: 'chan-own', name: 'general', position: 0, parentId: null, topic: null }];

  const build = (existing?: Record<string, unknown>) => {
    // Stands in for the sanitized payload the real service returns, so the tests can see which object is stored.
    const discordPayloadService = { validateBotPayload: jest.fn(() => ({ content: 'sanitized' })) };
    const discordBotService = { getGuildTextChannels: jest.fn().mockResolvedValue(guildChannels) };
    const discordGuildAccessService = {
      assertAccess: jest.fn().mockResolvedValue(undefined),
      assertAccessAdmin: jest.fn().mockResolvedValue(undefined),
    };
    const discordNotificationRepository = {
      create: jest.fn((d: any) => d),
      save: jest.fn((d: any) => Promise.resolve(d)),
      findOne: jest.fn().mockResolvedValue(existing ? { ...existing } : null),
    };
    const userRepository = {
      createQueryBuilder: jest.fn(() => ({
        update: jest.fn().mockReturnThis(),
        set: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        setParameters: jest.fn().mockReturnThis(),
        execute: jest.fn().mockResolvedValue({ affected: 1 }),
      })),
      findOne: jest.fn().mockResolvedValue({ balance: 100 }),
    };
    const service = new TwitchNotificationsService(
      { getOrCreateEvent: jest.fn().mockResolvedValue({ id: 'event-1' }), allowsPersonalSubscriptions: jest.fn() } as any,
      discordPayloadService as any,
      {} as any,
      discordGuildAccessService as any,
      { resolveCost: jest.fn().mockReturnValue(1) } as any,
      { getOrCreateGuild: jest.fn().mockResolvedValue({ id: 'guild-row' }) } as any,
      discordBotService as any,
      discordNotificationRepository as any,
      {} as any,
      userRepository as any,
      {} as any,
    );
    return { service, discordPayloadService, discordBotService, discordGuildAccessService, discordNotificationRepository, userRepository };
  };

  const createDto = (channelId: string) => ({
    broadcasterId: 'b1',
    event: TwitchStreamerEvents.STREAM_ONLINE,
    costType: NotificationCostType.Personal,
    payload: { content: 'live' },
    guildId: 'guild-own',
    channelId,
  });

  describe('createDiscordNotification', () => {
    it('creates a notification for a text channel of the guild', async () => {
      const { service, discordBotService, discordNotificationRepository } = build();

      await service.createDiscordNotification(createDto('chan-own') as any, 'user-1');

      expect(discordBotService.getGuildTextChannels).toHaveBeenCalledWith('guild-own');
      expect(discordNotificationRepository.save).toHaveBeenCalledWith(expect.objectContaining({ channelId: 'chan-own' }));
    });

    it('stores the sanitized payload returned by validation, not the raw request payload', async () => {
      const { service, discordPayloadService, discordNotificationRepository } = build();

      await service.createDiscordNotification(createDto('chan-own') as any, 'user-1');

      expect(discordPayloadService.validateBotPayload).toHaveBeenCalledWith({ content: 'live' });
      expect(discordNotificationRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ messagePayload: { content: 'sanitized' } }),
      );
    });

    it('rejects a channel of another guild before charging the balance', async () => {
      const { service, discordNotificationRepository, userRepository } = build();

      await expect(service.createDiscordNotification(createDto('chan-foreign') as any, 'user-1'))
        .rejects.toBeInstanceOf(BadRequestException);
      expect(userRepository.createQueryBuilder).not.toHaveBeenCalled();
      expect(discordNotificationRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('updateDiscordNotification', () => {
    const existing = { id: 'n1', onwerId: 'owner', channelId: 'chan-own', guild: { discordGuildId: 'guild-own' } };

    it('rejects moving the notification to a channel of another guild', async () => {
      const { service, discordNotificationRepository } = build(existing);

      await expect(service.updateDiscordNotification('n1', { channelId: 'chan-foreign' }, 'owner'))
        .rejects.toBeInstanceOf(BadRequestException);
      expect(discordNotificationRepository.save).not.toHaveBeenCalled();
    });

    it('accepts a channel of the same guild', async () => {
      const { service, discordNotificationRepository } = build({ ...existing, channelId: 'chan-old' });

      await service.updateDiscordNotification('n1', { channelId: 'chan-own' }, 'owner');

      expect(discordNotificationRepository.save).toHaveBeenCalledWith(expect.objectContaining({ channelId: 'chan-own' }));
    });

    it('stores the sanitized payload on update', async () => {
      const { service, discordNotificationRepository } = build(existing);

      await service.updateDiscordNotification('n1', { payload: { content: 'raw', tts: true } } as any, 'owner');

      expect(discordNotificationRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ messagePayload: { content: 'sanitized' } }),
      );
    });

    it('does not query channels when the channel is unchanged', async () => {
      const { service, discordBotService } = build(existing);

      await service.updateDiscordNotification('n1', { channelId: 'chan-own', isDisabled: true }, 'owner');

      expect(discordBotService.getGuildTextChannels).not.toHaveBeenCalled();
    });

    // The owner may have lost access to the guild since creating the notification.
    it('re-checks guild access for the owner', async () => {
      const { service, discordGuildAccessService, discordNotificationRepository } = build(existing);
      discordGuildAccessService.assertAccess.mockRejectedValue(new ForbiddenException());

      await expect(service.updateDiscordNotification('n1', { isDisabled: true }, 'owner'))
        .rejects.toBeInstanceOf(ForbiddenException);
      expect(discordGuildAccessService.assertAccess).toHaveBeenCalledWith('owner', 'guild-own');
      expect(discordNotificationRepository.save).not.toHaveBeenCalled();
    });

    it('requires admin access for a non-owner', async () => {
      const { service, discordGuildAccessService } = build(existing);

      await service.updateDiscordNotification('n1', { isDisabled: true }, 'someone-else');

      expect(discordGuildAccessService.assertAccessAdmin).toHaveBeenCalledWith('someone-else', 'guild-own');
      expect(discordGuildAccessService.assertAccess).not.toHaveBeenCalled();
    });
  });
});
