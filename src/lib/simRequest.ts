// Builds RaidSimRequest JSON for the official engine, in protojson field
// names (camelCase). Each spec's defaults (timings, spec options, tanking)
// are wowsims.com/forever's own (specs.ts), so numbers compare with theirs.

import type { BuildConfig, SimSettings } from './types';
import { PROFESSIONS, simSettingsOf } from './types';
import { getItemDb, loadItems, type CoreDb, type RawItem, type WowEnchant } from './wowDb';
import { normalizeRotation, rotationToApl, rotationIsEmpty } from './rotation';
import { DEFAULT_ENCOUNTER, loadSpecPresets, rotationForTalents, specDefaults, specOf } from './specs';

export const API_VERSION = 4; // proto common.proto current_version_number

// The engine's Race enum, keyed by the Armory's race name without spaces
// ("Night Elf" → NightElf). Forever adds the two Skyborne races.
const RACES = new Set(['BloodElf', 'Dwarf', 'Gnome', 'Human', 'NightElf', 'Orc', 'Tauren', 'Troll', 'Undead', 'HighOrderSkyborne', 'WindshaperSkyborne']);
const raceEnum = (name: string) => {
  const key = name.replace(/[\s'-]/g, '');
  return RACES.has(key) ? `Race${key}` : 'RaceUnknown';
};

// The engine's Profession enum (plain names); anything else is left out.
const professionEnum = (name: string | undefined) => {
  const key = (name ?? '').trim().replace(/^\w/, c => c.toUpperCase());
  return PROFESSIONS.includes(key) ? key : undefined;
};

const CLASSES: Record<number, string> = {
  1: 'ClassWarrior',
  2: 'ClassPaladin',
  3: 'ClassHunter',
  4: 'ClassRogue',
  5: 'ClassPriest',
  7: 'ClassShaman',
  8: 'ClassMage',
  9: 'ClassWarlock',
  11: 'ClassDruid',
};

/** The rotation preset name a build uses: its chosen one, else the one for its talents. */
export async function rotationKeyOf(config: BuildConfig): Promise<string | undefined> {
  const spec = specOf(config);
  if (!spec) return undefined;
  const presets = await loadSpecPresets(spec.key);
  if (config.rotationKey && presets.rotations.some(r => r.name === config.rotationKey)) return config.rotationKey;
  return rotationForTalents(presets, specDefaults(spec.key), config.talents);
}

/** A spec's rotation preset as the engine's APLRotation JSON (TypeSimple for the built-in ones). */
export async function loadRotationPreset(config: BuildConfig): Promise<Record<string, any>> {
  const spec = specOf(config);
  if (!spec) return { type: 'TypeAuto' };
  const presets = await loadSpecPresets(spec.key);
  const key = await rotationKeyOf(config);
  return presets.rotations.find(r => r.name === key)?.rotation ?? { type: 'TypeAuto' };
}

export interface EngineSimOptions {
  iterations: number;
}

// The deployed engine binary ships without item data (the upstream builds it
// with an optional build tag), so every request must carry definitions for the
// items, enchants and consumables it references — same as the upstream UI's
// Gear.toDatabase(). The engine's JSON parser rejects unknown fields, so we
// map the UI database's rows down to exactly the fields the engine protos
// declare.
function itemToSimItem(i: RawItem): Record<string, unknown> {
  return {
    id: i.id,
    name: i.name,
    type: i.type,
    ...(i.armorType !== undefined ? { armorType: i.armorType } : {}),
    ...(i.weaponType !== undefined ? { weaponType: i.weaponType } : {}),
    ...(i.handType !== undefined ? { handType: i.handType } : {}),
    ...(i.rangedWeaponType !== undefined ? { rangedWeaponType: i.rangedWeaponType } : {}),
    ...(i.qualityModifier !== undefined ? { qualityModifier: i.qualityModifier } : {}),
    ...(i.weaponSpeed !== undefined ? { weaponSpeed: i.weaponSpeed } : {}),
    ...(i.setName !== undefined ? { setName: i.setName } : {}),
    ...(i.setId !== undefined ? { setId: i.setId } : {}),
    ...(i.scalingOptions !== undefined ? { scalingOptions: i.scalingOptions } : {}),
    ...(i.itemEffects !== undefined ? { itemEffects: i.itemEffects } : {}),
    ...(i.limitCategory !== undefined ? { limitCategory: i.limitCategory } : {}),
    ...(i.unique !== undefined ? { unique: i.unique } : {}),
    ...(i.pseudoStats !== undefined ? { pseudoStats: i.pseudoStats } : {}),
    ...(i.classAllowlist !== undefined ? { classAllowlist: i.classAllowlist } : {}),
    ...(i.spellSchool !== undefined ? { spellSchool: i.spellSchool } : {}),
  };
}

function enchantToSimEnchant(e: WowEnchant): Record<string, unknown> {
  return {
    effectId: e.effectId,
    name: e.name,
    type: e.type,
    // The engine takes the shape its data has: unitStats from wowsims v1.0.94 on, stats and pseudoStats before.
    ...(e.unitStats ? { unitStats: e.unitStats } : { stats: e.stats }),
    ...(e.enchantEffects !== undefined ? { enchantEffects: e.enchantEffects } : {}),
    ...(e.enchantType !== undefined ? { enchantType: e.enchantType } : {}),
    ...(e.extraTypes !== undefined ? { extraTypes: e.extraTypes } : {}),
    ...(!e.unitStats && e.pseudoStats !== undefined ? { pseudoStats: e.pseudoStats } : {}),
    ...(e.weaponDamage !== undefined ? { weaponDamage: e.weaponDamage } : {}),
    ...(e.procKind !== undefined ? { procKind: e.procKind } : {}),
  };
}

// The engine needs the full consumable row for anything the ConsumesSpec
// references ("consumable X states no on-use row" otherwise). Rows pass
// through verbatim: they come straight from the same db.json the engine's
// own database ships with.
function consumableToSimRow(c: unknown): unknown {
  return c;
}

async function buildSimDatabase(config: BuildConfig, settings: SimSettings): Promise<Record<string, unknown>> {
  const { core, simItemsById } = await getItemDb();
  const entries = config.gear.filter((e): e is NonNullable<typeof e> => !!e);
  const itemIds = [...new Set(entries.map(e => e.id))];
  const enchantIds = [...new Set(entries.flatMap(e => (e.enchant ? [e.enchant] : [])))];
  await loadItems(itemIds);
  const usedItems = itemIds.map(id => simItemsById.get(id)).filter(i => i);
  // Every ilvl variant an equipped item could have needs its rand-prop-points row.
  const ilvls = new Set(
    usedItems.flatMap(i => Object.values(i!.scalingOptions ?? {}).map(s => s.ilvl ?? 0)),
  );
  const used = usedConsumables(settings, core);
  return {
    items: usedItems.map(i => itemToSimItem(i!)),
    enchants: core.enchants.filter(e => enchantIds.includes(e.effectId)).map(enchantToSimEnchant),
    randomSuffixes: [],
    itemEffectRandPropPoints: core.itemEffectRandPropPoints.filter(r => ilvls.has(r.ilvl)),
    consumables: used.map(consumableToSimRow),
    spellEffects: [],
  };
}

/** Every consumable item the settings use. */
export function consumableIds(s: SimSettings): number[] {
  return [
    s.flaskId,
    ...(s.elixirIds ?? []),
    s.foodId,
    s.offensivePotId,
    s.resourcePotId,
    s.defensivePotId,
    s.conjuredId,
    s.explosiveId,
    s.scrollId,
    ...(s.extraIds ?? []),
    s.mhImbueId,
    s.ohImbueId,
    s.mhWeaponImbueId,
    s.ohWeaponImbueId,
  ].filter(Boolean);
}

// The consumable db rows the configured ConsumesSpec needs, resolved from
// the raw database (ids only on the wire would be rejected by the engine).
function usedConsumables(settings: SimSettings, core: CoreDb): unknown[] {
  const wanted = consumableIds(settings);
  return core.consumables.filter(c => wanted.includes((c as { id: number }).id));
}

export async function buildRaidSimRequest(config: BuildConfig, opts: EngineSimOptions): Promise<unknown> {
  const settings = withDefaults(config);
  const spec = specOf(config);
  const defaults = spec ? specDefaults(spec.key) : undefined;
  const tank = spec?.role === 'tank';

  const consumablesSpec: Record<string, unknown> = {};
  for (const key of [
    'flaskId',
    'foodId',
    'conjuredId',
    'explosiveId',
    'offensivePotId',
    'resourcePotId',
    'defensivePotId',
    'mhImbueId',
    'ohImbueId',
    'mhWeaponImbueId',
    'ohWeaponImbueId',
  ] as const) {
    if (settings[key]) consumablesSpec[key] = settings[key];
  }
  if (settings.elixirIds?.length) consumablesSpec.elixirIds = settings.elixirIds;
  // The engine has no scroll field: scrolls go with the other extra consumables.
  const extraIds = [...(settings.extraIds ?? []), ...(settings.scrollId ? [settings.scrollId] : [])];
  if (extraIds.length) consumablesSpec.extraIds = extraIds;

  const player: Record<string, unknown> = {
    name: 'Player',
    race: raceEnum(config.race),
    // Timings, distance and (for tanks) facing and incoming healing; the
    // character's own race and professions win over the spec's.
    ...Object.fromEntries(Object.entries(defaults?.player ?? {}).filter(([k]) => !['race', 'profession1', 'profession2'].includes(k))),
    ...(tank ? { inFrontOfTarget: true } : {}),
    ...(professionEnum(config.profession1) ? { profession1: professionEnum(config.profession1) } : {}),
    ...(professionEnum(config.profession2) ? { profession2: professionEnum(config.profession2) } : {}),
    class: CLASSES[config.classId] ?? 'ClassUnknown',
    equipment: {
      items: config.gear.map(entry =>
        entry ? { id: entry.id, ...(entry.enchant ? { enchant: entry.enchant } : {}) } : {},
      ),
    },
    talentsString: config.talents,
    cooldowns: { cooldowns: [] },
    // Individual buffs (blessings, innervates…) ride on the player itself.
    buffs: settings.individualBuffs,
    ...(spec ? { [spec.field]: { options: defaults?.specOptions ?? {} } } : {}),
    // A user-built rotation wins; otherwise fall back to the chosen preset.
    rotation: await rotationOrPreset(config),
    database: await buildSimDatabase(config, settings),
    ...(Object.keys(consumablesSpec).length ? { consumables: consumablesSpec } : {}),
  };

  return {
    raid: {
      parties: [{ players: [player], buffs: settings.partyBuffs }],
      buffs: settings.raidBuffs,
      debuffs: settings.debuffs,
      // A tank is the one the boss attacks.
      ...(tank ? { tanks: [{ type: 'Player', index: 0 }] } : {}),
    },
    // wowsims.com's default raid target (its armor, its swing for tanks);
    // a spec whose talents care sets the mob type.
    encounter: {
      ...DEFAULT_ENCOUNTER,
      apiVersion: API_VERSION,
      duration: settings.fightLengthSec,
      durationVariation: settings.fightLengthVariation,
      targets: DEFAULT_ENCOUNTER.targets.map(t => ({ ...t, level: settings.targetLevel, ...(defaults?.mobType ? { mobType: defaults.mobType } : {}) })),
    },
    simOptions: { iterations: opts.iterations, randomSeed: 12345 },
    type: 'SimTypeIndividual',
  };
}

export const withDefaults = simSettingsOf;

// The rotation to send: the user's built rules when they exist, otherwise
// the official preset named by rotationKey.
async function rotationOrPreset(config: BuildConfig): Promise<unknown> {
  const custom = normalizeRotation(config.rotation);
  if (!rotationIsEmpty(custom)) return rotationToApl(custom);
  return loadRotationPreset(config);
}
