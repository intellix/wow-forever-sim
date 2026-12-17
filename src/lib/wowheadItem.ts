// Items wowsims' database lacks (many of Forever's own quest rewards and
// low-level gear), read from Wowhead's Forever item data
// (wowhead.com/forever/item=<id>&xml) into the row the engine takes, with
// where it comes from as the site describes it.
//
// Only the item's own numbers come across: stats, armor, weapon damage and
// speed. Procs and on-use effects ("Chance on hit: …") aren't simulated.

import { STAT_NAMES, type ItemSource, type RawItem, type WowItem } from './wowDb';

// Wowhead's stat keys to the engine's Stat enum (proto/common.proto).
const STAT_KEYS: Record<string, number> = {
  str: 0,
  agi: 1,
  sta: 2,
  int: 3,
  splheal: 4,
  spldmg: 5,
  arcsplpwr: 6,
  firsplpwr: 7,
  frosplpwr: 8,
  holsplpwr: 9,
  natsplpwr: 10,
  shasplpwr: 11,
  splpen: 12,
  spi: 13,
  atkpwr: 14,
  rgdatkpwr: 15,
  feratkpwr: 16,
  hitrtng: 17,
  critstrkrtng: 18,
  hastertng: 19,
  armorpenrtng: 20,
  exprtng: 21,
  defrtng: 22,
  blockrtng: 23,
  blockamount: 24,
  dodgertng: 25,
  parryrtng: 26,
  armor: 27,
  armorbonus: 28,
  health: 29,
  mana: 30,
  manargn: 31,
  arcres: 32,
  firres: 33,
  frores: 34,
  natres: 35,
  shares: 36,
  healthrgn: 39,
};

// Wowhead's inventory slots to the engine's ItemType (shirts and tabards: none).
const ITEM_TYPES: Record<number, number> = {
  1: 1, // head
  2: 2, // neck
  3: 3, // shoulder
  5: 5, // chest
  20: 5, // robe
  6: 8, // waist
  7: 9, // legs
  8: 10, // feet
  9: 6, // wrist
  10: 7, // hands
  11: 11, // finger
  12: 12, // trinket
  16: 4, // back
  13: 13, // one-hand
  17: 13, // two-hand
  21: 13, // main hand
  22: 13, // off hand
  14: 13, // shield
  23: 13, // held in the off hand
  15: 14, // ranged (bows)
  25: 14, // thrown
  26: 14, // ranged (guns, crossbows, wands)
  28: 14, // relic
};

// Inventory slot to HandType: 1 main hand, 2 one hand, 3 off hand, 4 two hand.
const HAND_TYPES: Record<number, number> = { 13: 2, 17: 4, 21: 1, 22: 3, 14: 3, 23: 3 };

// Weapon subclasses (item class 2) to WeaponType and RangedWeaponType.
const WEAPON_TYPES: Record<number, number> = { 0: 1, 1: 1, 4: 4, 5: 4, 6: 6, 7: 9, 8: 9, 10: 8, 13: 3, 15: 2 };
const RANGED_TYPES: Record<number, number> = { 2: 1, 18: 2, 3: 3, 16: 4, 19: 5 };
// Relics (item class 4): libram, idol, totem.
const RELIC_TYPES: Record<number, number> = { 7: 7, 8: 6, 9: 8 };

// Forever's classes (Blizzard's ids, the engine's too); a class mask has a bit per id.
const CLASSES = [1, 2, 3, 4, 5, 7, 8, 9, 11];

// Wowhead's damage types (0 physical, 1 holy, 2 fire, 3 nature, 4 frost,
// 5 shadow, 6 arcane) to the engine's SpellSchool.
const SCHOOLS: Record<number, number> = { 1: 4, 2: 2, 3: 5, 4: 3, 5: 6, 6: 1 };

type Json = Record<string, unknown>;

function cdata(xml: string, tag: string): Json {
  const m = xml.match(new RegExp(`<${tag}><!\\[CDATA\\[([\\s\\S]*?)\\]\\]></${tag}>`));
  if (!m) return {};
  try {
    return JSON.parse(`{${m[1]}}`) as Json;
  } catch {
    return {};
  }
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

// Wowhead's source codes, with its sourcemore rows (n: the quest's, npc's or
// recipe's name).
function sourcesOf(json: Json): ItemSource[] {
  const codes = (json.source as number[] | undefined) ?? [];
  const more = (json.sourcemore as Array<{ n?: string }> | undefined) ?? [];
  return codes.flatMap((code, i): ItemSource[] => {
    const name = more[i]?.n;
    switch (code) {
      case 1:
        return [{ kind: 'crafted', label: name ? `Crafted · ${name}` : 'Crafted' }];
      case 2:
        return [{ kind: 'world', label: name ? `Drop · ${name}` : 'World drop' }];
      case 3:
        return [{ kind: 'pvp', label: 'PvP' }];
      case 4:
        return [{ kind: 'quest', label: name ? `Quest · ${name}` : 'Quest' }];
      case 5:
        return [{ kind: 'soldBy', label: name ? `Sold by ${name}` : 'Sold by a vendor' }];
      default:
        return [];
    }
  });
}

/** An item from Wowhead's XML, as the engine takes it plus its sources; null if it isn't gear. */
export function wowheadToRaw(xml: string): (RawItem & { sources: ItemSource[] }) | null {
  const id = Number(xml.match(/<item id="(\d+)"/)?.[1]);
  if (!id) return null;
  const json = cdata(xml, 'json');
  const equip = cdata(xml, 'jsonEquip');
  const slot = num(json.slot);
  const type = ITEM_TYPES[slot];
  if (!type) return null;
  const itemClass = num(json.classs);
  const subclass = num(json.subclass);

  const stats: Record<string, number> = {};
  for (const [key, stat] of Object.entries(STAT_KEYS)) {
    const v = num(equip[key]);
    if (v) stats[stat] = v;
  }
  // Attack power counts for ranged attacks too (rgdatkpwr: ranged alone).
  const attackPower = num(equip.atkpwr);
  if (attackPower) stats[15] = (stats[15] ?? 0) + attackPower;
  // Spell power is damage and healing both.
  const spellPower = num(equip.splpwr);
  if (spellPower) {
    stats[5] = (stats[5] ?? 0) + spellPower;
    stats[4] = (stats[4] ?? 0) + spellPower;
  }

  const weapon = itemClass === 2;
  const tier: NonNullable<RawItem['scalingOptions']>[string] & Json = { ilvl: num(json.level), stats };
  if (weapon && equip.dmgmax1) {
    tier.weaponDamageMin = Math.round(num(equip.dmgmin1));
    tier.weaponDamageMax = Math.round(num(equip.dmgmax1));
  }
  const classes = num(json.reqclass);
  const classAllowlist = classes ? CLASSES.filter(c => classes & (1 << (c - 1))) : [];

  const raw: RawItem & { sources: ItemSource[] } = {
    id,
    name: String(json.name ?? '').replace(/^\d/, '') || `Item ${id}`,
    icon: xml.match(/<icon[^>]*>([^<]+)<\/icon>/)?.[1] ?? '',
    type,
    quality: num(json.quality),
    phase: 1,
    scalingOptions: { '0': tier },
    sources: sourcesOf(json),
  };
  if (itemClass === 4 && subclass >= 1 && subclass <= 4) raw.armorType = subclass;
  // Cloaks are cloth.
  if (slot === 16) raw.armorType = 1;
  if (HAND_TYPES[slot]) raw.handType = HAND_TYPES[slot];
  if (weapon && type === 13 && WEAPON_TYPES[subclass]) raw.weaponType = WEAPON_TYPES[subclass];
  if (slot === 14) raw.weaponType = 7;
  if (slot === 23) raw.weaponType = 5;
  if (weapon && type === 14 && RANGED_TYPES[subclass]) raw.rangedWeaponType = RANGED_TYPES[subclass];
  if (itemClass === 4 && RELIC_TYPES[subclass]) raw.rangedWeaponType = RELIC_TYPES[subclass];
  if (weapon && equip.speed) raw.weaponSpeed = num(equip.speed);
  if (weapon && SCHOOLS[num(equip.dmgtype1)]) raw.spellSchool = SCHOOLS[num(equip.dmgtype1)];
  if (num(json.reqlevel)) raw.reqLvl = num(json.reqlevel);
  if (classAllowlist.length) raw.classAllowlist = classAllowlist;
  return raw;
}

/** An item from Wowhead's XML as the site's item files have it (scripts/split-db.mjs): shown, and the engine's row. */
export function wowheadItem(xml: string): { item: WowItem; sim: RawItem } | null {
  const raw = wowheadToRaw(xml);
  if (!raw) return null;
  const { sources, ...sim } = raw;
  const tier = sim.scalingOptions!['0'];
  const stats: WowItem['stats'] = {};
  for (const [k, v] of Object.entries(tier.stats ?? {})) if (STAT_NAMES[k]) stats[STAT_NAMES[k]] = v;
  const item: WowItem = {
    id: sim.id,
    name: sim.name,
    ...(sim.icon ? { icon: sim.icon } : {}),
    type: sim.type,
    armorType: sim.armorType ?? 0,
    phase: 1,
    quality: sim.quality,
    ...(sim.classAllowlist ? { classAllowlist: sim.classAllowlist } : {}),
    ilvl: tier.ilvl ?? 0,
    stats,
    ...(sim.reqLvl ? { reqLvl: sim.reqLvl } : {}),
    ...(sim.handType ? { handType: sim.handType } : {}),
    ...(sim.weaponType ? { weaponType: sim.weaponType } : {}),
    ...(sim.rangedWeaponType ? { rangedWeaponType: sim.rangedWeaponType } : {}),
    ...(tier.weaponDamageMax && sim.weaponSpeed ? { dps: Math.round((((tier.weaponDamageMin ?? 0) + tier.weaponDamageMax) / 2 / sim.weaponSpeed) * 10) / 10 } : {}),
    sources,
  };
  return { item, sim };
}
