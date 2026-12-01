import * as crypto from 'crypto';
import { TwitchSecretService, TwitchVerificationResult } from './twitch-secret.service';

const SECRET = 'webhook-secret-for-tests';
const NOW = Date.parse('2026-12-01T12:00:00.000Z');

const sign = (messageId: string, timestamp: string, body: Buffer, secret = SECRET) =>
  'sha256=' + crypto.createHmac('sha256', secret).update(messageId + timestamp).update(body).digest('hex');

const build = (opts: { cached?: string | null; dbSecret?: string | null; decrypt?: (v: string) => string } = {}) => {
  const cache = {
    getSecret: jest.fn().mockResolvedValue(opts.cached === undefined ? SECRET : opts.cached),
    setSecret: jest.fn().mockResolvedValue(undefined),
  };
  const repo = {
    findOne: jest.fn().mockResolvedValue(opts.dbSecret ? { webhookSecret: opts.dbSecret } : null),
  };
  const cryptoService = { decrypt: jest.fn(opts.decrypt ?? ((v: string) => v)) };
  const service = new TwitchSecretService(repo as any, cryptoService as any, cache as any);
  return { service, cache, repo, cryptoService };
};

describe('TwitchSecretService.verify', () => {
  const body = Buffer.from('{"subscription":{"type":"stream.online"},"event":{"title":"héllo"}}');
  const messageId = 'msg-1';
  const timestamp = '2026-12-01T11:59:30.123456789Z';

  it('accepts a correctly signed, fresh message', async () => {
    const { service } = build();
    await expect(
      service.verify('client', messageId, timestamp, body, sign(messageId, timestamp, body), NOW),
    ).resolves.toBe(TwitchVerificationResult.Valid);
  });

  it('rejects a wrong signature', async () => {
    const { service } = build();
    await expect(
      service.verify('client', messageId, timestamp, body, sign(messageId, timestamp, body, 'other'), NOW),
    ).resolves.toBe(TwitchVerificationResult.InvalidSignature);
  });

  it('rejects a modified body', async () => {
    const { service } = build();
    const signature = sign(messageId, timestamp, body);
    await expect(
      service.verify('client', messageId, timestamp, Buffer.from(body.toString() + ' '), signature, NOW),
    ).resolves.toBe(TwitchVerificationResult.InvalidSignature);
  });

  it.each([
    ['missing signature', messageId, timestamp, undefined],
    ['missing message id', undefined, timestamp, 'sha256=' + 'a'.repeat(64)],
    ['missing timestamp', messageId, undefined, 'sha256=' + 'a'.repeat(64)],
    ['malformed signature', messageId, timestamp, 'sha256=xyz'],
    ['short signature', messageId, timestamp, 'sha256=abcd'],
  ])('rejects %s', async (_, id, ts, sig) => {
    const { service, cache } = build();
    await expect(service.verify('client', id, ts, body, sig, NOW))
      .resolves.toBe(TwitchVerificationResult.MissingHeaders);
    expect(cache.getSecret).not.toHaveBeenCalled();
  });

  it('rejects a replayed message older than 10 minutes', async () => {
    const { service } = build();
    const old = '2026-12-01T11:49:00.000Z';
    await expect(service.verify('client', messageId, old, body, sign(messageId, old, body), NOW))
      .resolves.toBe(TwitchVerificationResult.StaleTimestamp);
  });

  it('rejects a timestamp far in the future', async () => {
    const { service } = build();
    const future = '2026-12-01T12:05:00.000Z';
    await expect(service.verify('client', messageId, future, body, sign(messageId, future, body), NOW))
      .resolves.toBe(TwitchVerificationResult.StaleTimestamp);
  });

  it('rejects an unparsable timestamp', async () => {
    const { service } = build();
    await expect(service.verify('client', messageId, 'yesterday', body, sign(messageId, 'yesterday', body), NOW))
      .resolves.toBe(TwitchVerificationResult.StaleTimestamp);
  });

  it('returns UnknownApp instead of throwing for an unknown clientId', async () => {
    const { service } = build({ cached: null, dbSecret: null });
    await expect(service.verify('nope', messageId, timestamp, body, sign(messageId, timestamp, body), NOW))
      .resolves.toBe(TwitchVerificationResult.UnknownApp);
  });

  it('decrypts the DB secret on cache miss and caches it', async () => {
    const { service, cache, cryptoService } = build({ cached: null, dbSecret: 'enc:stored', decrypt: () => SECRET });
    await expect(service.verify('client', messageId, timestamp, body, sign(messageId, timestamp, body), NOW))
      .resolves.toBe(TwitchVerificationResult.Valid);
    expect(cryptoService.decrypt).toHaveBeenCalledWith('enc:stored');
    expect(cache.setSecret).toHaveBeenCalledWith('client', SECRET);
  });

  it('treats an undecryptable DB secret as unknown app', async () => {
    const { service, cache } = build({
      cached: null,
      dbSecret: 'plaintext',
      decrypt: () => { throw new Error('not encrypted'); },
    });
    await expect(service.verify('client', messageId, timestamp, body, sign(messageId, timestamp, body), NOW))
      .resolves.toBe(TwitchVerificationResult.UnknownApp);
    expect(cache.setSecret).not.toHaveBeenCalled();
  });
});
