import {
  IAccessTokenPayload,
  IAuthResponse,
  ILoginByEmailModel,
  IRefreshTokenPayload,
  IRegisterByEmailModel,
  ISessionModel,
  ITokenModel,
  TokenType,
} from '../models';
import { AccountStatus, Permission, TwitchStreamerEntity, UserEntity, UserSessionEntity } from '@libs/database/entities';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository } from 'typeorm';
import { PasswordService } from './password.service';
import { SessionRevocationService } from './session-revocation.service';
import { JwtService } from '@nestjs/jwt';
import type { ConfigType } from '@nestjs/config';
import { AuthMapper } from '../mappers';
import { authConfig } from '@libs/config/configs';
import { DiscordApiService, DiscordAuthService, DiscordTokenService } from '../../discord/services';
import { RolesMapper } from '../../roles/mappers';
import { RolesService } from '../../roles/services';
import { accessTokenBlackList, RedisService, refreshTokenRotated } from '@libs/redis';
import { createHash, randomUUID, timingSafeEqual } from 'crypto';
import { CryptoService } from '@libs/shared';
import { TwitchApiService, TwitchUserAuthService } from '../../twitch/services';
import { TwitchSubscriptionService } from '../../twitch-subscriptions/services';

export const BASE_BALANCE = 10;

/** How long after a rotation a replay of the previous refresh token counts as a concurrent refresh, not reuse. */
const REFRESH_REUSE_GRACE_SECONDS = 60;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly discordAuthService: DiscordAuthService,
    private readonly discordApiService: DiscordApiService,
    private readonly discordTokenService: DiscordTokenService,
    private readonly passwordService: PasswordService,
    private readonly jwtService: JwtService,
    private readonly authMapper: AuthMapper,
    private readonly rolesMapper: RolesMapper,
    private readonly rolesService: RolesService,
    private readonly redisService: RedisService,
    @Inject(authConfig.KEY)
    private authConfigService: ConfigType<typeof authConfig>,
    private readonly crypto: CryptoService,
    private readonly twitchUserAuthService: TwitchUserAuthService,
    private readonly twitchApiService: TwitchApiService,
    private readonly twitchSubscriptionService: TwitchSubscriptionService,
    @InjectRepository(UserEntity)
    private usersRepository: Repository<UserEntity>,
    @InjectRepository(UserSessionEntity)
    private sessionsRepository: Repository<UserSessionEntity>,
    @InjectRepository(TwitchStreamerEntity)
    private twitchStreamersRepository: Repository<TwitchStreamerEntity>,
    private readonly sessionRevocationService: SessionRevocationService,
  ) {}

  async authByDiscordCode(code: string): Promise<IAuthResponse> {
    const { accessToken, expiresIn, refreshToken, } = await this.discordAuthService.exchangeCodeForTokens(code);
    const discordMe = await this.discordApiService.fetchMeUserByToken(accessToken);

    // SEC-003: a Discord login only ever resolves to the account already linked to this Discord id.
    // Accounts are never merged by email: neither Discord emails nor local emails are proven to belong
    // to the person logging in, so an email match would allow account takeover / pre-account hijacking.
    let userData = await this.usersRepository.findOne({
      where: { discordId: discordMe.id },
      relations: { roles: true },
    });

    // Only a Discord-verified email is ever stored on a new account.
    const verifiedEmail = discordMe.verified && discordMe.email ? discordMe.email : null;

    if (!userData && verifiedEmail) {
      const emailOwner = await this.usersRepository.findOne({
        where: { email: verifiedEmail },
        select: { id: true },
      });
      if (emailOwner) {
        throw new ConflictException(
          'An account with this email already exists. Sign in with your email and password, then link Discord in your profile settings.',
        );
      }
    }

    if (userData) {
      if (userData.status === AccountStatus.BLOCKED) {
        throw new ForbiddenException('Account is blocked');
      }
      userData.discordAccessToken = this.crypto.encrypt(accessToken);
      userData.discordRefreshToken = this.crypto.encrypt(refreshToken);
      userData.discordTokenExpiresAt = new Date(Date.now() + expiresIn * 1000);
      await this.usersRepository.save(userData);
    } else {
      const newUser = this.usersRepository.create({
        email: verifiedEmail,
        displayName: discordMe.globalName,
        discordId: discordMe.id,
        discordAccessToken: this.crypto.encrypt(accessToken),
        balance: BASE_BALANCE,
        discordRefreshToken: this.crypto.encrypt(refreshToken),
        discordTokenExpiresAt: new Date(Date.now() + expiresIn * 1000),
        roles: [],
      });
      userData = await this.usersRepository.save(newUser);
    }

    const { permissions, roles, } = await this.rolesService.getRolesAccessesForUser(userData.id);
    return this.createSession(userData, permissions, roles);
  }

  async loginByEmail(data: ILoginByEmailModel): Promise<IAuthResponse> {
    const userData = await this.usersRepository.findOne({
      where: { email: data.email, password: Not(IsNull()) },
      relations: { roles: true },
    });

    if (!userData) {
      throw new BadRequestException('Invalid credentials');
    }

    if (userData.status === AccountStatus.BLOCKED) {
      throw new ForbiddenException('Account is blocked');
    }

    const isValidPassword = await this.passwordService.verify(userData.password!, data.password);
    if (!isValidPassword) {
      throw new BadRequestException('Invalid credentials');
    }

    const { permissions, roles } = await this.rolesService.getRolesAccessesForUser(userData.id);
    return this.createSession(userData, permissions, roles);
  }

  async registerByEmail(data: IRegisterByEmailModel): Promise<IAuthResponse> {
    const existingUser = await this.usersRepository.findOne({
      where: { email: data.email },
    });
    if (existingUser) {
      throw new BadRequestException('Email is already in use');
    }
    const hashedPassword = await this.passwordService.hash(data.password);
    const newUser = this.usersRepository.create({
      email: data.email,
      displayName: data.displayName,
      password: hashedPassword,
      balance: BASE_BALANCE,
      roles: [],
    });
    const createdUser = await this.usersRepository.save(newUser);
    const { permissions, roles } = this.rolesMapper.rolesToAccess(createdUser.roles ?? []);
    return this.createSession(createdUser, permissions, roles);
  }

  /**
   * Refresh-token rotation with reuse detection (SEC-005). Each refresh token carries a random `jti`; the
   * session keeps only `sha256(jti)` of the latest one.
   * - Match: issue a new pair and swap the hash with a compare-and-set, so two concurrent uses of the same
   *   token cannot both succeed.
   * - Mismatch: an older token of this session is being replayed. Within a short grace window after a
   *   rotation it is treated as a benign race (e.g. two browser tabs refreshing at once) and only refused;
   *   otherwise the session is revoked, which also locks out whoever holds the newer token.
   */
  async refreshToken(userId: string, sessionId: string, refreshJti: string): Promise<IAuthResponse> {
    const userData = await this.usersRepository.findOne({
      where: { id: userId },
      relations: { roles: true },
    });

    if (!userData) {
      throw new UnauthorizedException();
    }

    if (userData.status === AccountStatus.BLOCKED) {
      throw new ForbiddenException('Account is blocked');
    }

    const session = await this.sessionsRepository.findOne({
      where: { id: sessionId, userId, },
    });

    if (!session || session.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh denied');
    }

    const presentedHash = hashRefreshJti(refreshJti);
    if (!safeEqualHex(presentedHash, session.refreshTokenHash)) {
      await this.handleRefreshMismatch(userId, sessionId, presentedHash);
    }

    const { permissions, roles } = await this.rolesService.getRolesAccessesForUser(userData.id);
    const { tokens, refreshJti: nextJti } = await this.generateTokens(userId, permissions, roles, sessionId);

    const swapped = await this.sessionsRepository.update(
      { id: sessionId, refreshTokenHash: presentedHash },
      { refreshTokenHash: hashRefreshJti(nextJti) },
    );
    if (!swapped.affected) {
      throw new UnauthorizedException('Refresh denied');
    }
    await this.redisService.set(refreshTokenRotated(sessionId, presentedHash), 1, REFRESH_REUSE_GRACE_SECONDS);

    return this.authMapper.toAuthResponse(userData, tokens);
  }

  private async handleRefreshMismatch(userId: string, sessionId: string, presentedHash: string): Promise<never> {
    const recentlyRotated = await this.redisService.exists(refreshTokenRotated(sessionId, presentedHash));
    if (!recentlyRotated) {
      await this.sessionRevocationService.revokeSessions([sessionId]);
      this.logger.warn(`Refresh token reuse detected: session ${sessionId} of user ${userId} revoked`);
    }
    throw new UnauthorizedException('Refresh denied');
  }

  async refreshDiscordToken(userId: string): Promise<boolean> {
    await this.discordTokenService.validateConnection(userId);
    return true;
  }

  async logout(userId: string, sessionId: string, accessJti: string, accessExp: number): Promise<boolean> {
    const session = await this.sessionsRepository.findOne({
      where: { id: sessionId, userId },
    });
    if (!session) {
      return false;
    }

    await this.sessionRevocationService.revokeSessions([sessionId]);
    await this.blacklistAccessToken(accessJti, accessExp);
    return true;
  }

  async getSessions(userId: string): Promise<ISessionModel[]> {
    const sessions = await this.sessionsRepository.find({
      where: { userId },
      order: { createdAt: 'DESC' },
    });
    const filteredSessions = sessions.filter(s => s.expiresAt >= new Date());
    if (filteredSessions.length > sessions.length) {
      const expiredSessionIds = sessions.filter(s => !filteredSessions.includes(s)).map(s => s.id);
      await this.sessionsRepository.delete(expiredSessionIds);
    }
    return filteredSessions.map(this.authMapper.toSessionDto);
  }

  async revokeSession(userId: string, sessionId: string): Promise<boolean> {
    const session = await this.sessionsRepository.findOne({
      where: { id: sessionId, userId },
    });
    if (!session) {
      throw new NotFoundException('Session not found');
    }
    await this.sessionRevocationService.revokeSessions([sessionId]);
    return true;
  }

  async linkDiscord(userId: string, code: string): Promise<void> {
    const { accessToken, expiresIn, refreshToken } = await this.discordAuthService.exchangeCodeForTokens(code);
    const discordMe = await this.discordApiService.fetchMeUserByToken(accessToken);

    // SEC-003: the only conflict is this Discord id already belonging to another account. The Discord
    // email is not an ownership signal, so it neither blocks nor drives linking.
    const conflicting = await this.usersRepository.findOne({
      where: { discordId: discordMe.id },
      select: { id: true },
    });
    if (conflicting && conflicting.id !== userId) {
      // todo: notify admin
      throw new BadRequestException('This Discord account is already linked to another user');
    }

    await this.usersRepository.update(
      { id: userId },
      {
        discordId: discordMe.id,
        discordAccessToken: this.crypto.encrypt(accessToken),
        discordRefreshToken: this.crypto.encrypt(refreshToken),
        discordTokenExpiresAt: new Date(Date.now() + expiresIn * 1000),
      },
    );
  }

  async unlinkDiscord(userId: string): Promise<void> {
    const user = await this.usersRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    if (!user.discordId) {
      throw new BadRequestException('No Discord account linked');
    }
    if (!user.password) {
      throw new BadRequestException('Cannot unlink Discord: no password set. Set a password first.');
    }
    await this.usersRepository.update(
      { id: userId },
      { discordId: null, discordAccessToken: null, discordRefreshToken: null, discordTokenExpiresAt: null },
    );
  }

  async linkTwitch(userId: string, code: string): Promise<void> {
    const tokens = await this.twitchUserAuthService.exchangeCodeForTokens(code);
    const internalApp = await this.twitchUserAuthService.getInternalApp();
    const twitchMe = await this.twitchApiService.getUserByToken(tokens.accessToken, internalApp.clientId);

    if (!twitchMe) {
      throw new BadRequestException('Could not fetch Twitch account information');
    }

    let twitchStreamer = await this.twitchStreamersRepository.findOne({
      where: { broadcasterId: twitchMe.broadcasterId },
    });

    if (twitchStreamer?.userId && twitchStreamer.userId !== userId) {
      // todo: notify admin
      throw new BadRequestException('This Twitch account is already linked to another user');
    }

    if (!twitchStreamer) {
      twitchStreamer = this.twitchStreamersRepository.create({
        broadcasterId: twitchMe.broadcasterId,
        twitchLogin: twitchMe.login,
        displayName: twitchMe.displayName,
        profileImageUrl: twitchMe.profileImageUrl,
        profileImageUpdatedAt: new Date(),
      });
    }

    twitchStreamer.userId = userId;
    twitchStreamer.allowPersonalSubscriptions = true;
    await this.twitchStreamersRepository.save(twitchStreamer);

    await this.usersRepository.update(
      { id: userId },
      {
        twitchAccessToken: this.crypto.encrypt(tokens.accessToken),
        twitchRefreshToken: this.crypto.encrypt(tokens.refreshToken),
        twitchTokenExpiresAt: new Date(Date.now() + tokens.expiresIn * 1000),
      },
    );

    await this.twitchSubscriptionService.migrateToUserAuthorizedSubscriptions(twitchStreamer.id, userId);
  }

  async unlinkTwitch(userId: string): Promise<void> {
    const twitchStreamer = await this.twitchStreamersRepository.findOne({
      where: { userId },
    });

    if (!twitchStreamer) {
      throw new BadRequestException('No Twitch account linked');
    }

    await this.twitchSubscriptionService.downgradeUserAuthorizedSubscriptions(twitchStreamer.id);

    await this.twitchStreamersRepository.update(
      { id: twitchStreamer.id },
      { userId: null },
    );

    await this.usersRepository.update(
      { id: userId },
      {
        twitchAccessToken: null,
        twitchRefreshToken: null,
        twitchTokenExpiresAt: null,
      },
    );
  }

  async setTwitchPersonalAuth(userId: string, enabled: boolean): Promise<void> {
    const twitchStreamer = await this.twitchStreamersRepository.findOne({
      where: { userId },
    });

    if (!twitchStreamer) {
      throw new BadRequestException('No Twitch account linked');
    }

    if (twitchStreamer.allowPersonalSubscriptions === enabled) {
      return;
    }

    await this.twitchStreamersRepository.update(
      { id: twitchStreamer.id },
      { allowPersonalSubscriptions: enabled },
    );

    if (enabled) {
      await this.twitchSubscriptionService.migrateToUserAuthorizedSubscriptions(twitchStreamer.id, userId);
    } else {
      await this.twitchSubscriptionService.downgradeUserAuthorizedSubscriptions(twitchStreamer.id);
    }
  }

  private async createSession(
    userData: UserEntity,
    permissions: Permission[],
    roles: string[],
  ): Promise<IAuthResponse> {
    const sessionId = randomUUID();
    const { tokens, refreshJti } = await this.generateTokens(userData.id, permissions, roles, sessionId);

    const expiresAt = new Date(
      Date.now() + this.authConfigService.jwt.ttl[TokenType.Refresh] * 1000,
    );

    const session = this.sessionsRepository.create({
      id: sessionId,
      userId: userData.id,
      refreshTokenHash: hashRefreshJti(refreshJti),
      expiresAt,
    });
    await this.sessionsRepository.save(session);

    return this.authMapper.toAuthResponse(userData, tokens);
  }

  async generateTokens(
    userId: string,
    permissions: Permission[],
    roles: string[],
    sessionId: string,
  ): Promise<{ tokens: ITokenModel; refreshJti: string }> {
    const jti = randomUUID();
    const refreshJti = randomUUID();
    const accessPayload: IAccessTokenPayload = {
      use: TokenType.Access,
      sub: userId,
      jti,
      sessionId,
      permissions,
      roles,
    };
    const refreshPayload: IRefreshTokenPayload = {
      use: TokenType.Refresh,
      sub: userId,
      sessionId,
      jti: refreshJti,
    };
    const accessToken = await this.signTokenPayload(accessPayload, TokenType.Access);
    const refreshToken = await this.signTokenPayload(refreshPayload, TokenType.Refresh);
    return { tokens: { accessToken, refreshToken }, refreshJti };
  }

  async signTokenPayload(
    payload: IAccessTokenPayload | IRefreshTokenPayload,
    type: TokenType,
  ): Promise<string> {
    return await this.jwtService.signAsync(payload, {
      expiresIn: this.authConfigService.jwt.ttl[type],
      secret: this.authConfigService.jwt.secret[type],
    });
  }

  private async blacklistAccessToken(jti: string, accessExp: number): Promise<void> {
    const ttlSeconds = Math.max(0, accessExp - Math.floor(Date.now() / 1000));
    if (ttlSeconds > 0) {
      await this.redisService.set(accessTokenBlackList(jti), 1, ttlSeconds);
    }
  }
}

/** A plain SHA-256 is enough here: the input is a random UUID, not a guessable secret (bcrypt would truncate the JWT to 72 bytes). */
function hashRefreshJti(jti: string): string {
  return createHash('sha256').update(jti).digest('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  const left = Buffer.from(a, 'hex');
  const right = Buffer.from(b, 'hex');
  return left.length === right.length && left.length > 0 && timingSafeEqual(left, right);
}
