import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtRefreshGuard, JwtAccessGuard } from '../guards';
import { AuthService, MeService, OAuthStateService } from '../services';
import {
  IRefreshTokenPayload,
  IAccessTokenPayload,
  IAuthResponse,
  IUserPayload,
  ISessionModel,
} from '../models';
import { ApiGenericResponses, Feature, FeatureGuard } from '../../../shared';
import {
  AuthResponseDto,
  LinkDiscordDto,
  LinkTwitchDto,
  LoginByEmailDto,
  OAuthCallbackDto,
  OAuthStartResponseDto,
  RegistrationByEmailDto,
  SessionDto,
  SetTwitchPersonalAuthDto,
  UpdateProfileDto,
  UserPayloadDto,
} from '../dto';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { DiscordAuthService } from '../../discord/services';
import { TwitchUserAuthService } from '../../twitch/services';

@ApiTags('Auth')
@Controller('api/auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly discordAuthService: DiscordAuthService,
    private readonly twitchUserAuthService: TwitchUserAuthService,
    private readonly meService: MeService,
    private readonly oauthStateService: OAuthStateService,
  ) {}

  @Post('login/email')
  @ApiGenericResponses({ [HttpStatus.CREATED]: AuthResponseDto })
  async login(@Body() data: LoginByEmailDto): Promise<IAuthResponse> {
    return await this.authService.loginByEmail(data);
  }

  @Post('register/email')
  @Feature('register-email')
  @UseGuards(FeatureGuard)
  @ApiGenericResponses({ [HttpStatus.CREATED]: AuthResponseDto })
  async registerByEmail(@Body() data: RegistrationByEmailDto): Promise<IAuthResponse> {
    return await this.authService.registerByEmail(data);
  }

  @Post('discord/start')
  @Feature('register-discord')
  @UseGuards(FeatureGuard)
  @HttpCode(HttpStatus.OK)
  @ApiGenericResponses({ [HttpStatus.OK]: OAuthStartResponseDto })
  async startDiscordLogin(): Promise<OAuthStartResponseDto> {
    const state = await this.oauthStateService.issue('discord', 'login');
    return { url: this.discordAuthService.getDiscordAuthRedirectUri(state), state };
  }

  @Get('discord/authorize')
  @Feature('register-discord')
  @UseGuards(FeatureGuard)
  @ApiGenericResponses({ [HttpStatus.CREATED]: AuthResponseDto })
  async authByDiscord(@Query() { code, state }: OAuthCallbackDto): Promise<IAuthResponse> {
    await this.oauthStateService.consume(state, 'discord', 'login');
    return await this.authService.authByDiscordCode(code);
  }

  @Post('refresh')
  @ApiBearerAuth()
  @UseGuards(JwtRefreshGuard)
  @ApiGenericResponses({ [HttpStatus.CREATED]: AuthResponseDto })
  async refresh(@Req() request): Promise<IAuthResponse> {
    const { sub, sessionId, jti } = <IRefreshTokenPayload>request.user;
    return await this.authService.refreshToken(sub, sessionId, jti);
  }

  @Post('refresh/discord')
  @ApiBearerAuth()
  @UseGuards(JwtAccessGuard)
  @HttpCode(HttpStatus.OK)
  async refreshDiscord(@Req() request): Promise<boolean> {
    const { sub } = <IAccessTokenPayload>request.user;
    return await this.authService.refreshDiscordToken(sub);
  }

  @Post('logout')
  @ApiBearerAuth()
  @UseGuards(JwtAccessGuard)
  @HttpCode(HttpStatus.OK)
  async logout(@Req() request): Promise<boolean> {
    const { sub, jti, sessionId, exp } = <IAccessTokenPayload>request.user;
    return await this.authService.logout(sub, sessionId, jti, exp!);
  }

  @Get('me')
  @ApiBearerAuth()
  @UseGuards(JwtAccessGuard)
  @ApiGenericResponses({ [HttpStatus.OK]: UserPayloadDto })
  async me(@Req() request): Promise<IUserPayload> {
    const { sub } = <IAccessTokenPayload>request.user;
    return await this.meService.getMe(sub);
  }

  @Patch('me')
  @ApiBearerAuth()
  @UseGuards(JwtAccessGuard)
  @HttpCode(HttpStatus.OK)
  async updateProfile(@Req() request, @Body() data: UpdateProfileDto): Promise<void> {
    const { sub, sessionId } = <IAccessTokenPayload>request.user;
    return await this.meService.updateProfile(sub, data, sessionId);
  }

  @Get('sessions')
  @ApiBearerAuth()
  @UseGuards(JwtAccessGuard)
  @ApiGenericResponses({ [HttpStatus.OK]: SessionDto })
  async getSessions(@Req() request): Promise<ISessionModel[]> {
    const { sub } = <IAccessTokenPayload>request.user;
    return await this.authService.getSessions(sub);
  }

  @Delete('sessions/:sessionId')
  @ApiBearerAuth()
  @UseGuards(JwtAccessGuard)
  @HttpCode(HttpStatus.OK)
  async revokeSession(
    @Req() request,
    @Param('sessionId', ParseUUIDPipe) sessionId: string,
  ): Promise<boolean> {
    const { sub } = <IAccessTokenPayload>request.user;
    return await this.authService.revokeSession(sub, sessionId);
  }

  @Post('discord/link/start')
  @ApiBearerAuth()
  @UseGuards(JwtAccessGuard)
  @HttpCode(HttpStatus.OK)
  @ApiGenericResponses({ [HttpStatus.OK]: OAuthStartResponseDto })
  async startDiscordLink(@Req() request): Promise<OAuthStartResponseDto> {
    const { sub } = <IAccessTokenPayload>request.user;
    const state = await this.oauthStateService.issue('discord', 'link', sub);
    return { url: this.discordAuthService.getDiscordAuthRedirectUri(state), state };
  }

  @Post('discord/link')
  @ApiBearerAuth()
  @UseGuards(JwtAccessGuard)
  @HttpCode(HttpStatus.OK)
  async linkDiscord(@Req() request, @Body() data: LinkDiscordDto): Promise<void> {
    const { sub } = <IAccessTokenPayload>request.user;
    await this.oauthStateService.consume(data.state, 'discord', 'link', sub);
    return await this.authService.linkDiscord(sub, data.code);
  }

  @Delete('discord/unlink')
  @ApiBearerAuth()
  @UseGuards(JwtAccessGuard)
  @HttpCode(HttpStatus.OK)
  async unlinkDiscord(@Req() request): Promise<void> {
    const { sub } = <IAccessTokenPayload>request.user;
    return await this.authService.unlinkDiscord(sub);
  }

  @Post('twitch/link/start')
  @ApiBearerAuth()
  @UseGuards(JwtAccessGuard)
  @HttpCode(HttpStatus.OK)
  @ApiGenericResponses({ [HttpStatus.OK]: OAuthStartResponseDto })
  async startTwitchLink(@Req() request): Promise<OAuthStartResponseDto> {
    const { sub } = <IAccessTokenPayload>request.user;
    const state = await this.oauthStateService.issue('twitch', 'link', sub);
    return { url: await this.twitchUserAuthService.getAuthRedirectUri(state), state };
  }

  @Post('twitch/link')
  @ApiBearerAuth()
  @UseGuards(JwtAccessGuard)
  @HttpCode(HttpStatus.OK)
  async linkTwitch(@Req() request, @Body() data: LinkTwitchDto): Promise<void> {
    const { sub } = <IAccessTokenPayload>request.user;
    await this.oauthStateService.consume(data.state, 'twitch', 'link', sub);
    return await this.authService.linkTwitch(sub, data.code);
  }

  @Delete('twitch/unlink')
  @ApiBearerAuth()
  @UseGuards(JwtAccessGuard)
  @HttpCode(HttpStatus.OK)
  async unlinkTwitch(@Req() request): Promise<void> {
    const { sub } = <IAccessTokenPayload>request.user;
    return await this.authService.unlinkTwitch(sub);
  }

  @Patch('twitch/authorization')
  @ApiBearerAuth()
  @UseGuards(JwtAccessGuard)
  @HttpCode(HttpStatus.OK)
  async setTwitchPersonalAuth(@Req() request, @Body() data: SetTwitchPersonalAuthDto): Promise<void> {
    const { sub } = <IAccessTokenPayload> request.user;
    return await this.authService.setTwitchPersonalAuth(sub, data.enabled);
  }
}
