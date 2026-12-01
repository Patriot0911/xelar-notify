import { discordConfig } from '@libs/config/configs';
import { Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { IDiscordApiTokensModel, IDiscordTokensModel } from '../models';
import { firstValueFrom } from 'rxjs';
import { HttpService } from '@nestjs/axios';
import { DiscordAuthMapper } from '../mappers';
import { AxiosError } from 'axios';
import { DiscordTokenRevokedException } from '../../auth/exceptions';

@Injectable()
export class DiscordAuthService {
  constructor(
    @Inject(discordConfig.KEY)
    private discordConfigService: ConfigType<typeof discordConfig>,
    private readonly discordAuthMapper: DiscordAuthMapper,
    private readonly httpService: HttpService,
  ) {}

  getDiscordAuthRedirectUri(state: string): string {
    const { clientId, redirectUri, apiUrl } = this.discordConfigService;

    const params = new URLSearchParams({
      client_id:     clientId,
      response_type: 'code',
      redirect_uri:  redirectUri,
      scope:         'identify email guilds guilds.members.read connections',
      state,
    });
    return `${apiUrl}/oauth2/authorize?${params.toString()}`;
  }

  /**
   * Frontend sign-in page, for links shown outside the web app (bot messages). A provider URL cannot be
   * handed out there: its `state` must be issued to, and checked by, the browser that completes the flow.
   * The page lives on the same origin as the OAuth callback (`DISCORD_REDIRECT_URI`).
   */
  getSignInPageUrl(): string {
    return new URL('/auth/discord', this.discordConfigService.redirectUri).toString();
  }

  async exchangeCodeForTokens(code: string): Promise<IDiscordTokensModel> {
    const { clientId, redirectUri, clientSecret } = this.discordConfigService;
    try {
      const { data, } = await firstValueFrom(
        this.httpService.post<IDiscordApiTokensModel>(
          'oauth2/token',
          new URLSearchParams({
            client_id:     clientId,
            client_secret: clientSecret,
            grant_type:    'authorization_code',
            code,
            redirect_uri:  redirectUri,
          }).toString(),
          {
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
            },
          },
        ),
      );
      return this.discordAuthMapper.apiToTokensModel(data);
    } catch(e) {
      const { message, status } = <AxiosError> e;
      console.error(message);
      throw new InternalServerErrorException(
        `Something went wrong with Discord API. Please contact administrator for more information [${status}]`
      );
    }
  }

  async refreshToken(refreshToken: string): Promise<IDiscordTokensModel> {
    const { clientId, redirectUri, clientSecret } = this.discordConfigService;
    try {
      const { data, } = await firstValueFrom(
        this.httpService.post<IDiscordApiTokensModel>(
          'oauth2/token',
          new URLSearchParams({
            client_id:     clientId,
            client_secret: clientSecret,
            grant_type:    'refresh_token',
            refresh_token: refreshToken,
            redirect_uri:  redirectUri,
          }).toString(),
          {
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
            },
          },
        ),
      );
      return this.discordAuthMapper.apiToTokensModel(data);
    } catch(e) {
      const { message, status, response } = <AxiosError<{ error?: string }>> e;
      console.error(message);
      // Discord answers a used, expired or revoked refresh token with 400 `invalid_grant`.
      if (status === 401 || (status === 400 && response?.data?.error === 'invalid_grant')) {
        throw new DiscordTokenRevokedException();
      }
      throw new InternalServerErrorException(
        `Something went wrong with Discord API. Please contact administrator for more information [${status}]`
      );
    }
  }
}
