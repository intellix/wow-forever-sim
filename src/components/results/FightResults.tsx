// The full fight results under the build: headline numbers, the DPS
// distribution, and tabs for damage, casts, buffs, debuffs, mana, the fight
// #1 timeline and its combat log. Per-action formulas follow the upstream
// site's (ui/sim/proto/sim_result.ts): avg cast = damage ÷ casts, avg hit =
// direct damage ÷ landed hits, crit % = crits ÷ hit attempts, DPET = damage ÷
// time spent casting it.

import { component$, useContext, useSignal, useVisibleTask$, type Signal } from '@qwik.dev/core';
import { ItemDbContext, NamesVersionContext, WorkspaceContext } from '~/lib/workspace';
import { ensureSpellNames } from '~/lib/wowDb';
import type { ActionRow, AuraRow, SimResult } from '~/lib/simEngine';
import { ChartBar } from '../icons';
import { clock, fmt, pct, schoolColor, schoolName, useRefNames, type Ref } from './names';
import { FightTimeline } from './FightTimeline';
import { CombatLog } from './CombatLog';
import { refWowheadUrl } from '~/lib/wowhead';

type Sort = { key: string; desc: boolean };
interface Col {
  key: string;
  label: string;
  title?: string;
  left?: boolean;
}

const TH = 'px-2 py-1.5 font-medium';

const SortHead = component$<{ cols: Col[]; sort: Signal<Sort> }>(({ cols, sort }) => (
  <thead>
    <tr class="bg-slate-900/80 text-[10px] uppercase tracking-wide text-slate-500">
      {cols.map(c => (
        <th key={c.key} class={`${TH} ${c.left ? 'text-left' : 'text-right'}`} title={c.title}>
          <button
            onClick$={() => (sort.value = { key: c.key, desc: sort.value.key === c.key ? !sort.value.desc : c.key !== 'name' })}
            class={`uppercase tracking-wide hover:text-slate-300 ${sort.value.key === c.key ? 'text-slate-200' : ''}`}
          >
            {c.label}
            {sort.value.key === c.key ? (sort.value.desc ? ' ↓' : ' ↑') : ''}
          </button>
        </th>
      ))}
    </tr>
  </thead>
));

function sortRows<T extends Record<string, any>>(rows: T[], sort: Sort): T[] {
  return [...rows].sort((a, b) => {
    const x = a[sort.key];
    const y = b[sort.key];
    const cmp = typeof x === 'string' ? String(x).localeCompare(String(y)) : (x ?? -Infinity) - (y ?? -Infinity);
    return sort.desc ? -cmp : cmp;
  });
}

const dash = (v: number | null | undefined, f: (n: number) => string) => (v === null || v === undefined || !isFinite(v) ? '—' : f(v));

// Name cell: icon + name, colored by nothing — identity is the name. The
// name opens the spell's or item's Wowhead page, when it has one.
const NameCell = ({ src, name, sub, href }: { src?: string; name: string; sub?: string; href?: string }) => (
  <td class="px-2 py-1.5">
    <span class="flex items-center gap-2">
      {src ? <img src={src} alt="" width={18} height={18} class="h-[18px] w-[18px] shrink-0 rounded-[3px]" /> : <span class="h-[18px] w-[18px] shrink-0 rounded-[3px] border border-dashed border-slate-700" />}
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" class="truncate text-slate-200 hover:text-sky-300 hover:underline" title={`${name} on Wowhead`}>
          {name}
        </a>
      ) : (
        <span class="truncate text-slate-200">{name}</span>
      )}
      {sub && <span class="shrink-0 text-[10px] text-slate-500">{sub}</span>}
    </span>
  </td>
);

// A bar for a row's share, 4px tall with rounded ends.
const ShareBar = ({ share, color }: { share: number; color: string }) => (
  <span class="mt-1 block h-1 w-full rounded-full bg-slate-800">
    <span class="block h-1 rounded-full" style={{ width: `${Math.max(1, share * 100)}%`, background: color }} />
  </span>
);

// ---------------------------------------------------------------------------
// Headline + DPS distribution
// ---------------------------------------------------------------------------

const DpsHistogram = component$<{ histogram: Record<string, number>; avg: number }>(({ histogram, avg }) => {
  const tip = useSignal<{ x: number; text: string } | null>(null);
  const buckets = Object.entries(histogram)
    .map(([k, v]) => [Number(k), v] as const)
    .sort((a, b) => a[0] - b[0]);
  if (buckets.length < 2) return null;
  const total = buckets.reduce((s, [, v]) => s + v, 0);
  const min = buckets[0][0];
  const max = buckets[buckets.length - 1][0] + 5;
  const peak = Math.max(...buckets.map(([, v]) => v));
  const W = 320;
  const H = 72;
  const x = (dps: number) => ((dps - min) / (max - min)) * W;
  const bw = W / ((max - min) / 5);

  return (
    <div class="relative" onMouseLeave$={() => (tip.value = null)}>
      <div class="mb-1 text-[10px] uppercase tracking-wide text-slate-500">DPS across all fights</div>
      <svg viewBox={`0 0 ${W} ${H + 14}`} class="w-full" role="img" aria-label="Distribution of DPS across the simulated fights">
        <line x1={0} x2={W} y1={H} y2={H} stroke="#334155" stroke-width={1} />
        {buckets.map(([dps, count]) => {
          const h = Math.max(1, (count / peak) * (H - 4));
          const at = (x(dps) + bw / 2) / W;
          const text = `${dps}–${dps + 5} DPS · ${fmt(count)} fights (${pct(count / total)})`;
          return (
            <rect
              key={dps}
              x={x(dps) + 1}
              y={H - h}
              width={Math.max(1, bw - 2)}
              height={h}
              rx={Math.min(2, (bw - 2) / 2)}
              fill="#c98500"
              onMouseEnter$={() => (tip.value = { x: at, text })}
            />
          );
        })}
        {/* The average, as a solid hairline. */}
        <line x1={x(avg)} x2={x(avg)} y1={0} y2={H} stroke="#e2e8f0" stroke-width={1} />
        <text x={4} y={H + 12} class="fill-slate-500 text-[9px]">{fmt(min)}</text>
        <text x={x(avg)} y={H + 12} text-anchor="middle" class="fill-slate-300 text-[9px]">{`avg ${fmt(avg)}`}</text>
        <text x={W - 4} y={H + 12} text-anchor="end" class="fill-slate-500 text-[9px]">{fmt(max)}</text>
      </svg>
      {tip.value && (
        <div
          class="pointer-events-none absolute top-4 -translate-x-1/2 whitespace-nowrap rounded-md border border-slate-700 bg-slate-950/95 px-2 py-1 text-[11px] text-slate-200 shadow-lg"
          style={{ left: `${tip.value.x * 100}%` }}
        >
          {tip.value.text}
        </div>
      )}
    </div>
  );
});

const Tile = ({ label, value, sub }: { label: string; value: string; sub?: string }) => (
  <div class="rounded-lg border border-slate-700/70 bg-slate-900/60 px-3 py-2">
    <div class="text-[10px] uppercase tracking-wide text-slate-500">{label}</div>
    <div class="text-base font-semibold tabular-nums text-slate-100">{value}</div>
    {sub && <div class="text-[10px] text-slate-500">{sub}</div>}
  </div>
);

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

// A spell's second row without casts of its own is its damage over time.
const isDot = (a: ActionRow, all: ActionRow[]) => a.spellId !== undefined && !a.casts && all.some(o => o !== a && o.spellId === a.spellId && o.pet === a.pet && o.casts > 0);

const DAMAGE_COLS: Col[] = [
  { key: 'name', label: 'Spell', left: true },
  { key: 'damage', label: 'Damage', title: 'Damage per fight and its share of the total' },
  { key: 'casts', label: 'Casts', title: 'Casts per fight' },
  { key: 'avgCast', label: 'Avg cast', title: 'Damage per cast' },
  { key: 'hits', label: 'Hits', title: 'Landed hits (ticks) per fight' },
  { key: 'avgHit', label: 'Avg hit', title: 'Damage per landed hit (or tick)' },
  { key: 'crit', label: 'Crit %' },
  { key: 'miss', label: 'Miss %' },
  { key: 'dpet', label: 'DPET', title: 'Damage per execute time: damage per second spent casting it' },
  { key: 'dps', label: 'DPS' },
];

const DamageTable = component$<{ result: SimResult; duration: number }>(({ result, duration }) => {
  const sort = useSignal<Sort>({ key: 'dps', desc: true });
  const { name, icon } = useRefNames();
  const total = result.actions.reduce((s, a) => s + a.damage, 0) || 1;
  const rich = result.actions.some(a => a.landedHits !== undefined);
  const rows = result.actions
    .filter(a => a.damage > 0)
    .map(a => {
      const ticks = a.landedTicks ?? 0;
      const landed = a.landedHits ?? 0;
      return {
        key: `${a.spellId}|${a.otherId}|${a.itemId}|${a.tag}|${a.pet}`,
        ref: a as Ref,
        school: a.spellSchool,
        pet: a.pet,
        name: `${name(a as Ref)}${isDot(a, result.actions) ? ' (DoT)' : ''}`,
        damage: a.damage,
        share: a.damage / total,
        casts: a.casts || null,
        avgCast: a.casts ? a.damage / a.casts : null,
        hits: rich ? landed + ticks : null,
        ticks,
        avgHit: landed ? (a.damage - (a.tickDamage ?? 0)) / landed : ticks ? (a.tickDamage ?? 0) / ticks : null,
        crit: landed && a.hits ? a.crits / a.hits : ticks ? (a.critTicks ?? 0) / ticks : a.hits ? a.crits / a.hits : null,
        miss: a.hits ? a.misses / a.hits : null,
        dpet: a.castTimeMs ? a.damage / (a.castTimeMs / 1000) : null,
        dps: a.damage / duration,
      };
    });
  const maxShare = Math.max(...rows.map(r => r.share), 0.01);

  return (
    <table class="w-full min-w-[720px] text-left text-xs">
      <SortHead cols={DAMAGE_COLS} sort={sort} />
      <tbody>
        {sortRows(rows, sort.value).map(r => (
          <tr key={r.key} class="border-t border-slate-800" title={r.school ? schoolName(r.school) : undefined}>
            <NameCell src={icon(r.ref)} name={r.name} sub={r.pet} href={refWowheadUrl(r.ref)} />
            <td class="w-40 px-2 py-1.5 text-right tabular-nums text-slate-300">
              {fmt(r.damage)} <span class="text-[10px] text-slate-500">{pct(r.share)}</span>
              <ShareBar share={r.share / maxShare} color={schoolColor(r.school)} />
            </td>
            <td class="px-2 py-1.5 text-right tabular-nums text-slate-300">{dash(r.casts, n => fmt(n, 1))}</td>
            <td class="px-2 py-1.5 text-right tabular-nums text-slate-300">{dash(r.avgCast, n => fmt(n))}</td>
            <td class="px-2 py-1.5 text-right tabular-nums text-slate-300">
              {dash(r.hits, n => fmt(n, 1))}
              {r.ticks > 0 && r.hits !== r.ticks && <span class="text-[10px] text-slate-500"> ({fmt(r.ticks, 1)})</span>}
            </td>
            <td class="px-2 py-1.5 text-right tabular-nums text-slate-300">{dash(r.avgHit, n => fmt(n))}</td>
            <td class="px-2 py-1.5 text-right tabular-nums text-slate-300">{dash(r.crit, pct)}</td>
            <td class="px-2 py-1.5 text-right tabular-nums text-slate-300">{dash(r.miss, pct)}</td>
            <td class="px-2 py-1.5 text-right tabular-nums text-slate-300">{dash(r.dpet, n => fmt(n))}</td>
            <td class="px-2 py-1.5 text-right font-medium tabular-nums text-slate-100">{fmt(r.dps, 1)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
});

const CAST_COLS: Col[] = [
  { key: 'name', label: 'Spell', left: true },
  { key: 'casts', label: 'Casts', title: 'Casts per fight' },
  { key: 'cpm', label: 'Per minute' },
  { key: 'castTime', label: 'Avg cast time', title: 'Seconds per cast' },
  { key: 'busy', label: 'Time casting', title: 'Share of the fight spent casting it' },
];

const CastsTable = component$<{ result: SimResult; duration: number }>(({ result, duration }) => {
  const sort = useSignal<Sort>({ key: 'casts', desc: true });
  const { name, icon } = useRefNames();
  const rows = result.actions
    .filter(a => a.casts >= 0.05 && !a.isPassive && a.otherId === undefined)
    .map(a => ({
      key: `${a.spellId}|${a.otherId}|${a.itemId}|${a.tag}|${a.pet}`,
      ref: a as Ref,
      name: name(a as Ref),
      pet: a.pet,
      casts: a.casts,
      cpm: a.casts / (duration / 60),
      castTime: a.castTimeMs !== undefined ? a.castTimeMs / 1000 / a.casts : null,
      busy: a.castTimeMs !== undefined ? a.castTimeMs / 1000 / duration : null,
    }));
  return (
    <table class="w-full min-w-[520px] text-left text-xs">
      <SortHead cols={CAST_COLS} sort={sort} />
      <tbody>
        {sortRows(rows, sort.value).map(r => (
          <tr key={r.key} class="border-t border-slate-800">
            <NameCell src={icon(r.ref)} name={r.name} sub={r.pet} href={refWowheadUrl(r.ref)} />
            <td class="px-2 py-1.5 text-right tabular-nums text-slate-300">{fmt(r.casts, 1)}</td>
            <td class="px-2 py-1.5 text-right tabular-nums text-slate-300">{fmt(r.cpm, 1)}</td>
            <td class="px-2 py-1.5 text-right tabular-nums text-slate-300">{dash(r.castTime, n => (n ? `${fmt(n, 2)}s` : 'instant'))}</td>
            <td class="px-2 py-1.5 text-right tabular-nums text-slate-300">{dash(r.busy, pct)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
});

const AURA_COLS: Col[] = [
  { key: 'name', label: 'Aura', left: true },
  { key: 'uptime', label: 'Uptime' },
  { key: 'procs', label: 'Applied', title: 'Times applied per fight' },
  { key: 'ppm', label: 'Per minute' },
  { key: 'avgDuration', label: 'Avg duration', title: 'Seconds up per application' },
];

const AuraTable = component$<{ auras: AuraRow[]; duration: number }>(({ auras, duration }) => {
  const sort = useSignal<Sort>({ key: 'uptime', desc: true });
  const showConstant = useSignal(false);
  const { name, icon } = useRefNames();
  // Raid buffs and the like are up all fight; they say little, so they wait behind a toggle.
  const constant = (a: AuraRow) => a.uptime >= duration * 0.99 && a.procs <= 1.01;
  // Auras keyed by an item are the engine counting bag items (mana gems'
  // charges), not buffs; item buffs are keyed by their spell.
  const real = auras.filter(a => a.uptime > 0.01 && a.itemId === undefined);
  const hiddenCount = real.filter(constant).length;
  const rows = real
    .filter(a => showConstant.value || !constant(a))
    .map(a => ({
      key: `${a.spellId}|${a.itemId}|${a.tag}`,
      ref: a as Ref,
      name: name(a as Ref),
      uptime: Math.min(1, a.uptime / duration),
      procs: a.procs,
      ppm: a.procs / (duration / 60),
      avgDuration: a.procs ? a.uptime / a.procs : null,
    }));
  const toggle = hiddenCount > 0 && (
    <button onClick$={() => (showConstant.value = !showConstant.value)} class="mb-1 px-2 text-[11px] text-slate-500 hover:text-slate-300">
      {showConstant.value ? `Hide the ${hiddenCount} always-on` : `Show ${hiddenCount} always-on (raid buffs…)`}
    </button>
  );
  if (!rows.length)
    return (
      <div>
        {toggle}
        <p class="px-2 py-4 text-xs text-slate-500">None recorded.</p>
      </div>
    );
  return (
    <div>
    {toggle}
    <table class="w-full min-w-[520px] text-left text-xs">
      <SortHead cols={AURA_COLS} sort={sort} />
      <tbody>
        {sortRows(rows, sort.value).map(r => (
          <tr key={r.key} class="border-t border-slate-800">
            <NameCell src={icon(r.ref)} name={r.name} href={refWowheadUrl(r.ref)} />
            <td class="w-40 px-2 py-1.5 text-right tabular-nums text-slate-300">
              {pct(r.uptime)}
              <ShareBar share={r.uptime} color="#3987e5" />
            </td>
            <td class="px-2 py-1.5 text-right tabular-nums text-slate-300">{fmt(r.procs, 1)}</td>
            <td class="px-2 py-1.5 text-right tabular-nums text-slate-300">{fmt(r.ppm, 2)}</td>
            <td class="px-2 py-1.5 text-right tabular-nums text-slate-300">{dash(r.avgDuration, n => `${fmt(n, 1)}s`)}</td>
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
});

// The engine's resource types, in the order they're offered.
const RESOURCE_NAMES: Record<string, string> = {
  ResourceTypeMana: 'Mana',
  ResourceTypeRage: 'Rage',
  ResourceTypeEnergy: 'Energy',
  ResourceTypeComboPoints: 'Combo points',
  ResourceTypeHealth: 'Health',
};
const resourceName = (type: string) => RESOURCE_NAMES[type] ?? type.replace(/^ResourceType/, '');
const resourceOrder = (type: string) => {
  const i = Object.keys(RESOURCE_NAMES).indexOf(type);
  return i < 0 ? 99 : i;
};
const resourceTypes = (result: SimResult) => [...new Set((result.resources ?? []).map(r => r.type))].sort((a, b) => resourceOrder(a) - resourceOrder(b));

const resourceCols = (unit: string): Col[] => [
  { key: 'name', label: 'Source', left: true },
  { key: 'events', label: 'Events', title: 'Times per fight' },
  { key: 'amount', label: unit },
  { key: 'perSecond', label: 'Per second' },
  { key: 'avg', label: 'Avg', title: `${unit} per event` },
  { key: 'wasted', label: 'Wasted', title: `Lost to a full ${unit.toLowerCase()} bar` },
];

const ResourceTable = component$<{ result: SimResult; duration: number }>(({ result, duration }) => {
  const gainSort = useSignal<Sort>({ key: 'amount', desc: true });
  const spendSort = useSignal<Sort>({ key: 'amount', desc: true });
  const types = resourceTypes(result);
  const picked = useSignal<string | null>(null);
  const type = picked.value && types.includes(picked.value) ? picked.value : types[0];
  const unit = resourceName(type ?? 'ResourceTypeMana');
  const { name, icon } = useRefNames();
  const mana = (result.resources ?? []).filter(r => r.type === type);
  // Rows by name: regeneration comes in several engine sources.
  const group = (list: typeof mana, sign: 1 | -1) => {
    const byName = new Map<string, { key: string; ref: Ref; name: string; events: number; amount: number; actual: number }>();
    for (const r of list.filter(x => Math.sign(x.gain) === sign)) {
      const n = name(r as Ref);
      const row = byName.get(n) ?? { key: n, ref: r as Ref, name: n, events: 0, amount: 0, actual: 0 };
      row.events += r.events;
      row.amount += Math.abs(r.gain);
      row.actual += Math.abs(r.actualGain);
      byName.set(n, row);
    }
    return [...byName.values()].map(r => ({
      ...r,
      perSecond: r.amount / duration,
      avg: r.events ? r.amount / r.events : null,
      wasted: sign > 0 ? r.amount - r.actual : null,
    }));
  };
  const gained = group(mana, 1);
  const spent = group(mana, -1);
  const body = (rows: ReturnType<typeof group>, sort: Sort, color: string) => {
    const max = Math.max(...rows.map(r => r.amount), 1);
    return (
      <tbody>
        {sortRows(rows, sort).map(r => (
          <tr key={r.key} class="border-t border-slate-800">
            <NameCell src={icon(r.ref)} name={r.name} href={refWowheadUrl(r.ref)} />
            <td class="px-2 py-1.5 text-right tabular-nums text-slate-300">{fmt(r.events, 1)}</td>
            <td class="w-40 px-2 py-1.5 text-right tabular-nums text-slate-300">
              {fmt(r.amount)}
              <ShareBar share={r.amount / max} color={color} />
            </td>
            <td class="px-2 py-1.5 text-right tabular-nums text-slate-300">{fmt(r.perSecond, 1)}</td>
            <td class="px-2 py-1.5 text-right tabular-nums text-slate-300">{dash(r.avg, n => fmt(n))}</td>
            <td class="px-2 py-1.5 text-right tabular-nums text-slate-300">{dash(r.wasted, n => (n >= 1 ? fmt(n) : '—'))}</td>
          </tr>
        ))}
      </tbody>
    );
  };
  const cols = resourceCols(unit);
  return (
    <div class="space-y-4">
      {types.length > 1 && (
        <div class="flex flex-wrap gap-1 px-2">
          {types.map(t => (
            <button
              key={t}
              onClick$={() => (picked.value = t)}
              class={`rounded-full border px-2.5 py-0.5 text-[11px] ${t === type ? 'border-sky-500 bg-sky-900/40 text-sky-200' : 'border-slate-700 text-slate-400 hover:text-slate-200'}`}
            >
              {resourceName(t)}
            </button>
          ))}
        </div>
      )}
      <div>
        <h4 class="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Gained · {fmt(gained.reduce((s, r) => s + r.amount, 0))} per fight</h4>
        <table class="w-full min-w-[560px] text-left text-xs">
          <SortHead cols={cols} sort={gainSort} />
          {body(gained, gainSort.value, '#3987e5')}
        </table>
      </div>
      <div>
        <h4 class="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Spent · {fmt(spent.reduce((s, r) => s + r.amount, 0))} per fight</h4>
        <table class="w-full min-w-[560px] text-left text-xs">
          <SortHead cols={cols.map(c => (c.key === 'name' ? { ...c, label: 'Spell' } : c))} sort={spendSort} />
          {body(spent, spendSort.value, '#64748b')}
        </table>
      </div>
    </div>
  );
});

// ---------------------------------------------------------------------------
// Section
// ---------------------------------------------------------------------------

const TABS = ['Damage', 'Casts', 'Buffs', 'Debuffs', 'Resources', 'Timeline', 'Log'] as const;
type Tab = (typeof TABS)[number];

export const FightResults = component$<{ result: SimResult }>(props => {
  const result = props.result;
  const tab = useSignal<Tab>('Damage');
  const db = useContext(ItemDbContext);
  const namesVersion = useContext(NamesVersionContext);
  const ws = useContext(WorkspaceContext);

  // Spells the item database can't name (pets' abilities…) are looked up.
  // eslint-disable-next-line qwik/no-use-visible-task -- browser-only lookups
  useVisibleTask$(async ({ track }) => {
    const r = track(() => props.result);
    const itemDb = track(() => db.value);
    if (!itemDb) return;
    const ids = [...r.actions, ...(r.auras ?? []), ...(r.targetAuras ?? []), ...(r.resources ?? [])].map(a => a.spellId ?? 0);
    for (const m of r.log?.text.matchAll(/SpellID: (\d+)/g) ?? []) ids.push(Number(m[1]));
    if (await ensureSpellNames(itemDb, ids)) namesVersion.value++;
    // Right away, not when scrolled to: the names should be there by then.
  }, { strategy: 'document-ready' });
  const duration = result.duration || 180;
  const rich = result.auras !== undefined;
  const apm = result.actions.some(a => a.manualCasts !== undefined)
    ? result.actions.reduce((s, a) => s + (a.manualCasts ?? 0), 0) / (duration / 60)
    : null;
  const buckets = Object.keys(result.histogram ?? {}).map(Number);
  // Rage and energy users get damage tiles in place of the mana ones.
  const usesMana = result.manaSpent > 0;
  const totalDamage = result.actions.reduce((s, a) => s + a.damage, 0);
  const autoDamage = result.actions.filter(a => a.otherId === 'OtherActionAttack' || a.otherId === 'OtherActionShoot').reduce((s, a) => s + a.damage, 0);
  const petDamage = result.actions.filter(a => a.pet).reduce((s, a) => s + a.damage, 0);
  // A part this result doesn't have (one restored after a reload has no
  // fight log): a new simulation brings it, from right here (the Simulation
  // panel runs it, as the header's Simulate does).
  const needsRun = (what: string) => (
    <div class="rounded-lg border border-dashed border-slate-700 px-3 py-6 text-center text-xs text-slate-500">
      <p>{what} — run a new simulation to see it.</p>
      <button
        onClick$={() => ws.simRequests++}
        disabled={ws.sim.busy}
        class="relative mt-3 overflow-hidden rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-70"
      >
        {ws.sim.busy && <span class="absolute inset-y-0 left-0 bg-amber-300/70 transition-all" style={{ width: `${ws.sim.progress}%` }} />}
        <span class="relative">{ws.sim.busy ? `Simulating… ${ws.sim.progress}%` : 'Simulate'}</span>
      </button>
    </div>
  );

  return (
    <section id="fight-results" data-scroll-anchor="results" class="rounded-xl border border-slate-800 bg-slate-800/40 p-5">
      <div class="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <div class="flex items-center gap-2">
          <ChartBar class="h-4 w-4 text-amber-400" />
          <h3 class="text-sm font-semibold uppercase tracking-wide text-slate-300">Fight results</h3>
        </div>
        <span class="text-[11px] text-slate-500">
          {fmt(result.iterations)} fights{result.encounter ? ` · ${result.encounter.label}` : ''} · values are averages per fight
        </span>
      </div>

      {/* Headline numbers and the DPS distribution */}
      <div class="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Tile label="Average DPS" value={fmt(result.dps)} sub={`± ${fmt((result.dpsHigh - result.dpsLow) / 2)} (95% confidence)`} />
          <Tile
            label="DPS range"
            value={buckets.length ? `${fmt(Math.min(...buckets))}–${fmt(Math.max(...buckets) + 5)}` : '—'}
            sub="worst to best fight"
          />
          <Tile label="Fight length" value={clock(duration)} sub="average" />
          <Tile label="Actions per minute" value={apm === null ? '—' : fmt(apm, 1)} sub="casts the rotation chose" />
          {usesMana ? (
            <>
              <Tile label="Time out of mana" value={result.secondsOom > 0.05 ? `${fmt(result.secondsOom, 1)}s` : 'never'} sub="per fight" />
              <Tile
                label="Mana lasts"
                value={result.timeToOom === null ? '—' : clock(result.timeToOom)}
                sub={result.timeToOom !== null && result.timeToOom > duration ? 'longer than the fight' : 'until it runs out'}
              />
            </>
          ) : (
            <>
              <Tile label="Damage per fight" value={fmt(totalDamage)} sub="average" />
              <Tile label="Auto attacks" value={pct(autoDamage / (totalDamage || 1))} sub="of your damage" />
            </>
          )}
          {petDamage > 0 && <Tile label="Pets" value={pct(petDamage / (totalDamage || 1))} sub="of your damage" />}
        </div>
        {result.histogram ? <DpsHistogram histogram={result.histogram} avg={result.dps} /> : <div />}
      </div>

      {/* Tabs */}
      <div data-scroll-anchor="results-tabs" class="mt-5 flex flex-wrap gap-1 border-b border-slate-700/70">
        {TABS.map(t => (
          <button
            key={t}
            onClick$={() => (tab.value = t)}
            class={`-mb-px border-b-2 px-3 py-1.5 text-xs font-medium transition-colors ${
              tab.value === t ? 'border-amber-400 text-amber-200' : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      <div class="mt-3 overflow-x-auto">
        {tab.value === 'Damage' && <DamageTable result={result} duration={duration} />}
        {tab.value === 'Casts' && <CastsTable result={result} duration={duration} />}
        {tab.value === 'Buffs' && (rich ? <AuraTable auras={result.auras!} duration={duration} /> : needsRun('Buff uptimes are new'))}
        {tab.value === 'Debuffs' && (rich ? <AuraTable auras={result.targetAuras ?? []} duration={duration} /> : needsRun('Debuff uptimes are new'))}
        {tab.value === 'Resources' && (result.resources ? <ResourceTable result={result} duration={duration} /> : needsRun('Resource sources are new'))}
        {tab.value === 'Timeline' &&
          (result.log ? <FightTimeline result={result} /> : needsRun('The timeline replays one simulated fight from this session'))}
        {tab.value === 'Log' && (result.log ? <CombatLog result={result} /> : needsRun('The combat log comes from one simulated fight from this session'))}
      </div>
    </section>
  );
});
