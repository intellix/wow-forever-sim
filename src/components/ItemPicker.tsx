// The item list for one gear slot: search, sort and filters (the same ones
// wowsims.com offers: item level, required level, faction, quality, stats,
// source and raid), with each row saying where the item comes from. Only what
// the class can use is listed, best for its spec first (by wowsims' stat
// weights, src/lib/weights.ts). The filters are shared by every slot and
// remembered in this browser.

import { $, component$, noSerialize, useContext, useSignal, useStore, useTask$, useVisibleTask$, type NoSerialize, type QRL, type Signal } from '@qwik.dev/core';
import {
  ALL_SOURCES,
  CURRENT_PHASE,
  DEFAULT_ITEM_FILTERS,
  QUALITY_COLORS,
  raceFaction,
  raidZones,
  equipItem,
  getItemDb,
  searchItems,
  slotTakesWeapons,
  type ItemFilters,
  type ItemSort,
  type SourceKind,
  type WowItem,
} from '~/lib/wowDb';
import { ItemIcon } from './ItemIcon';
import { ItemTooltip } from './ItemTooltip';
import { Check, Info, Share2, X } from './icons';
import { wowheadUrl } from '~/lib/wowhead';
import { WowheadLink } from './WowheadLink';
import { chooseWeights, chosenWeights, itemScore, weightSetsFor } from '~/lib/weights';
import { UnsupportedItemError, engineReady, simErrorMessage, simulateBuild } from '~/lib/simEngine';
import { WorkspaceContext, activeTabOf, plain } from '~/lib/workspace';
import { ItemGold, PRICES_CREDIT, useItemGold } from './ItemGold';
import { itemCost } from '~/lib/prices';
import { copyToSend, upgradeMessage } from '~/lib/shareUpgrade';

export const FILTERS_KEY = 'guild-forge.item-filters';
// v2: "Best for your spec" became the default, over item level (saved by everyone before).
export const SORT_KEY = 'guild-forge.item-sort.v2';
// The most an item may cost, in gold (null: any), for every slot: none until
// one's set.
const BUDGET_KEY = 'guild-forge.item-budget.v2';
const PAGE = 50;
// "Sim the top 10": how many, and the iterations each (every run meets the
// same random rolls, block by block, so small differences are real). A slow
// spec (a Rogue's 1,000 fights take ~4s) gets fewer, to finish in ~20s.
const SIM_COUNT = 10;
const SIM_ITERATIONS = 1000;
const SIM_MIN_ITERATIONS = 500;
const SIM_BUDGET_MS = 20000;

interface TopSims {
  running: boolean;
  /** Runs finished, of total (the build as it is, then each item). */
  done: number;
  total: number;
  /** The build's DPS as it is. */
  now: number | null;
  /** Fights per run. */
  iterations: number;
  /** When the runs should be done (ms since the epoch), once known. */
  eta: number | null;
  /** By item id: the build's DPS with that item in this slot. */
  dps: Record<number, number>;
  /** Items the engine can't simulate (src/lib/simEngine.ts: UnsupportedItemError). */
  unsupported: number[];
  error: string | null;
}

// Browser storage can be missing or blocked; the defaults stand in.
export function loadSaved<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...(fallback as object), ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // not remembered this time
  }
}

const SORTS: Array<{ id: ItemSort; label: string }> = [
  { id: 'score', label: 'Best for your spec' },
  { id: 'dps', label: 'Weapon DPS' },
  { id: 'ilvl', label: 'Item level' },
  { id: 'quality', label: 'Quality' },
  { id: 'reqLvl', label: 'Required level' },
  { id: 'name', label: 'Name' },
  // At the character's auction house: a crafted item's reagents, else its own price.
  { id: 'price', label: 'Cheapest' },
];

const SOURCE_LABELS: Record<SourceKind, string> = {
  crafted: 'Crafting',
  quest: 'Quest',
  rep: 'Reputation',
  pvp: 'PvP',
  dungeon: 'Dungeon',
  raid: 'Raid',
  soldBy: 'Sold by',
  world: 'World drop',
};

const QUALITIES: Array<[number, string]> = [
  [2, 'Uncommon'],
  [3, 'Rare'],
  [4, 'Epic'],
  [5, 'Legendary'],
];

const FILTER_STATS = [
  'Strength',
  'Agility',
  'Stamina',
  'Intellect',
  'Spirit',
  'Attack Power',
  'Ranged Attack Power',
  'Feral Attack Power',
  'Spell Damage',
  'Healing Power',
  'Arcane Damage',
  'Fire Damage',
  'Frost Damage',
  'Nature Damage',
  'Shadow Damage',
  'Holy Damage',
  'Hit Rating',
  'Crit Rating',
  'Haste Rating',
  'Expertise Rating',
  'Armor Penetration',
  'Spell Piercing',
  'MP5',
  'Defense Rating',
  'Dodge Rating',
  'Parry Rating',
  'Block Rating',
  'Block Value',
];

/** How many filters differ from the defaults, for the button's badge. */
function activeCount(f: ItemFilters): number {
  return (
    (f.maxPhase !== CURRENT_PHASE ? 1 : 0) +
    (f.minIlvl !== null || f.maxIlvl !== null ? 1 : 0) +
    (f.maxReqLvl !== null ? 1 : 0) +
    (f.faction !== 'mine' ? 1 : 0) +
    (f.qualities.length ? 1 : 0) +
    (f.stats.length ? 1 : 0) +
    (f.sources.length !== ALL_SOURCES.length ? 1 : 0) +
    (f.hiddenRaids.length ? 1 : 0)
  );
}

const FIELD =
  'w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100 outline-hidden focus:border-sky-500';
const CHECK = 'h-3.5 w-3.5 accent-sky-500';

const Section = ({ title, children }: { title: string; children: any }) => (
  <div class="grid grid-cols-1 gap-x-6 gap-y-2 border-t border-slate-800 py-4 sm:grid-cols-[7rem_minmax(0,1fr)]">
    <h4 class="text-xs font-semibold uppercase tracking-wide text-slate-300">{title}</h4>
    <div>{children}</div>
  </div>
);

const toggle = <T,>(list: T[], v: T, on: boolean) => (on ? [...list, v] : list.filter(x => x !== v));

const numberOrNull = (v: string) => (v.trim() === '' || !isFinite(Number(v)) ? null : Number(v));

const FiltersDialog = component$<{ filters: Signal<ItemFilters>; onClose$: QRL<() => void> }>(({ filters, onClose$ }) => {
  const raids = useSignal<Array<{ id: number; name: string; phase: number }>>([]);
  useTask$(async () => {
    raids.value = await raidZones();
  });
  const f = filters.value;
  const set = $((patch: Partial<ItemFilters>) => {
    filters.value = { ...filters.value, ...patch };
  });

  return (
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick$={onClose$}>
      <div class="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 px-6 py-5 shadow-2xl" stoppropagation:click>
        <div class="mb-1 flex items-center justify-between">
          <h3 class="text-base font-semibold text-slate-100">Item filters</h3>
          <button onClick$={onClose$} class="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200" title="Close">
            <X class="h-4 w-4" />
          </button>
        </div>
        <p class="mb-3 text-[11px] text-slate-500">They apply to every slot and are remembered in this browser.</p>

        <Section title="General">
          <div class="grid grid-cols-2 gap-3">
            <label class="text-[11px] text-slate-400">
              Item level
              <span class="mt-1 flex items-center gap-1.5">
                <input
                  type="number"
                  placeholder="min"
                  value={f.minIlvl ?? ''}
                  onInput$={(_, el) => set({ minIlvl: numberOrNull(el.value) })}
                  class={FIELD}
                />
                <span class="text-slate-600">–</span>
                <input
                  type="number"
                  placeholder="max"
                  value={f.maxIlvl ?? ''}
                  onInput$={(_, el) => set({ maxIlvl: numberOrNull(el.value) })}
                  class={FIELD}
                />
              </span>
            </label>
            <label class="text-[11px] text-slate-400">
              Required level, at most
              <input
                type="number"
                placeholder="any"
                value={f.maxReqLvl ?? ''}
                onInput$={(_, el) => set({ maxReqLvl: numberOrNull(el.value) })}
                class={`mt-1 ${FIELD}`}
              />
            </label>
            <label class="text-[11px] text-slate-400">
              Faction
              <select onChange$={(_, el) => set({ faction: el.value as ItemFilters['faction'] })} class={`mt-1 ${FIELD} pr-7`}>
                {(
                  [
                    ['mine', "My character's faction"],
                    ['any', 'Any'],
                    ['alliance', 'Alliance only'],
                    ['horde', 'Horde only'],
                  ] as const
                ).map(([v, label]) => (
                  <option key={v} value={v} selected={f.faction === v}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </Section>

        {/* WoW Forever releases its content in phases; later phases' gear is in the database ahead of time. */}
        <Section title="Phase">
          <div class="flex flex-wrap gap-1.5">
            {(
              [
                [CURRENT_PHASE, `Phase ${CURRENT_PHASE}: in the game now`],
                [null, 'Every phase, upcoming too (Naxxramas, Ahn’Qiraj…)'],
              ] as const
            ).map(([v, label]) => (
              <button
                key={String(v)}
                onClick$={() => set({ maxPhase: v })}
                class={`rounded-full border px-2.5 py-0.5 text-xs ${f.maxPhase === v ? 'border-sky-500 bg-sky-900/40 text-sky-200' : 'border-slate-700 text-slate-400 hover:text-slate-200'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </Section>

        <Section title="Quality">
          <div class="flex flex-wrap gap-1.5">
            {QUALITIES.map(([q, label]) => {
              const on = f.qualities.includes(q);
              return (
                <button
                  key={q}
                  onClick$={() => set({ qualities: toggle(f.qualities, q, !on) })}
                  class={`rounded-full border px-2.5 py-0.5 text-xs ${on ? 'border-current bg-slate-800' : 'border-slate-700 opacity-60 hover:opacity-100'}`}
                  style={{ color: QUALITY_COLORS[q] }}
                >
                  {label}
                </button>
              );
            })}
            <span class="self-center text-[11px] text-slate-500">{f.qualities.length ? '' : 'any quality'}</span>
          </div>
        </Section>

        <Section title="Stats">
          <div class="flex flex-wrap items-center gap-1.5">
            {f.stats.map(st => (
              <span key={st} class="flex items-center gap-1 rounded-sm border border-slate-700 bg-slate-800 py-0.5 pl-2 pr-1 text-xs text-slate-100">
                {st}
                <button onClick$={() => set({ stats: f.stats.filter(x => x !== st) })} class="rounded-sm px-1 text-slate-500 hover:text-rose-300" title="Remove">
                  ✕
                </button>
              </span>
            ))}
            <select
              onChange$={(_, el) => {
                const v = el.value;
                el.value = '';
                if (v) set({ stats: [...f.stats, v] });
              }}
              class="rounded-sm border border-dashed border-slate-600 bg-slate-900 py-0.5 pl-2 pr-6 text-xs text-slate-400 outline-hidden focus:border-sky-500"
            >
              <option value="" selected>
                {f.stats.length ? '+ and…' : '+ Has every stat…'}
              </option>
              {FILTER_STATS.filter(st => !f.stats.includes(st)).map(st => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
        </Section>

        <Section title="Source">
          <div class="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {ALL_SOURCES.map(src => (
              <label key={src} class="flex items-center gap-2 text-xs text-slate-300">
                <input type="checkbox" checked={f.sources.includes(src)} onChange$={(_, el) => set({ sources: toggle(f.sources, src, el.checked) })} class={CHECK} />
                {SOURCE_LABELS[src]}
              </label>
            ))}
          </div>
        </Section>

        {raids.value.length > 0 && (
          <Section title="Raids">
            <div class={`grid grid-cols-2 gap-1.5 sm:grid-cols-3 ${f.sources.includes('raid') ? '' : 'opacity-40'}`}>
              {/* Only the raids of the phases shown. */}
              {raids.value.filter(r => f.maxPhase === null || r.phase <= f.maxPhase).map(r => (
                <label key={r.id} class="flex items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={!f.hiddenRaids.includes(r.id)}
                    disabled={!f.sources.includes('raid')}
                    onChange$={(_, el) => set({ hiddenRaids: toggle(f.hiddenRaids, r.id, !el.checked) })}
                    class={CHECK}
                  />
                  {r.name}
                  {r.phase > CURRENT_PHASE && <span class="text-[10px] text-slate-500">phase {r.phase}</span>}
                </label>
              ))}
            </div>
          </Section>
        )}

        <div class="flex items-center justify-end gap-2 border-t border-slate-800 pt-4">
          <button
            onClick$={() => (filters.value = DEFAULT_ITEM_FILTERS)}
            class="rounded-lg border border-slate-600 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
          >
            Restore defaults
          </button>
          <button onClick$={onClose$} class="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-sky-500">
            Done
          </button>
        </div>
      </div>
    </div>
  );
});

/** The sorts a slot offers: by the spec's weights when it has some, by weapon DPS where the class holds weapons. */
const sortsFor = (slotIndex: number, classId: number, spec: string | undefined) =>
  SORTS.filter(o => (o.id === 'score' ? weightSetsFor(spec).length > 0 : o.id === 'dps' ? slotTakesWeapons(slotIndex, classId) : true));

export const ItemPicker = component$<{
  slotIndex: number;
  classId: number;
  /** The spec it's for (SpecKey), for its stat weights. */
  spec?: string;
  race: string;
  label: string;
  onPick$: QRL<(item: WowItem) => void>;
  onClose$: QRL<() => void>;
}>(({ slotIndex, classId, spec, race, label, onPick$, onClose$ }) => {
  const query = useSignal('');
  const sorts = sortsFor(slotIndex, classId, spec);
  const sort = useSignal<ItemSort>(sorts[0].id);
  // Which of the spec's weight sets scores the items (Fury or Arms…).
  const weightSets = weightSetsFor(spec);
  const weightsName = useSignal(weightSets[0]?.name ?? '');
  const filters = useSignal<ItemFilters>(DEFAULT_ITEM_FILTERS);
  const loaded = useSignal(false);
  const showFilters = useSignal(false);
  const limit = useSignal(PAGE);
  const results = useSignal<{ items: WowItem[]; total: number; stats: string[]; overBudget: number } | null>(null);
  // The item whose tooltip a tap opened (a touch screen's ⓘ).
  const info = useSignal<number | null>(null);
  const ws = useContext(WorkspaceContext);
  const sims = useStore<TopSims>({ running: false, done: 0, total: 0, now: null, iterations: SIM_ITERATIONS, eta: null, dps: {}, unsupported: [], error: null });
  const stopSims = useSignal<NoSerialize<AbortController>>();
  // The most an item may cost, in gold: only items with a price up to it are listed (and simmed).
  const budget = useSignal<number | null>(null);
  // The upgrade whose link was just copied, for a moment.
  const copied = useSignal<number | null>(null);
  const inputRef = useSignal<HTMLInputElement>();

  // eslint-disable-next-line qwik/no-use-visible-task -- browser storage, and focus the search box
  useVisibleTask$(() => {
    filters.value = loadSaved(FILTERS_KEY, DEFAULT_ITEM_FILTERS);
    // The sort last chosen, where this slot offers it.
    const saved = loadSaved<{ sort: ItemSort }>(SORT_KEY, { sort: sorts[0].id }).sort;
    sort.value = sorts.some(o => o.id === saved) ? saved : sorts[0].id;
    weightsName.value = chosenWeights(spec)?.name ?? '';
    budget.value = loadSaved<{ gold: number | null }>(BUDGET_KEY, { gold: null }).gold;
    loaded.value = true;
    inputRef.value?.focus();
  });

  // Gold: the recipes, and the prices at this character's auction house.
  const { recipes, house, professions } = useItemGold();

  useTask$(async ({ track, cleanup }) => {
    const q = track(query);
    const f = track(filters);
    const s = track(sort);
    const n = track(limit);
    const weights = weightSets.find(w => w.name === track(weightsName));
    const prices = track(house);
    const crafts = track(recipes);
    const gold = track(budget);
    if (!track(loaded)) return;
    let alive = true;
    cleanup(() => {
      alive = false;
    });
    save(FILTERS_KEY, f);
    save(SORT_KEY, { sort: s });
    save(BUDGET_KEY, { gold });
    // Prices once they're here; a budget only means something with them.
    const cost = prices ? (item: WowItem) => itemCost(item.id, crafts, prices)?.copper ?? null : undefined;
    const maxCost = prices && gold !== null ? gold * 10000 : null;
    const r = await searchItems({ slotIndex, classId, faction: raceFaction(race), query: q, filters: f, sort: s, weights, cost, maxCost, limit: n });
    if (alive) results.value = r;
  });

  // Sim the top 10: the build as it is, then with each of the list's first
  // ten (not the one equipped) in this slot, one after another.
  const simTop = $(async () => {
    const tab = activeTabOf(ws);
    const list = results.value?.items;
    if (!tab || !list || sims.running) return;
    const base = plain(tab.config);
    const items = (await getItemDb()).itemsById;
    const candidates = list.filter(i => i.id !== base.gear[slotIndex]?.id).slice(0, SIM_COUNT);
    const stop = new AbortController();
    stopSims.value = noSerialize(stop);
    Object.assign(sims, { running: true, done: 0, total: candidates.length + 1, now: null, iterations: SIM_ITERATIONS, eta: null, dps: {}, unsupported: [], error: null });
    const run = (gear: typeof base.gear, iterations: number) =>
      simulateBuild({ ...base, gear }, { iterations }, undefined, stop.signal).then(r => r.dps);
    try {
      // The build as it is, which also times a run of this spec (not the engine's download).
      await engineReady();
      const start = Date.now();
      sims.now = await run(base.gear, SIM_ITERATIONS);
      const perRun = Date.now() - start;
      // Too slow for the budget: fewer fights for every run, the baseline again included.
      if (perRun * candidates.length > SIM_BUDGET_MS) {
        const fit = Math.floor((SIM_ITERATIONS * SIM_BUDGET_MS) / (perRun * candidates.length) / 100) * 100;
        sims.iterations = Math.max(SIM_MIN_ITERATIONS, fit);
        sims.now = await run(base.gear, sims.iterations);
      }
      sims.done++;
      const each = (perRun * sims.iterations) / SIM_ITERATIONS;
      sims.eta = Date.now() + each * candidates.length;
      for (const item of candidates) {
        try {
          const dps = await run(plain(equipItem(base.gear, item, slotIndex, items)), sims.iterations);
          sims.dps = { ...sims.dps, [item.id]: dps };
        } catch (e) {
          // One the engine can't simulate is left out; the rest go on.
          if (!(e instanceof UnsupportedItemError)) throw e;
          sims.unsupported = [...sims.unsupported, item.id];
        }
        sims.done++;
        sims.eta = Date.now() + each * (sims.total - sims.done);
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) sims.error = simErrorMessage(e, id => items.get(id)?.name);
    } finally {
      sims.running = false;
    }
  });
  // An upgrade found, to send (src/lib/shareUpgrade.ts).
  const share = $(async (item: WowItem) => {
    const tab = activeTabOf(ws);
    const dps = sims.dps[item.id];
    if (!tab?.characterName || sims.now === null || dps === undefined) return;
    const cost = house.value ? itemCost(item.id, recipes.value, house.value) : null;
    if (await copyToSend(upgradeMessage(tab, { slot: slotIndex, item, gain: dps - sims.now, cost }))) {
      copied.value = item.id;
      setTimeout(() => copied.value === item.id && (copied.value = null), 2000);
    }
  });
  // Upgrades of a character can be sent (a blank build has no link to open).
  const shareable = !!activeTabOf(ws)?.characterName;

  // Closing the list stops them.
  // eslint-disable-next-line qwik/no-use-visible-task -- an engine run to stop on close
  useVisibleTask$(({ cleanup }) => cleanup(() => stopSims.value?.abort()));

  const active = activeCount(filters.value);
  const r = results.value;
  const weights = sort.value === 'score' ? weightSets.find(w => w.name === weightsName.value) : undefined;
  // Once simmed, those items lead, by DPS; the rest keep the list's order.
  const simmed = !sims.running && Object.keys(sims.dps).length > 0;
  const rows = r ? (simmed ? [...r.items].sort((a, b) => (sims.dps[b.id] ?? -Infinity) - (sims.dps[a.id] ?? -Infinity)) : r.items) : [];

  return (
    <>
      <div class="fixed inset-0 z-30" onClick$={onClose$} />
      <div class="absolute inset-x-2 top-full z-40 mt-1 rounded-lg border border-slate-700 bg-slate-900 shadow-2xl">
        <div class="flex items-center gap-1.5 rounded-t-lg border-b border-slate-700 bg-slate-800 pr-1.5">
          <input
            ref={inputRef}
            bind:value={query}
            onInput$={() => (limit.value = PAGE)}
            placeholder={`Search ${label}, or a stat (hit, crit…)`}
            class="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm text-slate-100 outline-hidden placeholder:text-gray-400"
          />
          <select
            title="Sort by"
            onChange$={(_, el) => (sort.value = el.value as ItemSort)}
            class="rounded-md border border-slate-700 bg-slate-900 py-1 pl-2 pr-6 text-[11px] text-slate-300 outline-hidden focus:border-sky-500"
          >
            {sorts.map(o => (
              <option key={o.id} value={o.id} selected={sort.value === o.id}>
                {o.label}
              </option>
            ))}
          </select>
          <button
            onClick$={() => (showFilters.value = true)}
            class={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] ${active ? 'border-sky-600 text-sky-300' : 'border-slate-700 text-slate-300 hover:border-slate-500'}`}
            title="Filter by item level, quality, stats, source…"
          >
            Filters
            {active > 0 && <span class="rounded-full bg-sky-600 px-1.5 text-[10px] leading-4 text-white">{active}</span>}
          </button>
        </div>
        {/* Sim the top 10 in this build; while running, how far along (and a way to stop). */}
        <div class="flex min-h-8 items-center gap-2 border-b border-slate-800 px-3 py-1 text-[10px] text-slate-500">
          {sims.running ? (
            <span class="flex shrink-0 items-center gap-1.5 text-amber-300">
              Simulating {sims.done + 1} of {sims.total}
              {sims.eta && sims.eta - Date.now() > 1500 ? ` · about ${Math.ceil((sims.eta - Date.now()) / 1000)}s left` : '…'}
              <button onClick$={() => stopSims.value?.abort()} class="text-slate-400 underline hover:text-slate-200">
                Stop
              </button>
            </span>
          ) : (
            <button
              onClick$={simTop}
              class="shrink-0 rounded-sm border border-amber-500/50 px-1.5 py-px text-amber-300 hover:bg-amber-500/10"
              title={`Simulate your build with each of the first ${SIM_COUNT} items here in this slot${house.value && budget.value !== null ? ` (up to ${budget.value}g)` : ''}, and sort them by DPS`}
            >
              {simmed ? `Re-sim top ${SIM_COUNT}` : `Sim top ${SIM_COUNT}`}
            </button>
          )}
          {/* With prices, the budget takes its room (the button's title says it). */}
          {!sims.running && !simmed && !house.value && <span class="truncate">your build with each of the first {SIM_COUNT} here, ranked by DPS</span>}
          {simmed && sims.now !== null && <span class="truncate text-slate-400">ranked by DPS · now {Math.round(sims.now).toLocaleString('en-US')} DPS</span>}
          {sims.error && <span class="truncate text-rose-300" title={sims.error}>{sims.error}</span>}
          {house.value && (
            <>
              {/* A budget: only what you can buy or craft for up to this much. */}
              <label
                class={`ml-auto flex shrink-0 items-center gap-1 font-medium ${budget.value !== null ? 'text-amber-300' : 'text-slate-400'}`}
                title="Only items you can buy or craft at your auction house for at most this much gold. Empty for every item."
              >
                Budget
                <input
                  type="number"
                  min={0}
                  inputMode="decimal"
                  placeholder="any"
                  value={budget.value ?? ''}
                  onInput$={(_, el) => {
                    budget.value = numberOrNull(el.value);
                    limit.value = PAGE;
                  }}
                  class={`w-12 rounded-sm border bg-slate-900 px-1 py-px text-right text-[10px] text-slate-100 outline-hidden placeholder:text-slate-500 focus:border-sky-500 ${budget.value !== null ? 'border-amber-500/60' : 'border-slate-700'}`}
                />
                g
              </label>
              {/* Their terms: credited wherever their prices show. */}
              <a href={PRICES_CREDIT.url} target="_blank" rel="noopener" class="shrink-0 hover:text-slate-300" title="Gold prices: WoW Forever auction houses, about hourly">
                {PRICES_CREDIT.label}
              </a>
            </>
          )}
        </div>
        <ul class="max-h-80 overflow-y-auto">
          {rows.map(item => (
            <li key={item.id} class="group/row hover:bg-slate-800">
              <ItemTooltip item={item} side="right" block open={info.value === item.id} onClose$={() => (info.value = null)}>
                <button onClick$={() => onPick$(item)} class="flex min-w-0 flex-1 items-center gap-2.5 py-1.5 pl-3 text-left">
                  <ItemIcon item={item} size={28} />
                  <span class="min-w-0 flex-1">
                    <span class="flex min-w-0 items-baseline gap-2">
                      <span class="truncate text-xs font-medium" style={{ color: QUALITY_COLORS[item.quality] ?? '#9d9d97' }}>
                        {item.name}
                      </span>
                      {/* Searched for a stat ("hit"): how much of it the item gives. */}
                      {r?.stats.map(st =>
                        item.stats[st] ? (
                          <span key={st} class="shrink-0 text-[11px] font-medium tabular-nums text-amber-300">
                            +{Math.round(item.stats[st])} {st}
                          </span>
                        ) : null,
                      )}
                    </span>
                    <span class="block truncate text-[10px] text-slate-500">
                      {/* What it costs: a crafted item's reagents, else its own price at the auction house. */}
                      <ItemGold item={item} recipes={recipes.value} house={house.value} professions={professions} />
                      {item.sources.length ? item.sources.map(s => s.label).join(' / ') : 'Source unknown'}
                    </span>
                  </span>
                  {/* What it's sorted by, beside the item level: simulated DPS, once there is some. */}
                  {sims.unsupported.includes(item.id) ? (
                    <span class="w-12 shrink-0 text-right leading-tight" title="wowsims' engine doesn't have this item's effect yet, so it can't be simulated">
                      <span class="block text-xs font-semibold text-slate-500">n/a</span>
                      <span class="block text-[9px] uppercase tracking-wide text-slate-500">dps</span>
                    </span>
                  ) : sims.dps[item.id] !== undefined && sims.now !== null ? (
                    <span
                      class="w-12 shrink-0 text-right leading-tight"
                      title={`${Math.round(sims.dps[item.id]).toLocaleString('en-US')} DPS with it, against ${Math.round(sims.now).toLocaleString('en-US')} as you are (${sims.iterations.toLocaleString('en-US')} fights each)`}
                    >
                      <span class={`block text-xs font-semibold tabular-nums ${sims.dps[item.id] >= sims.now ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {sims.dps[item.id] >= sims.now ? '+' : '−'}
                        {Math.round(Math.abs(sims.dps[item.id] - sims.now)).toLocaleString('en-US')}
                      </span>
                      <span class="block text-[9px] uppercase tracking-wide text-slate-500">dps</span>
                    </span>
                  ) : weights ? (
                    <span class="w-10 shrink-0 text-right leading-tight" title={`Its stats (and weapon DPS) times wowsims' ${weights.name} stat weights`}>
                      <span class="block text-xs font-semibold tabular-nums text-amber-300">{Math.round(itemScore(item, weights, slotIndex))}</span>
                      <span class="block text-[9px] uppercase tracking-wide text-slate-500">score</span>
                    </span>
                  ) : sort.value === 'dps' && item.dps ? (
                    <span class="w-10 shrink-0 text-right leading-tight">
                      <span class="block text-xs font-semibold tabular-nums text-amber-300">{item.dps.toFixed(1)}</span>
                      <span class="block text-[9px] uppercase tracking-wide text-slate-500">dps</span>
                    </span>
                  ) : null}
                  {item.ilvl ? (
                    <span class="shrink-0 text-right leading-tight">
                      <span class="block text-xs font-semibold tabular-nums text-slate-200">{item.ilvl}</span>
                      <span class="block text-[9px] uppercase tracking-wide text-slate-500">ilvl</span>
                    </span>
                  ) : null}
                </button>
                {/* A touch screen has no hover: its tooltip, on a tap. */}
                <button
                  onClick$={() => (info.value = info.value === item.id ? null : item.id)}
                  class="ml-1 self-center rounded-sm p-1.5 text-slate-400 hover:text-sky-300 pointer-fine:hidden"
                  aria-label={`${item.name}: its stats`}
                  title="Its stats"
                >
                  <Info class="h-4 w-4" />
                </button>
                {/* An upgrade, to send to whoever it's for. */}
                {shareable && simmed && sims.now !== null && sims.dps[item.id] !== undefined && Math.round(sims.dps[item.id] - sims.now) > 0 && (
                  <button
                    onClick$={() => share(item)}
                    class="ml-1 self-center rounded-sm p-1.5 text-emerald-400 hover:text-emerald-300"
                    aria-label={`Copy a link to ${item.name} as an upgrade, to send`}
                    title={copied.value === item.id ? 'Copied: paste it in Discord or a whisper' : 'Copy a link to this upgrade, to send'}
                  >
                    {copied.value === item.id ? <Check class="h-4 w-4" /> : <Share2 class="h-4 w-4" />}
                  </button>
                )}
                <WowheadLink
                  href={wowheadUrl('item', item.id)}
                  name={item.name}
                  class="mx-1.5 self-center opacity-0 focus:opacity-100 group-hover/row:opacity-100 pointer-coarse:opacity-100"
                />
              </ItemTooltip>
            </li>
          ))}
          {/* What the budget leaves out, and a way to see it. */}
          {r && r.overBudget > 0 && budget.value !== null && house.value && (!r.items.length || r.items.length === r.total) && (
            <li class="flex items-center gap-2 border-t border-slate-800 px-3 py-2 text-[11px] text-slate-500">
              <span class="min-w-0 flex-1">
                {r.items.length ? `${r.overBudget.toLocaleString('en-US')} more` : `Nothing for up to ${budget.value}g: ${r.overBudget.toLocaleString('en-US')}`} over{' '}
                {r.items.length ? `${budget.value}g` : 'it'} or not on the auction house (raid and dungeon drops)
              </span>
              <button
                onClick$={() => {
                  budget.value = null;
                  limit.value = PAGE;
                }}
                class="shrink-0 text-sky-400 hover:text-sky-300"
              >
                Show all
              </button>
            </li>
          )}
          {r && r.items.length === 0 && !(r.overBudget > 0 && budget.value !== null && house.value) && (
            <li class="px-3 py-3 text-xs text-slate-500">
              No items found
              {house.value && budget.value !== null ? ` for up to ${budget.value}g` : ''}
              {active ? ' — the filters may be hiding them.' : '.'}
            </li>
          )}
        </ul>
        {r && r.total > 0 && (
          <div class="flex items-center justify-between gap-3 border-t border-slate-800 px-3 py-1.5 text-[10px] text-slate-500">
            {/* Scored with which of the spec's weight sets (Fury, Arms…). */}
            {weights && (
              <label class="flex min-w-0 items-center gap-1 whitespace-nowrap" title="wowsims' stat weights the scores use">
                Weights
                {weightSets.length > 1 ? (
                  <select
                    onChange$={(_, el) => {
                      weightsName.value = el.value;
                      if (spec) chooseWeights(spec, el.value);
                    }}
                    class="min-w-0 rounded-sm border border-slate-700 bg-slate-900 py-px pl-1 pr-5 text-[10px] text-slate-300 outline-hidden focus:border-sky-500"
                  >
                    {weightSets.map(w => (
                      <option key={w.name} value={w.name} selected={w.name === weights.name}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span class="text-slate-400">{weights.name}</span>
                )}
              </label>
            )}
            <span class="ml-auto shrink-0">
              {r.items.length < r.total ? `${r.items.length} of ${r.total.toLocaleString('en-US')} items` : `${r.total.toLocaleString('en-US')} items`}
            </span>
            {r.items.length < r.total && (
              <button onClick$={() => (limit.value += PAGE)} class="text-sky-400 hover:text-sky-300">
                Show more
              </button>
            )}
          </div>
        )}
      </div>
      {showFilters.value && <FiltersDialog filters={filters} onClose$={() => (showFilters.value = false)} />}
    </>
  );
});
