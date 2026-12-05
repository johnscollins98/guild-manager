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
      const account = member.memberId ? `GW2 ${member.memberId} (${member.rank ?? '?'})` : '';
      const discord = member.discordId ? `<@${member.discordId}>` : '';
      const currentRole = member.roles[0]?.name;

      if (member.issues.unmatchingRoles) {
        issues.push({
          category: 'role',
          title: `${identity} has a role that does not match their GW2 rank`,
          details: `${account} ${discord}: role ${currentRole ?? 'none'}, expected ${member.rank ?? 'GW2 rank'}. Update the Discord role.`
        });
      }
      if (member.issues.duplicateMatch) {
        const matches = member.matchingDiscordMembers?.map(match => `<@${match.id}>`).join(', ');
        issues.push({
          category: 'duplicate',
          title: `${member.memberId ?? identity} matches multiple Discord members`,
          details: `${account} matches ${matches ?? 'multiple Discord users'}. Associate the correct account in the roster.`
        });
      }
      if (member.issues.missingDiscord) {
        issues.push({
          category: 'missing-discord',
          title: `${member.memberId ?? identity} has no Discord match`,
          details: `${account} joined ${ageInDays} days ago. Confirm their account name, associate them, or remove them from GW2.`
        });
      }
      if (member.issues.missingGW2) {
        issues.push({
          category: 'missing-gw2',
          title: `${identity} has no GW2 membership`,
          details: `${discord} joined ${ageInDays} days ago without a GW2 match. Invite in-game or remove from Discord.`
        });
      }
      if (member.issues.invited) {
        issues.push({
          category: 'invited',
          title: `${member.memberId ?? identity} is still marked Invited`,
          details: `${account} joined ${ageInDays} days ago${member.issues.overAWeek ? ' (over a week)' : ''}. Invite in-game and update their rank, or remove the invitation.`
        });
      }
      if (member.issues.pending) {
        issues.push({
          category: 'pending',
          title: `${identity} still has the Pending role`,
          details: `${discord} joined ${ageInDays} days ago. Invite them in-game and assign their guild role.`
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
