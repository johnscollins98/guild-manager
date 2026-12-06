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
import { ReportableError } from '../reportable-error';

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
    const results: string[] = [];
    try {
      await this.invite(interaction, results);
      const resultsWithBullets = results.map(line => `- ${line}`);
      await interaction.editReply(
        resultsWithBullets.length
          ? resultsWithBullets.join('\n')
          : 'Invitation is already up to date.'
      );
    } catch (error) {
      console.error(error);
      const failure =
        error instanceof ReportableError
          ? error.message
          : 'An unexpected error occurred while processing the invitation.';

      const resultsWithBullets = results.map(line => `- ${line}`);
      await interaction.editReply([...resultsWithBullets, `Failed: ${failure}`].join('\n'));
    }
  }

  private async invite(interaction: ChatInputCommandInteraction, results: string[]): Promise<void> {
    const account = this.parseAccount(interaction);
    const guild = this.requireGuild(interaction);
    const member = await this.fetchMember(interaction, guild);
    const gw2Member = await this.findGuildAccount(account.account);
    if (!gw2Member) {
      throw new ReportableError(
        `GW2 account ${account.account} is not in the guild. No changes were made.`
      );
    }

    const { invitedRole, pendingRole } = await this.fetchInvitationRoles(guild);
    const targetRole = await this.fetchRoleForRank(guild, gw2Member.rank, invitedRole);
    await this.updateInvitationRoles(member, targetRole, invitedRole, pendingRole, results);
    const updatedNickname = await this.updateNickname(
      interaction,
      member,
      account.accountName,
      results
    );

    const welcomeChannel = await this.fetchWelcomeChannel(interaction, guild);
    await this.cleanWelcomeMessages(member, welcomeChannel, results);

    if (interaction.options.getBoolean('complete')) {
      await this.postInvitationComplete(member, welcomeChannel, updatedNickname, results);
    }
  }

  private requireGuild(interaction: ChatInputCommandInteraction): Guild {
    if (!interaction.guild) throw new ReportableError('This command can only be used in a server.');
    return interaction.guild;
  }

  private parseAccount(interaction: ChatInputCommandInteraction): {
    account: string;
    accountName: string;
  } {
    const account = interaction.options.getString('account', true).trim();
    const match = ACCOUNT_NAME_PATTERN.exec(account);
    if (!match) throw new ReportableError('The GW2 account must use the Name.1234 format.');
    const accountName = match[1];
    if (!accountName) throw new ReportableError('The GW2 account name is invalid.');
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
      throw new ReportableError('Invited and Pending roles are not configured.');
    }

    const [invitedRole, pendingRole] = await Promise.all([
      guild.roles.fetch(config.invitedRoleId),
      guild.roles.fetch(config.pendingRoleId)
    ]);

    if (!invitedRole || !pendingRole) {
      throw new ReportableError('Invited or Pending role could not be found.');
    }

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
  ): Promise<GuildTextBasedChannel | undefined> {
    if (!config.welcomeChannelId) return Promise.resolve(undefined);

    try {
      const channel = await interaction.client.channels.fetch(config.welcomeChannelId);
      if (
        !channel?.isTextBased() ||
        channel.isDMBased() ||
        !channel.isSendable() ||
        !('guildId' in channel) ||
        channel.guildId !== guild.id
      ) {
        return undefined;
      }
      return channel;
    } catch (error) {
      console.error('Could not fetch the welcome channel.', error);
      return undefined;
    }
  }

  private async cleanWelcomeMessages(
    member: GuildMember,
    channel: GuildTextBasedChannel | undefined,
    results: string[]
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
        results.push(
          `Deleted ${matchingMessages.length} bot message(s) for the member from the welcome channel.`
        );
      }
    } catch (error) {
      console.error('Could not clean bot messages from the welcome channel.', error);
    }
  }

  private async updateInvitationRoles(
    member: GuildMember,
    targetRole: Role,
    invitedRole: Role,
    pendingRole: Role,
    results: string[]
  ): Promise<void> {
    if (member.roles.highest.position > targetRole.position) {
      results.push(
        `Role changes skipped because the member already has a role above ${targetRole.name}.`
      );
      return;
    }

    if (member.roles.cache.has(targetRole.id)) {
      results.push(`Member already has the ${targetRole.name} role.`);
    } else {
      await member.roles.add(targetRole);
      results.push(`Added the ${targetRole.name} role.`);
    }

    if (member.roles.cache.has(pendingRole.id)) {
      await member.roles.remove(pendingRole);
      results.push('Removed the Pending role.');
    }

    if (targetRole.id !== invitedRole.id && member.roles.cache.has(invitedRole.id)) {
      await member.roles.remove(invitedRole);
      results.push('Removed the Invited role because the GW2 account already has a guild rank.');
    }
  }

  private async updateNickname(
    interaction: ChatInputCommandInteraction,
    member: GuildMember,
    accountName: string,
    results: string[]
  ): Promise<string | undefined> {
    const requestedNickname = interaction.options.getString('nickname')?.trim();
    const currentNickname = member.nickname ?? member.user.globalName ?? member.user.username;

    const nickname = this.getNicknameToSet(
      requestedNickname,
      currentNickname,
      accountName,
      results
    );

    if (!nickname) return undefined;

    if (nickname === member.nickname) {
      return undefined;
    }

    await member.setNickname(nickname);
    results.push(`Set nickname to “${nickname}”.`);
    return nickname;
  }

  private getNicknameToSet(
    requestedNickname: string | undefined,
    currentNickname: string,
    accountName: string,
    results: string[]
  ): string | undefined {
    // use the requested nickname if provided and valid, fall back to the current nickname if it already includes the account name, otherwise propose a new nickname
    if (requestedNickname) {
      if (requestedNickname.length > 32) {
        results.push('Requested nickname exceeds 32 characters. Falling back to current nickname.');
      } else if (!discordNameIncludesAccountName(requestedNickname, accountName)) {
        results.push(
          'Requested nickname does not include the GW2 account name. Falling back to current nickname.'
        );
      } else {
        // only use the requested nickname if it is valid and includes the account name
        return requestedNickname;
      }
    }

    // if the current nickname already includes the account name, no change is needed
    if (discordNameIncludesAccountName(currentNickname, accountName)) {
      results.push('Nickname already includes the GW2 account name. Not changing.');
      return undefined;
    }

    // propose a new nickname by appending the account name to the current nickname, ensuring it does not exceed 32 characters
    const proposedNickname = `${currentNickname} (${accountName})`;
    if (proposedNickname.length <= 32) {
      return proposedNickname;
    }

    if (accountName.length > 32) {
      results.push(
        `GW2 account name “${accountName}” exceeds 32 characters. Nickname cannot be used.`
      );
      return undefined;
    }

    return accountName; // fallback to just the account name if the proposed nickname is too long
  }

  private async postInvitationComplete(
    member: GuildMember,
    channel: GuildTextBasedChannel | undefined,
    updatedNickname: string | undefined,
    results: string[]
  ): Promise<void> {
    if (!channel || !('send' in channel)) {
      results.push(
        'Warning: Could not post the invitation message because the welcome channel is not available.'
      );
      return;
    }

    const content = updatedNickname
      ? `<@${member.id}> an invite has been sent out! Your nickname in the server has been updated to \`${updatedNickname}\`.`
      : `<@${member.id}> an invite has been sent out.`;

    try {
      await channel.send({ content });
      results.push('Posted the invitation message in the welcome channel.');
    } catch (error) {
      console.error('Could not post the invitation message.', error);
      results.push('Warning: Could not post the invitation message in the welcome channel.');
    }
  }
}
