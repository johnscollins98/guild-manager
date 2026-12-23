import type { DiscordRole, MemberRecord } from 'server';

export type SuggestedFix =
  | { key: string; kind: 'role'; member: MemberRecord; role: DiscordRole; available: boolean }
  | { key: string; kind: 'kick'; member: MemberRecord; available: boolean }
  | {
      key: string;
      kind: 'manual';
      issue: 'missing-discord' | 'pending' | 'invited';
      member: MemberRecord;
      action: string;
      reason: string;
      available: boolean;
    }
  | { key: string; kind: 'fyi'; member: MemberRecord; message: string }
  | {
      key: string;
      kind: 'associate';
      member: MemberRecord;
      available: boolean;
      options: {
        value: string;
        label: string;
        avatar?: string;
        roles?: DiscordRole[];
        joined?: string;
      }[];
    };

export interface SuggestedFixGroups {
  roles: Extract<SuggestedFix, { kind: 'role' }>[];
  duplicates: Extract<SuggestedFix, { kind: 'associate' }>[];
  kicks: Extract<SuggestedFix, { kind: 'kick' }>[];
  manual: Extract<SuggestedFix, { kind: 'manual' }>[];
  fyi: Extract<SuggestedFix, { kind: 'fyi' }>[];
  all: SuggestedFix[];
}
