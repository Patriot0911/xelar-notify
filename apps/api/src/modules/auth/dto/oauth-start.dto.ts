import { ApiProperty } from '@nestjs/swagger';

export class OAuthStartResponseDto {
  @ApiProperty({ type: 'string', description: 'Provider authorization URL (carries a single-use `state`)' })
  url: string;

  @ApiProperty({ type: 'string', description: 'The same `state`; keep it in the browser and compare on callback' })
  state: string;
}
