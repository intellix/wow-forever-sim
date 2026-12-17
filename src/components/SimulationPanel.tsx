import { $, component$, noSerialize, useContext, useSignal, useVisibleTask$, type NoSerialize } from '@qwik.dev/core';
import { gearStats, statsForRole } from '~/lib/statsEngine';
import { specOf } from '~/lib/specs';
import { gearLoaded } from '~/lib/wowDb';
import { MAX_LEVEL, simSettingsOf } from '~/lib/types';
import { encounterKey, encounterLabel, formatFightLength, previousComparable, sameSetup } from '~/lib/runs';
import { simulateBuild } from '~/lib/simEngine';
import { describeChange } from '~/lib/describeChange';
import { HoverStatContext, IDLE_SIM, ItemDbContext, WorkspaceContext, activeTabOf, plain } from '~/lib/workspace';
import { readAutoSim, writeAutoSim } from '~/lib/collapsed';
import { ChartBar, Sparkles } from './icons';
import { Bar, TextBar } from './SkeletonParts';

const FIGHT_LENGTHS = [120, 180, 300, 480];

const SELECT = 'mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 py-1.5 pl-2 pr-7 text-slate-100 outline-hidden';

// The panel's layout, shared with SimulationSkeleton so the two stay the same shape.
const CARD = 'rounded-xl border border-slate-800 bg-linear-to-b from-slate-800/60 to-slate-800/30 p-5';
const HEAD = 'mb-3 flex items-center gap-2';
const TITLE = 'text-sm font-semibold uppercase tracking-wide text-slate-300';
const FIELDS = 'grid grid-cols-2 gap-3 text-xs';
const FIELD = 'block text-slate-400';
const BUTTON = 'relative mt-3 w-full overflow-hidden rounded-lg px-4 py-2.5 text-sm font-semibold';
const AUTO = 'mt-2 flex cursor-pointer items-center justify-between gap-3 text-xs text-slate-400';
const SWITCH = 'relative h-5 w-9 shrink-0 rounded-full';
const STATS = 'mt-4';
const STATS_HEAD = 'mb-1 flex items-baseline justify-between text-[10px] uppercase tracking-wide text-slate-500';
// At least four rows tall, as the loading rows are, so a spec with fewer stats doesn't move what's below.
const STATS_GRID = 'grid min-h-24 grid-cols-2 content-start gap-x-4 gap-y-1 text-xs';
const STAT_ROW = '-mx-1 flex items-baseline justify-between gap-2 rounded-sm border-b border-slate-800 px-1 py-0.5';

/** Gear stats before the item database is there: four rows of placeholders. */
const StatsLoading = () => (
  <div class={STATS} aria-hidden="true" data-sk="simulation-stats">
    <div class={STATS_HEAD}>
      <TextBar class="w-16" />
    </div>
    <div class={STATS_GRID}>
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} class={STAT_ROW}>
          <TextBar class={i % 2 ? 'w-16' : 'w-20'} />
          <TextBar class="w-6" />
        </div>
      ))}
    </div>
  </div>
);

/** SimulationPanel while the page loads: the same controls, and its gear stats loading. */
export const SimulationSkeleton = () => (
  <section data-sk="simulation" class={CARD} style={{ minHeight: 'var(--sk-simulation)' }}>
    <div class={HEAD} data-sk="simulation-head">
      <Bar class="h-4 w-4" />
      <h3 class={TITLE}>
        <TextBar class="w-24" />
      </h3>
    </div>
    <div class={FIELDS} data-sk="simulation-fields">
      {[0, 1].map(i => (
        <div key={i} class={FIELD}>
          <TextBar class="w-16" />
          <div class={`${SELECT} border-transparent bg-slate-700/40`}>{'\u200b'}</div>
        </div>
      ))}
    </div>
    <div class={`${BUTTON} animate-pulse bg-slate-700/50`} data-sk="simulation-button">
      {'\u200b'}
    </div>
    <div class={AUTO} data-sk="simulation-auto">
      <TextBar class="w-14" />
      <Bar class={`${SWITCH} rounded-full`} />
    </div>
    <StatsLoading />
  </section>
);

const formatSeconds = (s: number) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);

// Time left from the pace so far. Ticks once a second and glides toward each
// new estimate, rather than jumping every time a block finishes.
const TimeLeft = component$(() => {
  const ws = useContext(WorkspaceContext);
  const seconds = useSignal<number | null>(null);

  // eslint-disable-next-line qwik/no-use-visible-task -- a clock, only while a run is shown
  useVisibleTask$(({ cleanup }) => {
    let shown: number | null = null;
    const timer = setInterval(() => {
      const { phase, startedAt, done, total } = ws.sim;
      if (phase !== 'running' || !done) return;
      const estimate = (((Date.now() - startedAt) / done) * (total - done)) / 1000;
      shown = shown === null ? estimate : Math.max(0, shown - 1 + 0.3 * (estimate - (shown - 1)));
      seconds.value = Math.max(1, Math.ceil(shown));
    }, 1000);
    cleanup(() => clearInterval(timer));
  });

  return <span>{seconds.value === null ? '' : ` · ${formatSeconds(seconds.value)} left`}</span>;
});

// Runs the official engine for the active tab, then records the run on the
// build's timeline (creating the build on its first run).
// A phone or tablet: a coarse pointer, and no hover to speak of.
const touchScreen = () => matchMedia('(pointer: coarse)').matches;

export const SimulationPanel = component$(() => {
  const ws = useContext(WorkspaceContext);
  const db = useContext(ItemDbContext);
  // "Nothing changed": shown on the tab it was for, until the next Simulate.
  const notice = useSignal<{ tabKey: string; text: string } | null>(null);
  const hoverStat = useContext(HoverStatContext);
  // Auto: simulate after every change (remembered in this browser).
  const auto = useSignal(readAutoSim());
  // The setup last seen, so only an edit (not a tab switch) starts an auto run.
  const seen = useSignal<{ key: string | null; config: string } | null>(null);
  // A change made while a sim runs: that run is stopped, and one more starts once it has.
  const queued = useSignal(false);
  // The panel's own Simulate button, and whether it's on screen (else the bottom bar shows).
  const simButton = useSignal<HTMLButtonElement>();
  const buttonInView = useSignal(false);
  // Started at once, not when this panel scrolls into view (the default): the
  // bar is for while it's out of view.
  // eslint-disable-next-line qwik/no-use-visible-task -- watches the button's visibility
  useVisibleTask$(
    ({ track, cleanup }) => {
      const el = track(simButton);
      if (!el) return;
      const io = new IntersectionObserver(([e]) => (buttonInView.value = e.isIntersecting));
      io.observe(el);
      cleanup(() => io.disconnect());
    },
    { strategy: 'document-ready' },
  );
  const running = useSignal<NoSerialize<AbortController>>();
  const tab = activeTabOf(ws);
  if (!tab) return null;

  // Note: JSX below reads ws.sim.busy directly rather than this const. An
  // expression mixing a render-time const with a live store read (like
  // ws.sim.progress) becomes a fine-grained signal that keeps the stale const.
  const busy = ws.sim.busy;

  // Gear stats now, and when imported (none for a blank build).
  // Placeholders until every item counted has arrived.
  const itemDb = db.value && gearLoaded(db.value, [...tab.config.gear, ...(tab.imported?.gear ?? [])]) ? db.value : undefined;
  const gearNow = itemDb ? gearStats(itemDb, tab.config.gear) : null;
  const gearWas = itemDb && tab.imported ? gearStats(itemDb, tab.imported.gear) : null;
  // The spec's usual stats, then any other stat the changes moved.
  const roleStats = statsForRole(specOf(tab.config)?.role);
  const moved = Object.keys({ ...gearNow, ...gearWas }).filter(
    name => !roleStats.includes(name) && Math.round(gearNow?.[name] ?? 0) !== Math.round(gearWas?.[name] ?? gearNow?.[name] ?? 0),
  );
  const rows = gearNow
    ? [...roleStats, ...moved]
        .map(name => {
          const now = Math.round(gearNow[name] ?? 0);
          const was = gearWas ? Math.round(gearWas[name] ?? 0) : now;
          return { name, now, was, delta: now - was };
        })
        .filter(r => r.now || r.was)
    : [];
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
  const fightLength = simSettingsOf(tab.config).fightLengthSec;
  // Until the first estimate arrives, keep the previous number (dimmed).
  const headlineDps = busy ? (ws.sim.liveDps ?? shown?.dps ?? null) : (shown?.dps ?? null);
  // Only the finished result is compared: the live estimate wobbles by a DPS
  // or two each batch, which made the comparison flicker.
  const dpsDelta = !busy && headlineDps !== null && compareTo ? headlineDps - compareTo.dps : null;

  // One simulation of the active character: a click, or an automatic run
  // after a change (Auto). Returns when it's done.
  const runSim = $(async (auto: boolean) => {
    const tab = activeTabOf(ws);
    // Not before the item database is here (the button waits for it too).
    if (!tab || !db.value || ws.sim.busy) return;
    ws.error = null;
    notice.value = null;
    // Snapshot now: the run records the setup as it was when started,
    // even if the tab is edited while the engine works.
    const config = plain(tab.config);
    // Nothing changed since a run (of at least these iterations) whose
    // result is still here: that result, and no new run in the timeline.
    const same = [...tab.runs].reverse().find(r => !r.pending && sameSetup(r.config, config));
    const kept = same && (tab.simResultRunId === same.id && tab.simResult ? plain(tab.simResult) : same.result);
    // Only a whole result: one saved in this browser has no fight log (the
    // timeline and combat log), which only a new run brings back.
    if (same && kept?.log && same.iterations >= ws.simOptions.iterations) {
      tab.simResult = kept;
      tab.simResultRunId = same.id;
      tab.activeRunId = same.id;
      const which = same.id === tab.runs[tab.runs.length - 1].id ? 'the last run' : `“${same.label}”`;
      if (!auto) notice.value = { tabKey: tab.key, text: `Nothing changed since ${which}, so its result is shown. Change something to simulate again.` };
      return;
    }
    ws.sim = { ...IDLE_SIM, busy: true, total: ws.simOptions.iterations };
    const controller = new AbortController();
    running.value = noSerialize(controller);
    try {
      const result = await simulateBuild(config, plain(ws.simOptions), p => {
        if (p.phase === 'running' && ws.sim.phase === 'loading') ws.sim.startedAt = Date.now();
        ws.sim.phase = p.phase;
        ws.sim.done = p.iterationsDone;
        ws.sim.total = p.totalIterations;
        ws.sim.progress = Math.round((p.iterationsDone / p.totalIterations) * 100);
        ws.sim.liveDps = p.partialDps;
      }, controller.signal);
      tab.simResult = result;
      tab.simResultRunId = null;
      const record = {
        dps: result.dps,
        dpsLow: result.dpsLow,
        dpsHigh: result.dpsHigh,
        iterations: result.iterations,
        config,
        // Kept in this browser (latest run only, without the fight log).
        result: { ...result, log: undefined },
      };
      // The same setup simulated again (more iterations, or its result
      // no longer kept): that run, refreshed, not a new one.
      if (same) {
        const refreshed = { ...same, ...record };
        tab.runs = tab.runs.map(r => (r.id === same.id ? refreshed : r));
        tab.activeRunId = same.id;
        tab.simResultRunId = same.id;
        return;
      }
      // The unchanged setup fills in the baseline the timeline starts with.
      const baseline = tab.runs.findIndex(r => r.pending && sameSetup(r.config, config));
      if (baseline >= 0) {
        const filled = { ...tab.runs[baseline], ...record, createdAt: new Date().toISOString(), pending: false };
        tab.runs = tab.runs.map((r, i) => (i === baseline ? filled : r));
        tab.activeRunId = filled.id;
        tab.simResultRunId = filled.id;
        return;
      }
      const { label, changes } = await describeChange(config, plain(tab.runs));
      const saved = {
        id: crypto.randomUUID(),
        label,
        ...(changes.length > 1 ? { changes } : {}),
        dps: result.dps,
        dpsLow: result.dpsLow,
        dpsHigh: result.dpsHigh,
        iterations: result.iterations,
        createdAt: new Date().toISOString(),
        config,
        // Kept in this browser (latest run only, without the fight log).
        result: { ...result, log: undefined },
      };
      tab.runs = [...tab.runs, saved];
      tab.activeRunId = saved.id;
      tab.simResultRunId = saved.id;
    } catch (e) {
      // Stopped for a newer setup: nothing to report, the next run follows.
      if (!(e instanceof DOMException && e.name === 'AbortError')) ws.error = e instanceof Error ? e.message : 'Simulation failed.';
    } finally {
      running.value = undefined;
      ws.sim = { ...IDLE_SIM };
    }
  });

  // Auto: a moment after the last edit to the open character, simulate it.
  // eslint-disable-next-line qwik/no-use-visible-task -- reacts to edits in the browser
  useVisibleTask$(({ track, cleanup }) => {
    const key = track(() => ws.activeKey);
    const config = track(() => {
      const t = activeTabOf(ws);
      return t ? JSON.stringify(t.config) : '';
    });
    const on = track(auto);
    const prev = seen.value;
    seen.value = { key, config };
    if (!on || !prev || prev.key !== key || prev.config === config) return;
    // Long enough to gather typing (a number field), short enough to feel immediate.
    const timer = setTimeout(() => {
      if (ws.sim.busy) {
        // The run in progress is for the old setup: stop it, the new one follows.
        queued.value = true;
        running.value?.abort();
      } else runSim(true);
    }, 300);
    cleanup(() => clearTimeout(timer));
  });

  // The run a change made during a sim was waiting for.
  // eslint-disable-next-line qwik/no-use-visible-task -- follows the sim in the browser
  useVisibleTask$(({ track }) => {
    const busy = track(() => ws.sim.busy);
    if (busy || !queued.value) return;
    queued.value = false;
    if (auto.value) runSim(true);
  });

  return (
    <section
      data-scroll-anchor="simulation"
      data-sk="simulation"
      class={CARD}
      // While its gear stats wait for the item database, as tall as it was last
      // time (src/lib/layoutMemory.ts), so the rows arriving move nothing below.
      style={itemDb ? undefined : { minHeight: 'var(--sk-simulation)' }}
    >
      <div class={HEAD} data-sk="simulation-head">
        <Sparkles class="h-4 w-4 text-amber-400" />
        <h3 class={TITLE}>Simulation</h3>
      </div>

      <div class={FIELDS} data-sk="simulation-fields">
        <label class={FIELD}>
          Iterations
          <select onChange$={(_, el) => (ws.simOptions.iterations = Number(el.value))} class={SELECT}>
            {(
              [
                [1000, '1,000 (fast)'],
                [3000, '3,000 (standard)'],
                [10000, '10,000 (precise)'],
              ] as const
            ).map(([value, label]) => (
              <option key={value} value={value} selected={ws.simOptions.iterations === value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label class={FIELD}>
          Fight length
          {/* The build's own fight length: saved with it and with each run. */}
          <select
            onChange$={(_, el) => {
              const t = activeTabOf(ws);
              if (t) t.config.simSettings = { ...simSettingsOf(plain(t.config)), fightLengthSec: Number(el.value) };
            }}
            class={SELECT}
          >
            {[...new Set([...FIGHT_LENGTHS, fightLength])]
              .sort((a, b) => a - b)
              .map(value => (
                <option key={value} value={value} selected={fightLength === value}>
                  {formatFightLength(value)}
                </option>
              ))}
          </select>
        </label>
      </div>

      <button
        ref={simButton}
        onClick$={() => runSim(false)}
        disabled={ws.sim.busy || !db.value}
        data-sk="simulation-button"
        class={`${BUTTON} bg-amber-500 text-slate-950 transition-colors hover:bg-amber-400 disabled:opacity-50`}
      >
        {ws.sim.busy && <span class="absolute inset-y-0 left-0 bg-amber-300/70 transition-all" style={{ width: `${ws.sim.progress}%` }} />}
        <span class="relative">
          {ws.sim.busy ? (
            ws.sim.phase === 'loading' ? (
              'Starting the engine…'
            ) : (
              <>
                {`Simulating… ${ws.sim.progress}%`}
                <TimeLeft />
              </>
            )
          ) : db.value
            ? 'Simulate'
            : 'Loading item database…'}
        </span>
      </button>

      <label class={AUTO} data-sk="simulation-auto">
        <span class="font-medium text-slate-300" title="Simulate after every change">
          Auto run
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={auto.value}
          aria-label="Simulate after every change"
          onClick$={() => {
            auto.value = !auto.value;
            writeAutoSim(auto.value);
            // On: the setup as it is now, straight away.
            if (auto.value && !ws.sim.busy) runSim(true);
          }}
          class={`${SWITCH} transition-colors ${auto.value ? 'bg-amber-500' : 'bg-slate-700'}`}
        >
          <span class={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-all ${auto.value ? 'left-4.5' : 'left-0.5'}`} />
        </button>
      </label>

      {/* The engine plays everyone at 60 against a raid boss: a lower character's
          number is their gear at 60, not what they'd do today. Simulating is still allowed. */}
      {tab.config.level > 0 && tab.config.level < MAX_LEVEL && (
        <div class="mt-3 rounded-lg border border-amber-800/70 bg-amber-950/30 px-3 py-2 text-xs leading-relaxed text-amber-200">
          This character is level {tab.config.level}. The simulator plays everyone as level {MAX_LEVEL} against a raid boss, so the DPS is what
          this gear would do at {MAX_LEVEL}, not what they'd do today (at their level they'd miss most attacks).
        </div>
      )}
      {ws.error && <div class="mt-3 rounded-lg border border-rose-700 bg-rose-900/40 px-3 py-2 text-xs text-rose-200">{ws.error}</div>}
      {notice.value && notice.value.tabKey === tab.key && (
        <div class="mt-3 rounded-lg border border-sky-800 bg-sky-950/40 px-3 py-2 text-xs text-sky-200">{notice.value.text}</div>
      )}

      {(ws.sim.busy || shown) && (
        <div class="mt-4">
          {/* While simulating this is the live estimate; afterwards the result. */}
          <div class="text-center">
            <div class={`text-3xl font-bold tabular-nums transition-colors ${ws.sim.busy ? 'text-amber-300/60' : 'text-amber-300'}`}>
              {headlineDps !== null ? headlineDps.toLocaleString('en-US') : '…'}
            </div>
            <div class="text-xs text-slate-400">
              {ws.sim.busy
                ? ws.sim.phase === 'loading'
                  ? 'starting the simulation engine…'
                  : `live estimate · ${ws.sim.progress}% of ${ws.sim.total.toLocaleString('en-US')} iterations`
                : `average DPS · ± ${Math.round((shown!.dpsHigh - shown!.dpsLow) / 2).toLocaleString('en-US')}${shownEncounter ? ` · ${shownEncounter.label} fight` : ''}`}
            </div>
            {/* Always takes its line (empty when unchanged), so the panel never
                changes height mid-run. */}
            <div class={`mt-1 h-5 text-sm font-semibold ${(dpsDelta ?? 0) > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              {dpsDelta
                ? `${dpsDelta > 0 ? '▲' : '▼'} ${Math.abs(dpsDelta).toLocaleString('en-US')} DPS vs previous ${shownEncounter?.label ?? ''} run`
                : ''}
            </div>
          </div>
          {/* The previous breakdown stays (dimmed) until the new one replaces it. */}
          {result && (
            <div class={`transition-opacity ${ws.sim.busy ? 'opacity-40' : ''}`}>
              <a
                href="#fight-results"
                class="mt-3 flex items-center justify-center gap-1 rounded-lg border border-slate-700 py-1.5 text-xs text-slate-300 hover:border-sky-600 hover:text-sky-300"
              >
                Full fight breakdown ↓
              </a>
            </div>
          )}
        </div>
      )}

      {/* The gear's stats as they are now, enchants included, each with how
          far it has moved from the imported gear. */}
      {/* Until the item database loads, rows stand in, so the panel (and
          everything below it) doesn't grow when the numbers arrive. */}
      {!gearNow && <StatsLoading />}
      {gearNow && rows.length > 0 && (
        <div class={STATS} data-sk="simulation-stats">
          <div class={STATS_HEAD}>
            <span>Gear stats</span>
            {gearWas && <span class="normal-case tracking-normal">change vs imported</span>}
          </div>
          <div class={STATS_GRID}>
            {rows.map(r => (
              // Pointing at a stat lights up the gear that gives it (a tap, on a touch screen).
              <div
                key={r.name}
                // A mouse: while over the row. Leaving clears only this row's own highlight,
                // so a late "leave" can't undo the next row's "enter".
                onMouseEnter$={() => {
                  if (!touchScreen()) hoverStat.value = r.name;
                }}
                onMouseLeave$={() => {
                  if (!touchScreen() && hoverStat.value === r.name) hoverStat.value = null;
                }}
                // A touch screen (no hover, and taps fake one): a tap toggles it.
                onClick$={() => {
                  if (touchScreen()) hoverStat.value = hoverStat.value === r.name ? null : r.name;
                }}
                class={`${STAT_ROW} cursor-default transition-colors ${hoverStat.value === r.name ? 'bg-amber-400/10' : ''}`}
                title={`Highlight the gear that gives ${r.name}`}
              >
                <span class="truncate text-slate-400">{r.name}</span>
                <span class="flex shrink-0 items-baseline gap-1.5 tabular-nums">
                  {r.delta !== 0 && (
                    <span
                      class={`text-[10px] font-medium ${r.delta > 0 ? 'text-emerald-400' : 'text-rose-400'}`}
                      title={`${r.delta > 0 ? 'Up' : 'Down'} from ${r.was.toLocaleString('en-US')} when imported`}
                    >
                      {r.delta > 0 ? '▲' : '▼'}
                      {Math.abs(r.delta).toLocaleString('en-US')}
                    </span>
                  )}
                  <span class="text-slate-200">{r.now.toLocaleString('en-US')}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
      {/* Phones and tablets: the DPS and Simulate, always at hand at the
          bottom of the screen, while this panel's own button is out of view. */}
      <div
        class={`fixed inset-x-0 bottom-0 z-30 border-t border-slate-700/80 bg-slate-950/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_rgba(0,0,0,0.45)] backdrop-blur-sm transition-transform duration-200 lg:hidden ${
          buttonInView.value ? 'translate-y-full' : 'translate-y-0'
        }`}
        aria-hidden={buttonInView.value ? 'true' : undefined}
      >
        <div class="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2.5">
          <button
            class="min-w-0 flex-1 text-left"
            onClick$={() => simButton.value?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
            title="To the simulation"
          >
            <span class={`block text-xl font-bold leading-tight tabular-nums ${busy ? 'text-amber-300/60' : 'text-amber-300'}`}>
              {headlineDps !== null ? `${headlineDps.toLocaleString('en-US')} DPS` : '— DPS'}
            </span>
            <span
              class={`block truncate text-[11px] ${busy ? 'text-slate-400' : (dpsDelta ?? 0) > 0 ? 'text-emerald-400' : dpsDelta ? 'text-rose-400' : 'text-slate-400'}`}
            >
              {busy
                ? ws.sim.phase === 'loading'
                  ? 'Starting the engine…'
                  : `Simulating… ${ws.sim.progress}%`
                : dpsDelta
                  ? `${dpsDelta > 0 ? '▲' : '▼'} ${Math.abs(dpsDelta).toLocaleString('en-US')} vs previous run`
                  : shown
                    ? 'average DPS'
                    : 'not simulated yet'}
            </span>
          </button>
          {/* The fight breakdown, once there is one. */}
          {result && (
            <a
              href="#fight-results"
              class={`flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-600 px-3 py-2.5 text-sm text-slate-200 ${busy ? 'opacity-40' : ''}`}
              title="The full fight breakdown"
            >
              <ChartBar class="h-4 w-4 text-sky-400" />
              Results
            </a>
          )}
          <button
            onClick$={() => runSim(false)}
            disabled={ws.sim.busy || !db.value}
            class="relative shrink-0 overflow-hidden rounded-lg bg-amber-500 px-6 py-2.5 text-sm font-semibold text-slate-950 disabled:opacity-60"
          >
            {ws.sim.busy && <span class="absolute inset-y-0 left-0 bg-amber-300/70 transition-all" style={{ width: `${ws.sim.progress}%` }} />}
            <span class="relative">{ws.sim.busy ? `${ws.sim.progress}%` : 'Simulate'}</span>
          </button>
        </div>
      </div>
    </section>
  );
});
