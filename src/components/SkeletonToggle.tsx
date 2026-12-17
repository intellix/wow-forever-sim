import { $, component$, useOnDocument, useSignal, useVisibleTask$ } from '@qwik.dev/core';
import { PageSkeleton } from './Skeletons';

// Development only: the planner's skeleton next to the real thing, to keep the
// two the same shape (as a Storybook skeleton story would). Ctrl+Shift+S, or the
// switch at the bottom left, cycles:
//
//   Real      the page as it is
//   Skeleton  the page skeleton in the page's place
//   Overlay   the skeleton over the page, every data-sk box that differs from
//             its real one outlined in red (and listed in the console)
//
// Rendered by routes/index.tsx after the planner's <main>, inside a relative
// wrapper, so the skeleton's <main> lands exactly where the real one is.

type Mode = 'real' | 'skeleton' | 'overlay';
const MODES: Mode[] = ['real', 'skeleton', 'overlay'];
const KEY = 'guildforge.skeletonToggle';

// Each section at its own height, not the one remembered from last time
// (src/lib/layoutMemory.ts), so the comparison is the skeleton's own.
const NATURAL = Object.fromEntries(['gear', 'talents', 'rotation', 'simulation', 'settings', 'timeline', 'results'].map(s => [`--sk-${s}`, 'auto']));

type Box = { el: HTMLElement; x: number; y: number; w: number; h: number };
const boxesIn = (root: Element) => {
  const out = new Map<string, Box[]>();
  for (const el of root.querySelectorAll<HTMLElement>('[data-sk]')) {
    if (!el.getClientRects().length) continue;
    const r = el.getBoundingClientRect();
    const name = el.dataset.sk!;
    out.set(name, [...(out.get(name) ?? []), { el, x: r.left, y: r.top, w: r.width, h: r.height }]);
  }
  return out;
};

export const SkeletonToggle = component$(() => {
  const mode = useSignal<Mode>('real');
  const rootRef = useSignal<HTMLElement>();
  const cycle = $(() => {
    mode.value = MODES[(MODES.indexOf(mode.value) + 1) % MODES.length];
    try {
      sessionStorage.setItem(KEY, mode.value);
    } catch {
      // Not kept: fine for a dev tool.
    }
  });

  useOnDocument(
    'keydown',
    $((e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.code === 'KeyS') cycle();
    }),
  );

  // Kept across reloads in this tab, so an edit (which reloads) stays in the same view.
  // eslint-disable-next-line qwik/no-use-visible-task -- reads this tab's storage
  useVisibleTask$(() => {
    try {
      const saved = sessionStorage.getItem(KEY) as Mode | null;
      if (saved && MODES.includes(saved)) mode.value = saved;
    } catch {
      // Starts on Real.
    }
  });

  // Overlay: outline each skeleton box that isn't where, or the size, its real one is.
  // eslint-disable-next-line qwik/no-use-visible-task -- measures layout
  useVisibleTask$(({ track }) => {
    track(mode);
    const root = track(rootRef);
    const real = root?.parentElement?.querySelector(':scope > main');
    if (mode.value !== 'overlay' || !root || !real) return;
    const sk = boxesIn(root);
    const live = boxesIn(real);
    const off: Array<Record<string, string | number>> = [];
    for (const [name, list] of sk) {
      list.forEach((a, i) => {
        const b = live.get(name)?.[i];
        const d = b ? (['x', 'y', 'w', 'h'] as const).filter(k => Math.abs(a[k] - b[k]) > 0.5) : [];
        const wrong = !b || d.length > 0;
        a.el.style.outline = wrong ? '2px solid rgb(244 63 94)' : '1px dashed rgb(52 211 153 / 0.6)';
        a.el.style.outlineOffset = '-1px';
        if (wrong) off.push({ part: `${name}[${i}]`, ...(b ? Object.fromEntries(d.map(k => [k, `${Math.round(a[k] * 10) / 10} → ${Math.round(b[k] * 10) / 10}`])) : { missing: 'no real one' }) });
      });
    }
    console.info(off.length ? `Skeleton: ${off.length} part(s) differ from the page` : 'Skeleton: every marked part matches the page');
    if (off.length) console.table(off);
  });

  return (
    // One element that's always there: Qwik keeps the document listener on it
    // (on a fragment, the overlay coming and going would add a second one).
    <div>
      {mode.value !== 'real' && (
        <div
          ref={rootRef}
          class={`absolute inset-x-0 top-0 z-30 ${mode.value === 'skeleton' ? 'bg-slate-900' : 'pointer-events-none opacity-70'}`}
          style={NATURAL}
        >
          <PageSkeleton />
        </div>
      )}
      <button
        onClick$={cycle}
        class="fixed bottom-3 left-3 z-50 rounded-full border border-fuchsia-500/60 bg-slate-950/90 px-3 py-1.5 text-xs font-medium text-fuchsia-200 shadow-lg"
        title="Development only: compare the page with its skeleton (Ctrl+Shift+S)"
      >
        Skeleton view: {mode.value === 'real' ? 'Real' : mode.value === 'skeleton' ? 'Skeleton' : 'Overlay'}
      </button>
    </div>
  );
});
