import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsNotEmpty } from 'class-validator';

export class OAuthCallbackDto {
  @ApiProperty({ type: 'string', description: 'OAuth authorization code' })
  @IsString()
  @IsNotEmpty()
  code: string;

  @ApiProperty({ type: 'string', description: 'OAuth state issued by the matching `.../start` endpoint' })
  @IsString()
  @IsNotEmpty()
  state: string;
}

export class LinkDiscordDto extends OAuthCallbackDto {}

export class LinkTwitchDto extends OAuthCallbackDto {}
