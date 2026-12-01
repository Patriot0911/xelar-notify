import { RpcPatterns } from '@libs/rpc/patterns';
import { SendNotificationHandler } from './send-notification.handler';

// SEC-006 defense in depth: the bot must not post outside the notification's guild even if the API let it through.
describe('SendNotificationHandler guild binding', () => {
  const message = {
    notificationId: 'n1',
    channelId: 'chan-1',
    discordGuildId: 'guild-own',
    messagePayload: { content: 'live' },
  };

  const build = (channel: Record<string, unknown> | null) => {
    const client = { channels: { fetch: jest.fn().mockResolvedValue(channel) } };
    const rpc = { callSafe: jest.fn().mockResolvedValue({ status: true }) };
    const handler = new SendNotificationHandler(client as any, rpc as any);
    return { handler, rpc };
  };

  const textChannel = (guildId: string | null, dm = false) => ({
    guildId,
    send: jest.fn().mockResolvedValue(undefined),
    isTextBased: () => true,
    isDMBased: () => dm,
  });

  it('sends to a channel of the notification guild', async () => {
    const channel = textChannel('guild-own');
    const { handler, rpc } = build(channel);

    await handler.handle(message);

    expect(channel.send).toHaveBeenCalledWith(message.messagePayload);
    expect(rpc.callSafe).not.toHaveBeenCalled();
  });

  it('suspends instead of sending to a channel of another guild', async () => {
    const channel = textChannel('guild-foreign');
    const { handler, rpc } = build(channel);

    await handler.handle(message);

    expect(channel.send).not.toHaveBeenCalled();
    expect(rpc.callSafe).toHaveBeenCalledWith(
      RpcPatterns.discord.suspendNotification,
      expect.objectContaining({ notificationId: 'n1' }),
    );
  });

  it('suspends instead of sending to a DM channel', async () => {
    const channel = textChannel(null, true);
    const { handler, rpc } = build(channel);

    await handler.handle(message);

    expect(channel.send).not.toHaveBeenCalled();
    expect(rpc.callSafe).toHaveBeenCalled();
  });
});
