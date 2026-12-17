// GearScore, as the GearScoreLite and TacoTip addons count it (the number
// Classic players see on each other's tooltips), and the average item level.
//
// An item scores (item level − A) ÷ B × its slot's weight × 1.8618, where A and
// B depend on its quality (and on whether its item level is over 120);
// legendaries count 1.3 times an epic's, common and poor items almost nothing.
// A Hunter's ranged weapon counts far more and melee weapons far less.

import type { WowItem } from './wowDb';

// [A, B] by quality (2 uncommon, 3 rare, 4 epic): above item level 120, and up to it.
const ABOVE_120: Record<number, [number, number]> = { 4: [91.45, 0.65], 3: [81.375, 0.8125], 2: [73, 1] };
const UP_TO_120: Record<number, [number, number]> = { 4: [26, 1.2], 3: [0.75, 1.8], 2: [8, 2], 1: [0, 2.25] };
const SCALE = 1.8618;

// Each gear slot's weight (SLOTS order); a two-hander in the main hand counts 2.
const SLOT_WEIGHTS = [1, 0.5625, 0.75, 0.5625, 1, 0.5625, 0.75, 0.75, 1, 0.75, 0.5625, 0.5625, 0.5625, 0.5625, 1, 1, 0.3164];
const HUNTER = 3;

/** One item's GearScore in a gear slot (SLOTS index). */
export function itemGearScore(item: WowItem, slotIndex: number, classId?: number): number {
  let quality = item.quality;
  let qualityScale = 1;
  if (quality === 5) [quality, qualityScale] = [4, 1.3];
  else if (quality <= 1) [quality, qualityScale] = [2, 0.005];
  const ab = (item.ilvl > 120 ? ABOVE_120 : UP_TO_120)[quality];
  if (!ab || quality < 2 || quality > 4) return 0;
  let weight = slotIndex === 14 && item.handType === 4 ? 2 : (SLOT_WEIGHTS[slotIndex] ?? 0);
  if (classId === HUNTER) weight *= slotIndex === 16 ? 5.3224 : slotIndex === 14 || slotIndex === 15 ? 0.3164 : 1;
  return Math.max(0, Math.floor(((item.ilvl - ab[0]) / ab[1]) * weight * SCALE * qualityScale));
}

/** A set of gear's GearScore and average item level (of the items worn), by SLOTS index. */
export function gearScore(items: Array<WowItem | null | undefined>, classId?: number): { score: number; ilvl: number } | null {
  let score = 0;
  const levels: number[] = [];
  items.forEach((item, slot) => {
    if (!item) return;
    score += itemGearScore(item, slot, classId);
    if (item.ilvl) levels.push(item.ilvl);
  });
  return levels.length ? { score, ilvl: Math.round(levels.reduce((a, b) => a + b, 0) / levels.length) } : null;
}
