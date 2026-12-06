import { DiscordMember, DiscordMemberDTO, DiscordRole } from '../../dtos';

export function formatDiscordMember(
  member: DiscordMember,
  roles: DiscordRole[],
  validRoles: string[]
): DiscordMemberDTO {
  return {
    name: member.nick ?? member.user?.global_name ?? member.user?.username,
    nickname: member.nick,
    id: member?.user?.id,
    roles: getDiscordRoleInfo(roles, member.roles, validRoles),
    joined: member.joined_at,
    avatar: member.user?.avatar
  };
}

export function getDiscordRoleInfo(
  allRoles: DiscordRole[],
  memberRoleIds: string[],
  validRoleIds: string[]
): DiscordRole[] {
  const roles: DiscordRole[] = [];

  for (const memberRoleId of memberRoleIds) {
    for (const discordRole of allRoles) {
      const match = memberRoleId === discordRole.id;
      const valid = !validRoleIds || validRoleIds.includes(discordRole.name);
      if (match && valid) roles.push({ ...discordRole });
    }
  }

  return roles;
}
