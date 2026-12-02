import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder } from 'typeorm';
import { DiscordNotificationEntity, NotificationCostType, NotificationLogEntity, NotificationLogStatus, NotificationStatus, TwitchStreamerEvents, UserEntity, WebhookNotificationEntity, WebhookType, } from '@libs/database';
import { TwitchSubscriptionService } from '../../twitch-subscriptions/services';
import { DiscordPayloadService } from '../../notification-payload/services';
import { DiscordBotService, DiscordGuildAccessService, DiscordGuildService, DiscordWebhookService } from '../../discord/services';
import {
  CreateDiscordNotificationDto,
  CreateWebhookNotificationDto,
  GetGuildNotificationsDto,
  UpdateDiscordNotificationDto,
  UpdateWebhookNotificationDto,
} from '../dto';
import { applySearch, IGenericListPayloadResponse } from 'apps/api/src/shared';
import { NOTIFICATION_SEARCH_COLUMNS } from '../notifications.constants';
import { NotificationsService } from './notifications.service';

/** A notification as returned by the list endpoints — with the time of its latest successful delivery. */
export type TNotificationListItem<T> = T & { lastSentAt: Date | null };

@Injectable()
export class TwitchNotificationsService {
  readonly publicStreamerEvents: TwitchStreamerEvents[] = [
    TwitchStreamerEvents.STREAM_ONLINE,
  ];

  constructor(
    private readonly twitchSubscriptionService: TwitchSubscriptionService,
    private readonly discordPayloadService: DiscordPayloadService,
    private readonly discordWebhookService: DiscordWebhookService,
    private readonly discordGuildAccessService: DiscordGuildAccessService,
    private readonly notificationsService: NotificationsService,
    private readonly discordGuildService: DiscordGuildService,
    private readonly discordBotService: DiscordBotService,
    @InjectRepository(DiscordNotificationEntity)
    private readonly discordNotificationRepository: Repository<DiscordNotificationEntity>,
    @InjectRepository(WebhookNotificationEntity)
    private readonly webhookNotificationRepository: Repository<WebhookNotificationEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(NotificationLogEntity)
    private readonly notificationLogRepository: Repository<NotificationLogEntity>,
  ) {}

  async createDiscordNotification(
    dto: CreateDiscordNotificationDto,
    ownerId: string,
  ): Promise<DiscordNotificationEntity> {
    await this.assertCanCreate(ownerId, dto.broadcasterId, dto.event);
    await this.assertCanAfford(ownerId, dto.broadcasterId, dto.costType, dto.guildId);

    const subscription = await this.twitchSubscriptionService.getOrCreateEvent(
      dto.broadcasterId,
      dto.event,
    );

    const messagePayload = this.discordPayloadService.validateBotPayload(
      dto.payload,
    );
    await this.assertChannelInGuild(dto.guildId, dto.channelId);

    const cost = this.notificationsService.resolveCost(dto.costType);
    await this.applyCharge(ownerId, cost, dto.costType, dto.guildId);

    const guild = await this.discordGuildService.getOrCreateGuild(dto.guildId);

    const notification = this.discordNotificationRepository.create({
      streamerEventId: subscription.id,
      guildId: guild.id,
      channelId: dto.channelId,
      messagePayload: messagePayload as any,
      onwerId: ownerId,
      costType: dto.costType,
      cost,
      gameFilters: dto.gameFilters ?? [],
    });

    return this.discordNotificationRepository.save(notification);
  }

  async createWebhookNotification(
    dto: CreateWebhookNotificationDto,
    ownerId: string,
    guildId?: string
  ): Promise<WebhookNotificationEntity> {
    await this.assertCanCreate(ownerId, dto.broadcasterId, dto.event);
    await this.assertCanAfford(ownerId, dto.broadcasterId, dto.costType, guildId);

    const subscription = await this.twitchSubscriptionService.getOrCreateEvent(
      dto.broadcasterId,
      dto.event,
    );

    const webhookType = this.notificationsService.detectWebhookType(dto.webhookUrl);
    const messagePayload =
      webhookType === WebhookType.DISCORD
        ? this.discordPayloadService.validateWebhookPayload(dto.payload)
        : dto.payload;

    const cost = this.notificationsService.resolveCost(dto.costType);

    const notification = this.webhookNotificationRepository.create({
      streamerEventId: subscription.id,
      type: webhookType,
      webhookUrl: dto.webhookUrl,
      messagePayload: messagePayload as any,
      onwerId: ownerId,
      costType: dto.costType,
      cost,
      gameFilters: dto.gameFilters ?? [],
    });

    if (guildId) {
      await this.discordWebhookService.validateDiscordWebhook(dto.webhookUrl, guildId);
      // todo: check if user associated with guild
      const guild = await this.discordGuildService.getOrCreateGuild(guildId);
      notification.guildId = guild.id;
    }

    await this.applyCharge(ownerId, cost, dto.costType, guildId);

    return this.webhookNotificationRepository.save(notification);
  }

  async getGuildBotNotifications(
    discordGuildId: string,
    params: GetGuildNotificationsDto,
  ): Promise<IGenericListPayloadResponse<TNotificationListItem<DiscordNotificationEntity>>> {
    const qb = this.botListQuery().where('guild.discordGuildId = :discordGuildId', { discordGuildId });
    return this.paginate(qb, params);
  }

  async getGuildWebhookNotifications(
    discordGuildId: string,
    params: GetGuildNotificationsDto,
  ): Promise<IGenericListPayloadResponse<TNotificationListItem<WebhookNotificationEntity>>> {
    const qb = this.webhookListQuery().where('guild.discordGuildId = :discordGuildId', { discordGuildId });
    return this.paginate(qb, params);
  }

  /** Bot notifications created by `ownerId`, across all servers. */
  async getMyBotNotifications(
    ownerId: string,
    params: GetGuildNotificationsDto,
  ): Promise<IGenericListPayloadResponse<TNotificationListItem<DiscordNotificationEntity>>> {
    return this.paginate(this.botListQuery().where('n.onwerId = :ownerId', { ownerId }), params);
  }

  /** Webhook notifications created by `ownerId`. */
  async getMyWebhookNotifications(
    ownerId: string,
    params: GetGuildNotificationsDto,
  ): Promise<IGenericListPayloadResponse<TNotificationListItem<WebhookNotificationEntity>>> {
    return this.paginate(this.webhookListQuery().where('n.onwerId = :ownerId', { ownerId }), params);
  }

  private botListQuery() {
    return this.discordNotificationRepository
      .createQueryBuilder('n')
      .leftJoinAndSelect('n.guild', 'guild')
      .leftJoinAndSelect('n.streamerEvent', 'event')
      .leftJoinAndSelect('event.streamer', 'streamer');
  }

  private webhookListQuery() {
    return this.webhookNotificationRepository
      .createQueryBuilder('n')
      .leftJoinAndSelect('n.guild', 'guild')
      .leftJoinAndSelect('n.streamerEvent', 'event')
      .leftJoinAndSelect('event.streamer', 'streamer');
  }

  private async paginate<T extends DiscordNotificationEntity | WebhookNotificationEntity>(
    qb: SelectQueryBuilder<T>,
    { page, pageSize, search }: GetGuildNotificationsDto,
  ): Promise<IGenericListPayloadResponse<TNotificationListItem<T>>> {
    applySearch(qb, NOTIFICATION_SEARCH_COLUMNS, search);

    const [items, count] = await qb
      .orderBy('n.createdAt', 'DESC')
      .addOrderBy('n.id', 'ASC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();

    const lastSent = await this.getLastSentAt(items.map((n) => n.id));

    return {
      items: items.map((n) => Object.assign(n, { lastSentAt: lastSent.get(n.id) ?? null })),
      meta: { count },
    };
  }

  /** Time of the latest successful delivery per notification (bot and webhook ids never collide — both are uuids). */
  private async getLastSentAt(notificationIds: string[]): Promise<Map<string, Date>> {
    if (!notificationIds.length) return new Map();

    const rows: { notificationId: string; lastSentAt: Date }[] = await this.notificationLogRepository
      .createQueryBuilder('log')
      .select('log.notificationId', 'notificationId')
      .addSelect('MAX(log.createdAt)', 'lastSentAt')
      .where('log.notificationId IN (:...notificationIds)', { notificationIds })
      .andWhere('log.status = :status', { status: NotificationLogStatus.Sent })
      .groupBy('log.notificationId')
      .getRawMany();

    return new Map(rows.map((r) => [r.notificationId, new Date(r.lastSentAt)]));
  }

  async updateDiscordNotification(
    id: string,
    dto: UpdateDiscordNotificationDto,
    ownerId: string,
  ): Promise<DiscordNotificationEntity> {
    const notification = await this.discordNotificationRepository.findOne({
      where: { id, },
      relations: ['guild'],
    });

    if (!notification) {
      throw new NotFoundException('Notification not found');
    }

    // SEC-006: the owner may have lost access to the guild since creating the notification, so guild
    // access is re-checked for the owner too (same level as on create); other users need admin access.
    const { discordGuildId } = notification.guild;
    if (notification.onwerId === ownerId) {
      await this.discordGuildAccessService.assertAccess(ownerId, discordGuildId);
    } else {
      await this.discordGuildAccessService.assertAccessAdmin(ownerId, discordGuildId);
    }

    if (dto.payload !== undefined) {
      const messagePayload = this.discordPayloadService.validateBotPayload(
        dto.payload,
      );
      notification.messagePayload = messagePayload as any;
    }

    if (dto.channelId !== undefined && dto.channelId !== notification.channelId) {
      await this.assertChannelInGuild(discordGuildId, dto.channelId);
      notification.channelId = dto.channelId;
    }

    if (dto.costType !== undefined) notification.costType  = dto.costType;
    if (dto.isDisabled !== undefined) notification.isDisabled = dto.isDisabled;
    if (dto.gameFilters !== undefined) notification.gameFilters = dto.gameFilters;

    notification.status = NotificationStatus.Active;

    return this.discordNotificationRepository.save(notification);
  }

  async updateWebhookNotification(
    id: string,
    dto: UpdateWebhookNotificationDto,
    ownerId: string,
  ): Promise<WebhookNotificationEntity> {
    const notification = await this.webhookNotificationRepository.findOne({
      where: { id, },
      select: ['id', 'onwerId', 'guildId', 'webhookUrl', 'messagePayload', 'costType'],
      relations: ['guild'],
    });

    if (!notification) {
      throw new NotFoundException('Notification not found');
    }

    if (notification.onwerId !== ownerId) {
      if (!notification.guildId) {
        throw new ForbiddenException('You have no access to this notification');
      }
      await this.discordGuildAccessService.assertAccessAdmin(ownerId, notification.guild!.discordGuildId);
    }

    if (dto.payload !== undefined) {
      const resolvedUrl = dto.webhookUrl ?? notification.webhookUrl ?? '';
      const webhookType = this.notificationsService.detectWebhookType(resolvedUrl);
      const messagePayload =
        webhookType === WebhookType.DISCORD
          ? this.discordPayloadService.validateWebhookPayload(dto.payload)
          : dto.payload;
      notification.messagePayload = messagePayload as any;
    }

    if (dto.costType  !== undefined) notification.costType = dto.costType;
    if (dto.costType  !== undefined) notification.costType = dto.costType;
    if (dto.isDisabled !== undefined) notification.isDisabled = dto.isDisabled;
    if (dto.gameFilters !== undefined) notification.gameFilters = dto.gameFilters;
    if (
      dto.webhookUrl !== undefined
      && notification.guildId
      && notification.webhookUrl !== dto.webhookUrl
    ) {
      await this.discordWebhookService.validateDiscordWebhook(dto.webhookUrl, notification.guild!.discordGuildId);
      notification.webhookUrl = dto.webhookUrl;
    }

    notification.status = NotificationStatus.Active;

    return this.webhookNotificationRepository.save(notification);
  }

  async deleteDiscordNotification(id: string, ownerId: string): Promise<void> {
    const notification = await this.discordNotificationRepository.findOne({
      where: { id, },
      relations: ['guild'],
    });

    if (!notification) {
      throw new NotFoundException('Notification not found');
    }

    if (notification.onwerId !== ownerId) {
      await this.discordGuildAccessService.assertAccessAdmin(ownerId, notification.guild.discordGuildId);
    }

    const { streamerEventId } = notification;
    await this.discordNotificationRepository.remove(notification);
    await this.cleanupSubscriptionIfUnused(streamerEventId);
  }

  async deleteWebhookNotification(id: string, ownerId: string): Promise<void> {
    const notification = await this.webhookNotificationRepository.findOne({
      where: { id, },
      relations: ['guild'],
    });

    if (!notification) {
      throw new NotFoundException('Notification not found');
    }

    if (notification.onwerId !== ownerId) {
      if (!notification.guildId) {
        throw new ForbiddenException('You have no access to this notification');
      }
      await this.discordGuildAccessService.assertAccessAdmin(ownerId, notification.guild!.discordGuildId);
    }

    const { streamerEventId } = notification;
    await this.webhookNotificationRepository.remove(notification);
    await this.cleanupSubscriptionIfUnused(streamerEventId);
  }


  /**
   * SEC-006: the bot can post to any channel of any guild it is in, so a channel id from the client must
   * be proven to be a text channel of the guild the caller was authorized for.
   */
  private async assertChannelInGuild(discordGuildId: string, channelId: string): Promise<void> {
    const channels = await this.discordBotService.getGuildTextChannels(discordGuildId);
    if (!channels.some((ch) => ch.id === channelId)) {
      throw new BadRequestException('Channel is not a text channel of this server');
    }
  }

  async cleanupSubscriptionIfUnused(streamerEventId: string): Promise<void> {
    const [discordCount, webhookCount] = await Promise.all([
      this.discordNotificationRepository.count({ where: { streamerEventId } }),
      this.webhookNotificationRepository.count({ where: { streamerEventId } }),
    ]);

    if (discordCount === 0 && webhookCount === 0) {
      await this.twitchSubscriptionService.deleteLocalSubscription(streamerEventId);
    }
  }

  async assertCanCreate(
    userId: string,
    broadcasterId: string,
    event: TwitchStreamerEvents
  ): Promise<void> {
    if (!this.publicStreamerEvents.includes(event)) {
      const allowed = await this.twitchSubscriptionService.allowsPersonalSubscriptions(broadcasterId);
      if (!allowed) {
        throw new BadRequestException('This event is only available for streamers who authorized personal subscriptions');
      }

      const user = await this.userRepository.findOne({
        where: { id: userId },
        select: { twitchAccount: { broadcasterId: true } },
        relations: ['twitchAccount']
      });

      if (!user || user.twitchAccount?.broadcasterId !== broadcasterId) {
        throw new BadRequestException('You can only create notifications for your own streams');
      }
    }
  }

  async assertCanAfford(
    userId: string,
    broadcasterId: string,
    costType: NotificationCostType,
    discordGuildId?: string,
  ): Promise<void> {
    if (costType === NotificationCostType.Credit) {
      const allowed = await this.twitchSubscriptionService.allowsPersonalSubscriptions(broadcasterId);
      if (!allowed) {
        throw new BadRequestException('This streamer has not enabled free notifications');
      }
      return;
    }

    const cost = this.notificationsService.resolveCost(costType);
    if (cost <= 0) return;

    if (costType === NotificationCostType.Personal) {
      const user = await this.userRepository.findOne({
        where: { id: userId },
        select: { balance: true },
      });
      if (!user || Number(user.balance) < cost) {
        throw new BadRequestException('Insufficient balance');
      }
    }

    if (costType === NotificationCostType.Guild) {
      if (!discordGuildId) {
        throw new BadRequestException('Guild ID required for guild-funded notifications');
      }
      await this.discordGuildService.assertGuildBalance(discordGuildId, cost);
    }
  }

  private async applyCharge(
    userId: string,
    cost: number,
    costType: NotificationCostType,
    guildId?: string,
  ): Promise<void> {
    if (cost <= 0) return;

    if (costType === NotificationCostType.Personal) {
      const result = await this.userRepository
        .createQueryBuilder()
        .update(UserEntity)
        .set({ balance: () => 'balance - :amount' })
        .where('id = :id AND balance >= :amount')
        .setParameters({ id: userId, amount: cost })
        .execute();

      if (result.affected === 0) {
        throw new BadRequestException('Insufficient balance');
      }
    }

    if (costType === NotificationCostType.Guild && guildId) {
      await this.discordGuildService.deductGuildBalance(guildId, cost);
    }
  }
}
