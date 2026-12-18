// The open-character workspace: one tab per character, each with its own
// gear, talents, timeline and sim result. Switching tabs never loses the
// other character's work. Shared through context as a single Qwik store.

import { createContextId, type NoSerialize, type Signal } from '@qwik.dev/core';
import type { BuildConfig, Region, SimRunSummary } from './types';
import type { ImportResult } from './wowClient';
import { CLASS_NAMES, DEFAULT_SIM_SETTINGS, defaultSimSettings } from './types';
import { loadSpecPresets, specDefaults, specInfo, specOf, specsOfClass } from './specs';
import { baselineRun, encounterKey, encounterLabel, previousComparable } from './runs';
import type { SimOptions, SimResult } from './simEngine';
import type { ItemDb } from './wowDb';

export type ImportedBuild = Pick<BuildConfig, 'gear' | 'talents'> & { otherTalents?: string };

export interface WorkspaceTab {
  key: string;
  config: BuildConfig;
  /** As imported: the gear, the talents, and the other spec's talents (dual spec). */
  imported: ImportedBuild | null;
  /** When the Armory's data was from: the character's last logout (ms). */
  armoryAsOf?: number;
  characterName: string;
  region: string;
  ruleset: string;
  buildName: string;
  runs: SimRunSummary[];
  activeRunId: string | null;
  /** The result the Simulation panel shows: the latest run's, or a fresh one. */
  simResult: SimResult | null;
  /** The saved run simResult belongs to (null when it couldn't be saved). */
  simResultRunId: string | null;
}

export interface WorkspaceState {
  tabs: WorkspaceTab[];
  activeKey: string | null;
  simOptions: SimOptions;
  sim: SimRunState;
  error: string | null;
  showImport: boolean;
  /** The class picker a blank build starts from. */
  showBlank: boolean;
  /** The command palette (⌘K): items, characters to import, actions. */
  showPalette: boolean;
  /** False until this browser's saved tabs are loaded (never on the server). */
  restored: boolean;
  /** Where the visitor most likely plays (src/server/region.ts): new builds' and imports' region. */
  homeRegion: Region;
  /** Asks the Simulation panel to simulate (the header's Simulate): counts up. */
  simRequests: number;
  /** Whether the Simulation panel's own Simulate button is on screen (the header's then stays hidden). */
  simButtonInView: boolean;
}

// The simulation in flight (one at a time, across tabs).
export interface SimRunState {
  busy: boolean;
  /** 'loading' while the engine starts (first run only), then 'running'. */
  phase: 'loading' | 'running';
  progress: number; // 0..100
  liveDps: number | null;
  startedAt: number; // ms, when the engine began iterating
  done: number;
  total: number;
}

 /**
 * What a tab's DPS headline says (the Simulation panel's, the header's): the
 * result shown, where it sits on the timeline, and its change from the
 * previous run of the same encounter.
 */
export function tabHeadline(tab: WorkspaceTab, sim: SimRunState) {
  const busy = sim.busy;
  const result = tab.simResult;
  // The baseline isn't a result until it's simulated.
  const lastSimIdx = tab.runs.map(r => !r.pending).lastIndexOf(true);
  const latest = lastSimIdx >= 0 ? tab.runs[lastSimIdx] : null;
  // Headline: the fresh or stored result, else the latest run's numbers (runs
  // saved before results were stored have no breakdown).
  const shown = result ?? latest;
  // Where the shown result sits in the timeline (runs.length: not saved).
  const shownIdx = result ? (tab.simResultRunId ? tab.runs.findIndex(r => r.id === tab.simResultRunId) : tab.runs.length) : lastSimIdx;
  const shownRun = shownIdx >= 0 ? tab.runs[shownIdx] : undefined;
  const shownEncounter = result?.encounter ?? (shownRun ? { key: encounterKey(shownRun.config), label: encounterLabel(shownRun.config) } : null);
  // "vs previous run" only compares against a run of the same encounter: a
  // 2-minute and a 3-minute fight differ in DPS with nothing else changed.
  const compareTo = shownEncounter ? previousComparable(tab.runs, shownEncounter.key, shownIdx) : null;
  // Until the first estimate arrives, keep the previous number (dimmed).
  const headlineDps = busy ? (sim.liveDps ?? shown?.dps ?? null) : (shown?.dps ?? null);
  // Only the finished result is compared: the live estimate wobbles by a DPS
  // or two each batch, which made the comparison flicker.
  const dpsDelta = !busy && headlineDps !== null && compareTo ? headlineDps - compareTo.dps : null;
  return { result, latest, lastSimIdx, shown, shownIdx, shownRun, shownEncounter, compareTo, headlineDps, dpsDelta };
}

export const IDLE_SIM: SimRunState = { busy: false, phase: 'loading', progress: 0, liveDps: null, startedAt: 0, done: 0, total: 0 };

export const WorkspaceContext = createContextId<WorkspaceState>('guild-forge.workspace');

// The item database (several MB) is loaded in the browser only, never
// serialized into the page.
export const ItemDbContext = createContextId<Signal<NoSerialize<ItemDb> | undefined>>('guild-forge.item-db');

// Bumped when spell names arrive from outside the item database, so names re-render.
export const NamesVersionContext = createContextId<Signal<number>>('guild-forge.names-version');

// The gear stat being pointed at in the Simulation panel ("Spell Damage"):
// the gear slots that give it light up.
export const HoverStatContext = createContextId<Signal<string | null>>('guild-forge.hover-stat');

export const emptyConfig = (): BuildConfig => ({
  gear: Array(17).fill(null),
  talents: '',
  level: 60,
  race: '',
  classId: 8,
  spec: 'SpecMage',
  simSettings: { ...DEFAULT_SIM_SETTINGS },
  rotation: { version: 2, prepull: [], priority: [] },
});

/**
 * A character's config with its spec settled: the spec its talents point to,
 * that spec's wowsims defaults, and the preset rotation that goes with the
 * talents (rotationKey unset). Used on import and on a spec switch.
 */
export function withSpec(config: BuildConfig, specKey?: string): BuildConfig {
  const spec = specOf({ ...config, spec: specKey ?? config.spec });
  if (!spec) return config;
  const encounter = config.simSettings
    ? { fightLengthSec: config.simSettings.fightLengthSec, fightLengthVariation: config.simSettings.fightLengthVariation, targetLevel: config.simSettings.targetLevel }
    : {};
  return {
    ...config,
    spec: spec.key,
    simSettings: { ...defaultSimSettings(spec.key), ...encounter },
    rotationKey: undefined,
  };
}

// A race the class can be, for a blank build: the spec's default, else a common one.
const CLASS_RACES: Record<number, string> = { 1: 'Orc', 2: 'Human', 3: 'Orc', 4: 'Human', 5: 'Human', 7: 'Orc', 8: 'Gnome', 9: 'Gnome', 11: 'Tauren' };
const raceName = (engineRace: string | undefined) => engineRace?.replace(/^Race/, '').replace(/([a-z])([A-Z])/g, '$1 $2');

/**
 * A blank build of a spec, ready to simulate: its preset gear and talents
 * and its defaults (the encounter carries over from `from`).
 */
export async function blankConfigFor(specKey: string, from?: BuildConfig): Promise<BuildConfig> {
  const spec = specInfo(specKey) ?? specsOfClass(8)[0];
  const d = specDefaults(spec.key);
  const presets = await loadSpecPresets(spec.key);
  const config: BuildConfig = {
    ...emptyConfig(),
    classId: spec.classId,
    race: raceName(d.player.race) ?? CLASS_RACES[spec.classId] ?? '',
    // The professions the spec's presets assume (Engineering for sappers…).
    ...(d.player.profession1 ? { profession1: d.player.profession1 } : {}),
    ...(d.player.profession2 ? { profession2: d.player.profession2 } : {}),
    talents: d.talents,
    gear: plain(presets.gear[0]?.items ?? Array(17).fill(null)),
    simSettings: from?.simSettings,
  };
  return withSpec(config, spec.key);
}

/** A blank build of a class: its first damage spec. */
export const blankConfigForClass = (classId: number, from?: BuildConfig) =>
  blankConfigFor(specsOfClass(classId).find(s => s.supported)?.key ?? 'SpecMage', from);


/** A tab for a character just imported from the Armory. */
export function tabFromImport(result: ImportResult, lookup: { name: string; region: string; ruleset: string }): WorkspaceTab {
  const config = withSpec(result.config);
  return {
    ...blankTab(),
    config,
    // The timeline starts at the import, so it can be restored straight away.
    runs: [baselineRun(config)],
    imported: plain({ gear: result.config.gear, talents: result.config.talents, ...(result.otherTalents ? { otherTalents: result.otherTalents } : {}) }),
    ...(result.character.lastLogin ? { armoryAsOf: result.character.lastLogin } : {}),
    characterName: lookup.name,
    region: lookup.region,
    ruleset: lookup.ruleset,
    buildName: `${result.character.name} ${result.character.surname}`,
  };
}

/** A new tab with no character: in `region`, for its auction house prices. */
export function blankTab(region: Region = 'us'): WorkspaceTab {
  return {
    key: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    config: emptyConfig(),
    imported: null,
    characterName: '',
    region,
    ruleset: 'pve',
    buildName: '',
    runs: [],
    activeRunId: null,
    simResult: null,
    simResultRunId: null,
  };
}

// A character as shown: "hylobatidae-monkey" (the Armory lookup form the tab
// keeps for re-importing and saving) reads "Hylobatidae Monkey".
export function characterDisplayName(name: string): string {
  return name
    .split(/[-\s]+/)
    .filter(Boolean)
    .map(part => part[0].toLocaleUpperCase() + part.slice(1))
    .join(' ');
}

export function tabLabel(t: WorkspaceTab): string {
  if (t.characterName) return characterDisplayName(t.characterName);
  if (t.buildName) return t.buildName;
  return specLabel(t.config) ?? 'New build';
}

/** A build's spec as a name: "Protection Warrior", or "Hunter" for a class with the one spec. */
export function specLabel(config: Pick<BuildConfig, 'classId' | 'talents' | 'spec'>): string | null {
  const spec = specOf(config);
  if (!spec) return null;
  const className = CLASS_NAMES[spec.classId] ?? '';
  const only = specsOfClass(spec.classId).filter(s => s.supported).length === 1;
  return only && spec.name === className ? className : `${spec.name} ${className}`;
}

/** The tab's latest simulated DPS (its shown result, else its last run), or null before any. */
export function tabDps(t: WorkspaceTab): number | null {
  if (t.simResult) return t.simResult.dps;
  const last = [...t.runs].reverse().find(r => !r.pending);
  return last ? last.dps : null;
}

/** How long ago a time was, roughly: "just now", "40 min ago", "3 h ago", "2 days ago". */
export function timeAgo(ms: number, now = Date.now()): string {
  const min = Math.round((now - ms) / 60000);
  if (min < 2) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 36) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

/** What an Armory import's age means, for its tooltips. */
export const armoryAgeNote = (ms: number) =>
  `The Armory updates when a character logs out: this is as of its last logout, ${timeAgo(ms)} (${new Date(ms).toLocaleString()}). Changed talents or gear since? Log out, then import again.`;

export function tabTitle(t: WorkspaceTab): string {
  return t.characterName
    ? `${characterDisplayName(t.characterName)} (${t.region.toUpperCase()} · ${t.ruleset.toUpperCase()}) · ${CLASS_NAMES[t.config.classId] ?? ''}`
    : `A blank ${specLabel(t.config) ?? ''} build`.replace('  ', ' ');
}

export function activeTabOf(ws: WorkspaceState): WorkspaceTab | null {
  return ws.tabs.find(t => t.key === ws.activeKey) ?? null;
}

export function openTab(ws: WorkspaceState, tab: WorkspaceTab) {
  ws.tabs = [...ws.tabs, tab];
  ws.activeKey = tab.key;
}

// Removes a tab; if it was active, its neighbor becomes active.
export function closeTab(ws: WorkspaceState, key: string) {
  const idx = ws.tabs.findIndex(t => t.key === key);
  const next = ws.tabs.filter(t => t.key !== key);
  if (ws.activeKey === key) ws.activeKey = next[Math.min(idx, next.length - 1)]?.key ?? null;
  ws.tabs = next;
}

/**
 * Swaps a tab's config for another in place, field by field, so components
 * holding the tab's config store keep tracking it.
 */
export function replaceConfig(tab: WorkspaceTab, next: BuildConfig) {
  const config = tab.config as unknown as Record<string, unknown>;
  for (const key of new Set([...Object.keys(config), ...Object.keys(next)])) {
    config[key] = (next as unknown as Record<string, unknown>)[key];
  }
}

// A detached deep copy. Store state is mutable, so snapshots (imported gear,
// timeline configs) are copied whenever they move between owners — otherwise
// editing the live config would also rewrite the snapshot. Also strips store
// proxies before data goes to a server function or the sim worker.
export function plain<T>(value: T): T {
  return value === undefined ? value : JSON.parse(JSON.stringify(value));
}

