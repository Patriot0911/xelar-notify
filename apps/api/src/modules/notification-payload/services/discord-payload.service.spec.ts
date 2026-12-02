import { BadRequestException } from '@nestjs/common';
import { DiscordPayloadService } from './discord-payload.service';

describe('DiscordPayloadService', () => {
  const service = new DiscordPayloadService();

  describe('validateBotPayload', () => {
    it('returns a valid payload unchanged', () => {
      const payload = {
        content: '${streamerName} is live',
        embeds: [
          {
            title: '${streamTitle}',
            color: 0x5865f2,
            url: '${streamUrl}',
            image: { url: 'https://example.com/a.png' },
            fields: [{ name: 'Game', value: '${gameName}', inline: true }],
            timestamp: '${startedAt}',
          },
        ],
      };

      expect(service.validateBotPayload(payload)).toEqual(payload);
    });

    it('strips keys outside the schema at every level', () => {
      const payload = {
        content: 'live',
        tts: true,
        allowed_mentions: { parse: ['everyone'] },
        components: [{ type: 1 }],
        username: 'not for bots',
        embeds: [
          {
            title: 't',
            video: { url: 'https://example.com/v.mp4' },
            author: { name: 'a', proxy_icon_url: 'https://example.com/i.png' },
            fields: [{ name: 'n', value: 'v', extra: 1 }],
          },
        ],
      };

      expect(service.validateBotPayload(payload)).toEqual({
        content: 'live',
        embeds: [
          {
            title: 't',
            author: { name: 'a' },
            fields: [{ name: 'n', value: 'v' }],
          },
        ],
      });
    });

    it('does not mutate the request payload', () => {
      const payload = { content: 'live', tts: true };

      service.validateBotPayload(payload);

      expect(payload).toEqual({ content: 'live', tts: true });
    });

    it('rejects a payload without content or embeds', () => {
      expect(() => service.validateBotPayload({ tts: true })).toThrow(
        BadRequestException,
      );
    });

    it('rejects a payload that breaks the schema', () => {
      expect(() =>
        service.validateBotPayload({ embeds: [{ title: 'x'.repeat(257) }] }),
      ).toThrow(BadRequestException);
    });
  });

  describe('validateWebhookPayload', () => {
    it('keeps the webhook-only username and avatar_url and strips unknown keys', () => {
      const payload = {
        content: 'live',
        username: 'Xelar',
        avatar_url: '${avatarUrl}',
        thread_name: 'x',
        flags: 4096,
      };

      expect(service.validateWebhookPayload(payload)).toEqual({
        content: 'live',
        username: 'Xelar',
        avatar_url: '${avatarUrl}',
      });
    });

    it('rejects a payload without content or embeds', () => {
      expect(() =>
        service.validateWebhookPayload({ username: 'Xelar' }),
      ).toThrow(BadRequestException);
    });
  });

  describe('interpolateBotPayload', () => {
    it('substitutes values with quotes without breaking the payload', () => {
      const result = service.interpolateBotPayload(
        { content: '${streamTitle}', embeds: [{ title: '${streamTitle}' }] },
        { streamTitle: 'He said "hi" \\o/' },
      );

      expect(result).toEqual({
        content: 'He said "hi" \\o/',
        embeds: [{ title: 'He said "hi" \\o/' }],
      });
    });
  });
});
