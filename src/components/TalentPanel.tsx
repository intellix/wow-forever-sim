// In-game style talent trees: one pane per spec, tree background art, square
// talent icons in the game's convention, rank overlays, and prerequisite
// arrows drawn between a talent and its required lower talent.

import { Pending, component$, useComputed$, useContext, useSignal, type QRL } from '@qwik.dev/core';
import {
  getTalentTrees,
  parseTalents,
  serializeTalents,
  countTreePoints,
  talentIndexAtLocation,
  ranksMeetRules,
  type TalentTree,
} from '~/lib/talents';
import { spellIconUrl } from '~/lib/wowDb';
import { ItemDbContext, type ImportedBuild } from '~/lib/workspace';
import type { BuildConfig } from '~/lib/types';
import { CLASS_NAMES } from '~/lib/types';
import { inferSpec, specOf, specsOfClass } from '~/lib/specs';
import { normalizeRotation, rotationIsEmpty } from '~/lib/rotation';
import { TalentPresetSelect } from './PresetBar';
import { PresetSkeleton, TextBar, TextShape } from './SkeletonParts';
import { wowheadUrl } from '~/lib/wowhead';
import { ChevronDown, ExternalLink } from './icons';
import { readCollapsed, writeCollapsed } from '~/lib/collapsed';
import { useConfirm } from './ConfirmDialog';

interface TalentPanelProps {
  config: BuildConfig;
  imported: ImportedBuild | null;
  onChange$: QRL<(talents: string) => void>;
  /** Simulate as another of the class's specs. */
  onSpec$: QRL<(spec: string) => void>;
  /** A blank build's class (an imported character's is its own). */
  onClass$?: QRL<(classId: number) => void>;
}

const CLASS_IDS = [1, 2, 3, 4, 5, 7, 8, 9, 11];

const CELL = 50; // px per grid cell (three trees still fit side by side in the wide layout)
const GAP = 8; // grid gap, must match the grid's gap below
const PADDING = 10; // grid padding, must match the grid's padding below
const ICON = 42; // talent icon size

// The panel's layout, shared with TalentsSkeleton so the two stay the same shape.
const HEAD = 'mb-3 flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2';
const TITLE = 'text-sm font-semibold uppercase tracking-wide text-slate-400';
const SUBTITLE = 'mt-0.5 text-xs text-slate-500';
const CONTROLS = 'flex flex-wrap items-center justify-end gap-2';
const TREES = 'grid grid-cols-1 gap-4 xl:grid-cols-3';
const PANE = 'flex flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-900';
const PANE_HEAD = 'flex h-9 shrink-0 items-center justify-between border-b border-slate-700 bg-slate-800/80 px-3';
const PANE_HEAD_TEXT = 'text-xs font-semibold uppercase tracking-wide';
// A tree's body and its grid of talents.
const bodyStyle = (rows: number) => ({ minHeight: `${rows * CELL + 20}px` });
const gridStyle = (rows: number, cols: number) => ({
  gridTemplateColumns: `repeat(${cols}, ${CELL}px)`,
  gridTemplateRows: `repeat(${rows}, ${CELL}px)`,
  gap: `${GAP}px`,
  padding: `${PADDING}px`,
});
// How to learn talents, after the points spent: by mouse, or by touch.
const HOW_TO = (
  <>
    <span class="pointer-coarse:hidden"> · shift-click max, right-click unlearn</span>
    <span class="hidden pointer-coarse:inline"> · tap a talent to learn it</span>
  </>
);
// Every classic tree is 7 tiers of 4 columns.
const TREE_ROWS = 7;
const TREE_COLS = 4;

// Top-left corner of a cell in SVG space — same layout as the grid.
function cellOrigin(rowIdx: number, colIdx: number) {
  return { x: PADDING + colIdx * (CELL + GAP), y: PADDING + rowIdx * (CELL + GAP) };
}

// What a talent does at its rank (and the next), for the tooltip and the phone's sheet.
const TalentInfo = ({ talent, rank, lockReason }: { talent: TalentTree['talents'][number]; rank: number; lockReason: string | null }) => {
  const maxPoints = talent.maxPoints;
  const maxed = rank === maxPoints;
  return (
    <>
      <div class="text-xs font-semibold text-sky-300">{talent.fancyName}</div>
      <div class={`text-[11px] ${maxed ? 'text-amber-300' : 'text-slate-400'}`}>
        Rank {rank}/{maxPoints}
      </div>
      {/* An ability talent: its cost, range, cast time and cooldown. */}
      {talent.header?.map((line, i) => (
        <div key={i} class="text-[11px] text-slate-300">
          {line}
        </div>
      ))}
      {/* The rank held (or the first, before any), then the next one, like the game. */}
      {talent.ranks?.length ? (
        <p class="mt-1 text-[11px] leading-snug text-amber-100/90">{talent.ranks[Math.max(0, Math.min(rank, talent.ranks.length) - 1)]}</p>
      ) : null}
      {talent.ranks && rank > 0 && rank < maxPoints && talent.ranks.length > rank && (
        <>
          <div class="mt-1.5 text-[11px] text-slate-400">Next rank:</div>
          <p class="text-[11px] leading-snug text-amber-100/90">{talent.ranks[rank]}</p>
    </>
    )}
    {lockReason && <div class="mt-1 text-[10px] text-rose-300">{lockReason}</div>}
    </>
  );
};

const TalentNode = component$<{
  tree: TalentTree;
  talentIdx: number;
  rank: number;
  lockReason: string | null;
  onClick$: QRL<(delta: number) => void>;
}>(({ tree, talentIdx, rank, lockReason, onClick$ }) => {
  const db = useContext(ItemDbContext);
  const talent = tree.talents[talentIdx];
  const maxPoints = talent.maxPoints;
  const spellIcon = db.value?.spellIconsById.get(talent.spellId);
  const iconUrl = spellIcon ? spellIconUrl(spellIcon.icon) : null;

  const learned = rank > 0;
  const maxed = rank === maxPoints;
  // On a touch screen (no hover, right-click or shift), a tap opens a sheet
  // with what the talent does and buttons to learn, unlearn or max it.
  const sheet = useSignal(false);

  return (
    <div
      class="group relative"
      // The tree's pane clips overflow, so the tooltip is placed against the
      // window instead: above the talent when it fits, else below, and kept
      // inside the window's sides.
      onMouseEnter$={(_, el) => {
        const tip = el.querySelector<HTMLElement>('[data-talent-tip]');
        if (!tip) return;
        const r = el.getBoundingClientRect();
        const { width, height } = tip.getBoundingClientRect();
        const above = r.top - height - 8 >= 8;
        tip.style.top = `${above ? r.top - height - 8 : r.bottom + 8}px`;
        tip.style.left = `${Math.min(Math.max(8, r.left + r.width / 2 - width / 2), window.innerWidth - width - 8)}px`;
      }}
      style={{
        gridRow: String(talent.location.rowIdx + 1),
        gridColumn: String(talent.location.colIdx + 1),
        width: `${CELL}px`,
        height: `${CELL}px`,
      }}
    >
      <button
        onClick$={e => {
          // ⌘/Ctrl-click: its Wowhead page, as with any link.
          if (e.metaKey || e.ctrlKey) window.open(wowheadUrl('spell', talent.spellId), '_blank', 'noreferrer');
          else if (matchMedia('(pointer: coarse)').matches) sheet.value = true;
          else onClick$(e.shiftKey ? 99 : 1);
        }}
        onContextMenu$={() => onClick$(-1)}
        preventdefault:contextmenu
        aria-label={`${talent.fancyName}, rank ${rank} of ${maxPoints}${lockReason ? `, ${lockReason}` : ''}`}
        class={`absolute inset-0 m-auto block overflow-hidden transition-all duration-100 ${
          maxed
            ? 'ring-2 ring-amber-400'
            : learned
              ? 'ring-2 ring-sky-400/80'
              : 'opacity-50 grayscale hover:opacity-90 hover:grayscale-0'
        }`}
        style={{
          width: `${ICON}px`,
          height: `${ICON}px`,
          borderRadius: '4px',
          border: '2px solid',
          borderColor: maxed ? '#fbbf24' : learned ? '#38bdf8' : '#64748b',
          boxShadow: maxed ? '0 0 6px rgba(251,191,36,0.8)' : learned ? '0 0 4px rgba(56,189,248,0.5)' : 'none',
        }}
      >
        {iconUrl ? (
          <img src={iconUrl} alt={talent.fancyName} width={ICON} height={ICON} class="h-full w-full object-cover" draggable={false} />
        ) : (
          <span class="flex h-full w-full items-center justify-center bg-slate-700 text-[9px] text-slate-300">
            {talent.fancyName.slice(0, 2)}
          </span>
        )}
        {/* rank counter, bottom-right like the game */}
        {rank > 0 && (
          <span
            class={`absolute -bottom-0.5 -right-0.5 rounded-xs px-1 text-[10px] font-bold leading-3.5 tabular-nums ${
              maxed ? 'bg-amber-500 text-slate-950' : 'bg-sky-600 text-white'
            }`}
          >
            {rank}
          </span>
        )}
      </button>

      {/* Tooltip: placed on hover (above, else below), see onMouseEnter$. */}
      <div
        data-talent-tip
        class="pointer-events-none fixed z-50 hidden w-64 rounded-lg border border-sky-900 bg-slate-950/95 p-2.5 text-left shadow-2xl group-hover:block"
      >
        <TalentInfo talent={talent} rank={rank} lockReason={lockReason} />
        <div class="mt-1.5 border-t border-slate-800 pt-1 text-[10px] text-slate-500">Click to learn · right-click to unlearn · shift-click for max · ⌘/Ctrl-click for Wowhead</div>
      </div>

      {sheet.value && (
        <div class="fixed inset-0 z-50 flex items-end bg-slate-950/60" onClick$={() => (sheet.value = false)}>
          <div
            role="dialog"
            aria-label={talent.fancyName}
            class="w-full rounded-t-2xl border-t border-sky-900 bg-slate-950 px-4 pb-6 pt-4 text-left shadow-2xl"
            stoppropagation:click
          >
            <TalentInfo talent={talent} rank={rank} lockReason={lockReason} />
            <a
              href={wowheadUrl('spell', talent.spellId)}
              target="_blank"
              rel="noreferrer"
              class="mt-2 inline-flex items-center gap-1 text-xs text-sky-400 hover:text-sky-300"
            >
              More on Wowhead
              <ExternalLink class="h-3 w-3" />
            </a>
            <div class="mt-4 grid grid-cols-4 gap-2 text-sm">
              <button onClick$={() => onClick$(-1)} disabled={rank === 0} class="rounded-lg border border-slate-700 py-2.5 text-slate-200 disabled:opacity-30">
                Unlearn
              </button>
              <button onClick$={() => onClick$(1)} disabled={maxed} class="rounded-lg border border-sky-700 bg-sky-900/40 py-2.5 text-sky-200 disabled:opacity-30">
                Learn
              </button>
              <button onClick$={() => onClick$(99)} disabled={maxed} class="rounded-lg border border-amber-600/60 py-2.5 text-amber-200 disabled:opacity-30">
                Max
              </button>
              <button onClick$={() => (sheet.value = false)} class="rounded-lg bg-slate-800 py-2.5 text-slate-200">
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

// Draws an arrow from the prerequisite talent's icon to the dependent talent's
// icon, in the same coordinate space as the grid (the pane's grid is w-fit, so
// the SVG's origin lines up with the grid's padding). Arrows light up when the
// prerequisite has points, like the game.
function PrereqArrows({ tree, ranks }: { tree: TalentTree; ranks: number[] }) {
  const arrows: Array<{ preIdx: number; talentIdx: number; x1: number; y1: number; x2: number; y2: number }> = [];
  for (let i = 0; i < tree.talents.length; i++) {
    const talent = tree.talents[i];
    if (!talent.prereqLocation) continue;
    const preIdx = talentIndexAtLocation(tree, talent.prereqLocation);
    if (preIdx < 0) continue;
    const f = cellOrigin(tree.talents[preIdx].location.rowIdx, tree.talents[preIdx].location.colIdx);
    const t = cellOrigin(talent.location.rowIdx, talent.location.colIdx);
    arrows.push({ preIdx, talentIdx: i, x1: f.x + CELL / 2, y1: f.y + CELL / 2, x2: t.x + CELL / 2, y2: t.y + CELL / 2 });
  }

  if (!arrows.length) return null;
  const rows = Math.max(...tree.talents.map(t => t.location.rowIdx)) + 1;
  const cols = Math.max(...tree.talents.map(t => t.location.colIdx)) + 1;
  const w = PADDING * 2 + cols * CELL + (cols - 1) * GAP;
  const h = PADDING * 2 + rows * CELL + (rows - 1) * GAP;
  // Trim so lines start/end just outside the icon frames.
  const trim = (CELL - ICON) / 2 + 3;

  return (
    <svg class="pointer-events-none absolute left-0 top-0" width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      {arrows.map(a => {
        const len = Math.hypot(a.x2 - a.x1, a.y2 - a.y1);
        const ux = (a.x2 - a.x1) / len;
        const uy = (a.y2 - a.y1) / len;
        const sx = a.x1 + ux * trim;
        const sy = a.y1 + uy * trim;
        const ex = a.x2 - ux * trim;
        const ey = a.y2 - uy * trim;
        const active = (ranks[a.preIdx] ?? 0) > 0;
        const color = active ? 'rgba(125,211,252,0.95)' : 'rgba(148,163,184,0.45)';
        // Arrowhead: triangle at the tip, pointing along the line.
        const ang = Math.atan2(ey - sy, ex - sx);
        const spread = Math.PI / 7;
        const head = 9;
        const bx = ex - head * Math.cos(ang - spread);
        const by = ey - head * Math.sin(ang - spread);
        const cx = ex - head * Math.cos(ang + spread);
        const cy = ey - head * Math.sin(ang + spread);
        return (
          <g key={`${a.preIdx}-${a.talentIdx}`}>
            <line x1={sx} y1={sy} x2={ex - 2 * ux} y2={ey - 2 * uy} stroke={color} stroke-width={3} stroke-linecap="round" />
            <polygon points={`${ex},${ey} ${bx},${by} ${cx},${cy}`} fill={color} />
          </g>
        );
      })}
    </svg>
  );
}

const TreePane = component$<{
  tree: TalentTree;
  ranks: number[];
  onSetPoints$: QRL<(talentIdx: number, delta: number) => void>;
}>(({ tree, ranks, onSetPoints$ }) => {
  const spent = countTreePoints(ranks);
  const rows = Math.max(...tree.talents.map(t => t.location.rowIdx)) + 1;
  const cols = Math.max(...tree.talents.map(t => t.location.colIdx)) + 1;

  // Why a not-yet-learnable talent is locked, shown in its tooltip.
  const lockReason = (talentIdx: number): string | null => {
    const talent = tree.talents[talentIdx];
    if (ranks[talentIdx] > 0) return null;
    if (spent < talent.location.rowIdx * 5) {
      return `Requires ${talent.location.rowIdx * 5} points in ${tree.name}`;
    }
    if (talent.prereqLocation) {
      const pre = talentIndexAtLocation(tree, talent.prereqLocation);
      if (pre >= 0 && !(ranks[pre] > 0)) return `Requires ${tree.talents[pre].fancyName}`;
    }
    return null;
  };

  return (
    <div data-sk="talents-tree" class={PANE}>
      <div class={PANE_HEAD}>
        <span class={`${PANE_HEAD_TEXT} text-slate-200`}>{tree.name}</span>
        <span class={`text-xs tabular-nums ${spent > 0 ? 'text-amber-300' : 'text-slate-500'}`}>{spent} pts</span>
      </div>
      <div
        class="relative bg-slate-950"
        style={{
          ...bodyStyle(rows),
          backgroundImage: tree.backgroundUrl ? `url('${tree.backgroundUrl}')` : undefined,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
      >
        <div class="absolute inset-0 bg-slate-950/40" />
        <div
          class="relative mx-auto grid w-fit"
          style={gridStyle(rows, cols)}
        >
          <PrereqArrows tree={tree} ranks={ranks} />
          {tree.talents.map((talent, talentIdx) => (
            <TalentNode
              key={talent.fieldName}
              tree={tree}
              talentIdx={talentIdx}
              rank={ranks[talentIdx] ?? 0}
              lockReason={lockReason(talentIdx)}
              onClick$={delta => onSetPoints$(talentIdx, delta)}
            />
          ))}
        </div>
      </div>
    </div>
  );
});

export const TalentPanel = component$<TalentPanelProps>(({ config, imported, onChange$, onSpec$, onClass$ }) => {
  const confirm = useConfirm();
  // Collapsed to its header: remembered in this browser.
  const collapsed = useSignal(readCollapsed('talents'));
  // Fetched on the server during SSR, then cached per class.
  const trees = useComputed$(async ({ track }) => {
    const classId = track(() => config.classId);
    const p = getTalentTrees(classId);
    if (!p) return { classId, trees: null, error: 'This class is not supported yet.' };
    const t = await p;
    return t ? { classId, trees: t, error: null } : { classId, trees: null, error: 'Talent tree data could not be loaded.' };
  });

  // Suspends (on the server and on first client load) until the trees
  // resolve, which the <Pending> around this panel covers with a skeleton.
  const { trees: loaded, error, classId: treesClass } = trees.value;
  // After a class switch the previous class's trees linger until the new
  // ones arrive: a skeleton then too, not the wrong trees.
  if (treesClass !== config.classId) return <TalentsSkeleton />;
  if (error || !loaded) return <p class="text-sm text-rose-400">{error}</p>;

  const points = parseTalents(loaded, config.talents);
  const total = points.reduce((sum, r) => sum + countTreePoints(r), 0);
  const specs = specsOfClass(config.classId);
  const spec = specOf(config);
  // Points per tree, and the tree with the most (its name, while collapsed).
  const perTree = points.map(countTreePoints);
  const mainTree = total ? loaded[perTree.indexOf(Math.max(...perTree))]?.name : undefined;

  return (
    <div>
      <div class={HEAD} data-sk="talents-head">
        <div>
          <h3 class={TITLE}>
            <button
              onClick$={() => {
                collapsed.value = !collapsed.value;
                writeCollapsed('talents', collapsed.value);
              }}
              class="flex items-center gap-1 uppercase hover:text-slate-100"
              aria-expanded={!collapsed.value}
              title={collapsed.value ? 'Show the talent trees' : 'Hide the talent trees'}
            >
              Talents
              <ChevronDown class={`h-4 w-4 text-slate-500 transition-transform ${collapsed.value ? '-rotate-90' : ''}`} />
            </button>
          </h3>
          <div class={SUBTITLE}>
            {/* Collapsed: the build at a glance, points per tree. */}
            {collapsed.value ? (
              <>
                {perTree.join(' / ')}
                {mainTree ? ` · ${mainTree}` : ''}
              </>
            ) : (
              <>
                {total} / 51 points
                {HOW_TO}
              </>
            )}
          </div>
        </div>
        <div class={CONTROLS}>
          {onClass$ && (
            <label class="flex items-center gap-2 text-xs text-slate-400">
              Class
              <select
                title="A blank build's class: picking one loads its spec's preset gear and talents"
                onChange$={(_, el) => onClass$(Number(el.value))}
                class="rounded-lg border border-slate-600 bg-slate-800 py-1.5 pl-3 pr-8 text-xs text-slate-100 outline-hidden focus:border-sky-500"
              >
                {CLASS_IDS.map(id => (
                  <option key={id} value={id} selected={config.classId === id}>
                    {CLASS_NAMES[id]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {specs.length > 1 && (
            <label class="flex items-center gap-2 text-xs text-slate-400">
              Spec
              <select
                title="The spec to simulate as: it sets the defaults for consumables, buffs and the rotation"
                onChange$={async (_, el) => {
                  const next = el.value;
                  if (
                    !rotationIsEmpty(normalizeRotation(config.rotation)) &&
                    !(await confirm({ title: 'Switch spec?', message: "The new spec's rotation preset replaces the rules you made.", confirmLabel: 'Switch spec', danger: true }))
                  ) {
                    el.value = spec?.key ?? '';
                    return;
                  }
                  onSpec$(next);
                }}
                class="rounded-lg border border-slate-600 bg-slate-800 py-1.5 pl-3 pr-8 text-xs text-slate-100 outline-hidden focus:border-sky-500"
              >
                {specs.map(s => (
                  <option key={s.key} value={s.key} selected={spec?.key === s.key} disabled={!s.supported}>
                    {s.supported ? s.name : `${s.name} (healing — not yet)`}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Pending delay={120} fallback$={() => <PresetSkeleton />}>
            <TalentPresetSelect
              config={config}
              imported={imported}
              onApplyTalents$={async talents => {
                await onChange$(talents);
                // Talents of another spec (the character's other one: Elemental to
                // Enhancement…) simulate as that spec, its rotation with it.
                const next = inferSpec(config.classId, talents);
                if (!next?.supported || next.key === spec?.key) return;
                if (
                  !rotationIsEmpty(normalizeRotation(config.rotation)) &&
                  !(await confirm({ title: `Simulate as ${next.name}?`, message: "Its rotation preset replaces the rules you made.", confirmLabel: `Switch to ${next.name}`, danger: true }))
                )
                  return;
                onSpec$(next.key);
              }}
            />
          </Pending>
        </div>
      </div>
      {/* Collapsed (three trees are tall on a phone): remembered in this browser. */}
      {!collapsed.value && (
        <div class={TREES}>
          {loaded.map((tree, treeIdx) => (
            <TreePane
              key={tree.name}
              tree={tree}
              ranks={points[treeIdx]}
              onSetPoints$={(talentIdx, delta) => {
                const next = parseTalents(loaded, config.talents);
                const max = tree.talents[talentIdx].maxPoints;
                const cur = next[treeIdx][talentIdx] ?? 0;
                const updated = delta === 99 ? max : Math.min(Math.max(cur + delta, 0), max);
                if (updated === cur) return;
                next[treeIdx][talentIdx] = updated;
                // Enforce the game's placement rules: tier point thresholds,
                // prerequisites (including when unlearning one), and the
                // 51-point cap.
                if (!ranksMeetRules(tree, next[treeIdx])) return;
                const totalNext = next.reduce((sum, r) => sum + countTreePoints(r), 0);
                if (totalNext > 51) return;
                onChange$(serializeTalents(loaded, next));
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
});

/** TalentPanel while its trees load: its header, and three empty trees of the same size. */
export const TalentsSkeleton = () => (
  <div>
    <div class={HEAD} data-sk="talents-head">
      <div>
        <h3 class={TITLE}>
          <TextBar class="w-20" />
        </h3>
        <div class={SUBTITLE}>
          <TextShape>
            51 / 51 points
            {HOW_TO}
          </TextShape>
        </div>
      </div>
      <div class={CONTROLS}>
        <PresetSkeleton />
      </div>
    </div>
    <div class={TREES}>
      {[0, 1, 2].map(t => (
        <div key={t} data-sk="talents-tree" class={PANE}>
          <div class={PANE_HEAD}>
            <span class={PANE_HEAD_TEXT}>
              <TextBar class="w-20" />
            </span>
            <span class={PANE_HEAD_TEXT}>
              <TextBar class="w-10" />
            </span>
          </div>
          <div class="relative bg-slate-950" style={bodyStyle(TREE_ROWS)}>
            <div class="relative mx-auto grid w-fit" style={gridStyle(TREE_ROWS, TREE_COLS)}>
              {Array.from({ length: TREE_ROWS * TREE_COLS }, (_, i) => (
                <span
                  key={i}
                  class={`m-auto animate-pulse rounded-md bg-slate-700/50 ${(i * 7 + t) % 3 === 0 ? 'opacity-0' : ''}`}
                  style={{ width: `${ICON}px`, height: `${ICON}px` }}
                />
              ))}
            </div>
          </div>
        </div>
      ))}
    </div>
  </div>
);
