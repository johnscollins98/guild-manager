import { Service } from 'typedi';
import { DiscordMember, DiscordMemberDTO, DiscordRole } from '../../dtos';
import { GW2ApiFactory } from '../gw2/api-factory';
import { IGW2GuildApi } from '../gw2/guild-api';
import { formatDiscordMember, getDiscordRoleInfo } from './member-formatter-utils';

@Service()
export class DiscordMemberFormatter {
  private readonly gw2GuildApi: IGW2GuildApi;
  constructor(gw2ApiFactory: GW2ApiFactory) {
    this.gw2GuildApi = gw2ApiFactory.guildApi();
  }

  async formatMembers(members: DiscordMember[], roles: DiscordRole[]): Promise<DiscordMemberDTO[]> {
    const validRoles = await this.getValidRoles();
    return members.map(member => this.formatMember(member, roles, validRoles));
  }

  formatMember(
    member: DiscordMember,
    roles: DiscordRole[],
    validRoles: string[]
  ): DiscordMemberDTO {
    return formatDiscordMember(member, roles, validRoles);
  }

  getRoleInfo(
    allRoles: DiscordRole[],
    memberRoleIds: string[],
    validRoleIds: string[]
  ): DiscordRole[] {
    return getDiscordRoleInfo(allRoles, memberRoleIds, validRoleIds);
  }

  async getValidRoles(): Promise<string[]> {
    const gw2ranks = await this.gw2GuildApi.getRanks();
    const extraRanks = ['Guest', 'Bots', 'Invited', 'Pending', 'Special Guest'];

    if (gw2ranks === undefined) {
      return extraRanks;
    }
    const rankStrings = gw2ranks.map(r => r.id);
    return [...rankStrings, ...extraRanks];
  }
}
