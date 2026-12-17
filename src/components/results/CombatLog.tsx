// The engine's combat log of fight #1, with spell and item names instead of
// ids, a text search and filters by kind.

import { component$, noSerialize, useComputed$, useSignal } from '@qwik.dev/core';
import type { SimResult } from '~/lib/simEngine';
import { parseCombatLog, parseRef, type LogKind } from '~/lib/combatLog';
import { useRefNames } from './names';

const KINDS: Array<{ kind: LogKind; label: string }> = [
  { kind: 'cast', label: 'Casts' },
  { kind: 'damage', label: 'Damage' },
  { kind: 'resource', label: 'Resources' },
  { kind: 'aura', label: 'Auras' },
  { kind: 'cooldown', label: 'Cooldowns' },
  { kind: 'stat', label: 'Stat changes' },
  { kind: 'other', label: 'Other' },
];

const REFS = /\{(?:SpellID|ItemID|OtherID): -?\d+(?:, Tag: -?\d+)?\}/g;
const MAX_ROWS = 2500;

export const CombatLog = component$<{ result: SimResult }>(props => {
  const query = useSignal('');
  const hidden = useSignal<LogKind[]>(['stat', 'other']);
  const { name } = useRefNames();

  // Through props, so another tab's (or a new run's) result is parsed afresh.
  const parsed = useComputed$(
    () => {
      const log = props.result.log;
      return log ? noSerialize(parseCombatLog(log.text, log.duration)) : null;
    },
    { serializationStrategy: 'never' },
  );
  if (!parsed.value) return null;

  const readable = (text: string) => text.replace(REFS, m => name(parseRef(m)));
  const q = query.value.trim().toLowerCase();
  const rows = parsed.value.entries
    .filter(e => !hidden.value.includes(e.kind))
    .map(e => ({ ...e, line: readable(e.text) }))
    .filter(e => !q || e.line.toLowerCase().includes(q) || e.source.toLowerCase().includes(q) || (e.target ?? '').toLowerCase().includes(q));

  return (
    <div>
      <div class="mb-2 flex flex-wrap items-center gap-2">
        <input
          bind:value={query}
          placeholder="Search the log… (e.g. Pyroblast, Crit, Evocation)"
          class="w-72 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100 outline-hidden placeholder:text-slate-500 focus:border-sky-500"
        />
        {KINDS.map(k => {
          const on = !hidden.value.includes(k.kind);
          return (
            <button
              key={k.kind}
              onClick$={() => (hidden.value = on ? [...hidden.value, k.kind] : hidden.value.filter(x => x !== k.kind))}
              class={`rounded-full border px-2 py-0.5 text-[11px] ${on ? 'border-sky-700 bg-sky-900/40 text-sky-200' : 'border-slate-700 text-slate-500 hover:text-slate-300'}`}
            >
              {k.label}
            </button>
          );
        })}
        <span class="ml-auto text-[11px] text-slate-500">
          {rows.length.toLocaleString('en-US')} lines{rows.length > MAX_ROWS ? ` · showing the first ${MAX_ROWS.toLocaleString('en-US')}` : ''}
        </span>
      </div>
      <div class="max-h-[480px] overflow-y-auto rounded-lg border border-slate-700/70 bg-slate-950/50 font-mono text-[11px] leading-5">
        {rows.slice(0, MAX_ROWS).map((e, i) => (
          <div key={i} class="flex gap-3 border-b border-slate-900 px-2 hover:bg-slate-900/80" style={{ contentVisibility: 'auto', containIntrinsicSize: '0 20px' }}>
            <span class="w-14 shrink-0 text-right tabular-nums text-slate-500">{e.t.toFixed(2)}</span>
            <span class="w-28 shrink-0 truncate text-slate-400">
              {e.source.replace(' (#1)', '')}
              {e.target ? ` → ${e.target}` : ''}
            </span>
            <span class={`min-w-0 flex-1 ${e.kind === 'damage' && /\bCrit\b/.test(e.text) ? 'text-amber-200' : 'text-slate-300'}`}>{e.line}</span>
          </div>
        ))}
        {!rows.length && <p class="px-2 py-4 text-slate-500">Nothing matches.</p>}
      </div>
    </div>
  );
});
