// An upgrade someone sent (the item list's Share, after Sim top 10):
// /<character>/?try=chest.12345&dps=11&gold=6&craft. The link previews as
// the upgrade (the route's head), and the page offers to try it: the
// character's gear simulated as it is, then with the item, both in the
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

/** The upgrade a link carries, with the item's name; null when it carries none. */
// Here, beside what reads it; the route (routes/[characters]) exports it, which is what Qwik needs.
// eslint-disable-next-line qwik/loader-location
export const useSharedUpgrade = routeLoader$(async ({ url, platform }) => {
  const m = /^([a-z0-9-]+)\.(\d+)$/.exec(url.searchParams.get('try') ?? '');
  const slot = m ? slotFromSlug(m[1]) : -1;
  if (!m || slot < 0) return null;
  const id = Number(m[2]);
  const number = (key: string) => {
    const n = Number(url.searchParams.get(key));
    return url.searchParams.has(key) && isFinite(n) && n > 0 ? n : null;
  };
  const gold = number('gold');
  const item = await itemSummary(id, url, platform);
  return {
    slot,
    id,
    name: item?.name ?? null,
    quality: item?.quality ?? null,
    /** DPS gained, as the sender simmed it. */
    gain: number('dps'),
    copper: gold === null ? null : Math.round(gold * 10000),
    crafted: url.searchParams.has('craft'),
  };
});

type Upgrade = NonNullable<ReturnType<typeof useSharedUpgrade>['value']>;

const slotName = (u: Upgrade) => SLOT_LABELS[SLOTS[u.slot]].toLowerCase();
const priceOf = (u: Upgrade) => (u.copper === null ? '' : ` for ≈ ${formatGold(u.copper)}${u.crafted ? ' to craft' : ''}`);

/** How a shared upgrade's link previews (Discord, Slack…), for the character it's for. */
export function upgradeHead(u: Upgrade, who: string) {
  const item = u.name ?? 'An item';
  return {
    title: u.gain ? `${who}: +${Math.round(u.gain)} DPS${priceOf(u)}` : `${who}: try ${item}`,
    description: `${item} in the ${slotName(u)} slot${u.gain ? `, +${Math.round(u.gain)} DPS` : ''}${priceOf(u)}, simulated on Sweaty Sim. Open it to try it on ${who}'s gear and see the DPS for yourself.`,
  };
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export const SharedUpgrade = component$(() => {
  const upgrade = useSharedUpgrade().value;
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

  const tryIt = $(async (tab: WorkspaceTab, u: Upgrade) => {
    forget();
    problem.value = null;
    await loadItems([u.id]).catch(() => false);
    const items = (await getItemDb()).itemsById;
    const item = items.get(u.id);
    if (!item || !slotAcceptsItem(u.slot, item, tab.config.classId)) {
      problem.value = item ? `${item.name} can't go in this character's ${slotName(u)} slot.` : "That item couldn't be found.";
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
    tab.config.gear = plain(equipItem(plain(tab.config.gear), item, u.slot, items));
    const after = await simulated(tab);
    if (after === null) {
      problem.value = ws.error ?? "The simulation didn't finish.";
      step.value = 'offer';
      return;
    }
    gained.value = after - before;
    step.value = 'done';
  });

  if (!upgrade || !link || step.value === 'closed') return null;
  // On its character's tab, once it's open.
  const tab = ws.tabs.find(t => t.characterName && linkMatches(link, { name: t.characterName, region: t.region, ruleset: t.ruleset }));
  if (!tab || ws.activeKey !== tab.key) return null;
  const who = characterDisplayName(tab.characterName);
  const name = upgrade.name ?? 'This item';
  const wearing = step.value === 'offer' && tab.config.gear[upgrade.slot]?.id === upgrade.id;
  const busy = step.value === 'base' || step.value === 'item';

  return (
    <section class="flex items-start gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/5 px-4 py-3" aria-label="An upgrade sent to you">
      <Sparkles class="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
      <div class="min-w-0 flex-1 text-sm">
        <p class="text-slate-200">
          An upgrade for {who}'s {slotName(upgrade)}:{' '}
          <span class="font-semibold" style={{ color: upgrade.quality !== null ? QUALITY_COLORS[upgrade.quality] : undefined }}>
            {name}
          </span>
        </p>
        <p class="mt-0.5 text-xs text-slate-400" aria-live="polite">
          {problem.value
            ? <span class="text-rose-300">{problem.value}</span>
            : wearing
              ? `${who} already has it on.`
              : step.value === 'base'
                ? `Simulating ${who}'s gear as it is…`
                : step.value === 'item'
                  ? `Simulating with ${name}…`
                  : step.value === 'done' && gained.value !== null
                    ? `${gained.value >= 0 ? '+' : '−'}${Math.abs(gained.value).toFixed(1)} DPS with it on this gear. It's on now, and the timeline has both runs.`
                    : `${upgrade.gain ? `+${Math.round(upgrade.gain)} DPS${priceOf(upgrade)} when it was simmed. ` : ''}Try it: ${who}'s gear is simulated as it is, then with it.`}
        </p>
      </div>
      {step.value === 'offer' && !wearing && (
        <button
          onClick$={() => tryIt(tab, upgrade)}
          disabled={ws.sim.busy}
          class="shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
        >
          Try it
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
