// Spell / item / aura pickers for the rotation builder. Options come from the
// engine's own list of what the character has (simEngine.getCharacterMeta),
// so they hold only what can actually be cast, each spell once at its highest
// rank with its lower ranks behind a small rank chip — like the upstream
// site's menus. Picking happens in a searchable popover with icons.

import { $, component$, createContextId, useComputed$, useContext, useSignal, useVisibleTask$, type QRL, type Signal } from '@qwik.dev/core';
import type { CharacterMeta, MetaAction } from '~/lib/simEngine';
import { itemIconFor, itemName, spellIconUrl, type ItemDb } from '~/lib/wowDb';
import { ItemDbContext } from '~/lib/workspace';
import { ChevronDown } from './icons';

export interface SpellRef {
  spellId?: number;
  itemId?: number;
}

export type AuraSide = 'me' | 'target';

interface PickOption {
  /** "s:<spellId>" (the highest rank), "i:<itemId>", or "<side>:<spellId>" for auras. */
  value: string;
  label: string;
  icon?: string; // full icon url
  /** Every rank's spell id, highest first; one entry when the spell has no ranks. */
  ranks: Array<{ id: number; rank: number }>;
  itemId?: number;
  side?: AuraSide;
}

interface PickGroup {
  label: string;
  options: PickOption[];
}

export interface PickLists {
  actions: PickGroup[];
  auras: PickGroup[];
  /** Names for ids the lists know, including auras the item db doesn't name. */
  names: Record<number, string>;
}

export const PickListsContext = createContextId<Signal<PickLists | null>>('guild-forge.pick-lists');

// Items the engine offers that the item db lacks.

// The item db names most spells; item-granted auras only by their item.
function nameResolver(db: ItemDb) {
  return {
    spell: (a: MetaAction) =>
      db.spellIconsById.get(a.spellId!)?.name ??
      db.core.buffNames[a.spellId!] ??
      (a.category === 'ActionCategoryItem' ? `Item effect #${a.spellId}` : `Spell #${a.spellId}`),
    spellIcon: (id: number) => {
      const icon = db.spellIconsById.get(id)?.icon;
      return icon ? spellIconUrl(icon) : undefined;
    },
    item: (id: number) => itemName(db, id) ?? `Item #${id}`,
    itemIcon: (id: number) => itemIconFor(db, id),
  };
}

type Names = ReturnType<typeof nameResolver>;

// Folds every rank of a spell (same name and tag) into one option.
function foldRanks(entries: MetaAction[], names: Names, side?: AuraSide): PickOption[] {
  const byName = new Map<string, { label: string; ranks: Array<{ id: number; rank: number }> }>();
  for (const a of entries) {
    if (a.spellId === undefined) continue;
    const label = names.spell(a);
    const key = `${label}|${a.tag ?? 0}`;
    const entry = byName.get(key) ?? { label, ranks: [] };
    if (!entry.ranks.some(r => r.id === a.spellId)) entry.ranks.push({ id: a.spellId, rank: a.rank ?? 0 });
    byName.set(key, entry);
  }
  return [...byName.values()].map(({ label, ranks }) => {
    ranks.sort((x, y) => y.rank - x.rank);
    return { value: `${side ?? 's'}:${ranks[0].id}`, label, icon: names.spellIcon(ranks[0].id), ranks, side };
  });
}

const byLabel = (a: PickOption, b: PickOption) => a.label.localeCompare(b.label);
const COOLDOWN_CATEGORIES = new Set(['ActionCategoryCooldown', 'ActionCategoryExternalCooldown', 'ActionCategoryRacial']);

export function buildPickLists(meta: CharacterMeta, db: ItemDb): PickLists {
  const names = nameResolver(db);
  const spells = meta.spells.filter(a => a.spellId !== undefined);
  const items = meta.spells.filter(a => a.itemId !== undefined);
  const actions: PickGroup[] = [
    { label: 'Spells', options: foldRanks(spells.filter(a => !COOLDOWN_CATEGORIES.has(a.category ?? '')), names).sort(byLabel) },
    { label: 'Cooldowns', options: foldRanks(spells.filter(a => COOLDOWN_CATEGORIES.has(a.category ?? '')), names).sort(byLabel) },
    {
      label: 'Items',
      options: [...new Set(items.map(a => a.itemId!))]
        .map(id => ({ value: `i:${id}`, label: names.item(id), icon: names.itemIcon(id), ranks: [], itemId: id }))
        .sort(byLabel),
    },
  ].filter(g => g.options.length);

  const auras: PickGroup[] = [
    { label: 'On you', options: foldRanks(meta.auras, names, 'me').sort(byLabel) },
    { label: 'On target', options: foldRanks(meta.targetAuras, names, 'target').sort(byLabel) },
  ].filter(g => g.options.length);

  const known: Record<number, string> = {};
  for (const a of [...meta.spells, ...meta.auras, ...meta.targetAuras]) if (a.spellId !== undefined) known[a.spellId] = names.spell(a);
  return { actions, auras, names: known };
}

const OptionIcon = ({ src, size }: { src?: string; size: number }) =>
  src ? (
    <img src={src} alt="" width={size} height={size} class="shrink-0 rounded-sm" style={{ width: `${size}px`, height: `${size}px` }} draggable={false} />
  ) : (
    <span class="shrink-0 rounded-sm border border-dashed border-slate-700" style={{ width: `${size}px`, height: `${size}px` }} />
  );

// The open popover: search, grouped rows, keyboard selection.
const PickerPanel = component$<{
  groups: PickGroup[];
  currentValue: string | null;
  loading: boolean;
  onPick$: QRL<(option: PickOption) => void>;
  onClose$: QRL<() => void>;
}>(({ groups, currentValue, loading, onPick$, onClose$ }) => {
  const query = useSignal('');
  const active = useSignal(0);
  const inputRef = useSignal<HTMLInputElement>();
  const listRef = useSignal<HTMLElement>();
  const panelRef = useSignal<HTMLElement>();
  // Opens upward when there's no room below (near the bottom of the page).
  const above = useSignal(false);

  const filtered = useComputed$(() => {
    const q = query.value.trim().toLowerCase();
    return groups
      .map(g => ({ label: g.label, options: q ? g.options.filter(o => o.label.toLowerCase().includes(q)) : g.options }))
      .filter(g => g.options.length);
  });

  // eslint-disable-next-line qwik/no-use-visible-task -- focus the search and show the current pick on open
  useVisibleTask$(() => {
    const rect = panelRef.value?.getBoundingClientRect();
    if (rect && rect.bottom > window.innerHeight - 8 && rect.top - rect.height - 40 > 8) above.value = true;
    inputRef.value?.focus({ preventScroll: true });
    const flat = filtered.value.flatMap(g => g.options);
    const index = flat.findIndex(o => o.value === currentValue);
    if (index >= 0) active.value = index;
  });

  // Keep the keyboard-selected row in view — scrolling the list only, never the page.
  // eslint-disable-next-line qwik/no-use-visible-task -- scrolls the list
  useVisibleTask$(({ track }) => {
    track(active);
    const list = listRef.value;
    const row = list?.querySelector<HTMLElement>('[data-active]');
    if (!list || !row) return;
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
  });

  let index = 0;
  return (
    <>
      <div class="fixed inset-0 z-30" onClick$={onClose$} />
      <div
        ref={panelRef}
        class={`absolute left-0 z-40 w-72 overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-2xl shadow-black/50 ${
          above.value ? 'bottom-full mb-1' : 'top-full mt-1'
        }`}
      >
        <input
          ref={inputRef}
          bind:value={query}
          onInput$={() => (active.value = 0)}
          onKeyDown$={e => {
            const flat = filtered.value.flatMap(g => g.options);
            if (e.key === 'ArrowDown') active.value = Math.min(active.value + 1, flat.length - 1);
            else if (e.key === 'ArrowUp') active.value = Math.max(active.value - 1, 0);
            else if (e.key === 'Enter' && flat[active.value]) onPick$(flat[active.value]);
            else if (e.key === 'Escape') onClose$();
          }}
          placeholder="Search…"
          class="w-full border-b border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-100 outline-hidden placeholder:text-slate-500"
        />
        <div ref={listRef} class="relative max-h-72 overflow-y-auto py-1">
          {loading && <p class="px-3 py-2 text-xs text-slate-500">Loading your spells…</p>}
          {!loading && !filtered.value.length && <p class="px-3 py-2 text-xs text-slate-500">Nothing matches.</p>}
          {filtered.value.map(g => (
            <div key={g.label}>
              <div class="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">{g.label}</div>
              {g.options.map(o => {
                const i = index++;
                const isActive = i === active.value;
                const isCurrent = o.value === currentValue;
                return (
                  <button
                    key={o.value}
                    data-active={isActive || undefined}
                    onClick$={() => onPick$(o)}
                    onMouseEnter$={() => (active.value = i)}
                    class={`flex w-full items-center gap-2 px-3 py-1 text-left text-xs ${isActive ? 'bg-slate-800' : ''} ${
                      isCurrent ? 'text-sky-300' : 'text-slate-200'
                    }`}
                  >
                    <OptionIcon src={o.icon} size={20} />
                    <span class="min-w-0 flex-1 truncate">{o.label}</span>
                    {o.ranks.length > 1 && <span class="shrink-0 text-[10px] text-slate-500">{`${o.ranks.length} ranks`}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </>
  );
});

/**
 * Picks a spell or item to cast/check (`kind: 'action'`), or an aura on you
 * or the target (`kind: 'aura'`, which also reports the side picked).
 */
export const ActionPicker = component$<{
  kind: 'action' | 'aura';
  value: SpellRef | undefined;
  side?: AuraSide;
  placeholder: string;
  /** Name for a current value the lists don't hold. */
  fallbackName?: string;
  /** Open the popover right away (e.g. a new rule without a spell). */
  startOpen?: boolean;
  /** 'field': a bordered control; 'title': the rule's own spell name, picked in place. */
  variant?: 'field' | 'title';
  onChange$: QRL<(ref: SpellRef | undefined, side?: AuraSide) => void>;
  onClose$?: QRL<() => void>;
}>(({ kind, value, side = 'me', placeholder, fallbackName, startOpen = false, variant = 'field', onChange$, onClose$ }) => {
  const lists = useContext(PickListsContext);
  const db = useContext(ItemDbContext);
  const open = useSignal(startOpen);
  const groups = (kind === 'aura' ? lists.value?.auras : lists.value?.actions) ?? [];

  const matches = (o: PickOption) =>
    value?.itemId !== undefined
      ? o.itemId === value.itemId
      : value?.spellId !== undefined && o.ranks.some(r => r.id === value.spellId) && (kind !== 'aura' || o.side === side);
  const current = groups.flatMap(g => g.options).find(matches);
  const hasValue = value?.spellId !== undefined || value?.itemId !== undefined;
  const ranks = current && current.ranks.length > 1 ? current.ranks : null;
  const label = current?.label ?? (hasValue ? (fallbackName ?? (value?.itemId !== undefined ? `Item #${value.itemId}` : `Spell #${value?.spellId}`)) : placeholder);
  // A spell the character doesn't have (another race's racial, a missing
  // talent) isn't in the lists; its icon still comes from the database.
  const dbSpell = !current && value?.spellId !== undefined ? db.value?.spellIconsById.get(value.spellId) : undefined;
  const icon =
    current?.icon ?? (!current && value?.itemId !== undefined && db.value ? itemIconFor(db.value, value.itemId) : dbSpell ? spellIconUrl(dbSpell.icon) : undefined);

  const close = $(async () => {
    open.value = false;
    await onClose$?.();
  });

  return (
    <span class="relative inline-flex items-center gap-1">
      {variant === 'title' ? (
        <button
          type="button"
          onClick$={() => (open.value = !open.value)}
          title="Change this rule's spell"
          class={`group/pick flex items-center gap-0.5 text-left text-xs font-medium transition-colors hover:text-sky-300 ${
            open.value ? 'text-sky-300' : hasValue ? 'text-slate-100' : 'italic text-slate-400'
          }`}
        >
          {label}
          <ChevronDown class={`h-3 w-3 shrink-0 transition-opacity ${open.value ? 'opacity-100' : 'opacity-0 group-hover/pick:opacity-100 pointer-coarse:opacity-100'}`} />
        </button>
      ) : (
        <button
          type="button"
          onClick$={() => (open.value = !open.value)}
          class={`flex h-6.5 max-w-56 items-center gap-1.5 rounded-sm border bg-slate-900 pl-1 pr-1.5 text-[11px] transition-colors hover:border-slate-500 ${
            open.value ? 'border-sky-500' : 'border-slate-700'
          } ${hasValue ? 'text-slate-100' : 'text-slate-400'}`}
        >
          {hasValue && <OptionIcon src={icon} size={18} />}
          <span class="truncate">{label}</span>
          {kind === 'aura' && current && <span class="shrink-0 text-[10px] text-slate-500">{side === 'target' ? 'on target' : 'on you'}</span>}
          <ChevronDown class="h-3 w-3 shrink-0 text-slate-500" />
        </button>
      )}
      {/* Lower ranks, for downranking; most rules use the highest. */}
      {ranks && variant === 'field' && (
        <select
          title="Rank"
          onChange$={(_, el) => onChange$({ spellId: Number(el.value) }, kind === 'aura' ? side : undefined)}
          class="h-6.5 rounded-sm border border-slate-700 bg-slate-900 pl-1.5 pr-5 text-[10px] text-slate-400 outline-hidden focus:border-sky-500"
          style={{ backgroundPosition: 'right 4px center', backgroundSize: '10px' }}
        >
          {ranks.map(r => (
            <option key={r.id} value={r.id} selected={r.id === value?.spellId}>
              {`R${r.rank}`}
            </option>
          ))}
        </select>
      )}
      {open.value && (
        <PickerPanel
          groups={groups}
          currentValue={current?.value ?? null}
          loading={!lists.value}
          onPick$={async o => {
            open.value = false;
            if (o.itemId !== undefined) await onChange$({ itemId: o.itemId });
            else await onChange$({ spellId: o.ranks[0].id }, o.side);
            await onClose$?.();
          }}
          onClose$={close}
        />
      )}
    </span>
  );
});

/**
 * A rule's rank chip, for its row's control area. Out of the way when the rule
 * uses the highest rank (shown on hover of a `group/rule` row); always shown,
 * in amber, for a lower rank — that's worth noticing.
 */
export const RankChip = component$<{ value: SpellRef | undefined; onChange$: QRL<(ref: SpellRef) => void> }>(({ value, onChange$ }) => {
  const lists = useContext(PickListsContext);
  const ranks = lists.value?.actions.flatMap(g => g.options).find(o => o.ranks.some(r => r.id === value?.spellId))?.ranks;
  if (!ranks || ranks.length < 2) return null;
  const downranked = ranks[0].id !== value?.spellId;
  return (
    <select
      title={downranked ? `Rank ${ranks.find(r => r.id === value?.spellId)?.rank} of ${ranks[0].rank}` : 'Rank'}
      onChange$={(_, el) => onChange$({ spellId: Number(el.value) })}
      class={`h-5 rounded-sm border bg-slate-800/60 pl-1 pr-4 text-[10px] outline-hidden transition-opacity focus:border-sky-500 ${
        downranked
          ? 'border-amber-700/60 text-amber-300/90'
          : 'border-slate-700/70 text-slate-400 opacity-0 focus:opacity-100 group-hover/rule:opacity-100 pointer-coarse:opacity-100'
      }`}
      style={{ backgroundPosition: 'right 3px center', backgroundSize: '10px' }}
    >
      {ranks.map(r => (
        <option key={r.id} value={r.id} selected={r.id === value?.spellId}>
          {`R${r.rank}`}
        </option>
      ))}
    </select>
  );
});
