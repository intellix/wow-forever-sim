// Every spec the engine simulates: what the app knows about each, and its
// wowsims.com defaults and presets (src/data/specs, made by
// scripts/extract-presets.mjs from the live site). index.json — each spec's
// default settings — is small and loads with the app; a spec's preset lists
// load when first needed.

import specIndex from '~/data/specs/index.json';
import type { BuildConfig, GearEntry } from './types';

export type SpecKey =
  | 'SpecDpsWarrior'
  | 'SpecProtectionWarrior'
  | 'SpecRetributionPaladin'
  | 'SpecProtectionPaladin'
  | 'SpecHolyPaladin'
  | 'SpecHunter'
  | 'SpecRogue'
  | 'SpecDpsPriest'
  | 'SpecHealerPriest'
  | 'SpecElementalShaman'
  | 'SpecEnhancementShaman'
  | 'SpecRestorationShaman'
  | 'SpecMage'
  | 'SpecWarlock'
  | 'SpecBalanceDruid'
  | 'SpecFeralCatDruid'
  | 'SpecFeralBearDruid'
  | 'SpecRestorationDruid';

export type Role = 'caster' | 'melee' | 'ranged' | 'tank' | 'healer';

export interface SpecInfo {
  key: SpecKey;
  classId: number;
  /** The spec's name; a class with one spec goes by the class name. */
  name: string;
  role: Role;
  /** The field of the engine's Player.spec oneof. */
  field: string;
  /** The talent tree (0-2) that marks this spec, for telling a class's specs apart. */
  tree?: number;
  /** Healers simulate healing, which the app doesn't show yet. */
  supported: boolean;
}

// Talent trees in wowhead order — Warrior: Arms, Fury, Protection; Paladin:
// Holy, Protection, Retribution; Priest: Discipline, Holy, Shadow; Shaman:
// Elemental, Enhancement, Restoration; Druid: Balance, Feral, Restoration.
export const SPECS: SpecInfo[] = [
  { key: 'SpecDpsWarrior', classId: 1, name: 'Arms / Fury', role: 'melee', field: 'dpsWarrior', supported: true },
  { key: 'SpecProtectionWarrior', classId: 1, name: 'Protection', role: 'tank', field: 'protectionWarrior', tree: 2, supported: true },
  { key: 'SpecRetributionPaladin', classId: 2, name: 'Retribution', role: 'melee', field: 'retributionPaladin', tree: 2, supported: true },
  { key: 'SpecProtectionPaladin', classId: 2, name: 'Protection', role: 'tank', field: 'protectionPaladin', tree: 1, supported: true },
  { key: 'SpecHolyPaladin', classId: 2, name: 'Holy', role: 'healer', field: 'holyPaladin', tree: 0, supported: false },
  { key: 'SpecHunter', classId: 3, name: 'Hunter', role: 'ranged', field: 'hunter', supported: true },
  { key: 'SpecRogue', classId: 4, name: 'Rogue', role: 'melee', field: 'rogue', supported: true },
  { key: 'SpecDpsPriest', classId: 5, name: 'Shadow', role: 'caster', field: 'dpsPriest', tree: 2, supported: true },
  { key: 'SpecHealerPriest', classId: 5, name: 'Holy / Discipline', role: 'healer', field: 'healerPriest', supported: false },
  { key: 'SpecElementalShaman', classId: 7, name: 'Elemental', role: 'caster', field: 'elementalShaman', tree: 0, supported: true },
  { key: 'SpecEnhancementShaman', classId: 7, name: 'Enhancement', role: 'melee', field: 'enhancementShaman', tree: 1, supported: true },
  { key: 'SpecRestorationShaman', classId: 7, name: 'Restoration', role: 'healer', field: 'restorationShaman', tree: 2, supported: false },
  { key: 'SpecMage', classId: 8, name: 'Mage', role: 'caster', field: 'mage', supported: true },
  { key: 'SpecWarlock', classId: 9, name: 'Warlock', role: 'caster', field: 'warlock', supported: true },
  { key: 'SpecBalanceDruid', classId: 11, name: 'Balance', role: 'caster', field: 'balanceDruid', tree: 0, supported: true },
  { key: 'SpecFeralCatDruid', classId: 11, name: 'Feral (Cat)', role: 'melee', field: 'feralCatDruid', tree: 1, supported: true },
  { key: 'SpecFeralBearDruid', classId: 11, name: 'Feral (Bear)', role: 'tank', field: 'feralBearDruid', supported: true },
  { key: 'SpecRestorationDruid', classId: 11, name: 'Restoration', role: 'healer', field: 'restorationDruid', tree: 2, supported: false },
];

const BY_KEY = new Map(SPECS.map(s => [s.key, s]));

export const specInfo = (key: string | undefined): SpecInfo | undefined => (key ? BY_KEY.get(key as SpecKey) : undefined);
export const specsOfClass = (classId: number) => SPECS.filter(s => s.classId === classId);

/** Points spent in each talent tree of a wowhead talent string. */
export function treePoints(talents: string): number[] {
  return talents.split('-').map(tree => [...tree].reduce((sum, c) => sum + (Number(c) || 0), 0));
}

/**
 * The spec a character plays, from its talents: the supported spec whose
 * tree holds the most points, else the class's first (damage) spec — so a
 * healer's talents sim as the class's damage spec.
 */
export function inferSpec(classId: number, talents: string): SpecInfo | undefined {
  const specs = specsOfClass(classId).filter(s => s.supported);
  const points = treePoints(talents);
  const most = Math.max(0, ...points);
  return (most > 0 ? specs.find(s => s.tree === points.indexOf(most)) : undefined) ?? specs[0];
}

/** The spec a build simulates as: its chosen one, else inferred. */
export function specOf(config: Pick<BuildConfig, 'classId' | 'talents' | 'spec'>): SpecInfo | undefined {
  const chosen = specInfo(config.spec);
  return chosen && chosen.classId === config.classId ? chosen : inferSpec(config.classId, config.talents);
}

// --- Defaults (eager) -------------------------------------------------------

export interface SpecDefaults {
  consumables: Record<string, number | number[]>;
  raidBuffs: Record<string, boolean | number>;
  partyBuffs: Record<string, boolean | number>;
  individualBuffs: Record<string, boolean | number>;
  debuffs: Record<string, boolean | number>;
  /** Player fields: timings, distance, in front of the target, healing model. */
  player: Record<string, any>;
  specOptions: Record<string, any>;
  /** The engine's default talents and rotation preset name. */
  talents: string;
  rotation?: string;
  /** The target's mob type, for specs whose talents care (Hunter: dragonkin). */
  mobType?: string;
}

const DEFAULTS = specIndex.specs as unknown as Record<SpecKey, SpecDefaults>;

export const specDefaults = (key: SpecKey): SpecDefaults => DEFAULTS[key];

/** wowsims.com's default encounter: the raid target, its zone and area. */
export const DEFAULT_ENCOUNTER = specIndex.encounter as { targets: Array<Record<string, any>> } & Record<string, any>;

// --- Presets (lazy) ---------------------------------------------------------

export interface SpecPresets {
  gear: Array<{ name: string; group?: string; items: Array<GearEntry | null>; icon?: string; ilvl?: number }>;
  talents: Array<{ name: string; talents: string; rotation?: string }>;
  rotations: Array<{ name: string; rotation: Record<string, any> }>;
}

const presetFiles = import.meta.glob<SpecPresets>(['../data/specs/Spec*.json'], { import: 'default' });
const presetCache = new Map<SpecKey, Promise<SpecPresets>>();

export function loadSpecPresets(key: SpecKey): Promise<SpecPresets> {
  let p = presetCache.get(key);
  if (!p) {
    const load = presetFiles[`../data/specs/${key}.json`];
    p = load ? load() : Promise.resolve({ gear: [], talents: [], rotations: [] });
    presetCache.set(key, p);
  }
  return p;
}

/**
 * The rotation preset for a spec and talents: the one the closest talent
 * preset plays (Fire talents → Fire), else the spec's default.
 */
export function rotationForTalents(presets: SpecPresets, defaults: SpecDefaults, talents: string): string | undefined {
  const mine = treePoints(talents);
  let best: { rotation: string; distance: number } | undefined;
  for (const t of presets.talents) {
    if (!t.rotation) continue;
    const theirs = treePoints(t.talents);
    const distance = [0, 1, 2].reduce((sum, i) => sum + Math.abs((mine[i] ?? 0) - (theirs[i] ?? 0)), 0);
    if (!best || distance < best.distance) best = { rotation: t.rotation, distance };
  }
  return best?.rotation ?? defaults.rotation ?? presets.rotations[0]?.name;
}

// --- Icons ------------------------------------------------------------------

// The game's icon for each talent tree, in wowhead order (see SPECS), and
// each class's crest for a build with no talents yet.
const TREES: Record<number, Array<[name: string, icon: string]>> = {
  1: [['Arms', 'ability_warrior_savageblow'], ['Fury', 'ability_warrior_innerrage'], ['Protection', 'ability_warrior_defensivestance']],
  2: [['Holy', 'spell_holy_holybolt'], ['Protection', 'spell_holy_devotionaura'], ['Retribution', 'spell_holy_auraoflight']],
  3: [['Beast Mastery', 'ability_hunter_beasttaming'], ['Marksmanship', 'ability_marksmanship'], ['Survival', 'ability_hunter_swiftstrike']],
  4: [['Assassination', 'ability_rogue_eviscerate'], ['Combat', 'ability_backstab'], ['Subtlety', 'ability_stealth']],
  5: [['Discipline', 'spell_holy_wordfortitude'], ['Holy', 'spell_holy_guardianspirit'], ['Shadow', 'spell_shadow_shadowwordpain']],
  7: [['Elemental', 'spell_nature_lightning'], ['Enhancement', 'spell_nature_lightningshield'], ['Restoration', 'spell_nature_magicimmunity']],
  8: [['Arcane', 'spell_holy_magicalsentry'], ['Fire', 'spell_fire_firebolt02'], ['Frost', 'spell_frost_frostbolt02']],
  9: [['Affliction', 'spell_shadow_deathcoil'], ['Demonology', 'spell_shadow_metamorphosis'], ['Destruction', 'spell_shadow_rainoffire']],
  11: [['Balance', 'spell_nature_starfall'], ['Feral', 'ability_druid_catform'], ['Restoration', 'spell_nature_healingtouch']],
};
const CLASS_CRESTS: Record<number, string> = {
  1: 'classicon_warrior',
  2: 'classicon_paladin',
  3: 'classicon_hunter',
  4: 'classicon_rogue',
  5: 'classicon_priest',
  7: 'classicon_shaman',
  8: 'classicon_mage',
  9: 'classicon_warlock',
  11: 'classicon_druid',
};

// Each spec's own icon, for a preset whose name says nothing ("Default", "Adaptive Cat").
const SPEC_ICONS: Partial<Record<SpecKey, string>> = {
  SpecDpsWarrior: 'ability_warrior_innerrage',
  SpecProtectionWarrior: 'ability_warrior_defensivestance',
  SpecRetributionPaladin: 'spell_holy_auraoflight',
  SpecProtectionPaladin: 'spell_holy_devotionaura',
  SpecHunter: 'ability_marksmanship',
  SpecRogue: 'ability_backstab',
  SpecDpsPriest: 'spell_shadow_shadowwordpain',
  SpecElementalShaman: 'spell_nature_lightning',
  SpecEnhancementShaman: 'spell_nature_lightningshield',
  SpecMage: 'classicon_mage',
  SpecWarlock: 'classicon_warlock',
  SpecBalanceDruid: 'spell_nature_starfall',
  SpecFeralCatDruid: 'ability_druid_catform',
  SpecFeralBearDruid: 'ability_racial_bearform',
};

/** A spec's own icon. */
export const specIcon = (key: string | undefined): string | undefined => (key ? SPEC_ICONS[key as SpecKey] : undefined);

/** A class's crest icon. */
export const classCrest = (classId: number): string | undefined => CLASS_CRESTS[classId];

/**
 * A build at a glance: the icon and name of the talent tree it has the most
 * points in (Fire, Frost…; a bear's Feral is the bear form), else its class
 * crest.
 */
export function buildIcon(config: Pick<BuildConfig, 'classId' | 'talents' | 'spec'>): { icon: string; name: string } | null {
  const trees = TREES[config.classId];
  if (!trees) return null;
  const points = treePoints(config.talents);
  const most = Math.max(0, ...points);
  if (!most) return CLASS_CRESTS[config.classId] ? { icon: CLASS_CRESTS[config.classId], name: '' } : null;
  const tree = points.indexOf(most);
  if (config.classId === 11 && tree === 1 && specOf(config)?.key === 'SpecFeralBearDruid') return { icon: 'ability_racial_bearform', name: 'Feral (Bear)' };
  const [name, icon] = trees[tree] ?? [];
  return icon ? { icon, name } : null;
}

// Short forms wowsims' preset names use for talent trees.
const TREE_ALIASES: Record<string, string> = {
  asn: 'Assassination',
  aff: 'Affliction',
  demo: 'Demonology',
  destro: 'Destruction',
  sm: 'Affliction',
  bm: 'Beast Mastery',
  mm: 'Marksmanship',
  sv: 'Survival',
  ret: 'Retribution',
  prot: 'Protection',
  ele: 'Elemental',
  enh: 'Enhancement',
  resto: 'Restoration',
};

// Hunter presets named after a play style: the hawk, the turret, the weave.
const PLAY_STYLES: Array<[word: string, icon: string]> = [
  ['hawk', 'spell_nature_ravenform'], // Aspect of the Hawk
  ['turret', 'ability_marksmanship'],
  ['weave', 'ability_hunter_swiftstrike'],
  ['melee', 'ability_hunter_swiftstrike'],
];

// Presets named after their key spell rather than a tree.
const SPELL_PRESETS: Record<string, string> = {
  ffb: 'ability_mage_frostfirebolt', // Frostfire Bolt
};

/**
 * The icon for a preset's name: the class's talent tree it starts with
 * ("Fury 2H", "Destro", "Frost Med") or the spell it's named after ("FFB"),
 * if any.
 */
export function treeIconForName(classId: number, presetName: string): string | undefined {
  const trees = TREES[classId] ?? [];
  const first = presetName.trim().split(/[\s/(]+/)[0]?.toLowerCase() ?? '';
  if (SPELL_PRESETS[first]) return SPELL_PRESETS[first];
  const lower = presetName.toLowerCase();
  const style = PLAY_STYLES.find(([word]) => lower.includes(word));
  if (style) return style[1];
  const word = TREE_ALIASES[first] ?? first;
  return trees.find(([name]) => name.toLowerCase() === word.toLowerCase() || name.toLowerCase().startsWith(`${word.toLowerCase()} `))?.[1];
}
