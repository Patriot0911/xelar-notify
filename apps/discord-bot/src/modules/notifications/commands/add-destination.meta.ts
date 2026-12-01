import { TwitchStreamerEvents } from '@libs/database';
import { ChannelType, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';

export default function addDestinationCommandMeta() {
  const commandBuilder = new SlashCommandBuilder()
    .setName('add-destination')
    .setDescription('Add a notification destination for a streamer event')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(option =>
      option.setName('broadcaster')
        .setDescription('Twitch streamer to receive notifications from')
        .setRequired(true)
        .setAutocomplete(true)
    )
    .addChannelOption(option =>
      option.setName('channel')
        .setDescription('Discord channel to send notifications to')
        // Must match the channel types api accepts (SEC-006 check against the bot's channel snapshot).
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(true)
    )
    .addStringOption(option =>
      option.setName('type')
        .setDescription('Type of event to receive notifications for (default: stream.online)')
        .setRequired(false)
        .addChoices(
          { name: 'Stream Online', value: TwitchStreamerEvents.STREAM_ONLINE },
        )
    );
  return commandBuilder.toJSON();
}
