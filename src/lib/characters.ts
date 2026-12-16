// Characters this browser knows: the region and ruleset last imported with,
// the last few imports, and the featured list, offered by the import dialog
// and the command palette.

import { FEATURED_CHARACTERS } from './featured';
import { REGIONS, RULESETS, type Region, type RulesetKey } from './types';

const LAST_IMPORT_KEY = 'guildforge.lastImport';
const RECENT_KEY = 'guildforge.recentImports';

export interface KnownCharacter {
  name: string;
  region: Region;
  ruleset: RulesetKey;
  group: 'Streamers' | 'Top gear score' | 'Recently imported';
  classId?: number;
  detail?: string;
}

export function loadLastImport(): { region?: Region; ruleset?: RulesetKey } {
  try {
    const saved = JSON.parse(localStorage.getItem(LAST_IMPORT_KEY) ?? '{}');
    return {
      region: REGIONS.includes(saved.region) ? saved.region : undefined,
      ruleset: RULESETS.some(r => r.key === saved.ruleset) ? saved.ruleset : undefined,
    };
  } catch {
    return {};
  }
}

export function loadRecent(): KnownCharacter[] {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as KnownCharacter[];
    return Array.isArray(list) ? list.filter(r => r && typeof r.name === 'string').map(r => ({ ...r, group: 'Recently imported' as const })) : [];
  } catch {
    return [];
  }
}

/** Remembers an import: its region and ruleset for next time, and the character among the recent ones. */
export function rememberImport(entry: Omit<KnownCharacter, 'group'>) {
  try {
    localStorage.setItem(LAST_IMPORT_KEY, JSON.stringify({ region: entry.region, ruleset: entry.ruleset }));
    const same = (r: KnownCharacter) => characterKey(r) === characterKey(entry);
    localStorage.setItem(RECENT_KEY, JSON.stringify([{ ...entry, group: 'Recently imported' }, ...loadRecent().filter(r => !same(r))].slice(0, 8)));
  } catch {
    // not remembered this time
  }
}

export const characterKey = (c: Pick<KnownCharacter, 'name' | 'region' | 'ruleset'>) => `${c.name.toLowerCase()}|${c.region}|${c.ruleset}`;
export const rulesetLabel = (key: string) => RULESETS.find(r => r.key === key)?.label ?? key;

/** Featured characters, then recent imports, each once, whose name contains `query` (spaces or dashes alike). */
export function knownCharacters(recent: KnownCharacter[], query = ''): KnownCharacter[] {
  const q = query.trim().toLowerCase().replace(/[\s-]+/g, ' ');
  const seen = new Set<string>();
  // Your own recent imports first, then the well-known players.
  return [
    ...recent,
    ...FEATURED_CHARACTERS.map((f): KnownCharacter => ({ name: f.name, region: f.region, ruleset: f.ruleset, group: f.group, classId: f.classId, detail: f.note })),
  ].filter(c => {
    const key = characterKey(c);
    if (seen.has(key)) return false;
    seen.add(key);
    return !q || c.name.toLowerCase().replace(/-/g, ' ').includes(q);
  });
}
