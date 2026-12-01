import { Injectable, Logger } from '@nestjs/common';
import { TwitchSecretCacheService } from './twitch-secret-cache.service';
import { TwitchAppEntity } from '@libs/database';
import { InjectRepository } from '@nestjs/typeorm';
import { CryptoService } from '@libs/shared';
import { Repository } from 'typeorm';
import * as crypto from 'crypto';

// Twitch: reject messages older than 10 minutes (replay protection).
// https://dev.twitch.tv/docs/eventsub/handling-webhook-events/#verifying-the-event-message
export const TWITCH_MAX_MESSAGE_AGE_MS = 10 * 60 * 1000;
// Tolerated clock skew for timestamps in the future.
export const TWITCH_MAX_CLOCK_SKEW_MS = 60 * 1000;

const SIGNATURE_PREFIX = 'sha256=';
const SIGNATURE_RE = /^sha256=[0-9a-f]{64}$/;

export enum TwitchVerificationResult {
  Valid = 'valid',
  MissingHeaders = 'missing-headers',
  StaleTimestamp = 'stale-timestamp',
  UnknownApp = 'unknown-app',
  InvalidSignature = 'invalid-signature',
}

@Injectable()
export class TwitchSecretService {
  private readonly logger = new Logger(TwitchSecretService.name);

  constructor(
    @InjectRepository(TwitchAppEntity)
    private readonly appsRepository: Repository<TwitchAppEntity>,
    private readonly cryptoService: CryptoService,
    private readonly twitchSecretCacheService: TwitchSecretCacheService,
  ) {}

  /**
   * Verifies a Twitch EventSub request. Must be awaited and must return
   * `Valid` before any side effect (queue publish, dedup mark) happens.
   */
  async verify(
    clientId: string,
    messageId: string | undefined,
    timestamp: string | undefined,
    rawBody: Buffer,
    signature: string | undefined,
    now: number = Date.now(),
  ): Promise<TwitchVerificationResult> {
    if (!messageId || !timestamp || !signature || !SIGNATURE_RE.test(signature)) {
      return TwitchVerificationResult.MissingHeaders;
    }

    if (!this.isFresh(timestamp, now)) {
      return TwitchVerificationResult.StaleTimestamp;
    }

    const secret = await this.getSecret(clientId);
    if (!secret) {
      return TwitchVerificationResult.UnknownApp;
    }

    // HMAC over the exact bytes received: id + timestamp + raw body.
    const expected = crypto
      .createHmac('sha256', secret)
      .update(messageId)
      .update(timestamp)
      .update(rawBody)
      .digest();
    const received = Buffer.from(signature.slice(SIGNATURE_PREFIX.length), 'hex');

    const isValid = received.length === expected.length
      && crypto.timingSafeEqual(expected, received);

    return isValid
      ? TwitchVerificationResult.Valid
      : TwitchVerificationResult.InvalidSignature;
  }

  private isFresh(timestamp: string, now: number): boolean {
    const sentAt = Date.parse(timestamp);
    if (Number.isNaN(sentAt)) {
      return false;
    }
    return now - sentAt <= TWITCH_MAX_MESSAGE_AGE_MS
      && sentAt - now <= TWITCH_MAX_CLOCK_SKEW_MS;
  }

  private async getSecret(clientId: string): Promise<string | null> {
    const cached = await this.twitchSecretCacheService.getSecret(clientId);
    if (cached) {
      return cached;
    }

    const app = await this.appsRepository.findOne({
      where: { clientId },
      select: { webhookSecret: true, clientId: true },
    });

    if (!app?.webhookSecret) {
      return null;
    }

    let secret: string;
    try {
      secret = this.cryptoService.decrypt(app.webhookSecret);
    } catch {
      this.logger.error(`Cannot decrypt webhook secret for Twitch app clientId=${clientId}`);
      return null;
    }
    await this.twitchSecretCacheService.setSecret(clientId, secret);
    return secret;
  }
}
