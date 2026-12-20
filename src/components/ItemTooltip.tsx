import { component$, Slot, useSignal, useVisibleTask$, type QRL } from '@qwik.dev/core';
import { displayStats, enchantStatList, itemEffectLines, itemIconUrl, QUALITY_COLORS, type WowItem, type WowEnchant } from '~/lib/wowDb';

interface ItemTooltipProps {
  item: WowItem | null;
  enchant?: WowEnchant | null;
  /** Which side of the anchor the tooltip opens on. */
  side?: 'left' | 'right';
  /** Stretch to the container's width (list rows), rather than fit the content. */
  block?: boolean;
  /** Shown without hovering: the row chosen with the keyboard, or its ⓘ tapped. */
  open?: boolean;
  /** Opened by a tap (a touch screen has no hover): a tap on it, or anywhere else, closes it. */
  onClose$?: QRL<() => void>;
}

// WoW-style tooltip for an item, an enchant, or both. It is positioned
// relative to the hovered element (never on top of it) and clamped to the
// viewport. Repositions while visible so late-loading content (icons) and
// window resizes don't leave it misplaced.
export const ItemTooltip = component$<ItemTooltipProps>(({ item, enchant, side = 'right', block = false, open = false, onClose$ }) => {
  const show = useSignal(false);
  const ready = useSignal(false);
  const anchorRef = useSignal<HTMLElement>();
  const tipRef = useSignal<HTMLElement>();
  // The item's Equip, Use and Chance on hit lines, fetched the first time it shows.
  const effects = useSignal<{ id: number; lines: string[] } | null>(null);

  // eslint-disable-next-line qwik/no-use-visible-task -- fetched in the browser, when the tooltip opens
  useVisibleTask$(async ({ track }) => {
    const shown = track(() => show.value || open);
    const id = track(() => item?.id);
    if (!shown || !id || effects.value?.id === id) return;
    const lines = await itemEffectLines(id);
    effects.value = { id, lines };
  });

  // eslint-disable-next-line qwik/no-use-visible-task -- measures layout while shown
  useVisibleTask$(({ track, cleanup }) => {
    if (!track(() => show.value || open)) {
      ready.value = false;
      return;
    }
    const place = () => {
      if (!anchorRef.value || !tipRef.value) return;
      const anchor = anchorRef.value.getBoundingClientRect();
      const tip = tipRef.value.getBoundingClientRect();
      const gap = 8;

      let left: number;
      if (side === 'right') {
        left = anchor.right + gap;
        if (left + tip.width > window.innerWidth - 8) left = anchor.left - tip.width - gap;
      } else {
        left = anchor.left - tip.width - gap;
        if (left < 8) left = anchor.right + gap;
      }
      // Prefer aligning tops; keep the box on screen vertically.
      let top = anchor.top;
      if (left < 8 || left + tip.width > window.innerWidth - 8) {
        // No room either side (a phone): centred, under the anchor (else over it).
        left = Math.max(8, (window.innerWidth - tip.width) / 2);
        top = anchor.bottom + gap;
        if (top + tip.height > window.innerHeight - 8) top = anchor.top - tip.height - gap;
      } else if (top + tip.height > window.innerHeight - 8) top = window.innerHeight - tip.height - 8;
      top = Math.max(8, top);

      tipRef.value.style.left = `${left}px`;
      tipRef.value.style.top = `${top}px`;
      ready.value = true;
    };
    // Measure right away so there is no flash at the wrong spot.
    place();
    // The tooltip's size changes when its icon image loads; keep up.
    const observer = new ResizeObserver(place);
    if (tipRef.value) observer.observe(tipRef.value);
    window.addEventListener('resize', place);
    cleanup(() => {
      observer.disconnect();
      window.removeEventListener('resize', place);
    });
  });

  if (!item && !enchant) return <Slot />;

  const color = item ? (QUALITY_COLORS[item.quality] ?? '#9d9d97') : '#34d399';
  const statEntries = item ? displayStats(item.stats) : [];
  const enchantStats = enchant ? displayStats(enchantStatList(enchant)) : [];

  return (
    <div
      ref={anchorRef}
      class={`relative min-w-0 max-w-full ${block ? 'flex w-full' : 'inline-flex'}`}
      // A mouse's hover; a touch screen's taps fake one, which it ignores (it has ⓘ buttons).
      onMouseEnter$={() => {
        if (!matchMedia('(pointer: coarse)').matches) show.value = true;
      }}
      onMouseLeave$={() => (show.value = false)}
    >
      <Slot />
      {/* Opened by a tap: a tap anywhere closes it, and does nothing else. */}
      {open && onClose$ && <div class="fixed inset-0 z-40" onClick$={onClose$} />}
      {(show.value || open) && (
        <div
          ref={tipRef}
          onClick$={open && onClose$ ? onClose$ : undefined}
          class={`fixed z-50 w-72 max-w-[calc(100vw-16px)] rounded-lg border border-sky-900 bg-slate-950/95 p-3 text-xs leading-relaxed shadow-2xl shadow-black/60 ${open && onClose$ ? '' : 'pointer-events-none'} ${ready.value ? 'visible' : 'invisible'}`}
        >
          {item && (
            <div class="flex gap-3">
              {item.icon && (
                <img
                  src={itemIconUrl(item.icon)}
                  alt=""
                  width={36}
                  height={36}
                  class="h-9 w-9 shrink-0 rounded-sm border object-cover"
                  style={{ borderColor: color }}
                  onError$={(_, el) => (el.style.display = 'none')}
                />
              )}
              <div class="min-w-0">
                <div class="font-semibold leading-snug" style={{ color }}>
                  {item.name}
                </div>
                {(item.ilvl > 0 || item.setName) && (
                  <div class="text-slate-400">
                    {item.ilvl > 0 ? `Item level ${item.ilvl}` : ''} {item.setName ? `· ${item.setName}` : ''}
                  </div>
                )}
              </div>
            </div>
          )}
          {statEntries.length > 0 && (
            <ul class="mt-2 space-y-0.5">
              {statEntries.map(([name, value]) => (
                <li key={name} class="text-slate-200">
                  {name} +{value}
                </li>
              ))}
            </ul>
          )}
          {/* What it does besides its stats: procs, on-use effects (green, as in the game). */}
          {item && effects.value?.id === item.id && effects.value.lines.length > 0 && (
            <ul class="mt-2 space-y-1">
              {effects.value.lines.map(line => (
                <li key={line} class="text-[#1eff00]">
                  {line}
                </li>
              ))}
            </ul>
          )}
          {/* Where it comes from, then where to read more. */}
          {item && item.sources.length > 0 && (
            <div class="mt-2 border-t border-slate-800 pt-2">
              <div class="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{item.sources.length === 1 ? 'Source' : 'Sources'}</div>
              <ul class="mt-0.5 space-y-0.5">
                {item.sources.slice(0, 4).map((s, i) => (
                  <li key={i} class="text-amber-100/90">
                    {s.label}
                  </li>
                ))}
                {item.sources.length > 4 && <li class="text-slate-500">and {item.sources.length - 4} more</li>}
              </ul>
            </div>
          )}
          {enchant && (
            <div class={item ? 'mt-2 border-t border-slate-800 pt-2' : ''}>
              <div class="font-semibold text-emerald-300">{enchant.name}</div>
              {enchantStats.length > 0 && (
                <ul class="mt-1 space-y-0.5">
                  {enchantStats.map(([name, value]) => (
                    <li key={name} class="text-emerald-200/90">
                      {name} +{value}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div class="mt-2 border-t border-slate-800 pt-1.5 text-[10px] text-slate-500">↗ beside the name: Wowhead, for drop rates, vendors and quests</div>
        </div>
      )}
    </div>
  );
});
