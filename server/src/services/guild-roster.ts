import { DateTime } from 'luxon';
import { DiscordMemberDTO, GW2Rank, WarningDTO } from '../dtos';
import { GW2MemberResponseDTO } from '../dtos/gw2/gw2-member-response-dto';

export interface MemberRecord {
  accountName: string;
  memberId?: string;
  rank?: string;
  rankImage?: string;
  joinDate: DateTime;
  nickname?: string;
  discordName?: string;
  manualMatch: boolean;
  discordId?: string;
  matchingDiscordMembers?: {
    id: string;
    name: string;
    avatar?: string;
    roles?: DiscordMemberDTO['roles'];
    joined?: string;
  }[];
  roles: DiscordMemberDTO['roles'];
  avatar?: string;
  warnings: WarningDTO[];
  issues: {
    missingGW2?: boolean;
    missingDiscord?: boolean;
    unmatchingRoles?: boolean;
    over24h?: boolean;
    overAWeek?: boolean;
    invited?: boolean;
    pending?: boolean;
    duplicateMatch?: boolean;
  };
}

export const generateGW2RosterRecords = (
  gw2Members: GW2MemberResponseDTO[],
  discordMembers: DiscordMemberDTO[],
  ranks: GW2Rank[],
  warnings: WarningDTO[]
): MemberRecord[] => {
  const discordNames = discordMembers.map(d => ({
    id: d.id,
    name: d.name
      ?.normalize('NFKC')
      .replace(
        /(\u00a9|\u00ae|[\u2000-\u3300]|\ud83c[\ud000-\udfff]|\ud83d[\ud000-\udfff]|\ud83e[\ud000-\udfff])/g,
        ''
      )
  }));

  return gw2Members.map(gw2Member => {
    const accountName = gw2Member.name.split('.')[0] ?? gw2Member.name;
    const memberId = gw2Member.name;
    const rank = gw2Member.rank;
    const rankImage = ranks.find(r => r.id === rank)?.icon;
    const joinDate = DateTime.fromISO(gw2Member.joined, { zone: 'utc' });
    const matchingDiscordMembers = gw2Member.discordId
      ? discordMembers.filter(
          (member): member is DiscordMemberDTO & { id: string } => member.id === gw2Member.discordId
        )
      : discordNames
          .filter(member => discordNameIncludesAccountName(member.name, accountName))
          .map(member => discordMembers.find(discordMember => discordMember.id === member.id))
          .filter((member): member is DiscordMemberDTO & { id: string } => !!member?.id);

    const discordMember = matchingDiscordMembers[0];
    const discordName = discordMember?.name;
    const nickname = discordMember?.nickname;
    const discordId = discordMember?.id;
    const roles = discordMember?.roles?.sort((a, b) => b.position - a.position) || [];
    const warningsForThisMember = discordId
      ? warnings.filter(warning => warning.givenTo === discordId)
      : [];
    const invited = rank.toLowerCase() === 'invited';
    const overAWeek = invited && DateTime.now().diff(joinDate).toMillis() > 1000 * 60 * 60 * 24 * 7;

    return {
      accountName,
      memberId,
      rank,
      rankImage,
      joinDate,
      warnings: warningsForThisMember,
      manualMatch: !!gw2Member.discordId,
      discordName,
      nickname,
      discordId,
      matchingDiscordMembers: matchingDiscordMembers.map(member => ({
        id: member.id,
        name: member.nickname ?? member.name ?? member.id,
        avatar: getUserAvatar(member),
        roles: [...member.roles].sort((a, b) => b.position - a.position),
        joined: member.joined
      })),
      roles,
      avatar: discordMember ? getUserAvatar(discordMember) : undefined,
      issues: {
        missingDiscord: !discordName,
        unmatchingRoles: !!discordName && roles[0]?.name?.toLowerCase() !== rank.toLowerCase(),
        invited,
        overAWeek,
        duplicateMatch: matchingDiscordMembers.length > 1
      }
    };
  });
};

/** Keep nickname matching consistent with the issue and roster matching rules. */
export const discordNameIncludesAccountName = (
  discordName: string | undefined,
  accountName: string
): boolean => {
  if (!discordName) return false;
  const normalizedName = discordName
    .normalize('NFKC')
    .replace(
      /(\u00a9|\u00ae|[\u2000-\u3300]|\ud83c[\ud000-\udfff]|\ud83d[\ud000-\udfff]|\ud83e[\ud000-\udfff])/g,
      ''
    );
  const escapedAccountName = accountName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(?:^|[^a-z])(${escapedAccountName})(?:$|[^a-z])`, 'i');
  return regex.test(normalizedName);
};

export const getExcessDiscordRecords = (
  matchedRecords: MemberRecord[],
  discordMembers: DiscordMemberDTO[],
  warnings: WarningDTO[]
): MemberRecord[] => {
  return discordMembers
    .filter(discordMember => !matchedRecords.some(record => record.discordId === discordMember.id))
    .map(discordMember => {
      const missingGW2 = !discordMember.roles.find(
        r => r.name === 'Bots' || r.name === 'Special Guest'
      );
      const joinDate = DateTime.fromISO(discordMember.joined, { zone: 'utc' });
      const topRole = discordMember.roles[0];
      const pending = topRole && topRole.name === 'Pending';
      const over24h =
        missingGW2 && !pending && DateTime.now().diff(joinDate).toMillis() > 1000 * 60 * 60 * 24;

      return {
        accountName: discordMember.name ?? 'Unknown',
        nickname: discordMember.nickname,
        joinDate,
        discordName: discordMember.name,
        discordId: discordMember.id,
        roles: discordMember.roles || [],
        manualMatch: false,
        avatar: getUserAvatar(discordMember),
        warnings: warnings.filter(w => w.givenTo === discordMember.id),
        issues: { pending, missingGW2: missingGW2 && !pending, over24h }
      };
    });
};

const getUserAvatar = (member: DiscordMemberDTO) => {
  return member.id && member.avatar
    ? `https://cdn.discordapp.com/avatars/${member.id}/${member.avatar}.png`
    : 'https://cdn.discordapp.com/embed/avatars/0.png';
};
