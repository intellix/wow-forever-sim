// Builds a human label for a timeline run automatically: names what changed
// versus the last run — the fight itself, items, enchants, talents, buffs,
// consumables and rotation.

import type { BuildConfig, SimRunSummary } from './types';
import { raceKey, simSettingsOf } from './types';
import { normalizeRotation } from './rotation';
import { formatFightLength } from './runs';
import { consumableIds, rotationKeyOf } from './simRequest';
import { specOf } from './specs';
import { getItemDb, loadItems } from './wowDb';

/** A run's title and its changes since the last run: "3 changes" over a list of the three. */
export async function describeChange(config: BuildConfig, runs: SimRunSummary[]): Promise<{ label: string; changes: string[] }> {
  const last = runs[runs.length - 1];
  if (!last) return { label: 'Baseline', changes: [] };

  const { itemsById, enchantsById } = await getItemDb();
  await loadItems([...config.gear, ...(last.config.gear ?? [])].flatMap(e => (e?.id ? [e.id] : [])));
  const changes: string[] = [];

  config.gear.forEach((entry, i) => {
    const prev = last.config.gear?.[i];
    const name = (id: number) => itemsById.get(id)?.name;
    if (!entry && prev?.id) {
      changes.push(`removed ${name(prev.id) ?? 'item'}`);
    } else if (entry && !prev?.id) {
      changes.push(`equipped ${name(entry.id) ?? 'new item'}`);
    } else if (entry && prev) {
      if (entry.id !== prev.id) changes.push(`${name(prev.id) ?? 'item'} → ${name(entry.id) ?? 'item'}`);
      else if (entry.enchant !== prev.enchant) {
        const ench = entry.enchant ? enchantsById.get(entry.enchant)?.name : null;
        changes.push(ench ? `enchanted ${name(entry.id) ?? 'item'} (${ench})` : `re-enchanted ${name(entry.id) ?? 'item'}`);
      }
    }
  });
  if (config.talents !== last.config.talents) changes.push('talent respec');
  if (raceKey(config.race) !== raceKey(last.config.race)) changes.push(`race ${last.config.race || 'none'} → ${config.race}`);
  const professions = (c: BuildConfig) => [c.profession1, c.profession2].filter(Boolean).sort().join(', ') || 'none';
  if (professions(config) !== professions(last.config)) changes.push(`professions ${professions(last.config)} → ${professions(config)}`);
  const [spec, lastSpec] = [specOf(config), specOf(last.config)];
  if (spec?.key !== lastSpec?.key) changes.unshift(`${lastSpec?.name ?? 'spec'} → ${spec?.name ?? 'spec'}`);

  // The encounter first: a different fight explains a DPS change by itself.
  const now = simSettingsOf(config);
  const before = simSettingsOf(last.config);
  const encounter: string[] = [];
  if (now.fightLengthSec !== before.fightLengthSec) encounter.push(`fight ${formatFightLength(before.fightLengthSec)} → ${formatFightLength(now.fightLengthSec)}`);
  if (now.fightLengthVariation !== before.fightLengthVariation) encounter.push(`fight variation ±${before.fightLengthVariation}s → ±${now.fightLengthVariation}s`);
  if (now.targetLevel !== before.targetLevel) encounter.push(`target level ${before.targetLevel} → ${now.targetLevel}`);
  changes.unshift(...encounter);

  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  if (!same([...consumableIds(now)].sort(), [...consumableIds(before)].sort())) {
    changes.push('consumables changed');
  }
  // Only active buffs count: toggling one off and on again leaves `false` behind.
  const active = (s: typeof now) =>
    [s.raidBuffs, s.partyBuffs, s.individualBuffs, s.debuffs].map(rec => Object.entries(rec ?? {}).filter(([, v]) => v).sort());
  if (!same(active(now), active(before))) {
    changes.push('buffs changed');
  }
  // Rule ids are regenerated on load, so compare what the engine would run.
  const rotationOf = async (c: BuildConfig) => {
    const r = normalizeRotation(c.rotation);
    return [await rotationKeyOf(c), r.prepull.map(p => [p.action, p.doAt]), r.priority.map(x => [x.action, x.condition]), r.groups, r.extra, !!r.none];
  };
  if (!same(await rotationOf(config), await rotationOf(last.config))) changes.push('rotation changed');

  const label = !changes.length ? 'Re-run (no changes)' : changes.length === 1 ? capitalize(changes[0]) : `${changes.length} changes`;
  return { label, changes: changes.map(capitalize) };
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
