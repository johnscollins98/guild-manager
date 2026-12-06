import { Service } from 'typedi';
import { DiscordMemberDTO, GW2Rank } from '../../dtos';
import { GW2MemberResponseDTO } from '../../dtos/gw2/gw2-member-response-dto';
import { DiscordApiFactory } from '../../services/discord/api-factory';
import { IDiscordGuildApi } from '../../services/discord/guild-api';
import { DiscordMemberFormatter } from '../../services/discord/member-formatter';
import { generateGW2RosterRecords, getExcessDiscordRecords } from '../../services/guild-roster';
import { GW2ApiFactory } from '../../services/gw2/api-factory';
import { IGW2GuildApi } from '../../services/gw2/guild-api';
import { MemberAssociationRepository } from '../../services/repositories/member-association-repository';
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
    private readonly warningsRepository: WarningsRepository,
    private readonly memberAssociationRepository: MemberAssociationRepository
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
        this.memberAssociationRepository.getAll(),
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
      const joinedTimestamp = Math.floor(member.joinDate.toSeconds());
      const joined = `<t:${joinedTimestamp}:d>`;
      const currentRole = member.roles[0]?.name;

      if (member.issues.unmatchingRoles) {
        issues.push({
          category: 'role',
          title: '',
          details: `${identity} — GW2 Rank: ${member.rank ?? '?'} · Discord Role: ${currentRole ?? 'none'}`
        });
      }
      if (member.issues.duplicateMatch) {
        const matches = member.matchingDiscordMembers?.map(match => `<@${match.id}>`).join(', ');
        issues.push({
          category: 'duplicate',
          title: '',
          details: `${member.memberId ?? identity} — ${matches ?? 'Discord candidates unknown'}`
        });
      }
      if (member.issues.missingDiscord) {
        issues.push({
          category: 'missing-discord',
          title: '',
          details: `${member.memberId ?? identity} — Rank: ${member.rank ?? '?'} · joined ${joined}`
        });
      }
      if (member.issues.missingGW2) {
        issues.push({
          category: 'missing-gw2',
          title: '',
          details: `${identity} — Role: ${currentRole ?? 'none'} · joined ${joined}`
        });
      }
      if (member.issues.invited) {
        const invitedIdentity = member.discordId
          ? `<@${member.discordId}>`
          : (member.memberId ?? member.accountName);
        issues.push({
          category: 'invited',
          title: '',
          details: `${invitedIdentity} · joined ${joined}${member.issues.overAWeek ? ' · over 7d' : ''}`
        });
      }
      if (member.issues.pending) {
        issues.push({
          category: 'pending',
          title: '',
          details: `${identity} · Role: ${currentRole ?? 'none'} · joined ${joined}`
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
