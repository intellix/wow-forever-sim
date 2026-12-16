// Keeps your place when you switch characters: the section at the top of
// the view (Talents, Fight results…) stays where it was on screen, so two
// characters' talents or fights can be compared by flicking between tabs.
//
// Sections mark themselves with data-scroll-anchor="<name>". On a switch
// (beforeSwitch, called before the active tab changes), the one nearest the
// top of the view, just under the sticky header, is noted, and the page is
// held at its height: the new character's panels fill in over a moment, and
// a page that briefly got shorter would pull the scroll up. Once the new tab
// shows (restoreScroll), the page is scrolled until that section is back at
// the same height, until the panels settle or you scroll yourself.

const ANCHORS = '[data-scroll-anchor]';
const SETTLE_MS = 1500;

let pending: { key: string; top: number; at: number } | null = null;

// Where the content starts: below the sticky header.
const viewTop = () => document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;

function measure(): { key: string; top: number } | null {
  const top = viewTop();
  let best: { key: string; top: number; d: number } | null = null;
  for (const el of document.querySelectorAll<HTMLElement>(ANCHORS)) {
    const r = el.getBoundingClientRect();
    if (r.bottom <= top || r.top >= window.innerHeight || !r.height) continue;
    const d = Math.abs(r.top - top);
    if (!best || d < best.d) best = { key: el.dataset.scrollAnchor!, top: r.top, d };
  }
  return best && { key: best.key, top: best.top };
}

const holdHeight = (px: number | null) => (document.body.style.minHeight = px === null ? '' : `${px}px`);

/** Before the active tab changes: notes the section in view and holds the page's height. */
export function beforeSwitch() {
  const anchor = window.scrollY > 0 ? measure() : null;
  pending = anchor && { ...anchor, at: Date.now() };
  if (!pending) return;
  holdHeight(document.documentElement.scrollHeight);
  // Never held for long, whatever happens to the switch.
  setTimeout(() => holdHeight(null), 3000);
}

/** Once the new tab shows: brings the noted section back to where it was. */
export function restoreScroll() {
  const target = pending;
  pending = null;
  // Only straight after beforeSwitch: a tab opened or closed some other way keeps the scroll as is.
  if (!target || Date.now() - target.at > 1000) return holdHeight(null);
  const until = Date.now() + SETTLE_MS;
  let cancelled = false;
  const cancel = () => (cancelled = true);
  const inputs = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const;
  inputs.forEach(t => window.addEventListener(t, cancel, { once: true, passive: true }));
  const step = () => {
    if (cancelled || Date.now() >= until) {
      inputs.forEach(t => window.removeEventListener(t, cancel));
      holdHeight(null);
      return;
    }
    const el = document.querySelector<HTMLElement>(`[data-scroll-anchor="${target.key}"]`);
    const off = el ? el.getBoundingClientRect().top - target.top : 0;
    if (Math.abs(off) >= 1) window.scrollBy(0, off);
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
