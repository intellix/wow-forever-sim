// Fight #1 replayed from the engine's log: DPS and the main resource (mana,
// rage or energy) over time (two charts
// on one time axis — never a dual-axis plot), cooldowns used, one track per
// spell cast (bar = cast time, colored by school, ◆ = crit, ✕ = miss) and
// the buffs on you and debuffs on the target. Hover for details; zoom to
// stretch the time axis.

import { component$, noSerialize, useComputed$, useSignal } from '@qwik.dev/core';
import type { SimResult } from '~/lib/simEngine';
import { parseCombatLog, rollingDps, type AuraSpan, type CastEvent, type HitEvent } from '~/lib/combatLog';
import { clock, fmt, schoolColor, useRefNames } from './names';

const LABEL_W = 168;
const PAD = 8;
const DPS_H = 72;
const MANA_H = 44;
const CD_H = 20;
const ROW_H = 20;
const HEAD_H = 22;
const ZOOMS = [3, 5, 8, 12, 20, 32];

type Row =
  | { kind: 'dps' | 'mana' | 'cooldowns'; label: string; h: number }
  | { kind: 'head'; label: string; h: number }
  | { kind: 'casts'; label: string; icon?: string; h: number; casts: Array<CastEvent & { hit?: HitEvent; color: string }> }
  | { kind: 'aura'; label: string; icon?: string; h: number; spans: AuraSpan[]; onTarget: boolean };

export const FightTimeline = component$<{ result: SimResult }>(props => {
  const zoom = useSignal(8);
  const hover = useSignal<{ x: number; y: number; t: number; tip: string | null } | null>(null);
  const scrollRef = useSignal<HTMLElement>();
  const { name, icon } = useRefNames();

  // Through props, so another tab's (or a new run's) result is parsed afresh.
  const data = useComputed$(
    () => {
      const log = props.result.log;
      if (!log) return null;
      const parsed = parseCombatLog(log.text, log.duration);
      return noSerialize({ parsed, dps: rollingDps(parsed.hits, log.duration) });
    },
    { serializationStrategy: 'never' },
  );
  const d = data.value;
  if (!d) return null;
  const { parsed, dps } = d;

  const duration = parsed.duration;
  const t0 = Math.min(0, ...parsed.casts.map(c => c.t));
  const px = zoom.value;
  const width = (duration - t0) * px + PAD * 2;
  const X = (t: number) => PAD + (t - t0) * px;

  // School per spell, from the hits in the log, else the result's actions.
  const schoolOf = new Map<string, number>();
  for (const a of props.result.actions) if (a.spellId !== undefined && a.spellSchool) schoolOf.set(String(a.spellId), a.spellSchool);
  for (const h of parsed.hits) if (h.school && h.ref.spellId !== undefined) schoolOf.set(String(h.ref.spellId), h.school);

  // Cast tracks: what the rotation chose and anything with a cast or GCD
  // (procs and internal DoT "casts" stay out). Each cast is paired with the
  // first direct hit of the same spell that lands after it finishes.
  const hitsBySpell = new Map<number, HitEvent[]>();
  for (const h of parsed.hits) if (!h.tick && h.ref.spellId !== undefined) (hitsBySpell.get(h.ref.spellId) ?? hitsBySpell.set(h.ref.spellId, []).get(h.ref.spellId)!).push(h);
  const castGroups = new Map<string, { label: string; icon?: string; first: number; casts: Array<CastEvent & { hit?: HitEvent; color: string }> }>();
  for (const c of parsed.casts) {
    if (c.rule === undefined && c.castTime === 0 && c.gcd === 0) continue;
    if ((c.ref.tag ?? 0) > 0) continue;
    const label = name(c.ref);
    const end = c.t + c.castTime;
    const hit = c.ref.spellId !== undefined ? hitsBySpell.get(c.ref.spellId)?.find(h => h.t >= end - 0.01 && h.t <= end + 3) : undefined;
    const group = castGroups.get(label) ?? { label, icon: icon(c.ref), first: c.t, casts: [] };
    group.casts.push({ ...c, ...(hit ? { hit } : {}), color: schoolColor(c.ref.spellId !== undefined ? schoolOf.get(String(c.ref.spellId)) : undefined) });
    castGroups.set(label, group);
  }

  // Aura tracks: ones that come and go (always-on buffs say nothing here).
  const auraRows = (onTarget: boolean, limit: number) => {
    const byName = new Map<string, { label: string; icon?: string; spans: AuraSpan[]; up: number }>();
    for (const s of parsed.auras.filter(a => a.onTarget === onTarget && a.ref.itemId === undefined)) {
      const label = name(s.ref);
      const row = byName.get(label) ?? { label, icon: icon(s.ref), spans: [], up: 0 };
      row.spans.push(s);
      row.up += s.end - s.start;
      byName.set(label, row);
    }
    // Bag items show as an aura from start to end ("stacks"); they're not buffs.
    return [...byName.values()]
      .filter(r => !r.spans.some(s => s.end - s.start >= duration * 0.9))
      .sort((a, b) => b.spans.length - a.spans.length)
      .slice(0, limit)
      .map(r => ({ kind: 'aura' as const, label: r.label, icon: r.icon, h: ROW_H, spans: r.spans, onTarget }));
  };

  const castRows = [...castGroups.values()].sort((a, b) => a.first - b.first).map(g => ({ kind: 'casts' as const, label: g.label, icon: g.icon, h: ROW_H, casts: g.casts }));
  const buffRows = auraRows(false, 12);
  const debuffRows = auraRows(true, 8);
  // The resource the rotation runs on: mana if it spends any, else rage or energy.
  const spends = (r: string) => (parsed.resources[r] ?? []).some(p => p.value < p.from);
  const resource = ['mana', 'rage', 'energy'].find(spends) ?? Object.keys(parsed.resources).find(r => r !== 'health') ?? 'mana';
  const track = parsed.resources[resource] ?? [];
  const resourceLabel = resource[0].toUpperCase() + resource.slice(1);
  const rows: Row[] = [
    { kind: 'dps', label: 'DPS (10s rolling)', h: DPS_H },
    { kind: 'mana', label: `${resourceLabel} (${fmt(track[0]?.max ?? 0)} max)`, h: MANA_H },
    { kind: 'cooldowns', label: 'Cooldowns used', h: CD_H },
    { kind: 'head', label: 'Casts', h: HEAD_H },
    ...castRows,
    ...(buffRows.length ? [{ kind: 'head' as const, label: 'Buffs on you', h: HEAD_H }, ...buffRows] : []),
    ...(debuffRows.length ? [{ kind: 'head' as const, label: 'Debuffs on the target', h: HEAD_H }, ...debuffRows] : []),
  ];
  const tops: number[] = [];
  rows.reduce((y, r) => (tops.push(y), y + r.h), 0);
  const height = tops[tops.length - 1] + rows[rows.length - 1].h + 18;

  const maxDps = Math.max(...dps.map(p => p.dps), 1) * 1.08;
  const avgDps = parsed.hits.reduce((s, h) => s + h.amount, 0) / duration;
  const manaMax = track[0]?.max || 1;
  const dpsTop = tops[0];
  const manaTop = tops[1];
  const dpsPath = dps.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)},${(dpsTop + DPS_H - 6 - (p.dps / maxDps) * (DPS_H - 12)).toFixed(1)}`).join(' ');
  const manaY = (v: number) => manaTop + MANA_H - 6 - (v / manaMax) * (MANA_H - 12);
  const manaPath = [{ t: t0, value: track[0]?.from ?? manaMax }, ...track]
    .map((p, i, all) => `${i ? `L${X(p.t).toFixed(1)},${manaY(all[i - 1].value).toFixed(1)} L` : 'M'}${X(p.t).toFixed(1)},${manaY(p.value).toFixed(1)}`)
    .join(' ');
  const ticks: number[] = [];
  for (let t = 0; t <= duration; t += px >= 12 ? 10 : px >= 5 ? 30 : 60) ticks.push(t);

  return (
    <div>
      <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p class="text-[11px] text-slate-500">
          One simulated fight ({clock(duration)}). Bars are casts, colored by school; ◆ crit, ✕ miss. Hover for details.
        </p>
        <div class="flex items-center gap-1 text-[11px] text-slate-400">
          Zoom
          <button
            onClick$={() => (zoom.value = ZOOMS[Math.max(0, ZOOMS.indexOf(zoom.value) - 1)] ?? zoom.value)}
            class="rounded-sm border border-slate-700 px-2 py-0.5 hover:bg-slate-800"
            title="Zoom out"
          >
            −
          </button>
          <button
            onClick$={() => (zoom.value = ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom.value) + 1)] ?? zoom.value)}
            class="rounded-sm border border-slate-700 px-2 py-0.5 hover:bg-slate-800"
            title="Zoom in"
          >
            +
          </button>
          <button
            onClick$={() => {
              const w = (scrollRef.value?.clientWidth ?? 800) - PAD * 2;
              const fit = w / (duration - t0);
              zoom.value = [...ZOOMS].reverse().find(z => z <= fit) ?? ZOOMS[0];
            }}
            class="rounded-sm border border-slate-700 px-2 py-0.5 hover:bg-slate-800"
          >
            Fit
          </button>
        </div>
      </div>

      <div class="flex overflow-hidden rounded-lg border border-slate-700/70 bg-slate-950/40">
        {/* Row labels, aligned with the chart rows */}
        <div class="shrink-0 border-r border-slate-800" style={{ width: `${LABEL_W}px` }}>
          {rows.map((r, i) => (
            <div
              key={i}
              class={`flex items-center gap-1.5 truncate px-2 text-[11px] ${r.kind === 'head' ? 'bg-slate-900/70 font-semibold uppercase tracking-wide text-[10px] text-slate-500' : 'text-slate-300'}`}
              style={{ height: `${r.h}px` }}
            >
              {'icon' in r && r.icon && <img src={r.icon} alt="" width={14} height={14} class="h-3.5 w-3.5 shrink-0 rounded-[2px]" />}
              <span class="truncate">{r.label}</span>
            </div>
          ))}
        </div>

        <div ref={scrollRef} class="relative min-w-0 flex-1 overflow-x-auto" onMouseLeave$={() => (hover.value = null)}>
          <svg
            width={width}
            height={height}
            class="block"
            onMouseMove$={(e, el) => {
              const rect = el.getBoundingClientRect();
              const x = e.clientX - rect.left;
              const tip = (e.target as Element | null)?.closest?.('[data-tip]')?.getAttribute('data-tip') ?? null;
              hover.value = { x, y: e.clientY - rect.top, t: (x - PAD) / zoom.value + t0, tip };
            }}
          >
            {/* time grid */}
            {ticks.map(t => (
              <g key={t}>
                <line x1={X(t)} x2={X(t)} y1={0} y2={height - 16} stroke="#1e293b" stroke-width={1} />
                <text x={X(t)} y={height - 4} text-anchor="middle" class="fill-slate-500 text-[9px]">
                  {clock(t)}
                </text>
              </g>
            ))}

            {rows.map((r, i) => {
              const y = tops[i];
              if (r.kind === 'head') return <rect key={i} x={0} y={y} width={width} height={r.h} fill="#0f172a" opacity={0.7} />;
              if (r.kind === 'dps')
                return (
                  <g key={i}>
                    <path d={`${dpsPath} L${X(duration)},${y + DPS_H - 6} L${X(dps[0]?.t ?? 0)},${y + DPS_H - 6} Z`} fill="#c98500" opacity={0.12} />
                    <path d={dpsPath} fill="none" stroke="#c98500" stroke-width={2} stroke-linejoin="round" />
                    <line x1={PAD} x2={width - PAD} y1={y + DPS_H - 6 - (avgDps / maxDps) * (DPS_H - 12)} y2={y + DPS_H - 6 - (avgDps / maxDps) * (DPS_H - 12)} stroke="#e2e8f0" stroke-width={1} opacity={0.35} />
                    <text x={PAD + 2} y={y + 10} class="fill-slate-500 text-[9px]">{`${fmt(maxDps)} DPS`}</text>
                    <text x={PAD + 2} y={y + DPS_H - 8 - (avgDps / maxDps) * (DPS_H - 12)} class="fill-slate-400 text-[9px]">{`fight avg ${fmt(avgDps)}`}</text>
                  </g>
                );
              if (r.kind === 'mana')
                return (
                  <g key={i}>
                    <line x1={PAD} x2={width - PAD} y1={y + MANA_H - 6} y2={y + MANA_H - 6} stroke="#334155" stroke-width={1} />
                    <path d={manaPath} fill="none" stroke="#3987e5" stroke-width={2} stroke-linejoin="round" />
                  </g>
                );
              if (r.kind === 'cooldowns')
                return (
                  <g key={i}>
                    {parsed.cooldowns.map((c, j) => {
                      const src = icon(c.ref);
                      return (
                        <g key={j} data-tip={`${clock(c.t)} · ${name(c.ref)}`}>
                          {src ? (
                            <image href={src} x={X(c.t) - 7} y={y + 3} width={14} height={14} />
                          ) : (
                            <rect x={X(c.t) - 5} y={y + 5} width={10} height={10} rx={2} fill="#94a3b8" />
                          )}
                        </g>
                      );
                    })}
                  </g>
                );
              if (r.kind === 'casts')
                return (
                  <g key={i}>
                    {r.casts.map((c, j) => {
                      const w = Math.max(3, c.castTime * px);
                      const x = X(c.t);
                      const outcome = c.hit ? `${c.hit.outcome}${c.hit.amount ? ` for ${fmt(c.hit.amount)}` : ''}` : '';
                      const tip = `${clock(Math.max(0, c.t))}${c.t < 0 ? ' (prepull)' : ''} · ${r.label}${c.castTime ? ` · ${fmt(c.castTime, 2)}s cast` : ' · instant'}${c.rule ? ` · rule #${c.rule}` : ''}${outcome ? ` · ${outcome}` : ''}`;
                      return (
                        <g key={j} data-tip={tip}>
                          <rect x={x} y={y + 4} width={w} height={ROW_H - 8} rx={2} fill={c.color} opacity={c.hit?.outcome === 'Miss' ? 0.45 : 0.9} />
                          {c.hit?.outcome === 'Crit' && <path d={`M${x + w} ${y + 1} l3 3 l-3 3 l-3 -3 Z`} fill="#f8fafc" />}
                          {c.hit?.outcome === 'Miss' && (
                            <text x={x + w + 1} y={y + 8} class="fill-slate-300 text-[8px]">
                              ✕
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </g>
                );
              if (r.kind !== 'aura') return null;
              return (
                <g key={i}>
                  {r.spans.map((s, j) => (
                    <rect
                      key={j}
                      data-tip={`${r.label}${r.onTarget ? ' (target)' : ''} · ${clock(Math.max(0, s.start))}–${clock(s.end)} · ${fmt(s.end - s.start, 1)}s`}
                      x={X(s.start)}
                      y={y + 6}
                      width={Math.max(2, (s.end - s.start) * px)}
                      height={ROW_H - 12}
                      rx={2}
                      fill={r.onTarget ? '#d95926' : '#94a3b8'}
                      opacity={r.onTarget ? 0.55 : 0.6}
                    />
                  ))}
                </g>
              );
            })}

            {/* crosshair */}
            {hover.value && <line x1={hover.value.x} x2={hover.value.x} y1={0} y2={height - 16} stroke="#e2e8f0" stroke-width={1} opacity={0.4} pointer-events="none" />}
          </svg>

          {hover.value && (
            <HoverTip
              x={hover.value.x}
              y={hover.value.y}
              t={hover.value.t}
              tip={hover.value.tip}
              dpsAt={dps.find(p => p.t >= hover.value!.t)?.dps ?? null}
              manaAt={[...track].reverse().find(m => m.t <= hover.value!.t)?.value ?? track[0]?.from ?? manaMax}
              manaMax={manaMax}
              resource={resource}
            />
          )}
        </div>
      </div>
    </div>
  );
});

const HoverTip = ({
  x,
  y,
  t,
  tip,
  dpsAt,
  manaAt,
  manaMax,
  resource,
}: {
  x: number;
  y: number;
  t: number;
  tip: string | null;
  dpsAt: number | null;
  manaAt: number;
  manaMax: number;
  resource: string;
}) => (
  <div
    class="pointer-events-none absolute z-10 max-w-80 rounded-md border border-slate-700 bg-slate-950/95 px-2 py-1 text-[11px] leading-relaxed text-slate-200 shadow-lg"
    style={{ left: `${x + 12}px`, top: `${Math.max(0, y - 10)}px` }}
  >
    <div class="tabular-nums text-slate-400">
      {clock(Math.max(0, t))} · {dpsAt === null ? '—' : `${fmt(dpsAt)} DPS`} · {resource === 'mana' ? `mana ${fmt((manaAt / manaMax) * 100)}%` : `${fmt(manaAt)} ${resource}`}
    </div>
    {tip && <div>{tip}</div>}
  </div>
);
