import { Controller, Param, Post, Headers, BadRequestException, Body, HttpCode, Req, Logger, ForbiddenException } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { Request } from 'express';
import { TwitchDedupService, TwitchReceiverService, TwitchSecretService, TwitchVerificationResult } from '../services';

@Controller('twitch')
export class TwitchReceiverController {
  private readonly logger = new Logger(TwitchReceiverController.name);

  constructor(
    private readonly twitchSecretService: TwitchSecretService,
    private readonly twitchReceiverService: TwitchReceiverService,
    private readonly twitchDedupService: TwitchDedupService
  ) {}

  @Post(':clientId/:eventId')
  @HttpCode(200)
  async handleTwitchWebhook(
    @Headers('twitch-eventsub-message-id') messageId: string,
    @Headers('twitch-eventsub-message-type') messageType: string,
    @Headers('twitch-eventsub-message-timestamp') timestamp: string,
    @Headers('twitch-eventsub-message-signature') signature: string,
    @Param('clientId') clientId: string,
    @Param('eventId')  eventId: string,
    @Req() req: RawBodyRequest<Request>,
    @Body() body: any,
  ) {
    const startedAt = Date.now();
    // Cloudflare (or any reverse proxy in front of this endpoint) rewrites the socket
    // peer address, so the real client IP travels in this header instead of req.ip.
    const clientIp = (req.headers['cf-connecting-ip'] as string) ?? req.ip;
    const ref = `${clientId}/${eventId} msg=${messageId ?? 'n/a'}`;

    this.logger.log(
      `[received] ${ref} type=${messageType ?? 'n/a'} ip=${clientIp} bodyBytes=${req.rawBody?.length ?? 0}`,
    );

    if (!req.rawBody || !clientId || !eventId) {
      this.logger.warn(`[rejected] ${ref} reason=missing-body-or-params ip=${clientIp}`);
      throw new BadRequestException('Invalid request body');
    }

    // Nothing below this line may run unless the HMAC signature is verified.
    const verification = await this.twitchSecretService.verify(
      clientId,
      messageId,
      timestamp,
      req.rawBody,
      signature,
    );

    if (verification !== TwitchVerificationResult.Valid) {
      this.logger.warn(`[rejected] ${ref} reason=${verification} ip=${clientIp}`);
      throw new ForbiddenException('Invalid signature');
    }
    this.logger.log(`[verified] ${ref} signature=ok`);

    // Dedup every message type by Twitch-Eventsub-Message-Id before side effects.
    const isNew = await this.twitchDedupService.markIfNew(messageId, messageType);

    if (messageType === 'webhook_callback_verification') {
      if (isNew) {
        await this.runOrRelease(messageId, () => this.twitchReceiverService.acknowledgeEvent(eventId));
      }
      this.logger.log(`[processed] ${ref} branch=callback-verification new=${isNew} durationMs=${Date.now() - startedAt}`);
      // Twitch retries the challenge with the same message id; answer it even for duplicates.
      return body.challenge;
    }

    if (!isNew) {
      this.logger.log(`[skipped] ${ref} reason=duplicate durationMs=${Date.now() - startedAt}`);
      return { status: 'duplicate' };
    }
    this.logger.log(`[dedup] ${ref} status=new`);

    if (messageType === 'revocation') {
      await this.runOrRelease(messageId, () => this.twitchReceiverService.revokeTwitchSubscription(eventId));
      this.logger.log(`[processed] ${ref} branch=revocation durationMs=${Date.now() - startedAt}`);
      return { status: 'ok' };
    }

    try {
      await this.runOrRelease(messageId, () => this.twitchReceiverService.handleEvent(body));
    } catch (e: unknown) {
      this.logger.error(`[failed] ${ref} branch=notification durationMs=${Date.now() - startedAt}`, e);
      throw e;
    }

    this.logger.log(`[processed] ${ref} branch=notification durationMs=${Date.now() - startedAt}`);
    return { status: 'ok' };
  }

  // If forwarding fails, free the dedup key so Twitch's retry is not dropped as a duplicate.
  private async runOrRelease(messageId: string, action: () => Promise<void>): Promise<void> {
    try {
      await action();
    } catch (e: unknown) {
      await this.twitchDedupService.release(messageId);
      throw e;
    }
  }
}
