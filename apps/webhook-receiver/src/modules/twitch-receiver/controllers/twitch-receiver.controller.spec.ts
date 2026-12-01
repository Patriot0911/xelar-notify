import { ForbiddenException } from '@nestjs/common';
import { TwitchReceiverController } from './twitch-receiver.controller';
import { TwitchVerificationResult } from '../services/twitch-secret.service';

const build = (verification: TwitchVerificationResult, isNew = true) => {
  const secretService = { verify: jest.fn().mockResolvedValue(verification) };
  const receiverService = {
    acknowledgeEvent: jest.fn().mockResolvedValue(undefined),
    revokeTwitchSubscription: jest.fn().mockResolvedValue(undefined),
    handleEvent: jest.fn().mockResolvedValue(undefined),
  };
  const dedupService = {
    markIfNew: jest.fn().mockResolvedValue(isNew),
    release: jest.fn().mockResolvedValue(undefined),
  };
  const controller = new TwitchReceiverController(secretService as any, receiverService as any, dedupService as any);
  return { controller, secretService, receiverService, dedupService };
};

const req = { rawBody: Buffer.from('{}'), headers: {}, ip: '127.0.0.1' } as any;
const call = (controller: TwitchReceiverController, type: string, body: any = {}) =>
  controller.handleTwitchWebhook('msg-1', type, '2026-12-01T12:00:00Z', 'sha256=x', 'client', 'event', req, body);

describe('TwitchReceiverController', () => {
  it.each([
    TwitchVerificationResult.InvalidSignature,
    TwitchVerificationResult.MissingHeaders,
    TwitchVerificationResult.StaleTimestamp,
    TwitchVerificationResult.UnknownApp,
  ])('rejects with 403 and no side effects when verification is %s', async (result) => {
    for (const type of ['notification', 'revocation', 'webhook_callback_verification']) {
      const { controller, receiverService, dedupService } = build(result);
      await expect(call(controller, type, { challenge: 'c' })).rejects.toBeInstanceOf(ForbiddenException);
      expect(dedupService.markIfNew).not.toHaveBeenCalled();
      expect(receiverService.acknowledgeEvent).not.toHaveBeenCalled();
      expect(receiverService.revokeTwitchSubscription).not.toHaveBeenCalled();
      expect(receiverService.handleEvent).not.toHaveBeenCalled();
    }
  });

  it('awaits verification before acting (a pending promise is not treated as valid)', async () => {
    let resolve!: (r: TwitchVerificationResult) => void;
    const pending = new Promise<TwitchVerificationResult>((r) => { resolve = r; });
    const { controller, secretService, receiverService } = build(TwitchVerificationResult.Valid);
    secretService.verify.mockReturnValue(pending);

    const result = call(controller, 'notification', { subscription: { type: 'stream.online' } });
    await Promise.resolve();
    expect(receiverService.handleEvent).not.toHaveBeenCalled();

    resolve(TwitchVerificationResult.InvalidSignature);
    await expect(result).rejects.toBeInstanceOf(ForbiddenException);
    expect(receiverService.handleEvent).not.toHaveBeenCalled();
  });

  it('forwards a verified new notification', async () => {
    const { controller, receiverService } = build(TwitchVerificationResult.Valid);
    await expect(call(controller, 'notification', { a: 1 })).resolves.toEqual({ status: 'ok' });
    expect(receiverService.handleEvent).toHaveBeenCalledWith({ a: 1 });
  });

  it('skips duplicate notifications and revocations', async () => {
    for (const type of ['notification', 'revocation']) {
      const { controller, receiverService } = build(TwitchVerificationResult.Valid, false);
      await expect(call(controller, type)).resolves.toEqual({ status: 'duplicate' });
      expect(receiverService.handleEvent).not.toHaveBeenCalled();
      expect(receiverService.revokeTwitchSubscription).not.toHaveBeenCalled();
    }
  });

  it('answers the challenge for a duplicate verification without re-publishing', async () => {
    const { controller, receiverService } = build(TwitchVerificationResult.Valid, false);
    await expect(call(controller, 'webhook_callback_verification', { challenge: 'abc' })).resolves.toBe('abc');
    expect(receiverService.acknowledgeEvent).not.toHaveBeenCalled();
  });

  it('publishes a new verification and returns the challenge', async () => {
    const { controller, receiverService } = build(TwitchVerificationResult.Valid);
    await expect(call(controller, 'webhook_callback_verification', { challenge: 'abc' })).resolves.toBe('abc');
    expect(receiverService.acknowledgeEvent).toHaveBeenCalledWith('event');
  });

  it('releases the dedup key when forwarding fails so Twitch can retry', async () => {
    const { controller, receiverService, dedupService } = build(TwitchVerificationResult.Valid);
    receiverService.handleEvent.mockRejectedValue(new Error('rabbit down'));
    await expect(call(controller, 'notification')).rejects.toThrow('rabbit down');
    expect(dedupService.release).toHaveBeenCalledWith('msg-1');
  });
});
