// Upgrades someone sent (Share after Sim top 10, or Cheap upgrades' Share top 3):
// /<character>/?try=chest.12345,legs.678&dps=11,9&gold=6,2.5&craft=1,0 (a
// link from before, of one item, has a bare &craft). The link previews as
// the upgrades (the route's head), and the page offers to try them: the
// character's gear simulated as it is, then with them all on, both in the
// timeline.

import { $, component$, useContext, useSignal } from '@qwik.dev/core';
import { routeLoader$, useLocation } from '@qwik.dev/router';
import { itemSummary } from '~/server/items';
import { formatGold } from '~/lib/prices';
import { sameSetup } from '~/lib/runs';
import { SLOTS, SLOT_LABELS, slotFromSlug } from '~/lib/types';
import { QUALITY_COLORS, equipItem, getItemDb, loadItems, slotAcceptsItem } from '~/lib/wowDb';
import { linkMatches, parseCharacterLinks } from '~/lib/wowClient';
import { ItemDbContext, WorkspaceContext, characterDisplayName, plain, type WorkspaceTab } from '~/lib/workspace';
import { Sparkles, X } from './icons';

const PARAMS = ['try', 'dps', 'gold', 'craft'];
// At most, from one link.
const MAX = 6;

/** The upgrades a link carries, with the items' names; null when it carries none. */
// Here, beside what reads it; the route (routes/[characters]) exports it, which is what Qwik needs.
// eslint-disable-next-line qwik/loader-location
export const useSharedUpgrade = routeLoader$(async ({ url, platform }) => {
  const list = (key: string) => (url.searchParams.get(key) ?? '').split(',');
  const number = (v: string | undefined) => {
    const n = Number(v);
    return v && isFinite(n) && n > 0 ? n : null;
  };
  const gains = list('dps');
  const golds = list('gold');
  const craft = url.searchParams.get('craft');
  const upgrades = await Promise.all(
    list('try')
      .slice(0, MAX)
      .map(async (entry, i) => {
        const m = /^([a-z0-9-]+)\.(\d+)$/.exec(entry);
        const slot = m ? slotFromSlug(m[1]) : -1;
        if (!m || slot < 0) return null;
        const id = Number(m[2]);
        const gold = number(golds[i]);
        const item = await itemSummary(id, url, platform);
        return {
          slot,
          id,
          name: item?.name ?? null,
          quality: item?.quality ?? null,
          /** DPS gained, as the sender simmed it. */
          gain: number(gains[i]),
          copper: gold === null ? null : Math.round(gold * 10000),
          crafted: craft === '' || craft?.split(',')[i] === '1',
        };
      }),
  );
  const found = upgrades.filter(u => u !== null);
  return found.length ? found : null;
});

type Upgrade = NonNullable<ReturnType<typeof useSharedUpgrade>['value']>[number];

const slotName = (u: Upgrade) => SLOT_LABELS[SLOTS[u.slot]].toLowerCase();
// A craft's cost is an estimate (its reagents'); an auction house price is the price.
const priceOf = (u: Upgrade) => (u.copper === null ? '' : u.crafted ? ` for ≈ ${formatGold(u.copper)} to craft` : ` for ${formatGold(u.copper)} on the AH`);
const gainOf = (u: Upgrade) => (u.gain ? `+${Math.round(u.gain)} DPS` : '');

/** How a shared upgrade's link previews (Discord, Slack…), for the character it's for. */
export function upgradeHead(upgrades: Upgrade[], who: string) {
  if (upgrades.length === 1) {
    const u = upgrades[0];
    const item = u.name ?? 'An item';
    return {
      title: u.gain ? `${who}: ${gainOf(u)}${priceOf(u)}` : `${who}: try ${item}`,
      description: `${item} in the ${slotName(u)} slot${u.gain ? `, ${gainOf(u)}` : ''}${priceOf(u)}, simulated on Sweaty Sim. Open it to try it on ${who}'s gear and see the DPS for yourself.`,
    };
  }
  // Each simulated on its own: together they add up to about their sum.
  const dps = upgrades.reduce((sum, u) => sum + (u.gain ?? 0), 0);
  const copper = upgrades.reduce((sum, u) => sum + (u.copper ?? 0), 0);
  return {
    title: `${who}: ${upgrades.length} upgrades${dps ? `, +${Math.round(dps)} DPS` : ''}${copper ? ` for ≈ ${formatGold(copper)}` : ''}`,
    description: `${upgrades.map(u => `${u.name ?? 'an item'} (${slotName(u)})${u.gain ? ` ${gainOf(u)}` : ''}${priceOf(u)}`).join('; ')}. Simulated on Sweaty Sim: open it to try them on ${who}'s gear.`,
  };
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export const SharedUpgrade = component$(() => {
  const upgrades = useSharedUpgrade().value;
  const ws = useContext(WorkspaceContext);
  const db = useContext(ItemDbContext);
  const link = parseCharacterLinks(useLocation().params.characters)[0];
  const step = useSignal<'offer' | 'base' | 'item' | 'done' | 'closed'>('offer');
  const gained = useSignal<number | null>(null);
  const problem = useSignal<string | null>(null);

  // The link's work is done: it's no longer in the address, to copy on.
  const forget = $(() => {
    const u = new URL(window.location.href);
    for (const p of PARAMS) u.searchParams.delete(p);
    window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash);
  });

  // The tab's DPS as it is now: its run if there is one, else a new one (the panel's Simulate).
  const simulated = $(async (tab: WorkspaceTab) => {
    const run = () => {
      const config = plain(tab.config);
      return [...tab.runs].reverse().find(r => !r.pending && sameSetup(r.config, config));
    };
    // After an edit, Auto may already be on it.
    await sleep(400);
    while (!db.value || ws.sim.busy) await sleep(150);
    if (run()) return run()!.dps;
    ws.simRequests++;
    await sleep(300);
    while (ws.sim.busy) await sleep(150);
    return run()?.dps ?? null;
  });

  const tryThem = $(async (tab: WorkspaceTab, list: Upgrade[]) => {
    forget();
    problem.value = null;
    await loadItems(list.map(u => u.id)).catch(() => false);
    const items = (await getItemDb()).itemsById;
    // Those the character can wear, in their slots.
    const wearable = list.flatMap(u => {
      const item = items.get(u.id);
      return item && slotAcceptsItem(u.slot, item, tab.config.classId) ? [{ u, item }] : [];
    });
    if (!wearable.length) {
      problem.value = list.length === 1 ? "That item can't go in this character's gear." : "None of those items can go in this character's gear.";
      return;
    }
    step.value = 'base';
    const before = await simulated(tab);
    if (before === null) {
      problem.value = ws.error ?? "The simulation didn't finish.";
      step.value = 'offer';
      return;
    }
    step.value = 'item';
    let gear = plain(tab.config.gear);
    for (const { u, item } of wearable) gear = plain(equipItem(gear, item, u.slot, items));
    tab.config.gear = gear;
    const after = await simulated(tab);
    if (after === null) {
      problem.value = ws.error ?? "The simulation didn't finish.";
      step.value = 'offer';
      return;
    }
    gained.value = after - before;
    step.value = 'done';
  });

  if (!upgrades || !link || step.value === 'closed') return null;
  // On its character's tab, once it's open.
  const tab = ws.tabs.find(t => t.characterName && linkMatches(link, { name: t.characterName, region: t.region, ruleset: t.ruleset }));
  if (!tab || ws.activeKey !== tab.key) return null;
  const who = characterDisplayName(tab.characterName);
  const one = upgrades.length === 1;
  const first = upgrades[0];
  const named = (u: Upgrade) => (
    <span key={u.id} class="font-semibold" style={{ color: u.quality !== null ? QUALITY_COLORS[u.quality] : undefined }}>
      {u.name ?? 'an item'}
    </span>
  );
  const wearing = step.value === 'offer' && upgrades.every(u => tab.config.gear[u.slot]?.id === u.id);
  const busy = step.value === 'base' || step.value === 'item';
  const them = one ? 'it' : 'them';

  return (
    <section
      class="flex items-start gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/5 px-4 py-3"
      aria-label={one ? 'An upgrade sent to you' : 'Upgrades sent to you'}
    >
      <Sparkles class="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
      <div class="min-w-0 flex-1 text-sm">
        {one ? (
          <p class="text-slate-200">
            An upgrade for {who}'s {slotName(first)}: {named(first)}
          </p>
        ) : (
          <>
            <p class="text-slate-200">
              {upgrades.length} upgrades for {who}:
            </p>
            <ul class="mt-1 space-y-0.5 text-xs text-slate-400">
              {upgrades.map(u => (
                <li key={u.id}>
                  {named(u)} · {slotName(u)}
                  {u.gain ? ` · ${gainOf(u)}` : ''}
                  {priceOf(u)}
                </li>
              ))}
            </ul>
          </>
        )}
        <p class="mt-1 text-xs text-slate-400" aria-live="polite">
          {problem.value ? (
            <span class="text-rose-300">{problem.value}</span>
          ) : wearing ? (
            `${who} already has ${them} on.`
          ) : step.value === 'base' ? (
            `Simulating ${who}'s gear as it is…`
          ) : step.value === 'item' ? (
            `Simulating with ${one ? (first.name ?? 'it') : 'them all on'}…`
          ) : step.value === 'done' && gained.value !== null ? (
            `${gained.value >= 0 ? '+' : '−'}${Math.abs(Math.round(gained.value))} DPS with ${one ? 'it' : 'them all'} on this gear. ${one ? "It's" : "They're"} on now, and the timeline has both runs.`
          ) : (
            `${one && first.gain ? `${gainOf(first)}${priceOf(first)} when it was simmed. ` : ''}Try ${them}: ${who}'s gear is simulated as it is, then with ${one ? 'it' : 'them all on'}.`
          )}
        </p>
      </div>
      {step.value === 'offer' && !wearing && (
        <button
          onClick$={() => tryThem(tab, upgrades)}
          disabled={ws.sim.busy}
          class="shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
        >
          Try {them}
        </button>
      )}
      {!busy && (
        <button
          onClick$={() => {
            forget();
            step.value = 'closed';
          }}
          class="shrink-0 rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          aria-label="Close"
          title="Close"
        >
          <X class="h-4 w-4" />
        </button>
      )}
    </section>
  );
});
