// Character import from the WoW Forever Armory worker, fetched server-side
// (the upstream only serves known origins, so browsers can't call it
// directly), plus the preset gear/talent data the site ships, so guild
// members can layer presets onto their own characters.

import { server$ } from '@qwik.dev/router';
import type { ArmoryCharacter, BuildConfig, GearEntry, Region, RulesetKey } from './types';
import { REGIONS, RULESETS, SLOTS } from './types';
import { loadSpecPresets, specOf } from './specs';
import { cached } from '~/server/cache';

const ARMORY_UPSTREAM = 'https://wowsims-armory.wowsimulators.workers.dev';
// Names like Hylobatidea-Monkey: letters, apostrophes, hyphens.
const SAFE_NAME = /^[\p{L}'-]+$/u;

export interface ArmoryLookup {
  region: Region;
  name: string; // 'First-Last'
  ruleset?: RulesetKey;
}

// Reads a character as typed (`Lucenia Stormsong`, `Lucenia-Stormsong`), with
// an optional ruleset suffix, or an Armory page URL, which carries the region.
export function parseCharacterName(
  input: string,
): { name: string; region?: Region; ruleset?: RulesetKey } | null {
  const page = input.match(/\/forever\/([a-z]{2})\/armory\/character\/([^/?#]+)/i);
  const region = page?.[1].toLowerCase() as Region | undefined;
  if (region && !['us', 'eu', 'kr', 'tw'].includes(region)) return null;
  let typed = input;
  if (page) {
    try {
      typed = decodeURIComponent(page[2]);
    } catch {
      return null;
    }
  }
  const parts = typed.trim().split(/[\s-]+/).filter(Boolean);
  if (parts.length < 2 || parts.length > 3) return null;
  const ruleset =
    parts[2] && RULESETS.find(r => r.key.toLowerCase() === parts[2].toLowerCase() || r.label.toLowerCase() === parts[2].toLowerCase())?.key;
  return { name: parts.slice(0, 2).join('-'), ...(region ? { region } : {}), ...(ruleset ? { ruleset } : {}) };
}

/** A character in a link: `first-last`, then optionally its region and ruleset (`-eu-pvp`). */
export interface CharacterLink {
  name: string;
  region?: Region;
  ruleset?: RulesetKey;
}

/**
 * Reads the characters a page path names: comma-separated `first-last`
 * links, lowercase with dashes, each optionally ending in a region and/or
 * a ruleset (`inquisitor-dave-eu-pvp`). Unreadable ones are skipped.
 */
export function parseCharacterLinks(path: string | undefined): CharacterLink[] {
  let text = path ?? '';
  try {
    text = decodeURIComponent(text);
  } catch {
    return [];
  }
  return text
    .split(',')
    .map(part => {
      const tokens = part.trim().toLowerCase().split('-').filter(Boolean);
      let region: Region | undefined;
      let ruleset: RulesetKey | undefined;
      // Suffixes from the end, in either order.
      while (tokens.length > 2) {
        const last = tokens[tokens.length - 1];
        const rs = RULESETS.find(r => r.key === last)?.key;
        if (!region && (REGIONS as readonly string[]).includes(last)) region = last as Region;
        else if (!ruleset && rs) ruleset = rs;
        else break;
        tokens.pop();
      }
      if (tokens.length !== 2 || !tokens.every(t => SAFE_NAME.test(t))) return null;
      return { name: tokens.join('-'), ...(region ? { region } : {}), ...(ruleset ? { ruleset } : {}) };
    })
    .filter((c): c is CharacterLink => c !== null);
}

/** A character's link: the name, plus its region and ruleset unless US and PvE. */
export function characterLink(c: { name: string; region: string; ruleset: string }): string {
  return [c.name.toLowerCase(), c.region !== 'us' ? c.region : '', c.ruleset !== 'pve' ? c.ruleset : ''].filter(Boolean).join('-');
}

/** Whether a link names this character (region and ruleset only when the link gives them). */
export const linkMatches = (link: CharacterLink, c: { name: string; region: string; ruleset: string }) =>
  link.name === c.name.toLowerCase() && (!link.region || link.region === c.region) && (!link.ruleset || link.ruleset === c.ruleset);

const ARMORY_SLOTS: Record<string, number> = {
  HEAD: 0,
  NECK: 1,
  SHOULDER: 2,
  BACK: 3,
  CHEST: 4,
  WRIST: 5,
  HANDS: 6,
  WAIST: 7,
  LEGS: 8,
  FEET: 9,
  FINGER_1: 10,
  FINGER_2: 11,
  TRINKET_1: 12,
  TRINKET_2: 13,
  MAIN_HAND: 14,
  OFF_HAND: 15,
  RANGED: 16,
};

export interface ImportResult {
  character: ArmoryCharacter;
  config: BuildConfig;
  missingItems: number[];
  missingEnchants: number[];
}

// Runs on the server: validates the lookup and forwards only this one
// request shape to the upstream Armory worker.
const armoryLookup = server$(async (region: string, name: string): Promise<{ status: number; body: unknown }> => {
  if (!(REGIONS as readonly string[]).includes(region)) return { status: 400, body: { error: 'Invalid region' } };
  if (!SAFE_NAME.test(name) || name.length > 32) return { status: 400, body: { error: 'Invalid character name' } };
  // Cached for 5 minutes, so reloading a character link (or a guild all
  // opening it) asks the Armory once. Its own failures aren't kept.
  try {
    return await cached(`armory:${region}:${name.toLowerCase()}`, 300, async () => {
      const upstream = await fetch(`${ARMORY_UPSTREAM}/character/${region}/${encodeURIComponent(name)}`, {
        headers: { Accept: 'application/json' },
      });
      if (upstream.status >= 500 || upstream.status === 429) throw new Error(`Armory HTTP ${upstream.status}`);
      return { status: upstream.status, body: await upstream.json().catch(() => null) };
    });
  } catch {
    return { status: 502, body: { error: 'Armory lookup failed' } };
  }
});

export async function fetchArmoryCharacter(lookup: ArmoryLookup): Promise<ArmoryCharacter> {
  let response: { status: number; body: unknown };
  try {
    response = await armoryLookup(lookup.region, lookup.name);
  } catch {
    throw new Error(`Could not reach the Armory service. Check your connection and try again.`);
  }
  if (response.status === 404) {
    throw new Error(`Character "${lookup.name.replace('-', ' ')}" was not found in ${lookup.region.toUpperCase()}.`);
  }
  if (response.status < 200 || response.status >= 300) {
    const body = response.body as { error?: string } | null;
    throw new Error(body?.error ? `Armory lookup failed: ${body.error}` : `Armory lookup failed (HTTP ${response.status}).`);
  }
  return response.body as ArmoryCharacter;
}

export function armoryToConfig(character: ArmoryCharacter, itemExists: (id: number) => boolean): ImportResult {
  const gear: Array<GearEntry | null> = SLOTS.map(() => null);
  const missingItems: number[] = [];
  const missingEnchants: number[] = [];

  const slotted = character.items
    .filter(item => item.slot in ARMORY_SLOTS)
    .sort((a, b) => ARMORY_SLOTS[a.slot] - ARMORY_SLOTS[b.slot]);

  const mainHandMissing = slotted.some(item => item.slot === 'MAIN_HAND' && !itemExists(item.id));

  for (const item of slotted) {
    if (!itemExists(item.id) || (item.slot === 'OFF_HAND' && mainHandMissing)) {
      missingItems.push(item.id);
      continue;
    }
    const entry: GearEntry = { id: item.id };
    if (item.enchant) entry.enchant = item.enchant;
    gear[ARMORY_SLOTS[item.slot]] = entry;
  }

  return {
    character,
    config: {
      gear,
      talents: '',
      level: character.level,
      race: character.raceName,
      classId: character.classId,
      profession1: character.professions[0],
      profession2: character.professions[1],
    },
    missingItems,
    missingEnchants,
  };
}

// --- Presets (gear sets + talents per spec, from wowsims.com — see specs.ts) ---

export interface GearPreset {
  key: string;
  spec: string; // the set's group, e.g. 'Fire' or 'Turret'
  label: string; // e.g. 'Preraid'
  items: Array<GearEntry | null>;
  /** Its weapon's icon and average item level, worked out ahead (scripts/extract-presets.mjs). */
  icon?: string;
  ilvl?: number;
}

export interface TalentPreset {
  key: string;
  spec: string;
  label: string;
  talents: string;
}

type SpecOfInput = Pick<BuildConfig, 'classId' | 'talents' | 'spec'>;

export async function loadGearPresets(config: SpecOfInput): Promise<GearPreset[]> {
  const spec = specOf(config);
  if (!spec) return [];
  const { gear } = await loadSpecPresets(spec.key);
  return gear.map((g, i) => ({ key: `${spec.key}-${i}`, spec: g.group ?? '', label: g.name, items: g.items, icon: g.icon, ilvl: g.ilvl }));
}

export async function loadTalentPresets(config: SpecOfInput): Promise<TalentPreset[]> {
  const spec = specOf(config);
  if (!spec) return [];
  const { talents } = await loadSpecPresets(spec.key);
  return talents.map((t, i) => ({ key: `${spec.key}-${i}`, spec: spec.name, label: t.name, talents: t.talents }));
}
