import { component$, useSignal, useVisibleTask$, type QRL } from '@qwik.dev/core';
import type { SimRunSummary } from '~/lib/types';
import { encounterKey, encounterLabel, previousComparable, runChanges } from '~/lib/runs';
import { Bar, TextBar, TextShape } from './SkeletonParts';

// The timeline's layout, shared with TimelineSkeleton so the two stay the same shape.
export const TIMELINE_HEAD = 'mb-3 flex items-center gap-2';
export const TIMELINE_TITLE = 'text-sm font-semibold uppercase tracking-wide text-slate-300';
const LIST = 'relative space-y-3 border-l border-slate-700 pl-6';
const DOT = 'absolute left-[-31px] top-2 h-3 w-3 rounded-full border-2';
const PENDING_CARD = 'rounded-lg border border-dashed border-slate-700 bg-slate-800/30 p-3';
const CARD_TOP = 'flex items-baseline justify-between gap-4';
const CARD_TITLE = 'truncate text-sm font-medium text-slate-100';
const CARD_SUB = 'text-xs text-slate-400';
const CARD_DPS = 'text-lg font-bold';
const CARD_NOTE = 'mt-1 text-[11px] text-slate-500';
const CARD_BUTTONS = 'mt-2 flex gap-2 text-xs';
const CARD_BUTTON = 'rounded-sm px-2 py-1';
// A first visit's card says the same every time.
const PENDING_SUB = 'The setup as imported · not simulated yet';
const PENDING_NOTE = 'Simulate before changing anything to give it a DPS.';
const RESTORE = 'Restore this setup';

interface TimelineProps {
  runs: SimRunSummary[];
  activeRunId: string | null;
  onSelect$: QRL<(run: SimRunSummary) => void>;
  onRestore$: QRL<(run: SimRunSummary) => void>;
  onDelete$: QRL<(run: SimRunSummary) => void>;
}

function formatDps(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

// Run timestamps in the viewer's own locale and time zone. The server can't
// know either, so it renders a neutral UTC form that's swapped on the client.
const LocalTime = component$<{ iso: string }>(({ iso }) => {
  const text = useSignal(new Date(iso).toISOString().slice(0, 16).replace('T', ' ') + ' UTC');
  // eslint-disable-next-line qwik/no-use-visible-task -- needs the viewer's locale and time zone
  useVisibleTask$(() => {
    text.value = new Date(iso).toLocaleString();
  });
  return <span>{text.value}</span>;
});

export const Timeline = component$<TimelineProps>(({ runs, activeRunId, onSelect$, onRestore$, onDelete$ }) => {
  if (runs.length === 0) {
    return (
      <div class="rounded-lg border border-dashed border-slate-700 p-6 text-center text-sm text-slate-400">
        Run a simulation to start this build's progress timeline. Each result is saved so you can see exactly what
        increased or decreased your DPS.
      </div>
    );
  }

  // Runs are only ranked against runs of the same encounter (fight length,
  // target): a 2-minute fight's DPS isn't better than a 3-minute fight's.
  const keys = runs.map(r => encounterKey(r.config));
  const range = new Map<string, { best: number; worst: number; count: number }>();
  runs.forEach((r, i) => {
    if (r.pending) return;
    const cur = range.get(keys[i]) ?? { best: -Infinity, worst: Infinity, count: 0 };
    range.set(keys[i], { best: Math.max(cur.best, r.dps), worst: Math.min(cur.worst, r.dps), count: cur.count + 1 });
  });
  const mixed = range.size > 1;

  return (
    <ol class={LIST}>
      {/* Newest first: the baseline sits at the bottom, changes stack upward. */}
      {runs.map((_, j) => runs.length - 1 - j).map(index => {
        const run = runs[index];
        if (run.pending) {
          // The imported setup, not simulated yet: there to restore (undo
          // every change), and filled in by simulating it unchanged.
          return (
            <li key={run.id} class="relative" data-sk="timeline-run">
              <span class={`${DOT} border-dashed border-slate-400 bg-slate-800`} />
              <div class={PENDING_CARD}>
                <div class={CARD_TOP}>
                  <div class="min-w-0">
                    <div class={CARD_TITLE}>{run.label}</div>
                    <div class={CARD_SUB}>{PENDING_SUB}</div>
                  </div>
                  <div class={`${CARD_DPS} text-slate-500`}>—</div>
                </div>
                <p class={CARD_NOTE}>{PENDING_NOTE}</p>
                <div class={CARD_BUTTONS}>
                  <button onClick$={() => onRestore$(run)} class={`${CARD_BUTTON} bg-slate-700 text-slate-200 hover:bg-slate-600`} title="Undo every change since the import">
                    {RESTORE}
                  </button>
                </div>
              </div>
            </li>
          );
        }
        // Delta is against the previous run of the same encounter.
        const prev = previousComparable(runs, keys[index], index);
        const delta = prev ? run.dps - prev.dps : null;
        const { best, worst, count } = range.get(keys[index])!;
        const isBest = run.dps === best && count > 1;
        const isWorst = run.dps === worst && count > 1;
        const pct = worst === best ? 1 : (run.dps - worst) / (best - worst);
        const { title, changes } = runChanges(run);
        return (
          <li key={run.id} class="relative">
            <span
              class={`absolute left-[-31px] top-2 h-3 w-3 rounded-full border-2 ${
                run.id === activeRunId
                  ? 'border-amber-200 bg-amber-400'
                  : isBest
                    ? 'border-emerald-300 bg-emerald-500'
                    : 'border-slate-400 bg-slate-600'
              }`}
            />
            <div
              class={`rounded-lg border p-3 transition-colors ${
                run.id === activeRunId
                  ? 'border-amber-400/60 bg-amber-400/5'
                  : 'border-slate-700 bg-slate-800/40 hover:bg-slate-800/80'
              }`}
              onClick$={() => onSelect$(run)}
              role="button"
              tabIndex={0}
              onKeyDown$={e => {
                if (e.key === 'Enter') onSelect$(run);
              }}
            >
              <div class="flex items-baseline justify-between gap-4">
                <div class="min-w-0">
                  <div class="text-sm font-medium text-slate-100">{title}</div>
                  <div class="text-xs text-slate-400">
                    {mixed && <span class="mr-1.5 rounded-sm bg-slate-700/70 px-1 py-px text-[10px] font-medium text-slate-300">{encounterLabel(run.config)}</span>}
                    <LocalTime iso={run.createdAt} /> · {run.iterations.toLocaleString('en-US')} iterations
                  </div>
                </div>
                <div class="shrink-0 text-right">
                  <div
                    class={`text-lg font-bold tabular-nums ${isBest ? 'text-emerald-400' : isWorst ? 'text-rose-400' : 'text-slate-100'}`}
                  >
                    {formatDps(run.dps)}
                  </div>
                  <div class="whitespace-nowrap text-[10px] text-slate-500">DPS ± {formatDps(Math.round((run.dpsHigh - run.dpsLow) / 2))}</div>
                </div>
              </div>

              {/* What changed since the run before, one per line. */}
              {changes.length > 0 && (
                <ul class="mt-1.5 list-disc space-y-0.5 pl-4 text-xs text-slate-300 marker:text-slate-600">
                  {changes.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              )}

              {delta !== null && delta !== 0 && (
                <div class={`mt-1 text-xs font-medium ${delta > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {delta > 0 ? '▲' : '▼'} {formatDps(Math.abs(delta))} DPS vs previous{mixed ? ` ${encounterLabel(run.config)}` : ''} run ({delta > 0 ? '+' : ''}
                  {((delta / prev!.dps) * 100).toFixed(1)}%)
                </div>
              )}

              <div class="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-700">
                <div
                  class={`h-full rounded-full ${isBest ? 'bg-emerald-500' : isWorst ? 'bg-rose-500' : 'bg-sky-500'}`}
                  style={{ width: `${Math.max(pct * 100, 4)}%` }}
                />
              </div>

              <div class="mt-2 flex gap-2 text-xs">
                <button
                  stoppropagation:click
                  onClick$={() => onRestore$(run)}
                  class="rounded-sm bg-slate-700 px-2 py-1 text-slate-200 hover:bg-slate-600"
                >
                  Restore this setup
                </button>
                <button
                  stoppropagation:click
                  onClick$={() => onDelete$(run)}
                  class="rounded-sm bg-slate-800 px-2 py-1 text-slate-400 hover:bg-slate-700"
                >
                  Delete
                </button>
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
});

/** The timeline section while the page loads: its header, and a first visit's one card (the imported setup, not simulated yet). */
export const TimelineSkeleton = () => (
  <>
    <div class={TIMELINE_HEAD} data-sk="timeline-head">
      <Bar class="h-4 w-4" />
      <h3 class={TIMELINE_TITLE}>
        <TextBar class="w-36" />
      </h3>
    </div>
    <ol class={LIST}>
      <li class="relative" data-sk="timeline-run">
        <span class={`${DOT} border-slate-700 bg-slate-800`} />
        <div class={PENDING_CARD}>
          <div class={CARD_TOP}>
            <div class="min-w-0">
              <div class={CARD_TITLE}>
                <TextShape>Baseline</TextShape>
              </div>
              <div class={CARD_SUB}>
                <TextShape>{PENDING_SUB}</TextShape>
              </div>
            </div>
            <div class={CARD_DPS}>
              <TextShape>—</TextShape>
            </div>
          </div>
          <p class={CARD_NOTE}>
            <TextShape>{PENDING_NOTE}</TextShape>
          </p>
          <div class={CARD_BUTTONS}>
            <span class={`${CARD_BUTTON} animate-pulse bg-slate-700/50 text-transparent`}>{RESTORE}</span>
          </div>
        </div>
      </li>
    </ol>
  </>
);
