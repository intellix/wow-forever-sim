// Loads and searches the official WoW Forever item database (wowsims'
// assets/database/db.json) and maps its compact stat layout to readable names.
//
// The database comes in pieces (scripts/split-db.mjs), each loaded when it's
// first needed: the core (enchants, consumables, spell icons) with the page,
// single items for gear that's equipped or compared, and a whole item type
// when a search first covers it. ItemDb's maps fill in as pieces arrive.

import wowsims from '~/data/wowsims.json';
import statNames from '~/data/statNames.json';
import { itemScore, type StatWeights } from './weights';

// Served by this site at the engine's version (scripts/sync-wowsims.mjs).
const DB_BASE = `/wowsims/${wowsims.version}`; // core and indexes pre-compressed: src/wowsimsAssets.ts
// The pieces' contents hash (scripts/split-db.mjs): browsers keep them for good,
// so asking by it is what gets a changed piece to them.
const DB_DATA = `?d=${(wowsims as { data?: string }).data ?? ''}`;
// The wowsims asset host serves an HTML fallback page for icon paths (HTTP 200
// text/html), so images are loaded from Wowhead's CDN instead. <img> tags are
// not subject to CORS, so no proxy is needed.
const ICON_BASE = 'https://wow.zamimg.com/images/wow/icons';

export interface ItemStats {
  [statName: string]: number;
}

export interface WowItem {
  id: number;
  name: string;
  /** Missing for ~1 in 8 items (mostly Forever's own); see ensureItemIcon. */
  icon?: string;
  type: number; // ItemSlot index (0..16)
  armorType: number;
  phase: number;
  quality: number;
  classAllowlist?: number[];
  setName?: string;
  setId?: number;
  ilvl: number;
  stats: ItemStats;
  reqLvl?: number;
  /** Weapons: 1 main hand, 2 one hand, 3 off hand, 4 two hand. */
  handType?: number;
  /** The engine's WeaponType: 1 axe, 2 dagger, 3 fist, 4 mace, 5 held in the off hand, 6 polearm, 7 shield, 8 staff, 9 sword. */
  weaponType?: number;
  /** The engine's RangedWeaponType: 1 bow, 2 crossbow, 3 gun, 4 thrown, 5 wand, 6 idol, 7 libram, 8 totem. */
  rangedWeaponType?: number;
  /** A weapon's damage per second. */
  dps?: number;
  /** 1 Alliance only, 2 Horde only. */
  faction?: number;
  /** Where it comes from; empty when the database doesn't say. */
  sources: ItemSource[];
}

/** The kinds of source the item filters toggle (wowsims' SourceFilterOption, plus world drops). */
export type SourceKind = 'crafted' | 'quest' | 'rep' | 'pvp' | 'dungeon' | 'raid' | 'soldBy' | 'world';

export interface ItemSource {
  kind: SourceKind;
  /** "Naxxramas · Sapphiron", "Crafted · Tailoring"… */
  label: string;
  /** The zone of a drop (for the raid toggles). */
  zoneId?: number;
}

export interface WowEnchant {
  effectId: number;
  itemId: number;
  spellId: number;
  name: string;
  icon: string;
  type: number; // which slot kinds it fits
  extraTypes: number[];
  /** Indexed by Stat (from unitStats, in wowsims v1.0.94 on: see getItemDb). */
  stats: number[];
  quality: number;
  lvl: number;
  enchantEffects?: unknown[];
  enchantType?: number;
  pseudoStats?: number[];
  /** wowsims v1.0.94 on: the stats and pseudo stats, in place of stats and pseudoStats. */
  unitStats?: UnitStats;
  weaponDamage?: number;
  procKind?: number;
}

/** A wowsims UnitStats: stats indexed by Stat, pseudo stats by PseudoStat. */
export interface UnitStats {
  stats?: number[];
  pseudoStats?: number[];
}

/** The piece of the database loaded with the page (core.json). */
export interface CoreDb {
  enchants: WowEnchant[];
  /** As the engine takes them. */
  consumables: unknown[];
  itemIcons: Array<{ id: number; icon: string }>;
  spellIcons: Array<{ id: number; name: string; icon: string }>;
  itemEffectRandPropPoints: Array<{ ilvl: number; randPropPoints: number }>;
  /** The raids items drop in, by name. */
  /** And the content phase of their items. */
  raids: Array<{ id: number; name: string; phase: number }>;
  /** Auras items grant, which only their item names. */
  buffNames: Record<string, string>;
}

/** An item's database row as the engine takes it (its sources left out). */
export interface RawItem {
  id: number;
  name: string;
  icon: string;
  type: number;
  armorType?: number;
  phase?: number;
  quality: number;
  classAllowlist?: number[];
  setName?: string;
  setId?: number;
  reqLvl?: number;
  factionRestriction?: number;
  scalingOptions?: Record<string, { ilvl?: number; stats?: Record<string, number>; weaponDamageMin?: number; weaponDamageMax?: number }>;
  stats?: Record<string, number>;
  // Fields the sim engine needs but the UI panels don't:
  weaponType?: number;
  handType?: number;
  rangedWeaponType?: number;
  qualityModifier?: number;
  weaponSpeed?: number;
  itemEffects?: unknown[];
  limitCategory?: number;
  unique?: boolean;
  pseudoStats?: number[];
  spellSchool?: number;
}
// Stat enum indices (proto/common.proto) to display names.
export const STAT_NAMES: Record<string, string> = Object.fromEntries(statNames.map((name, i) => [String(i), name]));

// Auras the official rotations check that the db's spell list doesn't name.
const EXTRA_SPELLS: Record<number, { name: string; icon: string }> = {
  22959: { name: 'Fire Vulnerability', icon: 'spell_fire_soulburn' },
  12579: { name: "Winter's Chill", icon: 'spell_frost_chillingblast' },
  // Mana returned by the Master of Elements talent (the talent itself is 29074).
  29077: { name: 'Master of Elements', icon: 'spell_fire_masterofelements' },
  // The proc of Enchant Weapon - Revelation (the enchant is 1248806).
  1248808: { name: 'Revelation', icon: 'inv_misc_note_01' },
};

export const QUALITY_COLORS = ['#9d9d97', '#ffffff', '#2ac62a', '#3b9bff', '#d665ff', '#ff8000', '#e6cc80', '#e6cc80'];

let dbPromise: Promise<ItemDb> | null = null;

// One row of the db's `consumables` array (potions, flasks, food, scrolls,
// elixirs, weapon oils…). Stats are the flat 37-slot engine stat array.
export interface Consumable {
  id: number;
  name: string;
  type: number; // 1 potion, 2 flask, 3 food, 4 scroll, 5 explosive, 6 imbue, 7 other
  lvl?: number;
  stats?: number[];
  /** wowsims v1.0.94 on: its stats, in place of stats. */
  unitStats?: UnitStats;
  /** What kind of buff it is, e.g. "Critical Strike" (not every row has one). */
  groupName?: string;
  /** From the db's itemIcons, which cover every consumable. */
  icon?: string;
}

/** What a consumable gives, as "Agility +25 and Crit…", else its kind ("Critical Strike"). */
export function consumableSummary(c: Consumable): string {
  const stats: ItemStats = {};
  (c.unitStats?.stats ?? c.stats ?? []).forEach((v, i) => {
    const name = STAT_NAMES[String(i)];
    if (name && v) stats[name] = (stats[name] ?? 0) + v;
  });
  return formatStats(stats) || c.groupName || '';
}

export interface ItemDb {
  /** Items as shown, for those loaded so far (see loadItems, searchItems). */
  itemsById: Map<number, WowItem>;
  /** The engine's rows for items loaded one by one (loadItems). */
  simItemsById: Map<number, RawItem>;
  enchantsById: Map<number, WowEnchant>;
  spellIconsById: Map<number, { name: string; icon: string }>;
  consumablesById: Map<number, Consumable>;
  core: CoreDb;
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Item database failed to load (HTTP ${res.status})`);
  return res.json();
}

/** The database with its core loaded; items arrive with loadItems and searchItems. */
export function getItemDb(): Promise<ItemDb> {
  if (!dbPromise) {
    dbPromise = fetchJson<CoreDb>(`${DB_BASE}/core.json${DB_DATA}`).then(core => {
      const spellIconsById = new Map(core.spellIcons.map(s => [s.id, { name: s.name, icon: s.icon }]));
      for (const [id, s] of Object.entries(EXTRA_SPELLS)) if (!spellIconsById.has(+id)) spellIconsById.set(+id, s);
      const icons = new Map(core.itemIcons.map(i => [i.id, i.icon]));
      return {
        itemsById: new Map(),
        simItemsById: new Map(),
        // wowsims v1.0.94 moved an enchant's stats and pseudo stats into unitStats: read where they were before.
        enchantsById: new Map(
          core.enchants.map(e => [e.effectId, e.unitStats ? { ...e, stats: e.unitStats.stats ?? [], pseudoStats: e.unitStats.pseudoStats } : e]),
        ),
        spellIconsById,
        consumablesById: new Map((core.consumables as Consumable[]).map(c => [c.id, { ...c, icon: icons.get(c.id) }])),
        core,
      };
    });
    dbPromise.catch(() => (dbPromise = null));
  }
  return dbPromise;
}

// Keeps an icon found on Wowhead (ensureItemIcon) when the item's row arrives again.
function keepItem(db: ItemDb, item: WowItem): WowItem {
  const known = db.itemsById.get(item.id);
  if (known?.icon && !item.icon) item.icon = known.icon;
  db.itemsById.set(item.id, item);
  return item;
}

const itemLoads = new Map<number, Promise<void>>();
const absentItems = new Set<number>();

/**
 * Loads items one by one (equipped, imported, compared gear) into the db,
 * shown and as the engine takes them, from the database or else Wowhead
 * (/api/item). Resolves true when any were new; an id neither has is
 * remembered as such (isAbsentItem).
 */
export async function loadItems(ids: Iterable<number>): Promise<boolean> {
  const db = await getItemDb();
  const wanted = [...new Set(ids)].filter(id => id > 0 && !db.simItemsById.has(id) && !absentItems.has(id));
  await Promise.all(
    wanted.map(id => {
      let p = itemLoads.get(id);
      if (!p) {
        p = fetch(`${DB_BASE}/items/${id}.json${DB_DATA}`)
          // Items wowsims lacks (Forever's own quest rewards, much low-level gear) come from Wowhead.
          .then(res => (res.status === 404 ? fetch(`/api/item/${id}`) : res))
          .then(async res => {
            if (res.status === 404) return void absentItems.add(id);
            if (!res.ok) throw new Error(`Item ${id} failed to load (HTTP ${res.status})`);
            const { item, sim } = (await res.json()) as { item: WowItem; sim: RawItem };
            keepItem(db, item);
            db.simItemsById.set(id, sim);
          })
          .finally(() => itemLoads.delete(id));
        itemLoads.set(id, p);
      }
      return p;
    }),
  );
  return wanted.length > 0;
}

/** True once loadItems found the database has no such item. */
export const isAbsentItem = (id: number) => absentItems.has(id);

/** True when every item of the gear is loaded, or known to be absent. */
export const gearLoaded = (db: ItemDb, gear: Array<{ id: number } | null | undefined>) =>
  gear.every(e => !e?.id || db.itemsById.has(e.id) || absentItems.has(e.id));

/** Loads the items, then tells which of them the database has (for an Armory import). */
export async function gearExists(ids: number[]): Promise<(id: number) => boolean> {
  const db = await getItemDb();
  await loadItems(ids);
  return id => db.simItemsById.has(id);
}

const typeLoads = new Map<number, Promise<WowItem[]>>();

// Every item of one item type (1 Head … 14 Ranged), as the search shows them.
function loadItemType(type: number): Promise<WowItem[]> {
  let p = typeLoads.get(type);
  if (!p) {
    p = Promise.all([getItemDb(), fetchJson<WowItem[]>(`${DB_BASE}/index/${type}.json${DB_DATA}`)]).then(([db, items]) =>
      items.map(item => db.itemsById.get(item.id) ?? keepItem(db, item)),
    );
    p.catch(() => typeLoads.delete(type));
    typeLoads.set(type, p);
  }
  return p;
}

const spellLookups = new Map<number, Promise<boolean>>();

/**
 * Names and icons for spells the database lacks (pets' abilities, procs),
 * from Wowhead's Forever tooltips (through /api/wowhead), as wowsims.com
 * fills its own gaps. Adds
 * them to the db's spell map; resolves true when any were added.
 */
export async function ensureSpellNames(db: ItemDb, ids: Iterable<number>): Promise<boolean> {
  const missing = [...new Set(ids)].filter(id => id > 0 && !db.spellIconsById.has(id));
  const added = await Promise.all(
    missing.map(id => {
      let p = spellLookups.get(id);
      if (!p) {
        p = fetch(`/api/wowhead/spell/${id}`)
          .then(r => (r.ok ? r.json() : null))
          .then((j: { name?: string; icon?: string } | null) => {
            if (!j?.name) return false;
            db.spellIconsById.set(id, { name: j.name, icon: j.icon || 'inv_misc_questionmark' });
            return true;
          })
          .catch(() => false);
        spellLookups.set(id, p);
      }
      return p;
    }),
  );
  return added.some(Boolean);
}

export function consumablesOfType(db: ItemDb, type: number): Consumable[] {
  // Type 0 (unknown) is left out of the db rows, like every proto default.
  return [...db.consumablesById.values()].filter(c => (c.type ?? 0) === type).sort((a, b) => a.name.localeCompare(b.name));
}

export function itemIconUrl(icon: string | undefined): string {
  return `${ICON_BASE}/large/${icon || 'inv_misc_questionmark'}.jpg`;
}

// Items the rotations use that the database has no row for at all.
const EXTRA_ITEMS: Record<number, { name: string; icon: string }> = {
  5514: { name: 'Mana Agate', icon: 'inv_misc_gem_emerald_01' },
};

/** Any item's name: gear, consumables (potions, mana gems, runes…), or the few the database lacks. */
export const itemName = (db: ItemDb, id: number): string | undefined =>
  db.itemsById.get(id)?.name ?? db.consumablesById.get(id)?.name ?? EXTRA_ITEMS[id]?.name;

/** Any item's icon URL, from the same places as itemName. */
export function itemIconFor(db: ItemDb, id: number): string | undefined {
  const icon = db.itemsById.get(id)?.icon ?? db.consumablesById.get(id)?.icon ?? EXTRA_ITEMS[id]?.icon;
  return icon ? itemIconUrl(icon) : undefined;
}

const itemIconLookups = new Map<number, Promise<string | undefined>>();

/**
 * An item's icon. The database lacks it for many of Forever's own items, so
 * those come from Wowhead's Forever tooltips (through /api/wowhead) and are kept
 * on the db's item, so every later view of it has the icon.
 */
export async function ensureItemIcon(id: number): Promise<string | undefined> {
  const db = await getItemDb();
  const known = db.itemsById.get(id)?.icon;
  if (known) return known;
  let p = itemIconLookups.get(id);
  if (!p) {
    p = fetch(`/api/wowhead/item/${id}`)
      .then(r => (r.ok ? r.json() : null))
      .then((j: { icon?: string } | null) => {
        const item = db.itemsById.get(id);
        if (j?.icon && item) item.icon = j.icon;
        return j?.icon;
      })
      .catch(() => undefined);
    itemIconLookups.set(id, p);
  }
  return p;
}

const effectLookups = new Map<number, Promise<string[]>>();

/**
 * What an item does besides its stats, as its tooltip says: "Equip: Chance
 * on hit to…", "Use: …" (Wowhead's, through /api/wowhead/item). None when
 * it has none, or Wowhead can't be reached.
 */
export function itemEffectLines(id: number): Promise<string[]> {
  let p = effectLookups.get(id);
  if (!p) {
    p = fetch(`/api/wowhead/item/${id}`)
      .then(r => (r.ok ? r.json() : null))
      .then((j: { effects?: string[] } | null) => j?.effects ?? [])
      .catch(() => {
        effectLookups.delete(id);
        return [];
      });
    effectLookups.set(id, p);
  }
  return p;
}

export function spellIconUrl(icon: string): string {
  return `${ICON_BASE}/large/${icon}.jpg`;
}

export async function getSpellIcon(spellId: number): Promise<{ name: string; icon: string } | null> {
  const db = await getItemDb();
  return db.spellIconsById.get(spellId) ?? null;
}

// Gear slot index (SLOTS order) to the engine's ItemType enum, which is what
// an item's `type` holds (1 Head … 12 Trinket, 13 Weapon, 14 Ranged).
const SLOT_ITEM_TYPES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 11, 12, 12, 13, 13, 14];

export function slotAcceptsItem(slotIndex: number, item: WowItem, classId?: number): boolean {
  if (item.type !== SLOT_ITEM_TYPES[slotIndex]) return false;
  // Main-hand-only and two-handed weapons don't go in the off hand, nor
  // off-hand-only ones (shields, held items) in the main hand.
  if (slotIndex === 15 && (item.handType === 1 || item.handType === 4)) return false;
  if (slotIndex === 14 && item.handType === 3) return false;
  if (classId) {
    if (!canUse(classId, item)) return false;
    // A weapon in the off hand (not a shield or a held item) is dual wielding.
    const offHandWeapon = slotIndex === 15 && item.weaponType !== 5 && item.weaponType !== 7;
    if (offHandWeapon && !WEAPON_SKILLS[classId]?.dualWield) return false;
  }
  return true;
}

/**
 * The gear after putting `item` in `slot`: the slot's enchant stays, a
 * two-hander empties the off hand, and (as in the game) an off-hand item
 * takes the place of a two-hander, found in `items`.
 */
export function equipItem<E extends { id: number; enchant?: number }>(
  gear: Array<E | null>,
  item: WowItem,
  slot: number,
  items?: Map<number, WowItem>,
): Array<E | { id: number; enchant?: number } | null> {
  const next: Array<E | { id: number; enchant?: number } | null> = [...gear];
  next[slot] = { id: item.id, ...(gear[slot]?.enchant ? { enchant: gear[slot]!.enchant } : {}) };
  if (slot === 14 && item.handType === 4) next[15] = null;
  if (slot === 15 && gear[14] && items?.get(gear[14].id)?.handType === 4) next[14] = null;
  return next;
}

/** The gear slots (SLOTS indices) an item can go in: for that class, when given. */
export function slotsForItem(item: WowItem, classId?: number): number[] {
  return SLOT_ITEM_TYPES.flatMap((_, i) => (slotAcceptsItem(i, item, classId) ? [i] : []));
}

// The weapons each class can learn to use in classic (Blizzard class ids), by
// the engine's WeaponType (1 axe, 2 dagger, 3 fist, 4 mace, 6 polearm, 8 staff,
// 9 sword) and RangedWeaponType (1 bow, 2 crossbow, 3 gun, 4 thrown, 5 wand,
// 6 idol, 7 libram, 8 totem). Anyone can hold an off-hand item (5).
const WEAPON_SKILLS: Record<number, { oneHand: number[]; twoHand: number[]; ranged: number[]; shield?: boolean; dualWield?: boolean }> = {
  1: { oneHand: [1, 2, 3, 4, 9], twoHand: [1, 4, 6, 8, 9], ranged: [1, 2, 3, 4], shield: true, dualWield: true }, // Warrior
  2: { oneHand: [1, 4, 9], twoHand: [1, 4, 6, 9], ranged: [7], shield: true }, // Paladin
  3: { oneHand: [1, 2, 3, 9], twoHand: [1, 6, 8, 9], ranged: [1, 2, 3, 4], dualWield: true }, // Hunter
  4: { oneHand: [2, 3, 4, 9], twoHand: [], ranged: [1, 2, 3, 4], dualWield: true }, // Rogue
  5: { oneHand: [2, 4], twoHand: [8], ranged: [5] }, // Priest
  7: { oneHand: [1, 2, 3, 4], twoHand: [1, 4, 8], ranged: [8], shield: true }, // Shaman
  8: { oneHand: [2, 9], twoHand: [8], ranged: [5] }, // Mage
  9: { oneHand: [2, 9], twoHand: [8], ranged: [5] }, // Warlock
  11: { oneHand: [2, 3, 4], twoHand: [4, 8], ranged: [6] }, // Druid
};

/** Whether a gear slot can hold a weapon (one with DPS) for the class: not a Shaman's off hand, nor a relic slot. */
export function slotTakesWeapons(slotIndex: number, classId: number): boolean {
  const skills = WEAPON_SKILLS[classId];
  if (slotIndex === 14) return true;
  if (slotIndex === 15) return !!skills?.dualWield;
  if (slotIndex === 16) return !skills || skills.ranged.some(t => t <= 5);
  return false;
}

/** Whether a class can use a weapon, shield, ranged weapon or relic at all (anything else: yes). */
export function canUse(classId: number, item: WowItem): boolean {
  const skills = WEAPON_SKILLS[classId];
  if (!skills) return true;
  if (item.type === 13 && item.weaponType) {
    if (item.weaponType === 5) return true;
    if (item.weaponType === 7) return !!skills.shield;
    return (item.handType === 4 ? skills.twoHand : skills.oneHand).includes(item.weaponType);
  }
  if (item.type === 14 && item.rangedWeaponType) return skills.ranged.includes(item.rangedWeaponType);
  return true;
}

// --- Item search -----------------------------------------------------------

export const ALL_SOURCES: SourceKind[] = ['crafted', 'quest', 'rep', 'pvp', 'dungeon', 'raid', 'soldBy', 'world'];

/**
 * The content phase WoW Forever is in (wowsims' CURRENT_PHASE). Items of
 * later phases (Naxxramas, Ahn'Qiraj…) are in the database ahead of release.
 */
export const CURRENT_PHASE = 1;

export interface ItemFilters {
  /** Items up to this content phase; null for every phase, upcoming ones too. */
  maxPhase: number | null;
  minIlvl: number | null;
  maxIlvl: number | null;
  /** Highest required level shown. */
  maxReqLvl: number | null;
  /** 'mine': the character's faction's items and both factions'. */
  faction: 'mine' | 'any' | 'alliance' | 'horde';
  /** Any of these qualities; empty = any. */
  qualities: number[];
  /** Every one of these stats (STAT_NAMES names); empty = any. */
  stats: string[];
  /** Sources shown; an item shows when any of its sources is. */
  sources: SourceKind[];
  /** Raids whose drops are hidden, by zone id. */
  hiddenRaids: number[];
}

export const DEFAULT_ITEM_FILTERS: ItemFilters = {
  maxPhase: CURRENT_PHASE,
  minIlvl: null,
  maxIlvl: null,
  maxReqLvl: null,
  faction: 'mine',
  qualities: [],
  stats: [],
  sources: ALL_SOURCES,
  hiddenRaids: [],
};

/** score: by the spec's stat weights (src/lib/weights.ts); dps: a weapon's damage per second. */
export type ItemSort = 'score' | 'dps' | 'ilvl' | 'name' | 'quality' | 'reqLvl' | 'price';

export interface SearchOptions {
  slotIndex?: number;
  classId?: number;
  /** The character's faction (1 Alliance, 2 Horde), for faction 'mine'. */
  faction?: number;
  query?: string;
  filters?: ItemFilters;
  sort?: ItemSort;
  /** The spec's stat weights, for sort 'score'. */
  weights?: StatWeights;
  /** What an item costs, in copper (null with no price): for sort 'price' and maxCost. */
  cost?: (item: WowItem) => number | null;
  /** Only items that cost at most this, in copper (so none without a price). */
  maxCost?: number | null;
  limit?: number;
}

// The heaviest armor each class wears at 60; heavier armor isn't offered.
const CLASS_ARMOR: Record<number, number> = { 1: 4, 2: 4, 3: 3, 7: 3, 4: 2, 11: 2, 5: 1, 8: 1, 9: 1 };
// Item types that are armor pieces (head, shoulders, chest, wrists, hands, waist, legs, feet); cloaks are cloth for all.
const ARMOR_ITEM_TYPES = new Set([1, 3, 5, 6, 7, 8, 9, 10]);

const RACE_FACTIONS: Record<string, number> = {
  Human: 1,
  Dwarf: 1,
  NightElf: 1,
  Gnome: 1,
  HighOrderSkyborne: 1,
  Orc: 2,
  Undead: 2,
  Tauren: 2,
  Troll: 2,
  BloodElf: 2,
  WindshaperSkyborne: 2,
};

/** A race's faction (1 Alliance, 2 Horde), from the Armory's race name. */
export const raceFaction = (race: string): number | undefined => RACE_FACTIONS[race.replace(/[\s'-]/g, '')];

// Words the search reads as stats ("hit", "int"…), besides each stat's own name.
const STAT_WORDS: Record<string, string[]> = {
  hit: ['Hit Rating'],
  crit: ['Crit Rating'],
  haste: ['Haste Rating'],
  int: ['Intellect'],
  agi: ['Agility'],
  str: ['Strength'],
  sta: ['Stamina'],
  stam: ['Stamina'],
  spi: ['Spirit'],
  ap: ['Attack Power'],
  rap: ['Ranged Attack Power'],
  sp: ['Spell Damage'],
  'spell power': ['Spell Damage'],
  spellpower: ['Spell Damage'],
  dmg: ['Spell Damage'],
  healing: ['Healing Power'],
  heal: ['Healing Power'],
  mp5: ['MP5'],
  def: ['Defense Rating'],
  pen: ['Spell Piercing', 'Armor Penetration'],
  arp: ['Armor Penetration'],
  exp: ['Expertise Rating'],
};

/** The stats a search word (or the whole search) stands for: "hit" → Hit Rating. */
export function statsForWord(word: string): string[] {
  const w = word.toLowerCase().trim();
  if (!w) return [];
  if (STAT_WORDS[w]) return STAT_WORDS[w];
  const names = Object.values(STAT_NAMES);
  // A stat's own name ("intellect", "hit rating"), or the start of a word of it ("stamin").
  const exact = names.filter(n => n.toLowerCase() === w);
  if (exact.length) return exact;
  return w.length >= 3 ? names.filter(n => n.toLowerCase().split(' ')[0] === w || n.toLowerCase().startsWith(w)) : [];
}

/**
 * Items for a slot that pass the filters, best first by `sort`, and how many
 * passed in all. Each word of the query matches the name, or a stat the item
 * has ("hit cloak"), which `stats` names; a query that's all stats orders
 * by how much of them.
 */
export async function searchItems(opts: SearchOptions): Promise<{ items: WowItem[]; total: number; stats: string[]; overBudget: number }> {
  // The slot's item type, or every type with a gear slot.
  const types = opts.slotIndex !== undefined ? [SLOT_ITEM_TYPES[opts.slotIndex]] : [...new Set(SLOT_ITEM_TYPES)];
  const candidates = (await Promise.all(types.map(loadItemType))).flat();
  const q = opts.query?.trim().toLowerCase() ?? '';
  // The whole query as a stat ("spell power"), else word by word.
  const whole = q.includes(' ') ? statsForWord(q) : [];
  const words = whole.length ? [{ text: q, stats: whole }] : q.split(/\s+/).filter(Boolean).map(text => ({ text, stats: statsForWord(text) }));
  // The stats searched for (shown with each item); ordered by, when the query is all stats.
  const mentioned = [...new Set(words.flatMap(w => w.stats))];
  const queryStats = words.every(w => w.stats.length) ? mentioned : [];
  const f = opts.filters ?? DEFAULT_ITEM_FILTERS;
  const sources = new Set(f.sources);
  const hiddenRaids = new Set(f.hiddenRaids);
  const faction = f.faction === 'alliance' ? 1 : f.faction === 'horde' ? 2 : f.faction === 'mine' ? opts.faction : undefined;
  const maxArmor = opts.classId ? CLASS_ARMOR[opts.classId] : undefined;
  const costs = new Map<WowItem, number | null>();
  const cost = (i: WowItem) => {
    let c = costs.get(i);
    if (c === undefined) costs.set(i, (c = opts.cost?.(i) ?? null));
    return c;
  };
  const out: WowItem[] = [];
  // Left out only by maxCost: over it, or with no price.
  let overBudget = 0;
  for (const item of candidates) {
    if (opts.slotIndex !== undefined ? !slotAcceptsItem(opts.slotIndex, item, opts.classId) : !slotsForItem(item, opts.classId).length) continue;
    if (opts.classId && item.classAllowlist && !item.classAllowlist.includes(opts.classId)) continue;
    if (maxArmor && ARMOR_ITEM_TYPES.has(item.type) && item.armorType > maxArmor) continue;
    const name = item.name.toLowerCase();
    if (q && !words.every(w => name.includes(w.text) || w.stats.some(st => (item.stats[st] ?? 0) > 0))) continue;
    if (f.maxPhase !== null && item.phase > f.maxPhase) continue;
    if (f.minIlvl !== null && item.ilvl < f.minIlvl) continue;
    if (f.maxIlvl !== null && item.ilvl > f.maxIlvl) continue;
    if (f.maxReqLvl !== null && (item.reqLvl ?? 0) > f.maxReqLvl) continue;
    if (faction && item.faction && item.faction !== faction) continue;
    if (f.qualities.length && !f.qualities.includes(item.quality)) continue;
    if (f.stats.length && !f.stats.every(st => (item.stats[st] ?? 0) > 0)) continue;
    if (item.sources.length && !item.sources.some(s => sources.has(s.kind) && !(s.kind === 'raid' && s.zoneId !== undefined && hiddenRaids.has(s.zoneId)))) continue;
    if (opts.maxCost != null && !((cost(item) ?? Infinity) <= opts.maxCost)) {
      overBudget++;
      continue;
    }
    out.push(item);
  }
  // Best for the spec needs its weights; without them, item level.
  const sort = opts.sort === 'score' && !opts.weights ? 'ilvl' : (opts.sort ?? 'ilvl');
  const scores = new Map<WowItem, number>();
  const score = (i: WowItem) => {
    let s = scores.get(i);
    if (s === undefined) scores.set(i, (s = itemScore(i, opts.weights!, opts.slotIndex)));
    return s;
  };
  // A stat search, in a default order: the most of those stats first.
  const amount = (i: WowItem) => queryStats.reduce((sum, st) => sum + (i.stats[st] ?? 0), 0);
  out.sort((a, b) =>
    queryStats.length && (sort === 'ilvl' || sort === 'score')
      ? amount(b) - amount(a) || (sort === 'score' ? score(b) - score(a) : 0) || b.ilvl - a.ilvl
      : sort === 'score'
      ? score(b) - score(a) || b.ilvl - a.ilvl
      : sort === 'dps'
      ? (b.dps ?? 0) - (a.dps ?? 0) || b.ilvl - a.ilvl
      : sort === 'price'
      ? // Cheapest first, those with no price last; at a price, the best for the spec.
        (cost(a) ?? Infinity) - (cost(b) ?? Infinity) || (opts.weights ? score(b) - score(a) : 0) || b.ilvl - a.ilvl
      : sort === 'name'
      ? a.name.localeCompare(b.name)
      : sort === 'quality'
        ? b.quality - a.quality || b.ilvl - a.ilvl
        : sort === 'reqLvl'
          ? (b.reqLvl ?? 0) - (a.reqLvl ?? 0) || b.ilvl - a.ilvl
          : b.ilvl - a.ilvl || b.quality - a.quality || a.name.localeCompare(b.name),
  );
  return { items: out.slice(0, opts.limit ?? 40), total: out.length, stats: mentioned, overBudget };
}

/** The raids items drop in, by name. */
export async function raidZones(): Promise<Array<{ id: number; name: string; phase: number }>> {
  return (await getItemDb()).core.raids;
}

export async function getEnchant(effectId: number): Promise<WowEnchant | undefined> {
  const { enchantsById } = await getItemDb();
  return enchantsById.get(effectId);
}

// Enchant stats arrive as a flat array indexed by the stat enum; convert to
// named, non-zero amounts for display.
export function enchantStatList(e: WowEnchant): ItemStats {
  const stats: ItemStats = {};
  (e.stats ?? []).forEach((v, i) => {
    const name = STAT_NAMES[String(i)];
    if (name && v) stats[name] = (stats[name] ?? 0) + v;
  });
  return stats;
}

/**
 * Stats for display, named as the upstream site shows them: spell damage and
 * healing of the same amount are one "Spell Power", and armor and bonus armor
 * are one "Armor". Order follows the stat list.
 */
export function displayStats(stats: ItemStats): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  const hp = stats['Healing Power'] ?? 0;
  const sd = stats['Spell Damage'] ?? 0;
  const spellPower = hp > 0 && sd > 0 && Math.round(hp) === Math.round(sd);
  const armor = (stats['Armor'] ?? 0) + (stats['Bonus Armor'] ?? 0);
  for (const [name, value] of Object.entries(stats)) {
    if (!value) continue;
    if (spellPower && name === 'Healing Power') continue;
    if (spellPower && name === 'Spell Damage') out.push(['Spell Power', value]);
    else if (name === 'Armor' || name === 'Bonus Armor') {
      if (!out.some(([n]) => n === 'Armor')) out.push(['Armor', armor]);
    } else out.push([name, value]);
  }
  return out;
}

/** "Spell Power +5 and Armor +32". */
export function formatStats(stats: ItemStats): string {
  const parts = displayStats(stats).map(([name, value]) => `${name} +${value}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : (parts[0] ?? '');
}

/**
 * The enchants that fit a slot and the item in it. An enchant's `type` is
 * the item type it goes on (extraTypes add more: armor kits, arcanums);
 * weapon enchants also say whether they need a two-hander, a shield or an
 * off-hand item.
 */
export async function enchantsForSlot(
  slotIndex: number,
  itemId?: number,
): Promise<Array<{ effectId: number; name: string; stats: ItemStats; itemId: number; spellId: number }>> {
  const { enchantsById, simItemsById } = await getItemDb();
  if (itemId) await loadItems([itemId]);
  const itemType = SLOT_ITEM_TYPES[slotIndex];
  const item = itemId ? simItemsById.get(itemId) : undefined;
  const fitsWeapon = (enchantType: number | undefined) => {
    const kind = enchantType ?? 0;
    if (item?.weaponType === 7) return kind === 2; // shield
    if (item?.weaponType === 5) return kind === 5; // held in off-hand
    if (item?.handType === 4) return kind === 0 || kind === 1 || (kind === 4 && item.weaponType === 8); // two-hander (staff)
    return kind === 0;
  };
  const out: Array<{ effectId: number; name: string; stats: ItemStats; itemId: number; spellId: number }> = [];
  for (const e of enchantsById.values()) {
    if (e.type !== itemType && !(e.extraTypes ?? []).includes(itemType)) continue;
    if (itemType === 13 && !fitsWeapon(e.enchantType)) continue;
    // Scopes go on bows, crossbows and guns only (not wands, relics or thrown).
    if (itemType === 14 && ![1, 2, 3].includes(item?.rangedWeaponType ?? 0)) continue;
    out.push({ effectId: e.effectId, name: e.name, stats: enchantStatList(e), itemId: e.itemId, spellId: e.spellId });
  }
  return out;
}
