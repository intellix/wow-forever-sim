import { $, component$, useSignal, useStore, useVisibleTask$ } from '@qwik.dev/core';
import { importCharacter } from '~/lib/importCharacter';
import { simulateBuild } from '~/lib/simEngine';
import { classCrest, specIcon, specOf } from '~/lib/specs';
import { CLASS_COLORS, CLASS_NAMES, MAX_LEVEL, RULESETS } from '~/lib/types';
import { getItemDb, spellIconUrl } from '~/lib/wowDb';
import { gearScore } from '~/lib/gearScore';
import { withSpec } from '~/lib/workspace';
import type { GuildMember, GuildRoster } from '~/lib/guild';
import { Brand } from './Brand';
import { Check, Link, Sparkles } from './icons';

// A guild's members side by side: each one's current DPS, simulated in this
// browser on demand (a member at a time, or all of them in turn), with the
// gear and talents the Armory has for them, and a way into the planner.

/** Fast enough to run a whole guild through: about a second each. */
const ITERATIONS = 1000;

interface MemberResult {
  status: 'running' | 'done' | 'skipped' | 'error';
  /** While running: fetching from the Armory, then simulating. */
  phase?: 'import' | 'sim';
  progress?: number;
  dps?: number;
  dpsLow?: number;
  dpsHigh?: number;
  specKey?: string;
  specName?: string;
  ilvl?: number;
  /** GearScore (src/lib/gearScore.ts). */
  gs?: number;
  ruleset?: string;
  note?: string;
}

const storeKey = (g: GuildRoster) => `guildforge.guild.${g.region}.${g.slug}`;
const rankLabel = (rank: number) => (rank === 0 ? 'Guild Master' : `Rank ${rank}`);

// A member's planner link, with their ruleset once a sim has found it.
const memberLink = (g: GuildRoster, m: GuildMember, r?: MemberResult) => `/${m.slug}-${g.region}${r?.ruleset ? `-${r.ruleset}` : ''}/`;

export const GuildPage = component$<{ roster: GuildRoster }>(({ roster }) => {
  const state = useStore<{ results: Record<string, MemberResult>; queue: string[]; running: string | null }>({
    results: {},
    queue: [],
    running: null,
  });
  const onlyMax = useSignal(true);
  const classFilter = useSignal<number | null>(null);
  const sort = useSignal<'rank' | 'dps'>('rank');
  const copied = useSignal(false);
  // Where this browser keeps the guild's results: a plain string, which the
  // browser-side code below can hold on to without the whole roster.
  const key = storeKey(roster);

  // This browser's earlier results for the guild.
  // eslint-disable-next-line qwik/no-use-visible-task -- browser storage
  useVisibleTask$(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, MemberResult>;
      // Replaced whole, not key by key: the rows rendered on the server then show them.
      state.results = { ...saved, ...state.results };
    } catch {
      // Nothing saved, or unreadable: start fresh.
    }
  }, { strategy: 'document-ready' });

  // A member's finished result: shown, and kept in this browser for next time.
  const finish = $((slug: string, result: MemberResult) => {
    state.results = { ...state.results, [slug]: result };
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, MemberResult>;
      saved[slug] = result;
      localStorage.setItem(key, JSON.stringify(saved));
    } catch {
      // Storage off-limits: results last for this visit.
    }
  });

  const simulateMember = $(async (m: GuildMember) => {
    if (m.level < MAX_LEVEL) {
      await finish(m.slug, { status: 'skipped', note: `Level ${m.level}: the sim is for level ${MAX_LEVEL}` });
      return;
    }
    state.results = { ...state.results, [m.slug]: { status: 'running', phase: 'import' } };
    try {
      const imported = await importCharacter({ name: m.slug, region: roster.region as 'eu', ruleset: 'pve' });
      const ruleset = RULESETS.find(r => r.apiName === imported.character.ruleset)?.key;
      const config = withSpec(imported.config);
      const spec = specOf(config);
      if (!spec?.supported) {
        await finish(m.slug, { status: 'skipped', ruleset, specKey: spec?.key, specName: spec?.name, note: `${spec?.name ?? 'This spec'} isn't simulated (healers)` });
        return;
      }
      const db = await getItemDb();
      const worn = gearScore(config.gear.map(e => (e ? db.itemsById.get(e.id) : null)), config.classId);
      state.results = { ...state.results, [m.slug]: { status: 'running', phase: 'sim', progress: 0 } };
      const result = await simulateBuild(config, { iterations: ITERATIONS }, p => {
        const r = state.results[m.slug];
        if (r?.status === 'running') r.progress = Math.round((p.iterationsDone / p.totalIterations) * 100);
      });
      await finish(m.slug, {
        status: 'done',
        dps: result.dps,
        dpsLow: result.dpsLow,
        dpsHigh: result.dpsHigh,
        specKey: spec.key,
        specName: spec.name,
        ilvl: worn?.ilvl,
        gs: worn?.score,
        ruleset,
      });
    } catch (e) {
      await finish(m.slug, { status: 'error', note: e instanceof Error ? e.message : 'Simulation failed' });
    }
  });

  // One sim at a time (they share the engine), in the order asked for.
  const pump = $(async () => {
    if (state.running) return;
    while (state.queue.length) {
      const slug = state.queue.shift()!;
      const m = roster.members.find(x => x.slug === slug);
      if (!m) continue;
      state.running = slug;
      await simulateMember(m);
    }
    state.running = null;
  });
  const enqueue = $((slugs: string[]) => {
    for (const s of slugs) if (s !== state.running && !state.queue.includes(s)) state.queue.push(s);
    return pump();
  });

  const classes = [...new Set(roster.members.map(m => m.classId))].filter(id => CLASS_NAMES[id]).sort((a, b) => CLASS_NAMES[a].localeCompare(CLASS_NAMES[b]));
  const shown = roster.members
    .filter(m => (!onlyMax.value || m.level >= MAX_LEVEL) && (!classFilter.value || m.classId === classFilter.value))
    .sort((a, b) => (sort.value === 'dps' ? (state.results[b.slug]?.dps ?? -1) - (state.results[a.slug]?.dps ?? -1) : 0));
  const maxCount = roster.members.filter(m => m.level >= MAX_LEVEL).length;
  const best = Math.max(0, ...shown.map(m => state.results[m.slug]?.dps ?? 0));
  // BEST: the guild's highest DPS so far (filters aside), once there's
  // someone to beat.
  const simulated = Object.values(state.results).filter(r => r.status === 'done' && r.dps);
  const topDps = simulated.length >= 2 ? Math.max(...simulated.map(r => r.dps!)) : null;
  const todo = shown.filter(m => {
    const r = state.results[m.slug];
    return m.level >= MAX_LEVEL && (!r || r.status === 'error');
  });
  const busy = !!state.running || state.queue.length > 0;
  const done = shown.filter(m => state.results[m.slug]?.status === 'done').length;

  return (
    <div class="min-h-screen bg-slate-900 text-slate-100">
      <header class="sticky top-0 z-40 border-b border-slate-800 bg-slate-950/80 backdrop-blur-sm">
        <div class="mx-auto flex max-w-5xl items-center gap-3 px-4 py-2">
          <Brand />
          <a href="/" class="ml-auto rounded-lg border border-slate-600 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800">
            Open the planner
          </a>
        </div>
      </header>

      <main class="mx-auto max-w-5xl px-4 py-6">
        <div class="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p class="text-xs font-semibold uppercase tracking-[0.2em] text-amber-400/90">
              Guild · {roster.region.toUpperCase()} · {roster.faction}
            </p>
            <h1 class="mt-1 text-3xl font-bold tracking-tight">{roster.name}</h1>
            <p class="mt-1 text-sm text-slate-400">
              {roster.members.length} members · {maxCount} at level {MAX_LEVEL}
            </p>
          </div>
          <div class="flex items-center gap-2">
            <button
              onClick$={async () => {
                try {
                  await navigator.clipboard.writeText(location.href);
                  copied.value = true;
                  setTimeout(() => (copied.value = false), 2000);
                } catch {
                  prompt('Copy this link to share the guild:', location.href);
                }
              }}
              class="flex items-center gap-1.5 rounded-lg border border-slate-600 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800"
              title="Copy this page's link, to send to the guild"
            >
              {copied.value ? <Check class="h-4 w-4 text-emerald-400" /> : <Link class="h-4 w-4" />}
              {copied.value ? 'Link copied' : 'Share'}
            </button>
            {busy ? (
              <button
                onClick$={() => (state.queue = [])}
                class="rounded-lg border border-amber-500/60 px-4 py-2 text-sm font-semibold text-amber-200 hover:bg-amber-500/10"
                title="Stop after the member being simulated now"
              >
                Stop ({state.queue.length + 1} left)
              </button>
            ) : (
              <button
                onClick$={() => enqueue(todo.map(m => m.slug))}
                disabled={!todo.length}
                class="flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-40"
              >
                <Sparkles class="h-4 w-4" />
                {todo.length ? `Simulate all (${todo.length})` : 'All simulated'}
              </button>
            )}
          </div>
        </div>

        <p class="mt-3 text-xs leading-relaxed text-slate-500">
          Each character is simulated with the gear and talents the Armory has for them now, their spec's standard rotation,
          consumables and buffs, on a 3-minute boss fight ({ITERATIONS.toLocaleString('en-US')} fights each), so they compare
          fairly. It all runs in your browser, and results are kept here for next time.
        </p>

        {/* Filters and order. */}
        <div class="mt-4 flex flex-wrap items-center gap-1.5">
          <button
            onClick$={() => (onlyMax.value = !onlyMax.value)}
            class={`rounded-full border px-2.5 py-1 text-xs ${onlyMax.value ? 'border-amber-500/60 bg-amber-500/10 text-amber-200' : 'border-slate-700 text-slate-400 hover:text-slate-200'}`}
          >
            Level {MAX_LEVEL} only
          </button>
          <span class="mx-1 h-4 w-px bg-slate-700" aria-hidden="true" />
          {classes.map(id => (
            <button
              key={id}
              onClick$={() => (classFilter.value = classFilter.value === id ? null : id)}
              class={`flex items-center gap-1 rounded-full border py-0.5 pl-0.5 pr-2 text-xs ${classFilter.value === id ? 'border-slate-400 bg-slate-800 text-slate-100' : 'border-slate-700 text-slate-400 hover:text-slate-200'}`}
              title={`Only ${CLASS_NAMES[id]}s`}
            >
              {classCrest(id) && <img src={spellIconUrl(classCrest(id)!)} alt="" width={18} height={18} class="h-[18px] w-[18px] rounded-full" />}
              <span style={{ color: CLASS_COLORS[id] }}>{CLASS_NAMES[id]}</span>
            </button>
          ))}
          <label class="ml-auto flex items-center gap-2 text-xs text-slate-400">
            Order
            <select onChange$={(_, el) => (sort.value = el.value as 'rank' | 'dps')} class="rounded-lg border border-slate-700 bg-slate-900 py-1 pl-2 pr-7 text-xs text-slate-200">
              <option value="rank" selected={sort.value === 'rank'}>
                Guild rank
              </option>
              <option value="dps" selected={sort.value === 'dps'}>
                {done ? `DPS (${done} simulated)` : 'DPS'}
              </option>
            </select>
          </label>
        </div>

        <ul class="mt-3 divide-y divide-slate-800 overflow-hidden rounded-xl border border-slate-800 bg-slate-800/30">
          {shown.map(m => {
            const r = state.results[m.slug];
            const color = CLASS_COLORS[m.classId];
            const crest = classCrest(m.classId);
            const icon = r?.specKey ? specIcon(r.specKey) : undefined;
            const queued = state.queue.includes(m.slug);
            return (
              <li key={m.slug} class="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:flex-nowrap">
                <a href={memberLink(roster, m, r)} class="flex min-w-0 flex-1 items-center gap-3" title={`Open ${m.name} in the planner`}>
                  {crest ? (
                    <img src={spellIconUrl(crest)} alt="" width={36} height={36} class="h-9 w-9 shrink-0 rounded-md ring-1 ring-white/10" />
                  ) : (
                    <span class="h-9 w-9 shrink-0 rounded-md bg-slate-800" />
                  )}
                  <span class="min-w-0">
                    <span class="flex min-w-0 items-center gap-2">
                      <span class="truncate font-medium hover:underline" style={{ color }}>
                        {m.name}
                      </span>
                      {topDps !== null && r?.status === 'done' && r.dps === topDps && (
                        <span
                          class="shrink-0 rounded-sm border border-amber-400/60 bg-amber-400/10 px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-amber-300"
                          title="The guild's highest DPS so far"
                        >
                          Best
                        </span>
                      )}
                    </span>
                    <span class="flex items-center gap-1.5 text-xs text-slate-500">
                      <span>Level {m.level}</span>
                      <span aria-hidden="true">·</span>
                      <span>{rankLabel(m.rank)}</span>
                      {r?.specName && (
                        <>
                          <span aria-hidden="true">·</span>
                          {icon && <img src={spellIconUrl(icon)} alt="" width={14} height={14} class="h-3.5 w-3.5 rounded-full" />}
                          <span class="text-slate-400">{r.specName}</span>
                        </>
                      )}
                      {r?.gs !== undefined && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span title="GearScore, as the TacoTip and GearScoreLite addons count it">GS {r.gs.toLocaleString('en-US')}</span>
                        </>
                      )}
                      {r?.ilvl && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span title="Average item level of the gear worn">ilvl {r.ilvl}</span>
                        </>
                      )}
                    </span>
                  </span>
                </a>

                {/* The result: DPS and a bar against the best shown, or what's happening. */}
                <div class="w-full min-w-0 sm:w-64">
                  {r?.status === 'done' ? (
                    <>
                      <div class="flex items-baseline justify-between gap-2">
                        <span class="text-lg font-bold tabular-nums text-slate-100">{r.dps!.toLocaleString('en-US')}</span>
                        <span class="text-[11px] text-slate-500">DPS ± {Math.round((r.dpsHigh! - r.dpsLow!) / 2)}</span>
                      </div>
                      <span class="mt-1 block h-1.5 rounded-full bg-slate-800">
                        <span class="block h-1.5 rounded-full" style={{ width: `${best ? (r.dps! / best) * 100 : 0}%`, background: color }} />
                      </span>
                    </>
                  ) : r?.status === 'running' ? (
                    <div class="text-xs text-amber-200">
                      {r.phase === 'import' ? 'Fetching from the Armory…' : `Simulating… ${r.progress ?? 0}%`}
                      <span class="mt-1 block h-1.5 rounded-full bg-slate-800">
                        <span class="block h-1.5 rounded-full bg-amber-400 transition-all" style={{ width: `${r.phase === 'sim' ? (r.progress ?? 0) : 4}%` }} />
                      </span>
                    </div>
                  ) : r?.status === 'skipped' || r?.status === 'error' ? (
                    <p class={`text-xs ${r.status === 'error' ? 'text-rose-300' : 'text-slate-500'}`}>{r.note}</p>
                  ) : queued ? (
                    <p class="text-xs text-slate-500">Waiting…</p>
                  ) : null}
                </div>

                <div class="flex shrink-0 items-center gap-1.5">
                  {m.level >= MAX_LEVEL && r?.status !== 'running' && !queued && (
                    <button
                      onClick$={() => enqueue([m.slug])}
                      class="rounded-md border border-slate-600 px-2.5 py-1 text-xs text-slate-200 hover:border-amber-500/70 hover:text-amber-200"
                    >
                      {r?.status === 'done' ? 'Again' : 'Simulate'}
                    </button>
                  )}
                  <a href={memberLink(roster, m, r)} class="rounded-md bg-slate-700 px-2.5 py-1 text-xs text-slate-100 hover:bg-slate-600">
                    Open
                  </a>
                </div>
              </li>
            );
          })}
          {!shown.length && <li class="px-4 py-6 text-center text-sm text-slate-500">No members match the filters.</li>}
        </ul>
      </main>
    </div>
  );
});
