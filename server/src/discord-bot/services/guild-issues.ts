import { Service } from 'typedi';
import { DiscordMemberDTO, GW2Rank } from '../../dtos';
import { DiscordMember } from '../../dtos/discord/discord-member';
import { DiscordRole } from '../../dtos/discord/discord-role';
import { GW2MemberResponseDTO } from '../../dtos/gw2/gw2-member-response-dto';
import { DiscordApiFactory } from '../../services/discord/api-factory';
import { IDiscordGuildApi } from '../../services/discord/guild-api';
import { formatDiscordMember } from '../../services/discord/member-formatter-utils';
import { generateGW2RosterRecords, getExcessDiscordRecords } from '../../services/guild-roster';
import { GW2ApiFactory } from '../../services/gw2/api-factory';
import { IGW2GuildApi } from '../../services/gw2/guild-api';
import { MemberAssociationRepository } from '../../services/repositories/member-association-repository';
import WarningsRepository from '../../services/repositories/warnings-repository';

export const guildIssueCategories = [
  'role',
  'duplicate',
  'missing-gw2',
  'missing-discord',
  'invited',
  'pending'
] as const;
export type GuildIssueCategory = (typeof guildIssueCategories)[number];
export type GuildIssuesByCategory = Record<GuildIssueCategory, string[]>;

@Service()
export class GuildIssues {
  private readonly discordGuildApi: IDiscordGuildApi;
  private readonly gw2GuildApi: IGW2GuildApi;

  constructor(
    discordApiFactory: DiscordApiFactory,
    gw2ApiFactory: GW2ApiFactory,
    private readonly warningsRepository: WarningsRepository,
    private readonly memberAssociationRepository: MemberAssociationRepository
  ) {
    this.discordGuildApi = discordApiFactory.guildApi();
    this.gw2GuildApi = gw2ApiFactory.guildApi();
  }

  async getIssues(): Promise<GuildIssuesByCategory> {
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

    const issues: GuildIssuesByCategory = {
      role: [],
      duplicate: [],
      'missing-gw2': [],
      'missing-discord': [],
      invited: [],
      pending: []
    };
    roster.forEach(member => {
      const identity = member.discordId
        ? `<@${member.discordId}>`
        : (member.memberId ?? member.discordName ?? member.accountName);
      const joinedTimestamp = Math.floor(member.joinDate.toSeconds());
      const joined = `<t:${joinedTimestamp}:d>`;
      const currentRole = member.roles[0]?.name;

      if (member.issues.unmatchingRoles) {
        issues.role.push(
          `${identity} — GW2 Rank: ${member.rank ?? '?'} · Discord Role: ${currentRole ?? 'none'}`
        );
      }
      if (member.issues.duplicateMatch) {
        const matches = member.matchingDiscordMembers?.map(match => `<@${match.id}>`).join(', ');
        issues.duplicate.push(
          `${member.memberId ?? identity} — ${matches ?? 'Discord candidates unknown'}`
        );
      }
      if (member.issues.missingDiscord) {
        issues['missing-discord'].push(
          `${member.memberId ?? identity} — Rank: ${member.rank ?? '?'} · joined ${joined}`
        );
      }
      if (member.issues.missingGW2) {
        issues['missing-gw2'].push(
          `${identity} — Role: ${currentRole ?? 'none'} · joined ${joined}`
        );
      }
      if (member.issues.invited) {
        const invitedIdentity = member.discordId
          ? `<@${member.discordId}>`
          : (member.memberId ?? member.accountName);
        issues.invited.push(
          `${invitedIdentity} · joined ${joined}${member.issues.overAWeek ? ' · over 7d' : ''}`
        );
      }
      if (member.issues.pending) {
        issues.pending.push(`${identity} · Role: ${currentRole ?? 'none'} · joined ${joined}`);
      }
    });
    return issues;
  }

  private formatDiscordMembers(
    members: DiscordMember[],
    roles: DiscordRole[],
    ranks: GW2Rank[]
  ): DiscordMemberDTO[] {
    const validRoleIds = [
      ...ranks.map(rank => rank.id),
      'Guest',
      'Bots',
      'Invited',
      'Pending',
      'Special Guest'
    ];
    return members.map(member => formatDiscordMember(member, roles, validRoleIds));
  }
}
