import { type DateTime } from 'luxon';
import { type GW2Rank } from 'server';
export { generateGW2RosterRecords, getExcessDiscordRecords } from 'server';

export const compareRank = (
  ranks: GW2Rank[],
  aRank: string | undefined,
  bRank: string | undefined
): number => {
  ranks.push({ id: 'Guest', order: ranks.length + 1, permissions: [], icon: '' });
  ranks.push({ id: 'Bots', order: ranks.length + 1, permissions: [], icon: '' });
  ranks.push({ id: 'Special Guest', order: ranks.length + 1, permissions: [], icon: '' });

  const aObj = ranks.find(o => o.id === aRank) || { order: ranks.length };
  const bObj = ranks.find(o => o.id === bRank) || { order: ranks.length };

  return aObj.order - bObj.order;
};

export const getDateString = (date: DateTime): string => {
  return date.toLocal().toFormat('yyyy/LL/dd, HH:mm (ZZZZ)');
};
