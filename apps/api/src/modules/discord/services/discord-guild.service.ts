import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DiscordGuildEntity, DiscordPermissionFlag } from '@libs/database';
import { In, Repository } from 'typeorm';
import { DiscordApiService } from './discord-api.service';
import { IDiscordGuildInfoModel, IDiscordUserGuildItemModel } from '../models';
import { hasDiscordPermission } from '../utils/discord-permission.util';
import { DiscordBotService } from './discord-bot.service';
import { DiscordGuildAccessService } from './discord-guild-access.service';

const BASE_GUILD_BALANCE = 5;

@Injectable()
export class DiscordGuildService {
  constructor(
    private readonly discordApiService: DiscordApiService,
    private readonly discordBotService: DiscordBotService,
    private readonly discordGuildAccessService: DiscordGuildAccessService,
    @InjectRepository(DiscordGuildEntity)
    private readonly discordGuildRepository: Repository<DiscordGuildEntity>,
  ) {}

  async getUserGuilds(userId: string): Promise<IDiscordUserGuildItemModel[]> {
    const [userGuilds, botGuildIdList] = await Promise.all([
      this.discordApiService.fetchUserGuilds(userId),
      this.discordBotService.getBotGuildIds(),
    ]);

    const botGuildSet = new Set(botGuildIdList);

    if (userGuilds.length === 0) {
      return [];
    }

    const guildIds = userGuilds.map((g) => g.id);

    const userGuildsManagerPermissions = await this.discordGuildRepository.find({
      where: { discordGuildId: In(guildIds) },
      select: { managerPermission: true, discordGuildId: true, },
    });

    const managerPermissionMap = new Map(
      userGuildsManagerPermissions.map((g) => [g.discordGuildId, g.managerPermission]),
    );

    const filteredGuilds = userGuilds.filter((guild) => {
      if (guild.owner) return true;
      if (hasDiscordPermission(guild.permissions, DiscordPermissionFlag.ADMINISTRATOR)) return true;

      const managerPermission = managerPermissionMap.get(guild.id);
      return !!managerPermission && hasDiscordPermission(guild.permissions, managerPermission);
    });

    const filteredGuildIds = filteredGuilds.map((g) => g.id);

    const dbStats = await this.discordGuildRepository
      .createQueryBuilder('guild')
      .leftJoin('guild.notifications', 'botNotif')
      .leftJoin('guild.webhookNotifications', 'webhookNotif')
      .select('guild.discordGuildId', 'discordGuildId')
      .addSelect('guild.balance', 'balance')
      .addSelect(
        'COUNT(DISTINCT botNotif.id) + COUNT(DISTINCT webhookNotif.id)',
        'notificationCount',
      )
      .where('guild.discordGuildId IN (:...guildIds)', { guildIds: filteredGuildIds })
      .groupBy('guild.id, guild.discordGuildId, guild.balance')
      .getRawMany<{ discordGuildId: string; balance: string; notificationCount: string }>();

    const statsMap = new Map(
      dbStats.map((row) => [
        row.discordGuildId,
        {
          balance: parseFloat(row.balance),
          notificationCount: parseInt(row.notificationCount, 10),
        },
      ]),
    );

    return filteredGuilds.map((guild) => ({
      ...guild,
      hasBot: botGuildSet.has(guild.id),
      balance: statsMap.get(guild.id)?.balance ?? 0,
      notificationCount: statsMap.get(guild.id)?.notificationCount ?? 0,
      managerPermission: managerPermissionMap.get(guild.id) ?? undefined,
    }));
  }

  async getUserGuildInfo(userId: string, guildId: string): Promise<IDiscordGuildInfoModel> {
    const botGuildIds = await this.discordBotService.getBotGuildIds();
    if (!botGuildIds.includes(guildId)) {
      throw new BadRequestException('Discord guild does not have bot');
    }

    const [apiUserGuild, guildInfo] = await Promise.all([
      this.discordApiService.fetchUserGuildById(userId, guildId),
      this.getOrCreateGuild(guildId),
    ]);

    const stats = await this.discordGuildRepository
      .createQueryBuilder('guild')
      .leftJoin('guild.notifications', 'botNotif')
      .leftJoin('guild.webhookNotifications', 'webhookNotif')
      .select('COUNT(DISTINCT botNotif.id)', 'botCount')
      .addSelect('COUNT(DISTINCT webhookNotif.id)', 'webhookCount')
      .addSelect('ARRAY_REMOVE(ARRAY_AGG(DISTINCT botNotif.streamerEventId), NULL)', 'botEventIds')
      .addSelect('ARRAY_REMOVE(ARRAY_AGG(DISTINCT webhookNotif.streamerEventId), NULL)', 'webhookEventIds')
      .where('guild.discordGuildId = :guildId', { guildId })
      .getRawOne<{ botCount: string; webhookCount: string; botEventIds: string[] | null; webhookEventIds: string[] | null }>();

    const botNotificationCount = Number(stats?.botCount ?? 0);
    const webhookNotificationCount = Number(stats?.webhookCount ?? 0);
    const subscriptionCount = new Set([...(stats?.botEventIds ?? []), ...(stats?.webhookEventIds ?? [])]).size;

    return {
      ...apiUserGuild,
      balance: Number(guildInfo.balance),
      hasBot: true,
      managerPermission: guildInfo.managerPermission ?? undefined,
      notificationCount: botNotificationCount + webhookNotificationCount,
      botNotificationCount,
      webhookNotificationCount,
      subscriptionCount,
    };
  }

  async setManagerPermission(guildId: string, permission: DiscordPermissionFlag | null | undefined): Promise<void> {
    await this.discordGuildRepository.update(
      { discordGuildId: guildId, },
      { managerPermission: permission ?? null },
    );
    await this.discordGuildAccessService.invalidateGuildCache(guildId);
  }

  async assertGuildBalance(discordGuildId: string, amount: number): Promise<void> {
    const guild = await this.discordGuildRepository.findOne({
      where: { discordGuildId, },
      select: { balance: true },
    });
    if (!guild || Number(guild.balance) < amount) {
      throw new BadRequestException('Insufficient guild balance');
    }
  }

  async deductGuildBalance(guildId: string, amount: number): Promise<void> {
    if (amount <= 0) {
      return;
    }
    const result = await this.discordGuildRepository
      .createQueryBuilder()
      .update(DiscordGuildEntity)
      .set({ balance: () => 'balance - :amount' })
      .where('guild_id = :guildId AND balance >= :amount')
      .setParameters({ guildId, amount })
      .execute();

    if (result.affected === 0) {
      throw new BadRequestException('Insufficient guild balance');
    }
  }

  async getOrCreateGuild(guildId: string): Promise<DiscordGuildEntity> {
    const guild = await this.discordGuildRepository.findOne({
      where: { discordGuildId: guildId },
    });
    if (guild !== null) {
      return guild;
    }
    // Concurrent first visits race to create the row; ON CONFLICT DO NOTHING lets every caller then read it.
    await this.discordGuildRepository
      .createQueryBuilder()
      .insert()
      .into(DiscordGuildEntity)
      .values({ balance: BASE_GUILD_BALANCE, discordGuildId: guildId })
      .orIgnore()
      .execute();

    return this.discordGuildRepository.findOneOrFail({
      where: { discordGuildId: guildId },
    });
  }
}
