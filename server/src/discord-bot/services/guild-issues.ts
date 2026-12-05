import { Service } from 'typedi';
import { DiscordMemberDTO, GW2Rank } from '../../dtos';
import { GW2MemberResponseDTO } from '../../dtos/gw2/gw2-member-response-dto';
import { MemberAssociation } from '../../models/member-association.model';
import { Manager } from '../../server';
import { DiscordApiFactory } from '../../services/discord/api-factory';
import { IDiscordGuildApi } from '../../services/discord/guild-api';
import { DiscordMemberFormatter } from '../../services/discord/member-formatter';
import { generateGW2RosterRecords, getExcessDiscordRecords } from '../../services/guild-roster';
import { GW2ApiFactory } from '../../services/gw2/api-factory';
import { IGW2GuildApi } from '../../services/gw2/guild-api';
import WarningsRepository from '../../services/repositories/warnings-repository';

export interface GuildIssue {
  category: 'role' | 'duplicate' | 'missing-gw2' | 'missing-discord' | 'invited' | 'pending';
  title: string;
  details: string;
}

@Service()
export class GuildIssues {
  private readonly discordGuildApi: IDiscordGuildApi;
  private readonly gw2GuildApi: IGW2GuildApi;

  constructor(
    discordApiFactory: DiscordApiFactory,
    gw2ApiFactory: GW2ApiFactory,
    private readonly memberFormatter: DiscordMemberFormatter,
    private readonly warningsRepository: WarningsRepository
  ) {
    this.discordGuildApi = discordApiFactory.guildApi();
    this.gw2GuildApi = gw2ApiFactory.guildApi();
  }

  async getIssues(): Promise<GuildIssue[]> {
    const [gw2Members, rawDiscordMembers, discordRoles, associations, ranks, warnings] =
      await Promise.all([
        this.gw2GuildApi.getMembers(),
        this.discordGuildApi.getMembers(),
        this.discordGuildApi.getRoles(),
        Manager.getRepository(MemberAssociation).find(),
        this.gw2GuildApi.getRanks(),
        this.warningsRepository.getAllWhereGivenToIncludes(undefined)
      ]);
    const discordMembers = this.formatDiscordMembers(rawDiscordMembers, discordRoles, ranks);
    const associationByGw2 = new Map(associations.map(a => [a.gw2AccountName, a.discordAccountId]));
    const rosterMembers: GW2MemberResponseDTO[] = gw2Members.map(member => ({
      ...member,
      discordId: associationByGw2.get(member.name) ?? null
    }));
    const guildMembers = generateGW2RosterRecords(rosterMembers, discordMembers, ranks, warnings);
    const roster = guildMembers.concat(
      getExcessDiscordRecords(guildMembers, discordMembers, warnings)
    );

    return roster.flatMap(member => {
      const issues: GuildIssue[] = [];
      const identity = member.discordId
        ? `<@${member.discordId}>`
        : (member.memberId ?? member.discordName ?? member.accountName);
      const ageInDays = Math.floor(member.joinDate.diffNow('days').days * -1);
      const detailParts = [
        member.memberId
          ? `GW2 account: ${member.memberId} (rank ${member.rank ?? 'unknown'})`
          : undefined,
        member.discordId ? `Discord: <@${member.discordId}>` : undefined,
        `Joined ${ageInDays} days ago`,
        member.roles[0] ? `Current top role: ${member.roles[0].name}` : undefined
      ].filter((detail): detail is string => !!detail);

      if (member.issues.unmatchingRoles) {
        issues.push({
          category: 'role',
          title: `${identity} has a role that does not match their GW2 rank`,
          details: `${detailParts.join('. ')}. Set the Discord role to ${member.rank ?? 'the GW2 rank'}.`
        });
      }
      if (member.issues.duplicateMatch) {
        const matches = member.matchingDiscordMembers?.map(match => `<@${match.id}>`).join(', ');
        issues.push({
          category: 'duplicate',
          title: `${member.memberId ?? identity} matches multiple Discord members`,
          details: `${detailParts.join('. ')}. Candidates: ${matches ?? 'unknown'}. Associate the correct account in the roster.`
        });
      }
      if (member.issues.missingDiscord) {
        issues.push({
          category: 'missing-discord',
          title: `${member.memberId ?? identity} has no Discord match`,
          details: `${detailParts.join('. ')}. Confirm their account name, associate them manually, or remove them from the GW2 guild.`
        });
      }
      if (member.issues.missingGW2) {
        issues.push({
          category: 'missing-gw2',
          title: `${identity} has no GW2 membership`,
          details: `${detailParts.join('. ')}. Invite them in-game if they belong in the guild, or remove them from Discord if appropriate.`
        });
      }
      if (member.issues.invited) {
        issues.push({
          category: 'invited',
          title: `${member.memberId ?? identity} is still marked Invited`,
          details: `${detailParts.join('. ')}. ${member.issues.overAWeek ? 'This invitation is over a week old. ' : ''}Add the member in-game and update their rank, or remove the invitation if it is no longer needed.`
        });
      }
      if (member.issues.pending) {
        issues.push({
          category: 'pending',
          title: `${identity} still has the Pending role`,
          details: `${detailParts.join('. ')}. Assign the correct guild role after inviting them in-game.`
        });
      }
      return issues;
    });
  }

  private formatDiscordMembers(
    members: Parameters<DiscordMemberFormatter['formatMember']>[0][],
    roles: Parameters<DiscordMemberFormatter['formatMember']>[1],
    ranks: GW2Rank[]
  ): DiscordMemberDTO[] {
    const validRoleIds = [...ranks.map(rank => rank.id), 'Guest', 'Bots', 'Invited', 'Pending'];
    return members.map(member => this.memberFormatter.formatMember(member, roles, validRoleIds));
  }
}
