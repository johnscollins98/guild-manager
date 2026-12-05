import { DateTime } from 'luxon';
import { Service } from 'typedi';
import { GW2Member } from '../../dtos';
import { DiscordMemberFormatter } from '../../services/discord/member-formatter';
import { DiscordApiFactory } from '../../services/discord/api-factory';
import { IDiscordGuildApi } from '../../services/discord/guild-api';
import { GW2ApiFactory } from '../../services/gw2/api-factory';
import { IGW2GuildApi } from '../../services/gw2/guild-api';
import { MemberAssociation } from '../../models/member-association.model';
import { Manager } from '../../server';

export interface GuildIssue {
  category: 'role' | 'duplicate' | 'missing-gw2' | 'missing-discord' | 'invited';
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
    private readonly memberFormatter: DiscordMemberFormatter
  ) {
    this.discordGuildApi = discordApiFactory.guildApi();
    this.gw2GuildApi = gw2ApiFactory.guildApi();
  }

  async getIssues(): Promise<GuildIssue[]> {
    const [gw2Members, discordMembers, discordRoles, associations, ranks] = await Promise.all([
      this.gw2GuildApi.getMembers(),
      this.discordGuildApi.getMembers(),
      this.discordGuildApi.getRoles(),
      Manager.getRepository(MemberAssociation).find(),
      this.gw2GuildApi.getRanks()
    ]);
    const validRoleIds = [...ranks.map(rank => rank.id), 'Guest', 'Bots', 'Invited', 'Pending'];
    const formattedMembers = discordMembers.map(member =>
      this.memberFormatter.formatMember(member, discordRoles, validRoleIds)
    );
    const associationByGw2 = new Map(associations.map(a => [a.gw2AccountName, a.discordAccountId]));
    const issues: GuildIssue[] = [];

    for (const member of gw2Members) {
      const associatedDiscordId = associationByGw2.get(member.name);
      const matched = associatedDiscordId
        ? formattedMembers.filter(discord => discord.id === associatedDiscordId)
        : this.matchDiscordMembers(member, formattedMembers);
      const discord = matched[0];
      const displayName = discord?.nickname ?? discord?.name;
      const topRoleName = [...(discord?.roles ?? [])].sort((a, b) => b.position - a.position)[0]?.name;
      const joined = DateTime.fromISO(member.joined, { zone: 'utc' });
      const days = Math.floor(DateTime.now().diff(joined, 'days').days);

      if (!discord) {
        issues.push({
          category: 'missing-discord',
          title: `GW2 member ${member.name} has no Discord match`,
          details: `GW2 rank: ${member.rank}. Joined ${days} days ago. Review the account name or remove them from the GW2 guild if they should no longer be a member.`
        });
      } else {
        if (matched.length > 1) {
          issues.push({
            category: 'duplicate',
            title: `Duplicate Discord matches for ${member.name}`,
          details: `Candidates: ${matched.map(candidate => (candidate.id ? `<@${candidate.id}>` : candidate.name ?? 'Unknown')).join(', ')}. Associate the correct Discord account with the GW2 account in the roster.`
          });
        }

        const expectedRank = ranks.find(rank => rank.id.toLowerCase() === member.rank.toLowerCase());
        if (expectedRank && topRoleName?.toLowerCase() !== expectedRank.id.toLowerCase()) {
          issues.push({
            category: 'role',
            title: `${displayName ?? 'Discord member'} has the wrong role`,
            details: `GW2 account: ${member.name}. Expected Discord role: ${expectedRank.id}; current top role: ${topRoleName ?? 'none'}. Update the Discord role to match the GW2 rank.`
          });
        }
      }

      if (member.rank.toLowerCase() === 'invited' && days > 7) {
        issues.push({
          category: 'invited',
          title: `Invitation overdue for ${member.name}`,
          details: `GW2 rank is Invited and the member joined ${days} days ago. Add the member in-game and update their rank, or remove the invitation if it is no longer needed.`
        });
      }
    }

    const matchedDiscordIds = new Set(
      gw2Members.flatMap(member => {
        const associatedId = associationByGw2.get(member.name);
        return associatedId
          ? [associatedId]
          : this.matchDiscordMembers(member, formattedMembers)
              .map(candidate => candidate.id)
              .filter((id): id is string => !!id);
      })
    );

    for (const discord of formattedMembers) {
      if (discord.id && matchedDiscordIds.has(discord.id)) continue;
      const name = discord.nickname ?? discord.name ?? 'Unknown Discord member';
      const hasGw2Role = discord.roles.some(role => ranks.some(rank => rank.id === role.name));
      const days = Math.floor(DateTime.now().diff(DateTime.fromISO(discord.joined, { zone: 'utc' }), 'days').days);
      if (!hasGw2Role) {
        issues.push({
          category: 'missing-gw2',
          title: `${name} is missing from the GW2 guild`,
          details: `Discord: ${discord.id ? `<@${discord.id}>` : name}. Joined the server ${days} days ago and has no GW2 rank role. Invite them in-game if they are a guild member, or remove them from Discord if appropriate.`
        });
      }
    }

    return issues;
  }

  private matchDiscordMembers(
    member: GW2Member,
    discordMembers: ReturnType<DiscordMemberFormatter['formatMember']>[]
  ) {
    const accountName = member.name.split('.')[0]?.toLowerCase();
    if (!accountName) return [];
    const normalizedName = accountName.normalize('NFKC').replace(/[\u2000-\u3300]/g, '');
    const regex = new RegExp(`(?:^|[^a-z])(${normalizedName})(?:$|[^a-z])`, 'i');
    return discordMembers.filter(discord => {
      const name = (discord.nickname ?? discord.name ?? '').normalize('NFKC').replace(/[\u2000-\u3300]/g, '');
      return regex.test(name);
    });
  }
}
