import {
  ChatInputCommandInteraction,
  Guild,
  GuildMember,
  GuildTextBasedChannel,
  Role,
  SlashCommandBuilder
} from 'discord.js';
import { Service } from 'typedi';
import { config } from '../../config';
import { Permission } from '../../dtos';
import { GW2Member } from '../../dtos/gw2/gw2-member';
import { discordNameIncludesAccountName } from '../../services/guild-roster';
import { GW2ApiFactory } from '../../services/gw2/api-factory';
import { IGW2GuildApi } from '../../services/gw2/guild-api';
import { Command } from '../command-gatherer';

const ACCOUNT_NAME_PATTERN = /^(.+)\.(\d{4})$/;

@Service()
export default class InvitedCommand implements Command {
  readonly name = 'invited';
  private readonly gw2GuildApi: IGW2GuildApi;

  constructor(gw2ApiFactory: GW2ApiFactory) {
    this.gw2GuildApi = gw2ApiFactory.guildApi();
  }

  async getConfig() {
    return new SlashCommandBuilder()
      .setName(this.name)
      .setDescription('Mark a member as invited to the guild')
      .addUserOption(option =>
        option.setName('member').setDescription('Discord member to invite').setRequired(true)
      )
      .addStringOption(option =>
        option
          .setName('account')
          .setDescription('Guild Wars 2 account name, for example Name.1234')
          .setRequired(true)
      )
      .addStringOption(option =>
        option.setName('nickname').setDescription('Optional Discord nickname to set')
      )
      .addBooleanOption(option =>
        option
          .setName('complete')
          .setDescription('Post a short invitation message in the welcome channel')
      );
  }

  getRequiredPermissions(): Permission[] {
    return ['MEMBERS'];
  }

  async execute(interaction: ChatInputCommandInteraction): Promise<void> {
    const parsedAccount = this.parseAccount(interaction);
    if (!parsedAccount) {
      await interaction.editReply('The GW2 account must use the Name.1234 format.');
      return;
    }

    try {
      // Resolve the Discord and GW2 members before making any changes.
      const guild = this.requireGuild(interaction);
      const { account, accountName } = parsedAccount;
      const member = await this.fetchMember(interaction, guild);
      const gw2Member = await this.findGuildAccount(account);

      if (!gw2Member) {
        await interaction.editReply(
          `GW2 account ${account} is not in the guild. No changes were made.`
        );
        return;
      }

      // Prepare the target rank role and optional announcement destination.
      const { invitedRole, pendingRole } = await this.fetchInvitationRoles(guild);
      const targetRole = await this.fetchRoleForRank(guild, gw2Member.rank, invitedRole);
      const postComplete = interaction.options.getBoolean('complete') ?? false;
      const welcomeChannel = config.welcomeChannelId
        ? await this.fetchWelcomeChannel(interaction, guild)
        : undefined;

      // Apply the role and nickname updates, then announce only after they succeed.
      const changes: string[] = [];
      await this.updateInvitationRoles(member, targetRole, invitedRole, pendingRole, changes);
      const updatedNickname = await this.updateNickname(interaction, member, accountName, changes);
      await this.cleanWelcomeMessages(member, welcomeChannel, changes);
      if (postComplete && welcomeChannel) {
        await this.postInvitationComplete(member, welcomeChannel, updatedNickname, changes);
      }

      // Report the completed actions privately to the command caller.
      await interaction.editReply(changes.join('\n'));
    } catch (error) {
      console.error(error);
      await interaction.editReply('An error occurred while processing the invitation.');
    }
  }

  private requireGuild(interaction: ChatInputCommandInteraction): Guild {
    if (!interaction.guild) throw new Error('This command can only be used in a server.');
    return interaction.guild;
  }

  private parseAccount(interaction: ChatInputCommandInteraction) {
    const account = interaction.options.getString('account', true).trim();
    const match = ACCOUNT_NAME_PATTERN.exec(account);
    if (!match) return undefined;
    const accountName = match[1];
    if (!accountName) return undefined;
    return { account, accountName };
  }

  private async fetchMember(
    interaction: ChatInputCommandInteraction,
    guild: Guild
  ): Promise<GuildMember> {
    const user = interaction.options.getUser('member', true);
    return guild.members.fetch(user.id);
  }

  private async findGuildAccount(account: string): Promise<GW2Member | undefined> {
    const members = await this.gw2GuildApi.getMembers();
    return members.find(member => member.name.toLowerCase() === account.toLowerCase());
  }

  private async fetchInvitationRoles(
    guild: Guild
  ): Promise<{ invitedRole: Role; pendingRole: Role }> {
    if (!config.invitedRoleId || !config.pendingRoleId) {
      throw new Error('Invited and Pending role IDs must be configured.');
    }
    const [invitedRole, pendingRole] = await Promise.all([
      guild.roles.fetch(config.invitedRoleId),
      guild.roles.fetch(config.pendingRoleId)
    ]);
    if (!invitedRole || !pendingRole)
      throw new Error('Invited or Pending role could not be found.');
    return { invitedRole, pendingRole };
  }

  private async fetchRoleForRank(guild: Guild, rank: string, invitedRole: Role): Promise<Role> {
    if (rank.toLowerCase() === invitedRole.name.toLowerCase()) return invitedRole;

    const roles = await guild.roles.fetch();
    const rankRole = roles.find(role => role.name.toLowerCase() === rank.toLowerCase());
    return rankRole ?? invitedRole; // Fallback to the Invited role if no specific rank role is found.
  }

  private async fetchWelcomeChannel(
    interaction: ChatInputCommandInteraction,
    guild: Guild
  ): Promise<GuildTextBasedChannel> {
    if (!config.welcomeChannelId) throw new Error('The welcome channel is not configured.');
    const channel = await interaction.client.channels.fetch(config.welcomeChannelId);
    if (
      !channel?.isTextBased() ||
      channel.isDMBased() ||
      !channel.isSendable() ||
      !('guildId' in channel) ||
      channel.guildId !== guild.id
    ) {
      throw new Error('The configured welcome channel is unavailable.');
    }
    return channel;
  }

  private async cleanWelcomeMessages(
    member: GuildMember,
    channel: GuildTextBasedChannel | undefined,
    changes: string[]
  ): Promise<void> {
    if (!channel || !('messages' in channel)) return;

    try {
      const messages = await channel.messages.fetch({ limit: 100 });
      const matchingMessages = [];
      const recentMessages = messages.toJSON();
      for (const message of recentMessages) {
        if (!message.author.bot) continue;

        let repliesToMember = false;
        const referencedMessageId = message.reference?.messageId;
        if (referencedMessageId) {
          try {
            const referencedMessage = await channel.messages.fetch(referencedMessageId);
            repliesToMember = referencedMessage.author.id === member.id;
          } catch {
            // The referenced message may have been deleted or become inaccessible.
          }
        }

        if (message.mentions.users.has(member.id) || repliesToMember) {
          matchingMessages.push(message);
        }
      }

      for (const message of matchingMessages) await message.delete();

      if (matchingMessages.length) {
        changes.push(
          `Deleted ${matchingMessages.length} bot message(s) for the member from the welcome channel.`
        );
      }
    } catch (error) {
      console.error('Could not clean bot messages from the welcome channel.', error);
      changes.push('Could not clean bot messages from the welcome channel.');
    }
  }

  private async updateInvitationRoles(
    member: GuildMember,
    targetRole: Role,
    invitedRole: Role,
    pendingRole: Role,
    changes: string[]
  ): Promise<void> {
    if (member.roles.highest.position > targetRole.position) {
      changes.push(
        `Role changes skipped because the member already has a role above ${targetRole.name}.`
      );
      return;
    }

    if (member.roles.cache.has(targetRole.id)) {
      changes.push(`Member already has the ${targetRole.name} role.`);
    } else {
      await member.roles.add(targetRole);
      changes.push(`Added the ${targetRole.name} role.`);
    }

    if (member.roles.cache.has(pendingRole.id)) {
      await member.roles.remove(pendingRole);
      changes.push('Removed the Pending role.');
    }

    if (targetRole.id !== invitedRole.id && member.roles.cache.has(invitedRole.id)) {
      await member.roles.remove(invitedRole);
      changes.push('Removed the Invited role because the GW2 account already has a guild rank.');
    }
  }

  private async updateNickname(
    interaction: ChatInputCommandInteraction,
    member: GuildMember,
    accountName: string,
    changes: string[]
  ): Promise<string | undefined> {
    const requestedNickname = interaction.options.getString('nickname')?.trim();
    const currentNickname = member.nickname ?? member.user.globalName ?? member.user.username;
    const nickname = this.getNicknameToSet(
      requestedNickname,
      currentNickname,
      accountName,
      changes
    );
    if (!nickname) return undefined;

    if (nickname === member.nickname) {
      changes.push('Nickname already matches the requested nickname.');
      return undefined;
    }

    await member.setNickname(nickname);
    changes.push(`Set nickname to “${nickname}”.`);
    return nickname;
  }

  private getNicknameToSet(
    requestedNickname: string | undefined,
    currentNickname: string,
    accountName: string,
    changes: string[]
  ): string | undefined {
    if (requestedNickname && discordNameIncludesAccountName(requestedNickname, accountName)) {
      if (requestedNickname.length > 32)
        throw new Error('Discord nicknames cannot exceed 32 characters.');
      return requestedNickname;
    }
    if (discordNameIncludesAccountName(currentNickname, accountName)) {
      changes.push('Nickname already includes the GW2 account name.');
      return undefined;
    }

    const proposedNickname = `${currentNickname} (${accountName})`;
    return proposedNickname.length <= 32 ? proposedNickname : accountName.slice(0, 32);
  }

  private async postInvitationComplete(
    member: GuildMember,
    channel: GuildTextBasedChannel | undefined,
    updatedNickname: string | undefined,
    changes: string[]
  ): Promise<void> {
    if (!channel) return;
    const content = updatedNickname
      ? `<@${member.id}> an invite has been sent out! Your nickname in the server has been updated to \`${updatedNickname}\`.`
      : `<@${member.id}> an invite has been sent out.`;
    await channel.send({ content });
    changes.push('Posted the invitation message in the welcome channel.');
  }
}
