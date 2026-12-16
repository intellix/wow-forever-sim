// Combines gear, enchants and buffs into total character stats for
// comparison. This is a mirror of what the sim's stat panel shows and is
// used for side-by-side item comparisons when the WASM sim isn't running.

import { enchantStatList, getItemDb, loadItems, STAT_NAMES, type ItemDb, type WowItem } from './wowDb';
import type { BuildConfig, GearEntry } from './types';
import type { Role } from './specs';

export interface StatTotals {
  stats: Record<string, number>;
  items: Array<WowItem | null>;
  missingIds: number[];
}

export async function computeBuildStats(config: BuildConfig): Promise<StatTotals> {
  const { itemsById } = await getItemDb();
  await loadItems(config.gear.flatMap(e => (e?.id ? [e.id] : [])));
  const stats: Record<string, number> = {};
  const items: Array<WowItem | null> = [];
  const missingIds: number[] = [];

  for (const entry of config.gear) {
    if (!entry || !entry.id) {
      items.push(null);
      continue;
    }
    const item = itemsById.get(entry.id);
    if (!item) {
      missingIds.push(entry.id);
      items.push(null);
      continue;
    }
    items.push(item);
    for (const [name, value] of Object.entries(item.stats)) {
      stats[name] = (stats[name] ?? 0) + value;
    }
  }
  return { stats, items, missingIds };
}

const CASTER_STATS = [
  'Spell Damage',
  'Fire Damage',
  'Frost Damage',
  'Arcane Damage',
  'Shadow Damage',
  'Nature Damage',
  'Holy Damage',
  'Intellect',
  'Stamina',
  'Crit Rating',
  'Hit Rating',
  'Haste Rating',
  'Spell Piercing',
  'Spirit',
  'MP5',
];
const MELEE_STATS = ['Strength', 'Agility', 'Attack Power', 'Feral Attack Power', 'Stamina', 'Crit Rating', 'Hit Rating', 'Haste Rating', 'Expertise Rating', 'Armor Penetration'];
const RANGED_STATS = ['Agility', 'Attack Power', 'Ranged Attack Power', 'Intellect', 'Stamina', 'Crit Rating', 'Hit Rating', 'Haste Rating', 'Armor Penetration', 'MP5'];
const TANK_STATS = ['Stamina', 'Armor', 'Bonus Armor', 'Defense Rating', 'Dodge Rating', 'Parry Rating', 'Block Rating', 'Block Value', 'Strength', 'Agility', 'Attack Power', 'Feral Attack Power', 'Hit Rating', 'Expertise Rating'];

/** Gear stats, enchants included: what the items and their enchants add up to. */
export function gearStats(db: ItemDb, gear: Array<GearEntry | null>): Record<string, number> {
  const stats: Record<string, number> = {};
  const add = (from: Record<string, number>) => {
    for (const [name, value] of Object.entries(from)) stats[name] = (stats[name] ?? 0) + value;
  };
  for (const entry of gear) {
    if (!entry?.id) continue;
    const item = db.itemsById.get(entry.id);
    if (item) add(item.stats);
    const enchant = entry.enchant ? db.enchantsById.get(entry.enchant) : undefined;
    if (enchant) add(enchantStatList(enchant));
  }
  return stats;
}

/** The gear stats worth showing for a role, in order. */
export function statsForRole(role: Role | undefined): string[] {
  return role === 'melee' ? MELEE_STATS : role === 'ranged' ? RANGED_STATS : role === 'tank' ? TANK_STATS : CASTER_STATS;
}

export function formatStatDelta(before: number, after: number): { text: string; positive: boolean } | null {
  const diff = after - before;
  if (Math.abs(diff) < 0.5) return null;
  return {
    text: `${diff > 0 ? '+' : ''}${Math.round(diff)}`,
    positive: diff > 0,
  };
}

export function statDisplayName(name: string): string {
  return STAT_NAMES[Object.keys(STAT_NAMES).find(k => STAT_NAMES[k] === name) ?? ''] ?? name;
}
