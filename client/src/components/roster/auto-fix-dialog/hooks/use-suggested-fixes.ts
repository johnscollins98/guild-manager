import { useMemo } from 'react';
import type { DiscordRole, MemberRecord } from 'server';
import { useHigherRoleMemberIds, useUnmanageableRoleIds } from '../../use-is-higher-role';
import type { SuggestedFixGroups } from '../types';

const useSuggestedFixes = (records: MemberRecord[], roles: DiscordRole[]): SuggestedFixGroups => {
  const higherRoleMemberIds = useHigherRoleMemberIds(records);
  const unmanageableRoleIds = useUnmanageableRoleIds(roles);

  return useMemo(() => {
    const groups: SuggestedFixGroups = {
      roles: [],
      duplicates: [],
      kicks: [],
      manual: [],
      fyi: [],
      all: []
    };

    records.forEach(member => {
      if (!member.issues.pending && member.issues.missingGW2 && !member.issues.over24h) {
        groups.fyi.push({
          key: `fyi-missing-gw2:${member.discordId ?? member.memberId}`,
          kind: 'fyi',
          member,
          message: 'Missing GW2 account, under 24 hours'
        });
      }

      if (member.issues.invited && !member.issues.overAWeek) {
        groups.fyi.push({
          key: `fyi-invited:${member.discordId ?? member.memberId}`,
          kind: 'fyi',
          member,
          message: 'Invitation not accepted, under a week'
        });
      }

      if (member.issues.unmatchingRoles && member.discordId && member.rank) {
        const role = roles.find(
          candidate => candidate.name.toLowerCase() === member.rank?.toLowerCase()
        );
        if (role)
          groups.roles.push({
            key: `role:${member.discordId}`,
            kind: 'role',
            member,
            role,
            available:
              !higherRoleMemberIds.has(member.discordId) && !unmanageableRoleIds.has(role.id)
          });
      }

      if (
        member.issues.duplicateMatch &&
        member.memberId &&
        member.matchingDiscordMembers &&
        member.matchingDiscordMembers.length > 1
      ) {
        groups.duplicates.push({
          key: `associate:${member.memberId}`,
          kind: 'associate',
          member,
          available: true,
          options: member.matchingDiscordMembers.map(candidate => ({
            value: candidate.id,
            label: candidate.name,
            avatar: candidate.avatar,
            roles: candidate.roles,
            joined: candidate.joined
          }))
        });
      }

      if (
        !member.issues.pending &&
        member.issues.missingGW2 &&
        member.issues.over24h &&
        member.discordId
      ) {
        groups.kicks.push({
          key: `kick:${member.discordId}`,
          kind: 'kick',
          member,
          available: !higherRoleMemberIds.has(member.discordId)
        });
      }

      if (member.issues.missingDiscord && member.memberId) {
        groups.manual.push({
          key: `manual-gw2-kick:${member.memberId}`,
          kind: 'manual',
          issue: 'missing-discord',
          member,
          action: 'Kick from GW2',
          reason: 'No matching Discord member was found.',
          available: true
        });
      }

      if (member.issues.pending && member.discordId) {
        groups.manual.push({
          key: `manual-pending:${member.discordId}`,
          kind: 'manual',
          issue: 'pending',
          member,
          action: 'Resolve pending member',
          reason: 'Review this Pending member in Discord and assign the appropriate role.',
          available: true
        });
      }

      if (member.issues.invited && member.issues.overAWeek && member.discordId) {
        groups.manual.push({
          key: `manual-invited:${member.discordId}`,
          kind: 'manual',
          issue: 'invited',
          member,
          action: 'Review invited member',
          reason:
            'The invitation has been pending for over a week. Follow up with this member or remove them from the guild.',
          available: true
        });
      }
    });

    groups.all = [
      ...groups.all,
      ...groups.roles,
      ...groups.duplicates,
      ...groups.kicks,
      ...groups.manual,
      ...groups.fyi
    ];
    return groups;
  }, [records, roles, higherRoleMemberIds, unmanageableRoleIds]);
};

export default useSuggestedFixes;
