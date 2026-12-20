// Cheap upgrades: one budget for every slot. Each slot's best affordable items
// at the character's auction house (by the spec's stat weights, a couple a
// slot) are simulated in the build one by one, and those that gain DPS are
// listed together, most DPS (or most DPS per gold) first, to equip or send.

import { $, component$, noSerialize, useContext, useSignal, useStore, useVisibleTask$, type NoSerialize, type QRL } from '@qwik.dev/core';
import { DEFAULT_ITEM_FILTERS, QUALITY_COLORS, equipItem, getItemDb, raceFaction, searchItems, spellIconUrl, type WowItem } from '~/lib/wowDb';
import { SLOTS, SLOT_LABELS } from '~/lib/types';
import { formatGold, itemCost, professionLabel, type ItemCost } from '~/lib/prices';
import { chosenWeights, itemScore } from '~/lib/weights';
import { UnsupportedItemError, engineReady, simErrorMessage, simulateBuild } from '~/lib/simEngine';
import { copyToSend, upgradeMessage, upgradesMessage } from '~/lib/shareUpgrade';
import { WorkspaceContext, activeTabOf, plain } from '~/lib/workspace';
import { FILTERS_KEY, loadSaved } from './ItemPicker';
import { PRICES_CREDIT, useItemGold } from './ItemGold';
import { ItemIcon } from './ItemIcon';
import { ItemTooltip } from './ItemTooltip';
import { Check, Share2, X } from './icons';

/** The game's own gold coins (its inv_misc_coin_01 icon), for Cheap upgrades' button and title. */
export const GoldCoins = ({ class: cls = '' }: { class?: string }) => (
  <img src={spellIconUrl('inv_misc_coin_01')} alt="" width={20} height={20} class={`rounded-sm ${cls}`} />
);

const BUDGET_KEY = 'guild-forge.upgrade-budget';
// Upgrades sent as one, at most.
const TOP = 3;
const DEFAULT_BUDGET = 20;
// Items tried in each slot, at most.
const PER_SLOT = 2;
// A candidate's stat-weight score may be a little under what's worn: weights
// are an estimate, and the sim has the last word.
const SCORE_MARGIN = 0.95;
// Fights per run, fewer for a slow spec so the whole search takes about a minute.
const ITERATIONS = 1000;
const MIN_ITERATIONS = 300;
const BUDGET_MS = 60000;
// Rings and trinkets: an item is tried in the weaker of the two.
const PAIRS = [
  [10, 11],
  [12, 13],
];

interface Found {
  slot: number;
  item: WowItem;
  /** The build's DPS with it. */
  dps: number;
  cost: ItemCost;
  /** Nothing was in the slot. */
  empty: boolean;
  equipped?: boolean;
}

interface Search {
  running: boolean;
  /** Runs done, of total (the build as it is, then each item). */
  done: number;
  total: number;
  eta: number | null;
  iterations: number;
  /** The build's DPS as it is. */
  now: number | null;
  found: Found[];
  /** The budget searched, in gold, once a search ran. */
  searched: number | null;
  /** Items the engine can't simulate, left out (src/lib/simEngine.ts: UnsupportedItemError). */
  unsupported: string[];
  error: string | null;
}

function saved(): number {
  try {
    const n = Number(localStorage.getItem(BUDGET_KEY));
    return n > 0 ? n : DEFAULT_BUDGET;
  } catch {
    return DEFAULT_BUDGET;
  }
}

export const CheapUpgrades = component$<{ onClose$: QRL<() => void> }>(({ onClose$ }) => {
  const ws = useContext(WorkspaceContext);
  const { recipes, house, professions, ready } = useItemGold();
  const budget = useSignal<number | null>(DEFAULT_BUDGET);
  const order = useSignal<'dps' | 'gold'>('dps');
  const copied = useSignal<string | null>(null);
  const state = useStore<Search>({ running: false, done: 0, total: 0, eta: null, iterations: ITERATIONS, now: null, found: [], searched: null, unsupported: [], error: null });
  const stop = useSignal<NoSerialize<AbortController>>();

  // eslint-disable-next-line qwik/no-use-visible-task -- browser storage; and closing stops the search
  useVisibleTask$(({ cleanup }) => {
    budget.value = saved();
    cleanup(() => stop.value?.abort());
  });

  const find = $(async () => {
    const tab = activeTabOf(ws);
    const prices = house.value;
    const gold = budget.value;
    if (!tab || !prices || !gold || state.running) return;
    try {
      localStorage.setItem(BUDGET_KEY, String(gold));
    } catch {
      // not remembered this time
    }
    const crafts = recipes.value;
    const base = plain(tab.config);
    const controller = new AbortController();
    stop.value = noSerialize(controller);
    Object.assign(state, { running: true, done: 0, total: 0, eta: null, iterations: ITERATIONS, now: null, found: [], searched: gold, unsupported: [], error: null });
    let nameOf: ((id: number) => string | undefined) | undefined;
    try {
      // The candidates: each slot's best that fit the budget, and might beat what's worn.
      const db = await getItemDb();
      nameOf = id => db.itemsById.get(id)?.name;
      const weights = chosenWeights(base.spec);
      const worn = (slot: number) => db.itemsById.get(base.gear[slot]?.id ?? 0);
      const score = (item: WowItem | undefined, slot: number) => (!item ? 0 : weights ? itemScore(item, weights, slot) : item.ilvl);
      const skip = new Set<number>();
      // Behind a two-hander, no off hand.
      if (worn(14)?.handType === 4) skip.add(15);
      for (const [a, b] of PAIRS) skip.add(score(worn(a), a) <= score(worn(b), b) ? b : a);
      const wearing = new Set(base.gear.flatMap(g => (g ? [g.id] : [])));
      const filters = loadSaved(FILTERS_KEY, DEFAULT_ITEM_FILTERS);
      const costOf = (item: WowItem) => itemCost(item.id, crafts, prices);
      const tries: Array<Omit<Found, 'dps'>> = [];
      for (let slot = 0; slot < SLOTS.length; slot++) {
        if (skip.has(slot)) continue;
        const r = await searchItems({
          slotIndex: slot,
          classId: base.classId,
          faction: raceFaction(base.race),
          filters,
          sort: weights ? 'score' : 'ilvl',
          weights,
          cost: item => costOf(item)?.copper ?? null,
          maxCost: gold * 10000,
          limit: 40,
        });
        const bar = score(worn(slot), slot) * SCORE_MARGIN;
        for (const item of r.items.filter(i => !wearing.has(i.id) && score(i, slot) >= bar).slice(0, PER_SLOT)) {
          tries.push({ slot, item, cost: costOf(item)!, empty: !base.gear[slot] });
        }
      }
      state.total = tries.length + 1;
      if (!tries.length) return;

      const run = (gear: typeof base.gear, iterations: number) => simulateBuild({ ...base, gear }, { iterations }, undefined, controller.signal).then(r => r.dps);
      // The build as it is, which also times a run of this spec (not the engine's
      // download): a slow one gets fewer fights a run.
      await engineReady();
      const start = Date.now();
      state.now = await run(base.gear, ITERATIONS);
      const perRun = Date.now() - start;
      if (perRun * tries.length > BUDGET_MS) {
        state.iterations = Math.max(MIN_ITERATIONS, Math.floor((ITERATIONS * BUDGET_MS) / (perRun * tries.length) / 100) * 100);
        state.now = await run(base.gear, state.iterations);
      }
      state.done = 1;
      const each = (perRun * state.iterations) / ITERATIONS;
      state.eta = Date.now() + each * tries.length;
      for (const t of tries) {
        try {
          const dps = await run(plain(equipItem(base.gear, t.item, t.slot, db.itemsById)), state.iterations);
          if (dps > state.now) state.found = [...state.found, { ...t, dps }];
        } catch (e) {
          // One the engine can't simulate is left out; the rest go on.
          if (!(e instanceof UnsupportedItemError)) throw e;
          state.unsupported = [...state.unsupported, t.item.name];
        }
        state.done++;
        state.eta = Date.now() + each * (state.total - state.done);
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) state.error = simErrorMessage(e, nameOf);
    } finally {
      state.running = false;
    }
  });

  const equip = $(async (f: Found) => {
    const tab = activeTabOf(ws);
    if (!tab) return;
    tab.config.gear = plain(equipItem(plain(tab.config.gear), f.item, f.slot, (await getItemDb()).itemsById));
    state.found = state.found.map(x => (x === f || (x.slot === f.slot && x.item.id === f.item.id) ? { ...x, equipped: true } : x));
  });

  // The top upgrades as one message, with one link to try them all.
  const shareTop = $(async (list: Found[]) => {
    const tab = activeTabOf(ws);
    if (!tab?.characterName || state.now === null || !list.length) return;
    const now = state.now;
    if (await copyToSend(upgradesMessage(tab, list.map(f => ({ slot: f.slot, item: f.item, gain: f.dps - now, cost: f.cost }))))) {
      copied.value = 'top';
      setTimeout(() => copied.value === 'top' && (copied.value = null), 2000);
    }
  });

  const share = $(async (f: Found) => {
    const tab = activeTabOf(ws);
    if (!tab?.characterName || state.now === null) return;
    const key = `${f.slot}.${f.item.id}`;
    if (await copyToSend(upgradeMessage(tab, { slot: f.slot, item: f.item, gain: f.dps - state.now, cost: f.cost }))) {
      copied.value = key;
      setTimeout(() => copied.value === key && (copied.value = null), 2000);
    }
  });

  const tab = activeTabOf(ws);
  const shareable = !!tab?.characterName;
  const now = state.now;
  const gainOf = (f: Found) => f.dps - (now ?? f.dps);
  const rows = [...state.found].sort((a, b) => (order.value === 'gold' ? gainOf(b) / b.cost.copper - gainOf(a) / a.cost.copper : gainOf(b) - gainOf(a)));
  // The top three in this order, to send as one: a slot each (they're tried
  // together), and never a two-hander with an off-hand item.
  const top: Found[] = [];
  for (const f of rows) {
    if (top.length === TOP || f.equipped) continue;
    const hands = (x: Found) => x.slot === 14 || x.slot === 15;
    const twoHanded = (x: Found) => x.slot === 14 && x.item.handType === 4;
    if (top.some(t => t.slot === f.slot || (hands(t) && hands(f) && (twoHanded(t) || twoHanded(f))))) continue;
    top.push(f);
  }

  return (
    <div class="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4" onClick$={onClose$}>
      <div
        class="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-t-xl border border-slate-700 bg-slate-900 shadow-2xl sm:rounded-xl"
        stoppropagation:click
        role="dialog"
        aria-labelledby="cheap-upgrades"
      >
        <div class="border-b border-slate-800 px-5 pb-4 pt-4">
          <div class="flex items-center justify-between gap-3">
            <h3 id="cheap-upgrades" class="flex items-center gap-2 text-base font-semibold text-slate-100">
              <GoldCoins class="h-5 w-5" />
              Cheap upgrades
            </h3>
            <button onClick$={onClose$} class="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200" title="Close" aria-label="Close">
              <X class="h-4 w-4" />
            </button>
          </div>
          <p class="mt-1 text-xs leading-relaxed text-slate-400">
            Every slot's best items you can buy or craft within your budget, simulated in your build one by one. The ones that add DPS are
            listed here, to equip or send.
          </p>
          <div class="mt-3 flex flex-wrap items-center gap-2">
            <label class="flex items-center gap-1.5 text-xs font-medium text-amber-300">
              Budget per item
              <input
                type="number"
                min={1}
                inputMode="decimal"
                value={budget.value ?? ''}
                onInput$={(_, el) => (budget.value = Number(el.value) > 0 ? Number(el.value) : null)}
                onKeyDown$={e => e.key === 'Enter' && find()}
                class="w-16 rounded-md border border-amber-500/60 bg-slate-950 px-2 py-1 text-right text-xs text-slate-100 outline-hidden focus:border-sky-500"
              />
              g
            </label>
            {state.running ? (
              <button onClick$={() => stop.value?.abort()} class="rounded-lg border border-slate-600 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800">
                Stop
              </button>
            ) : (
              <button
                onClick$={find}
                disabled={!budget.value || !house.value}
                class="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
              >
                {state.searched === null ? 'Find upgrades' : 'Search again'}
              </button>
            )}
            {state.running && (
              <span class="text-xs text-amber-300" aria-live="polite">
                {state.total ? `Simulating ${Math.min(state.done + 1, state.total)} of ${state.total}` : 'Picking items…'}
                {state.eta && state.eta - Date.now() > 1500 ? ` · about ${Math.ceil((state.eta - Date.now()) / 1000)}s left` : ''}
              </span>
            )}
          </div>
          {!house.value && (
            <p class="mt-2 text-xs text-slate-500">
              {ready.value ? "There are no auction house prices for this character's realm (Hardcore has none), so there's nothing to price." : 'Loading auction house prices…'}
            </p>
          )}
        </div>

        <div class="min-h-0 flex-1 overflow-y-auto">
          {state.error && <p class="px-5 py-3 text-xs text-rose-300">{state.error}</p>}
          {rows.length > 0 && (
            <div class="flex items-center gap-2 px-5 pt-3 text-[11px] text-slate-500">
              Most
              {(
                [
                  ['dps', 'DPS'],
                  ['gold', 'DPS per gold'],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  onClick$={() => (order.value = v)}
                  class={`whitespace-nowrap rounded-full border px-2 py-px ${order.value === v ? 'border-sky-500 bg-sky-900/40 text-sky-200' : 'border-slate-700 text-slate-400 hover:text-slate-200'}`}
                >
                  {label}
                </button>
              ))}
              {shareable && top.length > 1 && (
                <button
                  onClick$={() => shareTop(top)}
                  class="ml-auto flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-500/50 px-2.5 py-px text-emerald-300 hover:bg-emerald-500/10"
                  title={`Copy the top ${top.length} as one message, with a link to try them all`}
                >
                  {copied.value === 'top' ? <Check class="h-3 w-3" /> : <Share2 class="h-3 w-3" />}
                  {copied.value === 'top' ? 'Copied' : `Share top ${top.length}`}
                </button>
              )}
              {now !== null && <span class={`hidden tabular-nums sm:inline ${shareable && top.length > 1 ? '' : 'ml-auto'}`}>now {Math.round(now).toLocaleString('en-US')} DPS · {state.iterations.toLocaleString('en-US')} fights each</span>}
            </div>
          )}
          <ul class="py-2">
            {rows.map(f => {
              const gain = gainOf(f);
              const key = `${f.slot}.${f.item.id}`;
              const known = f.cost.recipe && professions.includes(f.cost.recipe.profession);
              return (
                <li key={key} class="flex items-center gap-3 px-5 py-2 hover:bg-slate-800/60">
                  <ItemTooltip item={f.item} side="right">
                    <ItemIcon item={f.item} size={32} />
                  </ItemTooltip>
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-sm font-medium" style={{ color: QUALITY_COLORS[f.item.quality] ?? '#9d9d97' }}>
                      {f.item.name}
                    </p>
                    <p class="truncate text-[11px] text-slate-500">
                      {SLOT_LABELS[SLOTS[f.slot]]}
                      {' · '}
                      <span class={f.cost.recipe && !known ? 'text-slate-400' : 'text-amber-300'}>
                        {f.cost.recipe ? `≈ ${formatGold(f.cost.copper)}${f.cost.unpriced ? '+' : ''} to craft (${professionLabel(f.cost.recipe.profession)})` : `AH ${formatGold(f.cost.copper)}`}
                      </span>
                      {f.empty ? ' · slot was empty' : ''}
                    </p>
                  </div>
                  <span class="shrink-0 text-right leading-tight">
                    <span class="block text-sm font-semibold tabular-nums text-emerald-400">+{Math.round(gain)}</span>
                    <span class="block text-[9px] uppercase tracking-wide text-slate-500">dps</span>
                  </span>
                  {f.equipped ? (
                    <span class="flex w-16 shrink-0 items-center justify-center gap-1 text-[11px] text-emerald-400">
                      <Check class="h-3.5 w-3.5" /> On
                    </span>
                  ) : (
                    <button onClick$={() => equip(f)} class="w-16 shrink-0 rounded-md border border-slate-600 py-1 text-[11px] text-slate-200 hover:bg-slate-800">
                      Equip
                    </button>
                  )}
                  {shareable && (
                    <button
                      onClick$={() => share(f)}
                      class="shrink-0 rounded-sm p-1.5 text-emerald-400 hover:text-emerald-300"
                      aria-label={`Copy a link to ${f.item.name} as an upgrade, to send`}
                      title={copied.value === key ? 'Copied: paste it in Discord or a whisper' : 'Copy a link to this upgrade, to send'}
                    >
                      {copied.value === key ? <Check class="h-4 w-4" /> : <Share2 class="h-4 w-4" />}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {!state.running && state.searched !== null && !state.error && rows.length === 0 && (
            <p class="px-5 pb-5 text-sm text-slate-400">
              {state.total <= 1
                ? `Nothing for up to ${state.searched}g looks better than your gear by its stats.`
                : `None of the ${state.total - 1} items tried for up to ${state.searched}g adds DPS to your build.`}{' '}
              Try a bigger budget.
            </p>
          )}
          {state.unsupported.length > 0 && (
            <p class="px-5 pb-3 text-[11px] text-slate-500">
              Left out, as wowsims' engine can't simulate {state.unsupported.length === 1 ? 'it' : 'them'} yet: {state.unsupported.join(', ')}.
            </p>
          )}
          {rows.some(f => f.equipped) && (
            <p class="px-5 pb-4 text-[11px] text-slate-500">Each was simulated on your gear as it was; with one equipped, the others may add less. Search again to check.</p>
          )}
        </div>

        {house.value && (
          <div class="flex items-center justify-between gap-3 border-t border-slate-800 px-5 py-2 text-[10px] text-slate-500">
            <span class="truncate">Prices at the {house.value.label} auction house · your item filters apply</span>
            <a href={PRICES_CREDIT.url} target="_blank" rel="noopener" class="shrink-0 hover:text-slate-300">
              {PRICES_CREDIT.label}
            </a>
          </div>
        )}
      </div>
    </div>
  );
});
