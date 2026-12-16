// Links to Wowhead's WoW Forever pages, for more than the site shows: where
// an item drops and how often, who sells it, its quests, a spell's ranks.
// The same urls wowsims builds (their ui/sim/proto/wowhead.ts).

export type WowheadEntity = 'item' | 'spell' | 'npc' | 'zone' | 'quest' | 'faction';

export const wowheadUrl = (entity: WowheadEntity, id: number): string => `https://www.wowhead.com/forever/${entity}=${id}`;

/** An enchant's page: its item (an armor kit, a libram…) when it has one, else its spell. */
export const enchantWowheadUrl = (e: { itemId?: number; spellId?: number }): string | undefined =>
  e.itemId ? wowheadUrl('item', e.itemId) : e.spellId ? wowheadUrl('spell', e.spellId) : undefined;

/** A results row's page: its item or its spell (melee and resource rows have none). */
export const refWowheadUrl = (r: { itemId?: number; spellId?: number } | undefined): string | undefined =>
  r?.itemId ? wowheadUrl('item', r.itemId) : r?.spellId ? wowheadUrl('spell', r.spellId) : undefined;
