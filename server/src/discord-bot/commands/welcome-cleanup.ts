import {
  ChatInputCommandInteraction,
  GuildTextBasedChannel,
  SlashCommandBuilder
} from 'discord.js';
import { Service } from 'typedi';
import { config } from '../../config';
import { Permission } from '../../dtos';
import { Command } from '../command-gatherer';
import { ReportableError } from '../reportable-error';
import { WelcomeMessageCleaner } from '../services/welcome-message-cleaner';

@Service()
export default class WelcomeCleanupCommand implements Command {
  readonly name = 'welcome-cleanup';

  constructor(private readonly welcomeMessageCleaner: WelcomeMessageCleaner) {}

  async getConfig() {
    return new SlashCommandBuilder()
      .setName(this.name)
      .setDescription('Delete bot messages for a member from the welcome channel')
      .addUserOption(option =>
        option.setName('member').setDescription('Member to tidy messages for').setRequired(true)
      );
  }

  getRequiredPermissions(): Permission[] {
    return ['MEMBERS'];
  }

  async execute(interaction: ChatInputCommandInteraction) {
    if (!interaction.guild) {
      throw new ReportableError('This command can only be used in a server.');
    }

    if (!config.welcomeChannelId) {
      throw new ReportableError('The welcome channel is not configured.');
    }

    const channel = await interaction.client.channels.fetch(config.welcomeChannelId);
    if (
      !channel?.isTextBased() ||
      channel.isDMBased() ||
      !channel.isSendable() ||
      !('guildId' in channel) ||
      channel.guildId !== interaction.guild.id
    ) {
      throw new ReportableError('The configured welcome channel could not be found.');
    }

    const member = await interaction.guild.members.fetch(
      interaction.options.getUser('member', true).id
    );

    const deletedCount = await this.welcomeMessageCleaner.clean(
      member,
      channel as GuildTextBasedChannel
    );

    if (deletedCount === undefined) {
      throw new ReportableError('Could not clean bot messages from the welcome channel.');
    }

    await interaction.editReply(
      deletedCount
        ? `Deleted ${deletedCount} bot message(s) for ${member.user.tag} from the welcome channel.`
        : `No matching bot messages found for ${member.user.tag} in the welcome channel.`
    );
  }
}
