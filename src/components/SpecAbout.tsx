// A spec page's own words (/sim/<slug>/, src/lib/specPages.ts), under the
// planner: what it simulates and the presets it starts from, rendered on the
// server so search engines read each spec's page as its own; then every other
// spec's page.

import { component$ } from '@qwik.dev/core';
import { routeLoader$ } from '@qwik.dev/router';
import { SPEC_PAGES, specPageBySlug, specPagePath } from '~/lib/specPages';
import { classCrest, loadSpecPresets, specIcon, treePoints, type SpecKey } from '~/lib/specs';
import { CLASS_COLORS } from '~/lib/types';
import { spellIconUrl } from '~/lib/wowDb';

/** The spec page's spec and a summary of its presets; a 404 for a slug that isn't one. */
// Here, beside what reads it; the route (routes/sim/[spec]) exports it, which is what Qwik needs.
// eslint-disable-next-line qwik/loader-location
export const useSpecPage = routeLoader$(async ({ params, status }) => {
  // Not a spec page at all: nothing, and no 404 (a production build can run
  // this loader on the homepage too: it imports this file).
  if (!params.spec) return null;
  const page = specPageBySlug(params.spec);
  if (!page) {
    status(404);
    return null;
  }
  const presets = await loadSpecPresets(page.key as SpecKey).catch(() => null);
  return {
    ...page,
    gear: (presets?.gear ?? []).map(g => ({ name: g.group ? `${g.name} (${g.group})` : g.name, ilvl: g.ilvl })),
    talents: (presets?.talents ?? []).map(t => ({ name: t.name, points: treePoints(t.talents).join(' / ') })),
    rotations: (presets?.rotations ?? []).map(r => r.name),
  };
});

export const SpecAbout = component$(() => {
  const page = useSpecPage().value;
  if (!page) return null;
  const list = (title: string, rows: Array<{ name: string; note?: string | number }>) =>
    rows.length > 0 && (
      <div>
        <h3 class="text-xs font-semibold uppercase tracking-wide text-slate-400">{title}</h3>
        <ul class="mt-2 space-y-1 text-sm text-slate-300">
          {rows.map(r => (
            <li key={r.name} class="flex justify-between gap-3">
              <span>{r.name}</span>
              {r.note !== undefined && <span class="shrink-0 tabular-nums text-slate-500">{r.note}</span>}
            </li>
          ))}
        </ul>
      </div>
    );
  return (
    <section class="mx-auto max-w-7xl px-4 pb-10 pt-4" aria-labelledby="spec-about">
      <div class="rounded-xl border border-slate-800 bg-slate-800/20 p-5 sm:p-6">
        <h1 id="spec-about" class="text-xl font-bold tracking-tight text-slate-100 sm:text-2xl">
          WoW Forever {page.label} DPS simulator
        </h1>
        <p class="mt-2 max-w-3xl text-sm leading-relaxed text-slate-400">
          A {page.label} build to change as you like, simulated with wowsims' open-source engine for World of Warcraft: Forever: swap
          gear, enchants, talents and the rotation and see what each does to your DPS, thousands of fights at a time, in your browser.
          Or import your own {page.label} from the Armory, and find its cheapest DPS upgrades at your auction house. It starts from
          wowsims' presets for the spec:
        </p>
        <div class="mt-5 grid gap-6 sm:grid-cols-3">
          {list('Gear sets', page.gear.map(g => ({ name: g.name, note: g.ilvl ? `ilvl ${g.ilvl}` : undefined })))}
          {list('Talent builds', page.talents.map(t => ({ name: t.name, note: t.points })))}
          {list('Rotations', page.rotations.map(name => ({ name })))}
        </div>
        <h2 class="mt-8 text-xs font-semibold uppercase tracking-wide text-slate-400">Every spec's simulator</h2>
        <ul class="mt-3 flex flex-wrap gap-2">
          {SPEC_PAGES.map(p => {
            const icon = specIcon(p.key as SpecKey) ?? classCrest(p.classId);
            return (
              <li key={p.slug}>
                {/* A plain link: the page loads afresh, opening that spec's build. */}
                <a
                  href={specPagePath(p)}
                  class={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${p.slug === page.slug ? 'border-amber-400/60 bg-amber-400/10' : 'border-slate-700 hover:border-slate-500'}`}
                  style={{ color: CLASS_COLORS[p.classId] }}
                >
                  {icon && <img src={spellIconUrl(icon)} alt="" width={16} height={16} class="h-4 w-4 rounded-full" />}
                  {p.label}
                </a>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
});
