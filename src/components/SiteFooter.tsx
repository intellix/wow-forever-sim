import { component$, useSignal } from '@qwik.dev/core';
import wowsims from '~/data/wowsims.json';
import { Info } from './icons';

// What the numbers come from, as wowsims.com states it under its sims: the
// game build of the data, the wowsims release the engine, items, presets
// and talents are all pinned to (scripts/sync-wowsims.mjs), and this site's
// own build. The ⓘ opens the commits behind them.

const WOWSIMS_REPO = 'https://github.com/wowsims/forever';
const SITE_REPO = 'https://github.com/intellix/wow-forever-sim';
const short = (sha: string) => sha.slice(0, 7);

const LINK = 'text-slate-400 underline decoration-slate-600 hover:text-sky-400';

// GitHub's mark (lucide no longer has brand icons).
const GitHubMark = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true" class="h-3.5 w-3.5">
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
  </svg>
);

export const SiteFooter = component$(() => {
  const open = useSignal(false);
  const site = __SITE_BUILD__;

  return (
    <footer class="border-t border-slate-800 px-4 py-4 text-center text-xs text-slate-500">
      Built on the open-source{' '}
      <a href={WOWSIMS_REPO} target="_blank" rel="noreferrer" class={LINK}>
        wowsims/forever
      </a>{' '}
      project — character data, item database, talent trees, presets and the simulation engine itself come from there.
      Results run the official engine, so numbers should match wowsims.com/forever for the same setup.
      <div class="mt-2 flex justify-center">
        <div class="relative inline-flex flex-wrap items-center justify-center gap-x-1.5 text-slate-500">
          <span>Game {wowsims.gameVersion}</span>
          <span aria-hidden="true">·</span>
          <span>wowsims {wowsims.version}</span>
          <span aria-hidden="true">·</span>
          <span>Built {site.date}</span>
          <button
            onClick$={() => (open.value = !open.value)}
            class={`rounded-full p-0.5 hover:text-slate-300 ${open.value ? 'text-slate-300' : ''}`}
            aria-label="Versions and commits"
            aria-expanded={open.value}
          >
            <Info class="h-3.5 w-3.5" />
          </button>
          {/* This site's own code. */}
          <span aria-hidden="true">·</span>
          <a href={SITE_REPO} target="_blank" rel="noreferrer" class="rounded-full p-0.5 hover:text-slate-300" aria-label="Sweaty Sim on GitHub" title="Sweaty Sim on GitHub">
            <GitHubMark />
          </a>
          {open.value && (
            <>
              {/* Anywhere outside closes it. */}
              <div class="fixed inset-0 z-40" onClick$={() => (open.value = false)} />
              <dl class="absolute bottom-full left-1/2 z-50 mb-2 w-64 -translate-x-1/2 space-y-2 rounded-lg border border-slate-700 bg-slate-900 p-3 text-left shadow-2xl">
                <div>
                  <dt class="font-medium text-slate-300">This site</dt>
                  <dd>
                    Built {site.date}
                    {site.commit && (
                      <>
                        {' · '}
                        <a href={`${SITE_REPO}/commit/${site.commit}`} target="_blank" rel="noreferrer" class={`${LINK} font-mono`}>
                          {short(site.commit)}
                        </a>
                      </>
                    )}
                  </dd>
                </div>
                <div>
                  <dt class="font-medium text-slate-300">
                    wowsims{' '}
                    <a href={`${WOWSIMS_REPO}/releases/tag/${wowsims.version}`} target="_blank" rel="noreferrer" class={LINK}>
                      {wowsims.version}
                    </a>
                  </dt>
                  <dd>
                    Released {wowsims.date} ·{' '}
                    <a href={`${WOWSIMS_REPO}/commit/${wowsims.commit}`} target="_blank" rel="noreferrer" class={`${LINK} font-mono`}>
                      {short(wowsims.commit)}
                    </a>
                  </dd>
                  <dd class="text-[11px] text-slate-600">The engine, items, presets and talents, all from this release.</dd>
                </div>
                <div>
                  <dt class="font-medium text-slate-300">Game data</dt>
                  <dd>{wowsims.gameVersion}</dd>
                  <dd class="text-[11px] text-slate-600">The newest game build wowsims' spell and item data is generated from.</dd>
                </div>
              </dl>
            </>
          )}
        </div>
      </div>
    </footer>
  );
});
