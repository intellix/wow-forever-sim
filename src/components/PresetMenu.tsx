// A rich select: each option shows its icon and a detail line, under group
// headings with their own icon, with an optional search box (↑↓ and Enter
// work from it). Used for the section headers' presets and for Settings'
// consumables.

import { $, component$, useOnDocument, useSignal, type QRL } from '@qwik.dev/core';
import { Check, ChevronDown } from './icons';

export interface MenuOption {
  key: string;
  label: string;
  /** Options with the same group are listed under it. */
  group?: string;
  groupIcon?: string;
  /** Icon URL. */
  icon?: string;
  /** A detail line: average item level, talent points, stats… */
  sub?: string;
  /** A short note on the right, e.g. "partly equipped". */
  badge?: string;
  /** The closed menu's text when this is picked, in place of the label and suffix. */
  trigger?: string;
}

// A section header's preset picker: a "Preset" label, then the menu's trigger.
// Shared with PresetSkeleton (SkeletonParts.tsx), so the two are the same shape.
export const PRESET_FIELD = 'flex items-center gap-2';
// On a phone the menu's own text says what it is: the room goes to the panel's title.
export const PRESET_LABEL = 'text-xs text-slate-400 max-sm:hidden';
export const HEADER_TRIGGER = 'flex max-w-64 items-center gap-2 rounded-lg border bg-slate-800 py-1 pl-1.5 pr-2 text-xs';

export const PresetMenu = component$<{
  /** What the menu picks, for its tooltip. */
  title: string;
  options: MenuOption[];
  /** The option in effect ('' for none: `none` is shown). */
  activeKey: string;
  none?: string;
  /** Show the trigger's label as "<label><suffix>". */
  suffix?: string;
  /** A search box over the options. */
  searchable?: boolean;
  /**
   * 'header' (default): a compact trigger, the list opening to the left;
   * 'field': a full-width form control, the list as wide as it;
   * 'add': a dashed "+ Add…" chip showing `none`, picking adds.
   */
  variant?: 'header' | 'field' | 'add';
  onPick$: QRL<(key: string) => void>;
}>(({ title, options, activeKey, none = 'Custom', suffix = '', searchable = false, variant = 'header', onPick$ }) => {
  const open = useSignal(false);
  const query = useSignal('');
  const highlight = useSignal(0);
  const searchRef = useSignal<HTMLInputElement>();
  const panelRef = useSignal<HTMLElement>();
  useOnDocument(
    'keydown',
    $((e: KeyboardEvent) => {
      if (e.key === 'Escape') open.value = false;
    }),
  );

  const current = variant === 'add' ? undefined : options.find(o => o.key === activeKey);
  const q = query.value.trim().toLowerCase();
  const shown = q ? options.filter(o => `${o.label} ${o.sub ?? ''} ${o.group ?? ''}`.toLowerCase().includes(q)) : options;
  const pick = $(async (key: string) => {
    open.value = false;
    if (variant === 'add' || key !== activeKey) await onPick$(key);
  });

  const trigger =
    variant === 'add'
      ? 'rounded-sm border border-dashed border-slate-600 bg-slate-900 py-0.5 pl-2 pr-1.5 text-xs text-slate-400 hover:border-sky-500 hover:text-sky-300'
      : variant === 'field'
        ? `mt-1 w-full rounded-lg border bg-slate-900 py-1 pl-1.5 pr-2 text-xs text-slate-100 hover:border-slate-500 ${open.value ? 'border-sky-500' : 'border-slate-700'}`
        : `${HEADER_TRIGGER} text-slate-100 hover:border-slate-500 ${open.value ? 'border-sky-500' : 'border-slate-600'}`;
  const panel = variant === 'header' ? 'right-0 w-80' : variant === 'field' ? 'left-0 w-full min-w-64' : 'left-0 w-72';

  return (
    <div class={`relative ${variant === 'field' ? 'w-full' : ''}`}>
      <button
        onClick$={() => {
          open.value = !open.value;
          if (!open.value) return;
          // A fresh search each time it opens, focused once the list renders.
          query.value = '';
          highlight.value = 0;
          const focus = (tries: number) => (searchRef.value ? searchRef.value.focus() : tries && requestAnimationFrame(() => focus(tries - 1)));
          requestAnimationFrame(() => focus(10));
          // Inside something that scrolls (the planner's sticky right column), the
          // list scrolls into view rather than opening cut off at its bottom.
          requestAnimationFrame(() => requestAnimationFrame(() => panelRef.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })));
        }}
        title={title}
        class={`flex items-center gap-2 ${trigger}`}
      >
        {variant !== 'add' &&
          (current?.icon ? (
            <img src={current.icon} alt="" width={20} height={20} class="h-5 w-5 shrink-0 rounded-sm" />
          ) : (
            <span class="h-5 w-5 shrink-0 rounded-sm border border-dashed border-slate-600" />
          ))}
        <span class={`truncate ${current || variant === 'add' ? '' : 'text-slate-400'}`}>{current ? (current.trigger ?? `${current.label}${suffix}`) : none}</span>
        <ChevronDown class={`ml-auto h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${open.value ? 'rotate-180' : ''}`} />
      </button>
      {open.value && (
        <>
          <div class="fixed inset-0 z-30" onClick$={() => (open.value = false)} />
          <div ref={panelRef} class={`absolute top-full z-40 mt-1 overflow-hidden rounded-lg border border-slate-700 bg-slate-900 shadow-2xl ${panel}`}>
            {searchable && (
              <input
                ref={searchRef}
                bind:value={query}
                onInput$={() => (highlight.value = 0)}
                onKeyDown$={(e: KeyboardEvent) => {
                  const n = shown.length;
                  if (e.key === 'ArrowDown' && n) highlight.value = (highlight.value + 1) % n;
                  else if (e.key === 'ArrowUp' && n) highlight.value = (highlight.value - 1 + n) % n;
                  else if (e.key === 'Enter' && shown[highlight.value]) pick(shown[highlight.value].key);
                }}
                placeholder="Search…"
                class="w-full border-b border-slate-700 bg-slate-800 px-3 py-2 text-xs text-slate-100 outline-hidden placeholder:text-slate-500"
              />
            )}
            <div class="max-h-88 overflow-y-auto py-1" role="listbox">
              {shown.map((o, i) => (
                <div key={o.key}>
                  {o.group && o.group !== shown[i - 1]?.group && (
                    <div class="flex items-center gap-1.5 px-3 pb-1 pt-2.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      {o.groupIcon && <img src={o.groupIcon} alt="" width={14} height={14} class="h-3.5 w-3.5 rounded-full" />}
                      {o.group}
                    </div>
                  )}
                  <button
                    role="option"
                    aria-selected={o.key === activeKey}
                    onClick$={() => pick(o.key)}
                    onMouseEnter$={() => (highlight.value = i)}
                    class={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left ${
                      searchable && i === highlight.value ? 'bg-slate-800' : o.key === activeKey && variant !== 'add' ? 'bg-slate-800/60' : ''
                    } hover:bg-slate-800`}
                  >
                    {o.icon ? (
                      <img src={o.icon} alt="" width={28} height={28} class="h-7 w-7 shrink-0 rounded-sm" />
                    ) : (
                      <span class="h-7 w-7 shrink-0 rounded-sm border border-dashed border-slate-700" />
                    )}
                    <span class="min-w-0 flex-1">
                      <span class="block truncate text-xs font-medium text-slate-100">{o.label}</span>
                      {o.sub && <span class="block truncate text-[10px] text-slate-500">{o.sub}</span>}
                    </span>
                    {o.badge && <span class="shrink-0 text-[10px] text-emerald-400/90">{o.badge}</span>}
                    {o.key === activeKey && variant !== 'add' && <Check class="h-3.5 w-3.5 shrink-0 text-sky-400" />}
                  </button>
                </div>
              ))}
              {!shown.length && <p class="px-3 py-3 text-xs text-slate-500">Nothing matches.</p>}
            </div>
          </div>
        </>
      )}
    </div>
  );
});
