// Well-known characters the import dialog offers at the top of its list, for
// anyone to copy, and the gear menu offers as "Top players" of their class.
// `name` is "first-last" as on the Armory. Each was checked against the
// Armory on 2026-12-15/16. The ranked ones are armorywowforever.com's gear
// score leaderboard (all regions) on 2026-12-15; the per-class extras come
// from outof.games and classicarmory.gg listings on 2026-12-16.

import type { Region, RulesetKey } from './types';

export interface FeaturedCharacter {
  name: string;
  region: Region;
  ruleset: RulesetKey;
  classId: number;
  group: 'Streamers' | 'Top gear score';
  /** Shown beside the name. */
  note?: string;
}

export const FEATURED_CHARACTERS: FeaturedCharacter[] = [
  { name: 'xaryu-forever', region: 'us', ruleset: 'pvp', classId: 8, group: 'Streamers', note: 'Xaryu' },
  { name: 'xaryu-rampage', region: 'eu', ruleset: 'pvp', classId: 8, group: 'Streamers', note: "Xaryu's EU alt" },
  { name: 'pikaboo-themove', region: 'us', ruleset: 'pvp', classId: 4, group: 'Streamers', note: 'Pikaboo' },
  { name: 'payo-old', region: 'us', ruleset: 'pvp', classId: 4, group: 'Streamers', note: 'Payo' },

  { name: 'maybe-problem', region: 'eu', ruleset: 'pvp', classId: 2, group: 'Top gear score', note: '#1 · 861 GS' },
  { name: 'windforce-one', region: 'eu', ruleset: 'pvp', classId: 2, group: 'Top gear score', note: '#2 · 856 GS' },
  { name: 'lockly-beefcake', region: 'us', ruleset: 'rp', classId: 7, group: 'Top gear score', note: '#3 · 856 GS' },
  { name: 'prisøncamp-employee', region: 'eu', ruleset: 'pve', classId: 1, group: 'Top gear score', note: '#4 · 856 GS' },
  { name: 'big-terrence', region: 'us', ruleset: 'rppvp', classId: 1, group: 'Top gear score', note: '#5 · 855 GS' },
  { name: 'blastinhos-tv', region: 'eu', ruleset: 'pvp', classId: 1, group: 'Top gear score', note: '#6 · 852 GS' },
  { name: 'rexx-one', region: 'eu', ruleset: 'pve', classId: 11, group: 'Top gear score', note: '#7 · 851 GS' },
  { name: 'anar-askr', region: 'eu', ruleset: 'pvp', classId: 1, group: 'Top gear score', note: '#8 · 850 GS' },
  { name: 'sonydigital-forever', region: 'us', ruleset: 'pvp', classId: 1, group: 'Top gear score', note: '#9 · 849 GS' },
  { name: 'nal-nal', region: 'eu', ruleset: 'pvp', classId: 9, group: 'Top gear score', note: '#10 · 849 GS' },

  // Classes the top 10 leaves out, or has one of.
  { name: 'noreck-ravenmere', region: 'eu', ruleset: 'pvp', classId: 8, group: 'Top gear score', note: 'Top Mage · 812 GS' },
  { name: 'chad-hancemnt', region: 'us', ruleset: 'rppvp', classId: 7, group: 'Top gear score', note: 'Top Shaman · 812 GS' },
  { name: 'ba-oom', region: 'us', ruleset: 'pvp', classId: 3, group: 'Top gear score', note: 'Top Hunter · 765 GS' },
  { name: 'yoey-hunt', region: 'us', ruleset: 'pvp', classId: 3, group: 'Top gear score', note: 'Hunter · ilvl 62' },
  { name: 'fengyike-du', region: 'us', ruleset: 'pve', classId: 5, group: 'Top gear score', note: 'Top Priest · 757 GS' },
  { name: 'light-pòwer', region: 'us', ruleset: 'pvp', classId: 5, group: 'Top gear score', note: 'Priest · PvP ranked' },
];
