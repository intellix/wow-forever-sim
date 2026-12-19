// Core domain types shared across the app.

import type { Rotation } from './rotation';
import type { SimResult } from './simEngine';
import { specDefaults, specOf } from './specs';
export type { Rotation };

/** The level the engine plays every character at (wowsims' CharacterLevel). */
export const MAX_LEVEL = 60;

export const SLOTS = [
  'HEAD',
  'NECK',
  'SHOULDER',
  'BACK',
  'CHEST',
  'WRIST',
  'HANDS',
  'WAIST',
  'LEGS',
  'FEET',
  'FINGER_1',
  'FINGER_2',
  'TRINKET_1',
  'TRINKET_2',
  'MAIN_HAND',
  'OFF_HAND',
  'RANGED',
] as const;
export type SlotKey = (typeof SLOTS)[number];

/** A slot as a link names it: "chest", "main-hand", "finger-1". */
export const slotSlug = (slot: number) => SLOTS[slot].toLowerCase().replace('_', '-');
export const slotFromSlug = (slug: string) => SLOTS.findIndex((_, i) => slotSlug(i) === slug);

export const SLOT_LABELS: Record<SlotKey, string> = {
  HEAD: 'Head',
  NECK: 'Neck',
  SHOULDER: 'Shoulders',
  BACK: 'Back',
  CHEST: 'Chest',
  WRIST: 'Wrists',
  HANDS: 'Hands',
  WAIST: 'Waist',
  LEGS: 'Legs',
  FEET: 'Feet',
  FINGER_1: 'Ring 1',
  FINGER_2: 'Ring 2',
  TRINKET_1: 'Trinket 1',
  TRINKET_2: 'Trinket 2',
  MAIN_HAND: 'Main Hand',
  OFF_HAND: 'Off Hand',
  RANGED: 'Ranged',
};

export interface GearEntry {
  id: number;
  enchant?: number;
}

export interface ArmoryCharacter {
  name: string;
  surname: string;
  ruleset: string;
  level: number;
  classId: number;
  raceName: string;
  items: Array<{ slot: string; id: number; enchant?: number }>;
  talents: Array<{ spellId: number; talentId: number; rank: number }>;
  professions: string[];
  /** Blizzard's talent groups (dual spec): both, and which is active (/api/armory). */
  talentGroups?: Array<{ active: boolean; talents: Array<{ spellId: number; talentId: number; rank: number }> }>;
  /** When it last logged out (ms): the Armory's data is as of then. */
  lastLogin?: number;
}

/** The playable races and their factions (1 Alliance, 2 Horde); Forever adds the two Skyborne. */
export const RACES: Array<{ name: string; faction: 1 | 2 }> = [
  { name: 'Human', faction: 1 },
  { name: 'Dwarf', faction: 1 },
  { name: 'Night Elf', faction: 1 },
  { name: 'Gnome', faction: 1 },
  { name: 'High Order Skyborne', faction: 1 },
  { name: 'Orc', faction: 2 },
  { name: 'Undead', faction: 2 },
  { name: 'Tauren', faction: 2 },
  { name: 'Troll', faction: 2 },
  { name: 'Windshaper Skyborne', faction: 2 },
];

/** The races each class can be in Forever (wowsims' CLASS_RACES). */
export const CLASS_RACES: Record<number, string[]> = {
  1: ['Human', 'Dwarf', 'Night Elf', 'Gnome', 'High Order Skyborne', 'Orc', 'Undead', 'Tauren', 'Troll', 'Windshaper Skyborne'],
  2: ['Human', 'Dwarf', 'Undead'],
  3: ['Human', 'Dwarf', 'Night Elf', 'High Order Skyborne', 'Orc', 'Tauren', 'Troll', 'Windshaper Skyborne'],
  4: ['Human', 'Dwarf', 'Night Elf', 'Gnome', 'High Order Skyborne', 'Orc', 'Undead', 'Troll', 'Windshaper Skyborne'],
  5: ['Human', 'Dwarf', 'Night Elf', 'Gnome', 'Undead', 'Troll'],
  7: ['Dwarf', 'Orc', 'Tauren', 'Troll', 'Windshaper Skyborne'],
  8: ['Human', 'Gnome', 'High Order Skyborne', 'Orc', 'Undead', 'Troll'],
  9: ['Human', 'Gnome', 'Orc', 'Undead', 'Troll'],
  11: ['Night Elf', 'High Order Skyborne', 'Tauren', 'Windshaper Skyborne'],
};

/** A race name as compared: the Armory's "Night Elf" and the engine's "NightElf" alike. */
export const raceKey = (name: string) => name.replace(/[\s'-]/g, '').toLowerCase();

/** The professions the engine knows. */
export const PROFESSIONS = ['Alchemy', 'Blacksmithing', 'Enchanting', 'Engineering', 'Herbalism', 'Inscription', 'Leatherworking', 'Mining', 'Skinning', 'Tailoring'];

export interface BuildConfig {
  gear: Array<GearEntry | null>; // index aligned with SLOTS
  talents: string; // sim talent string, e.g. '0502052...-...-003'
  level: number;
  race: string;
  classId: number;
  profession1?: string;
  profession2?: string;
  // Simulation settings, shared per tab. Optional so older saved builds load.
  simSettings?: SimSettings;
  // The spec it simulates as (specs.ts SpecKey). Unset: inferred from talents.
  spec?: string;
  // Name of the spec's rotation preset chosen for this build. Unset: the one
  // that goes with the talents (specs.ts rotationForTalents).
  rotationKey?: string;
  // User-built rotation rules (see rotation.ts). Empty = use the preset.
  rotation?: Rotation;
}

// Encounter, consumables and buffs as shown in the Settings section. All
// fields mirror the engine's RaidBuffs/PartyBuffs/IndividualBuffs/Debuffs
// protos (camelCase) plus the encounter knobs.
export interface SimSettings {
  fightLengthSec: number;
  fightLengthVariation: number;
  targetLevel: number;
  // Consumable ids by kind (0 = none). See the engine's ConsumesSpec.
  flaskId: number;
  /** Any number of elixirs. */
  elixirIds: number[];
  foodId: number;
  offensivePotId: number;
  resourcePotId: number;
  defensivePotId: number;
  /** Healthstone, mana gem, rune or tea. */
  conjuredId: number;
  /** Dynamite, bombs and sapper-style throwables. */
  explosiveId: number;
  scrollId: number;
  /** Other consumables used during the fight (Juju, sapper charges, Gift of Arthas…). */
  extraIds: number[];
  /** Main-hand / off-hand oil or stone (Wizard Oil, Dense Sharpening Stone…). */
  mhImbueId: number;
  ohImbueId: number;
  /** Main-hand / off-hand Scroll of Imbue, firestone, spellstone or poison. */
  mhWeaponImbueId: number;
  ohWeaponImbueId: number;
  raidBuffs: Record<string, boolean | number>;
  partyBuffs: Record<string, boolean | number>;
  individualBuffs: Record<string, boolean | number>;
  debuffs: Record<string, boolean | number>;
}

const ENCOUNTER_DEFAULTS = { fightLengthSec: 180, fightLengthVariation: 5, targetLevel: 63 };

const NO_CONSUMABLES = {
  flaskId: 0,
  elixirIds: [],
  foodId: 0,
  offensivePotId: 0,
  resourcePotId: 0,
  defensivePotId: 0,
  conjuredId: 0,
  explosiveId: 0,
  scrollId: 0,
  extraIds: [],
  mhImbueId: 0,
  ohImbueId: 0,
  mhWeaponImbueId: 0,
  ohWeaponImbueId: 0,
};

/**
 * The consumables, buffs and debuffs wowsims.com starts the spec with, so a
 * character simulates the same here as there (a full raid set of
 * consumables is worth ~30% DPS).
 */
export function specSettings(specKey: Parameters<typeof specDefaults>[0]): Omit<SimSettings, keyof typeof ENCOUNTER_DEFAULTS> {
  const d = specDefaults(specKey);
  return {
    ...NO_CONSUMABLES,
    ...(d.consumables as Partial<SimSettings>),
    raidBuffs: { ...d.raidBuffs },
    partyBuffs: { ...d.partyBuffs },
    individualBuffs: { ...d.individualBuffs },
    debuffs: { ...d.debuffs },
  };
}

export const DEFAULT_SIM_SETTINGS: SimSettings = { ...ENCOUNTER_DEFAULTS, ...specSettings('SpecMage') };

/** Fresh settings for a spec: the encounter defaults and the spec's consumables and buffs. */
export const defaultSimSettings = (specKey: Parameters<typeof specDefaults>[0]): SimSettings => ({ ...ENCOUNTER_DEFAULTS, ...specSettings(specKey) });

// A build's settings with defaults filled in (older saved builds have none,
// or miss the newer consumable kinds).
export function simSettingsOf(config: BuildConfig): SimSettings {
  const spec = specOf(config);
  return { ...(spec ? defaultSimSettings(spec.key) : DEFAULT_SIM_SETTINGS), ...NO_CONSUMABLES_IF_SET(config.simSettings), ...(config.simSettings ?? {}) };
}

// Saved settings name every consumable they use: kinds they predate are none,
// not the spec's default.
const NO_CONSUMABLES_IF_SET = (s: Partial<SimSettings> | undefined) => (s && 'flaskId' in s ? NO_CONSUMABLES : {});

export interface SimRunSummary {
  id: string;
  /** Its title: the one change since the last run, or how many. */
  label: string;
  /** Every change since the last run, listed under the title (runs saved before kept them in the label). */
  changes?: string[];
  dps: number;
  dpsLow: number;
  dpsHigh: number;
  iterations: number;
  createdAt: string;
  config: BuildConfig;
  /** The full result (breakdown, stats). Kept for each build's latest run only. */
  result?: SimResult | null;
  /** A setup recorded but not simulated yet (the imported baseline): no DPS to show or compare. */
  pending?: boolean;
}


export const REGIONS = ['us', 'eu', 'kr', 'tw'] as const;
export type Region = (typeof REGIONS)[number];

export const RULESETS = [
  { key: 'pve', label: 'PvE', apiName: 'Normal' },
  { key: 'pvp', label: 'PvP', apiName: 'PvP' },
  { key: 'rp', label: 'RP', apiName: 'Roleplay' },
  { key: 'rppvp', label: 'RPPvP', apiName: 'Roleplay PvP' },
  { key: 'hardcore', label: 'Hardcore', apiName: 'Hardcore' },
] as const;
export type RulesetKey = (typeof RULESETS)[number]['key'];

export const CLASS_NAMES: Record<number, string> = {
  0: 'Unknown',
  1: 'Warrior',
  2: 'Paladin',
  3: 'Hunter',
  4: 'Rogue',
  5: 'Priest',
  7: 'Shaman',
  8: 'Mage',
  9: 'Warlock',
  11: 'Druid',
};

export const CLASS_COLORS: Record<number, string> = {
  0: '#9d9d97',
  1: '#c79c6e',
  2: '#f58cba',
  3: '#abd473',
  4: '#fff569',
  5: '#ffffff',
  7: '#0070de',
  8: '#69ccf0',
  9: '#9482c9',
  11: '#ff7d0a',
};
