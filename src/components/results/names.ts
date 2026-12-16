// Names, icons and school colors for the results views. Render-time only.

import { useContext } from '@qwik.dev/core';
import { ItemDbContext, NamesVersionContext } from '~/lib/workspace';
import { itemIconFor, itemName, spellIconUrl } from '~/lib/wowDb';

export interface Ref {
  spellId?: number;
  itemId?: number;
  otherId?: number | string;
  tag?: number;
}

const OTHER_NAMES: Record<string, string> = {
  OtherActionAttack: 'Melee',
  OtherActionShoot: 'Auto Shot',
  OtherActionManaRegen: 'Mana regeneration',
  OtherActionEnergyRegen: 'Energy regeneration',
  OtherActionManaGain: 'Mana gain',
  OtherActionNone: 'Other',
  OtherActionMove: 'Movement',
};

// The game's own icons for auto attacks and the engine's resource rows.
const OTHER_ICONS: Record<string, string> = {
  OtherActionAttack: 'inv_sword_04',
  OtherActionShoot: 'ability_whirlwind',
  // The engine's own resource rows (2 is mana regeneration's old numeric id).
  OtherActionManaRegen: 'spell_magic_managain',
  OtherActionManaGain: 'spell_magic_managain',
  '2': 'spell_magic_managain',
  OtherActionEnergyRegen: 'ability_rogue_sprint',
};

export const useRefNames = () => {
  const dbSignal = useContext(ItemDbContext);
  const db = dbSignal.value;
  // Read so names looked up later (ensureSpellNames) re-render.
  void useContext(NamesVersionContext).value;
  const name = (r: Ref | undefined): string => {
    if (!r) return '?';
    if (r.itemId !== undefined) return (db && itemName(db, r.itemId)) ?? `Item #${r.itemId}`;
    if (r.spellId !== undefined) return db?.spellIconsById.get(r.spellId)?.name ?? db?.core.buffNames[r.spellId] ?? `Spell #${r.spellId}`;
    // Melee rows are tagged with the hand's item slot: 14 main hand, 15 off hand.
    if (r.otherId === 'OtherActionAttack' && r.tag === 15) return 'Melee (off hand)';
    if (r.otherId !== undefined) return OTHER_NAMES[String(r.otherId)] ?? (r.otherId === 2 ? 'Mana regeneration' : `Other #${r.otherId}`);
    return '?';
  };
  const icon = (r: Ref | undefined): string | undefined => {
    if (r?.otherId !== undefined && OTHER_ICONS[String(r.otherId)]) return spellIconUrl(OTHER_ICONS[String(r.otherId)]);
    if (r?.itemId !== undefined) return db ? itemIconFor(db, r.itemId) : undefined;
    const spell = r?.spellId !== undefined ? db?.spellIconsById.get(r.spellId) : undefined;
    return spell ? spellIconUrl(spell.icon) : undefined;
  };
  return { name, icon };
};

// Spell school colors, keyed by the engine's school bit flags (the game's:
// 1 physical, 2 holy, 4 fire, 8 nature, 16 frost, 32 shadow, 64 arcane).
// Fire, frost and arcane are the validated three-color set (dataviz
// reference dark palette, slots 1-3, all pairs pass on the dark surface);
// the rest are its further slots. Rows always carry the spell's name and
// icon too, so color is never the only cue.
const SCHOOLS: Array<[number, string, string]> = [
  [4, '#d95926', 'Fire'],
  [16, '#3987e5', 'Frost'],
  [64, '#199e70', 'Arcane'],
  [32, '#9085e9', 'Shadow'],
  [8, '#008300', 'Nature'],
  [2, '#c98500', 'Holy'],
  [1, '#64748b', 'Physical'],
];

export function schoolColor(school: number | undefined): string {
  return SCHOOLS.find(([flag]) => ((school ?? 1) & flag) !== 0)?.[1] ?? '#64748b';
}

export function schoolName(school: number | undefined): string {
  return SCHOOLS.filter(([flag]) => ((school ?? 1) & flag) !== 0)
    .map(([, , n]) => n)
    .join('/');
}

export const fmt = (n: number, digits = 0) => n.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits });
export const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
