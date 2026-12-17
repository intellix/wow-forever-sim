// What an item is worth to a spec, from wowsims' stat weights for it
// (src/data/weights.json, from scripts/extract-weights.mjs): every stat point
// times its weight, plus a weapon's DPS times the weight of DPS in its slot.
// The item pickers sort by it ("Best for your spec").

import data from '~/data/weights.json';
import type { WowItem } from './wowDb';

export interface StatWeights {
  /** wowsims' name for the set: "Pre-BiS - Fury", "Combat Daggers"… */
  name: string;
  /** Per stat, by the site's stat names ("Hit Rating"). */
  stats: Record<string, number>;
  mainHandDps?: number;
  offHandDps?: number;
  rangedDps?: number;
}

const SPECS = data.specs as unknown as Record<string, StatWeights[]>;

/** A spec's weight sets (none for Mage, Warlock and Protection Paladin: wowsims has none). */
export const weightSetsFor = (spec: string | undefined): StatWeights[] => (spec && SPECS[spec]) || [];

const KEY = (spec: string) => `guildforge.weights.${spec}`;

/** The set picked for a spec in this browser, else its first. */
export function chosenWeights(spec: string | undefined): StatWeights | undefined {
  const sets = weightSetsFor(spec);
  if (!sets.length) return undefined;
  try {
    const name = localStorage.getItem(KEY(spec!));
    return sets.find(w => w.name === name) ?? sets[0];
  } catch {
    return sets[0];
  }
}

export function chooseWeights(spec: string, name: string) {
  try {
    localStorage.setItem(KEY(spec), name);
  } catch {
    // For this visit only.
  }
}

/** An item's score in a gear slot (SLOTS index; else where it usually goes). */
export function itemScore(item: WowItem, w: StatWeights, slotIndex?: number): number {
  let score = 0;
  for (const [stat, value] of Object.entries(item.stats)) score += value * (w.stats[stat] ?? 0);
  if (item.dps) {
    const slot = slotIndex ?? (item.type === 14 ? 16 : 14);
    score += item.dps * ((slot === 16 ? w.rangedDps : slot === 15 ? w.offHandDps : w.mainHandDps) ?? 0);
  }
  return score;
}
