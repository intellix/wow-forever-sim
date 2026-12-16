// Which timeline runs can be compared. DPS only means something against a run
// of the same encounter: a 2-minute fight and a 3-minute fight differ in DPS
// without anything about the character changing.

import type { BuildConfig, SimRunSummary } from './types';
import { simSettingsOf } from './types';
import { normalizeRotation } from './rotation';
import { specOf } from './specs';

/** What defines the fight itself (not the character): length, its variation, the target. */
export function encounterKey(config: BuildConfig): string {
  const s = simSettingsOf(config);
  return `${s.fightLengthSec}|${s.fightLengthVariation}|${s.targetLevel}`;
}

/** A timeline entry for a setup that hasn't been simulated: the imported baseline. */
export function baselineRun(config: BuildConfig): SimRunSummary {
  return {
    id: `baseline-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    label: 'Baseline',
    dps: 0,
    dpsLow: 0,
    dpsHigh: 0,
    iterations: 0,
    createdAt: new Date().toISOString(),
    config: JSON.parse(JSON.stringify(config)),
    pending: true,
  };
}

/**
 * A run's title and the changes listed under it. Runs saved before changes
 * were listed joined up to three in the label ("A · B · C"): those split.
 */
export function runChanges(run: SimRunSummary): { title: string; changes: string[] } {
  const changes = run.changes ?? (run.label.includes(' · ') ? run.label.split(' · ').map(c => c.charAt(0).toUpperCase() + c.slice(1)) : []);
  return { title: changes.length > 1 && !run.changes ? `${changes.length} changes` : run.label || 'Simulation', changes: changes.length > 1 ? changes : [] };
}

/** Whether two configs simulate the same setup (rule ids and field order aside). */
export function sameSetup(a: BuildConfig, b: BuildConfig): boolean {
  const key = (c: BuildConfig) => {
    const rot = normalizeRotation(c.rotation);
    return JSON.stringify([
      c.gear.map(e => (e ? [e.id, e.enchant ?? 0] : null)),
      c.talents,
      c.race,
      [c.profession1 ?? '', c.profession2 ?? ''].sort(),
      c.classId,
      specOf(c)?.key,
      simSettingsOf(c),
      c.rotationKey ?? '',
      rot.prepull.map(p => [p.action, p.doAt]),
      rot.priority.map(r => [r.action, r.condition]),
      !!rot.none,
    ]);
  };
  return key(a) === key(b);
}

/** The latest run before `index` (or before the end, when omitted) with the given encounter. */
export function previousComparable(runs: SimRunSummary[], key: string, index = runs.length): SimRunSummary | null {
  for (let i = Math.min(index, runs.length) - 1; i >= 0; i--) {
    if (!runs[i].pending && encounterKey(runs[i].config) === key) return runs[i];
  }
  return null;
}

export function formatFightLength(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s ? `${m}:${String(s).padStart(2, '0')}` : `${m} min`;
}

/** "3 min", or "3 min · lvl 62" when the target isn't the usual boss. */
export function encounterLabel(config: BuildConfig): string {
  const s = simSettingsOf(config);
  return `${formatFightLength(s.fightLengthSec)}${s.targetLevel !== 63 ? ` · lvl ${s.targetLevel}` : ''}`;
}
