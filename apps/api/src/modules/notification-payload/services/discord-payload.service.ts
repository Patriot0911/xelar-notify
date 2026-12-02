import { BadRequestException, Injectable } from '@nestjs/common';
import { interpolateTemplate } from '@libs/shared';
import {
  DiscordBotPayloadSchema,
  DiscordWebhookPayloadSchema,
  TDiscordBotPayload,
  TDiscordWebhookPayload,
} from '../schemas';
import z from 'zod';

@Injectable()
export class DiscordPayloadService {
  /** Validates a bot message payload and returns it with every key outside the schema stripped — store the result. */
  validateBotPayload(payload: Record<string, unknown>): TDiscordBotPayload {
    return this.parse(DiscordBotPayloadSchema, payload);
  }

  /** Validates a Discord webhook payload and returns it with every key outside the schema stripped — store the result. */
  validateWebhookPayload(
    payload: Record<string, unknown>,
  ): TDiscordWebhookPayload {
    return this.parse(DiscordWebhookPayloadSchema, payload);
  }

  interpolateBotPayload(
    payload: TDiscordBotPayload,
    context: Record<string, string>,
  ): TDiscordBotPayload {
    return interpolateTemplate(payload, context);
  }

  interpolateWebhookPayload(
    payload: TDiscordWebhookPayload,
    context: Record<string, string>,
  ): TDiscordWebhookPayload {
    return interpolateTemplate(payload, context);
  }

  private parse<S extends z.ZodType>(
    schema: S,
    payload: Record<string, unknown>,
  ): z.infer<S> {
    const result = schema.safeParse(payload);
    if (!result.success) {
      throw new BadRequestException(z.treeifyError(result.error));
    }
    return result.data;
  }
}
