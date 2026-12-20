// The loading skeleton takes the shape of the page as you last saw it. Each
// section's height (data-scroll-anchor) is noted in this browser, per page
// width; on the next load a tiny inline script (LAYOUT_SCRIPT, in the head,
// so before anything paints) turns them into CSS variables the skeleton's
// cards are sized by. The skeleton is replaced by sections the same size,
// so nothing below them moves.

const KEY = 'guildforge.layout';
const SECTIONS = ['gear', 'talents', 'rotation', 'simulation', 'settings', 'timeline', 'results'] as const;

// The skeleton's layouts: two columns from 1024px (Tailwind's lg), else one.
const widthKey = () => (window.innerWidth >= 1024 ? 'wide' : 'narrow');

/** Notes the sections' heights now (call once the page has settled, and as it's left). */
export function rememberLayout() {
  try {
    const heights: Record<string, number> = {};
    for (const name of SECTIONS) {
      const el = document.querySelector(`[data-scroll-anchor="${name}"]`);
      const h = el ? Math.round(el.getBoundingClientRect().height) : 0;
      if (h) heights[name] = h;
    }
    if (!heights.gear) return; // not the planner (nothing open)
    const all = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    all[widthKey()] = heights;
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Storage off-limits: the skeleton keeps its default shape.
  }
}

/**
 * Runs inline in the head, before the body paints. Whether this visit opens
 * the planner (a character or share link, or tabs saved in this browser):
 * the gf-planner class, which shows the planner's skeleton rather than the
 * homepage (global.css). Then the remembered heights as --sk-<section>
 * variables, and the results row shown when there was one.
 */
export const LAYOUT_SCRIPT = `try{var w=localStorage.getItem('guildforge.workspace.v1')||'';if(location.pathname!=='/'||/[#&]build=/.test(location.hash)||/[?&]build=/.test(location.search)||/"tabs":\\[\\{/.test(w))document.documentElement.classList.add('gf-planner')}catch(e){document.documentElement.classList.add('gf-planner')}try{var l=JSON.parse(localStorage.getItem('${KEY}')||'{}')[innerWidth>=1024?'wide':'narrow'];if(l){var s=document.documentElement.style;for(var k in l)s.setProperty('--sk-'+k,l[k]+'px');if(l.results)s.setProperty('--sk-results-display','block')}}catch(e){}`;
