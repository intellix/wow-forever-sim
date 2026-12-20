import { $, Pending, component$, noSerialize, sync$, useContextProvider, useOnDocument, useSignal, useStore, useVisibleTask$, type NoSerialize } from '@qwik.dev/core';
import { routeLoader$, useLocation, type DocumentHead } from '@qwik.dev/router';
import { regionFor } from '~/server/region';
import { characterLink, linkMatches, parseCharacterLinks, type CharacterLink } from '~/lib/wowClient';
import { importCharacter } from '~/lib/importCharacter';
import { simSettingsOf } from '~/lib/types';
import { specOf } from '~/lib/specs';
import { DEFAULT_SIM_OPTIONS, warmEngine } from '~/lib/simEngine';
import { getItemDb, loadItems, type ItemDb } from '~/lib/wowDb';
import {
  IDLE_SIM,
  ItemDbContext,
  NamesVersionContext,
  HoverStatContext,
  WorkspaceContext,
  activeTabOf,
  blankTab,
  openTab,
  plain,
  tabFromImport,
  characterDisplayName,
  specLabel,
  type WorkspaceTab,
  withSpec,
  replaceConfig,
  blankConfigFor,
  blankConfigForClass,
  type WorkspaceState,
} from '~/lib/workspace';
import { loadWorkspace, readSharedBuild, saveWorkspace, sharedBuildParam, tabFromShare } from '~/lib/localStore';
import { itemSummary } from '~/server/items';
import { treePoints } from '~/lib/specs';
import { rulesetLabel } from '~/lib/characters';
import { SITE } from '~/lib/site';
import { restoreScroll } from '~/lib/scrollAnchor';
import { rememberLayout } from '~/lib/layoutMemory';
import { AppHeader } from '~/components/AppHeader';
import { GearPanel } from '~/components/GearPanel';
import { StartBlankDialog } from '~/components/StartBlankDialog';
import { ClassPicker } from '~/components/ClassPicker';
import { ConfirmDialog, useConfirmProvider } from '~/components/ConfirmDialog';
import { GuildLookup } from '~/components/GuildLookup';
import Logo from '~/media/logo.png?jsx';
import { SiteFooter } from '~/components/SiteFooter';
import { TalentPanel, TalentsSkeleton } from '~/components/TalentPanel';
import { SimulationPanel } from '~/components/SimulationPanel';
import { RotationBuilder, RotationSkeleton } from '~/components/RotationBuilder';
import { SettingsPanel } from '~/components/SettingsPanel';
import { TIMELINE_HEAD, TIMELINE_TITLE, Timeline } from '~/components/Timeline';
import { ImportDialog } from '~/components/ImportDialog';
import { CommandPalette } from '~/components/CommandPalette';
import { PageSkeleton } from '~/components/Skeletons';
import { Clock, Download } from '~/components/icons';
import { FAQ, HomeShowcase } from '~/components/HomeShowcase';
import { SpecAbout } from '~/components/SpecAbout';
import { SharedUpgrade } from '~/components/SharedUpgrade';
import { SPEC_PAGES, specPageBySlug, specPagePath } from '~/lib/specPages';
import { FightResults } from '~/components/results/FightResults';

// The page's path can name characters to open: /inquisitor-dave, several
// comma-separated, each optionally with its region and ruleset
// (/inquisitor-dave-eu-pvp,hylobatidae-monkey). A tab already open for one
// is used as it is; anyone else is imported from the Armory. A share link's
// ?build=… (or #build=…, as links were before) opens the build it carries as a new tab.
const tabLink = (t: WorkspaceTab) => (t.characterName ? characterLink({ name: t.characterName, region: t.region, ruleset: t.ruleset }) : null);

const linkedTab = (tabs: WorkspaceTab[], link: CharacterLink) =>
  tabs.find(t => t.characterName && linkMatches(link, { name: t.characterName, region: t.region, ruleset: t.ruleset }));

// Where the visitor most likely plays, for new builds' and imports' region.
export const useHomeRegion = routeLoader$(({ platform }) =>
  // Cloudflare's guess at where the request came from is on the Worker's own
  // request (a loader's `request` is a copy without it).
  regionFor((platform as { request?: { cf?: { country?: string; continent?: string } } } | undefined)?.request?.cf),
);

// A shared build's link (?build=…), as it previews in Discord and the like:
// whose and which spec it is, its DPS when it was shared, its best gear.
export const useSharedBuildPreview = routeLoader$(async ({ url, platform }) => {
  const packed = url.searchParams.get('build');
  const shared = packed ? await readSharedBuild(packed) : null;
  if (!shared) return null;
  const ids = shared.config.gear.flatMap(g => (g?.id ? [g.id] : []));
  const items = (await Promise.all(ids.map(id => itemSummary(id, url, platform)))).filter(i => i !== null);
  // Its best: epics first, then by item level.
  const best = items.sort((a, b) => b.quality - a.quality || b.ilvl - a.ilvl).slice(0, 3);
  return {
    // A character's name; a blank build has none.
    who: shared.name ? shared.buildName || characterDisplayName(shared.name) : null,
    spec: specLabel(shared.config),
    talents: treePoints(shared.config.talents ?? '').join('/'),
    dps: shared.dps ?? null,
    items: best.map(i => i.name),
    more: ids.length - best.length,
  };
});

export default component$(() => {
  const location = useLocation();
  const homeRegion = useHomeRegion();
  const links = parseCharacterLinks(location.params.characters);
  // A spec's page (/sim/mage/): a new build of it.
  const specPage = specPageBySlug(location.params.spec);

  // Tabs live in this browser, so the server renders none; they're restored
  // as soon as the page runs.
  const ws = useStore<WorkspaceState>(() => ({
    tabs: [],
    activeKey: null,
    simOptions: { ...DEFAULT_SIM_OPTIONS },
    sim: { ...IDLE_SIM },
    error: null,
    showImport: false,
    showBlank: false,
    showPalette: false,
    restored: false,
    simRequests: 0,
    // Until it's known: the header's DPS stays hidden rather than flash.
    simButtonInView: true,
    homeRegion: homeRegion.value,
  }));
  useContextProvider(WorkspaceContext, ws);
  // The app's confirmation dialog, for any part of the page to ask through.
  useConfirmProvider();

  // The item database loads in the browser as soon as the page is
  // interactive (its core; items as they're needed) and is never serialized.
  const db = useSignal<NoSerialize<ItemDb>>();
  useContextProvider(ItemDbContext, db);
  const namesVersion = useSignal(0);
  useContextProvider(NamesVersionContext, namesVersion);
  useContextProvider(HoverStatContext, useSignal<string | null>(null));
  // eslint-disable-next-line qwik/no-use-visible-task -- start the download right away
  useVisibleTask$(
    async () => {
      db.value = noSerialize(await getItemDb());
    },
    { strategy: 'document-ready' },
  );

  // The sim engine (4 MB) loads only once a character is open, then in the
  // background while the browser is idle, so the first Simulate doesn't wait
  // for it. A visit that never opens one (the homepage, a quick look) skips it.
  // eslint-disable-next-line qwik/no-use-visible-task -- starts a download in the browser
  useVisibleTask$(({ track }) => {
    const open = track(() => ws.restored && ws.tabs.length > 0);
    if (!open) return;
    const idle = window.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 500));
    idle(() => warmEngine());
  });

  // Every open character's gear (and what it was imported with) loads item
  // by item; the panels show it as it arrives.
  // eslint-disable-next-line qwik/no-use-visible-task -- the item database is browser-only
  useVisibleTask$(async ({ track }) => {
    const ids = track(() =>
      [...new Set(ws.tabs.flatMap(t => [...t.config.gear, ...(t.imported?.gear ?? [])].flatMap(e => (e?.id ? [e.id] : []))))].join(','),
    );
    if (!track(() => !!db.value) || !ids) return;
    // A fresh object with the same maps, so everything showing items re-renders.
    const refresh = (loaded: boolean) => loaded && (db.value = noSerialize({ ...db.value! }));
    // The active character's first.
    const active = activeTabOf(ws)?.config.gear.flatMap(e => (e?.id ? [e.id] : []));
    if (active) refresh(await loadItems(active).catch(() => false));
    refresh(await loadItems(ids.split(',').map(Number)).catch(() => false));
  });

  // This browser's tabs, then a shared build, then linked characters (those
  // without a tab are imported, in the link's order).
  // True while a link's characters (or a shared build) are still on their
  // way: the planner's skeleton shows meanwhile, never the homepage.
  const linking = useSignal(links.length > 0 || !!specPage || location.url.searchParams.has('build'));
  // Skeleton to content: for a moment both are drawn, the skeleton fading out
  // under the content fading in, so there's never an empty frame between them.
  // True while the skeleton shows (it does at first), and briefly after.
  const crossfade = useSignal(true);
  // eslint-disable-next-line qwik/no-use-visible-task -- the swap happens in the browser
  useVisibleTask$(({ track, cleanup }) => {
    const skeleton = track(() => !ws.restored || (linking.value && !activeTabOf(ws)));
    if (skeleton) {
      crossfade.value = true;
      return;
    }
    if (!crossfade.value) return;
    const done = setTimeout(() => (crossfade.value = false), 250);
    cleanup(() => clearTimeout(done));
  });
  // eslint-disable-next-line qwik/no-use-visible-task -- browser storage and Armory imports run in the browser
  useVisibleTask$(
    async () => {
      // A shared build: opened here, in the browser (an old link's #build= only reaches the browser).
      const packed = sharedBuildParam(window.location);
      if (packed) linking.value = true;
      const saved = loadWorkspace();
      if (saved) {
        ws.tabs = saved.tabs;
        ws.activeKey = saved.tabs.some(t => t.key === saved.activeKey) ? saved.activeKey : (saved.tabs[0]?.key ?? null);
      }
      ws.restored = true;

      const shared = packed ? await tabFromShare(packed) : null;
      if (shared) {
        // Opening the same link twice shows the tab it opened before.
        const same = ws.tabs.find(t => t.characterName === shared.characterName && JSON.stringify(t.config) === JSON.stringify(shared.config));
        if (same) ws.activeKey = same.key;
        else openTab(ws, shared);
        // The link's done its work: the address becomes the tab's own.
        const u = new URL(window.location.href);
        u.searchParams.delete('build');
        window.history.replaceState(window.history.state, '', u.pathname + u.search);
      } else if (packed) {
        ws.error = "This share link didn't open: it may have been cut short when it was copied.";
      }

      // A spec's page: its build, the one already open (no character) else a new one.
      if (specPage && !shared) {
        const open = ws.tabs.find(t => !t.characterName && t.config.spec === specPage.key);
        if (open) ws.activeKey = open.key;
        else openTab(ws, { ...blankTab(ws.homeRegion), config: await blankConfigFor(specPage.key) });
        linking.value = false;
        return;
      }

      if (!links.length) {
        linking.value = false;
        return;
      }
      const missing = links.filter(l => !linkedTab(ws.tabs, l));
      const imported = await Promise.all(
        missing.map(async l => {
          const lookup = { name: l.name, region: l.region ?? 'us', ruleset: l.ruleset ?? 'pve' } as const;
          try {
            return tabFromImport(await importCharacter(lookup), lookup);
          } catch (e) {
            ws.error = `Couldn't open ${characterDisplayName(l.name)} (${lookup.region.toUpperCase()} · ${lookup.ruleset.toUpperCase()}): ${e instanceof Error ? e.message : 'import failed'}`;
            return null;
          }
        }),
      );
      for (const tab of imported) if (tab) ws.tabs = [...ws.tabs, tab];
      const first = links.map(l => linkedTab(ws.tabs, l)).find(Boolean);
      if (first && !shared) ws.activeKey = first.key;
      linking.value = false;
    },
    { strategy: 'document-ready' },
  );

  // Every change is kept in this browser, a moment after it settles.
  // eslint-disable-next-line qwik/no-use-visible-task -- browser storage
  useVisibleTask$(({ track, cleanup }) => {
    track(() => JSON.stringify([ws.tabs, ws.activeKey]));
    if (!ws.restored) return;
    const timer = setTimeout(() => saveWorkspace(plain(ws.tabs), ws.activeKey), 400);
    cleanup(() => clearTimeout(timer));
  });

  // The address follows the active character, so it can be copied and
  // shared; a multi-character link stays while you move between its tabs.
  // With no character open it's /, and with a blank build its spec's page.
  // eslint-disable-next-line qwik/no-use-visible-task -- the browser's address bar
  useVisibleTask$(({ track }) => {
    const key = track(() => ws.activeKey);
    track(() => ws.tabs.length);
    if (track(linking) || !ws.restored) return;
    const tab = ws.tabs.find(t => t.key === key);
    const link = tab && tabLink(tab);
    if (!tab || !link) {
      // A blank build is its spec's page, so the address bar can be shared as it is.
      const page = tab && SPEC_PAGES.find(p => p.key === tab.config.spec);
      const path = page ? specPagePath(page) : '/';
      if (window.location.pathname !== path) window.history.replaceState(window.history.state, '', `${path}${window.location.search}`);
      return;
    }
    const current = parseCharacterLinks(window.location.pathname.replace(/^\/|\/$/g, ''));
    if (current.some(l => linkMatches(l, { name: tab.characterName, region: tab.region, ruleset: tab.ruleset }))) return;
    window.history.replaceState(window.history.state, '', `/${link}/${window.location.search}`);
  });

  // Switching characters keeps your place: the section at the top of the
  // view stays put, to compare two characters' talents or fights.
  const shownKey = useSignal<string | null>(null);
  // eslint-disable-next-line qwik/no-use-visible-task -- the page's scroll position
  useVisibleTask$(({ track }) => {
    const key = track(() => ws.activeKey);
    if (!ws.restored) return;
    if (shownKey.value && key && key !== shownKey.value) restoreScroll();
    shownKey.value = key;
  });

  // The loading skeleton takes the shape of the page as last seen: the
  // sections' heights, noted once the page has settled and as it's left.
  // eslint-disable-next-line qwik/no-use-visible-task -- measures the page in the browser
  useVisibleTask$(({ track, cleanup }) => {
    if (!track(() => ws.restored)) return;
    const timer = setTimeout(rememberLayout, 3000);
    const onHide = () => document.visibilityState === 'hidden' && rememberLayout();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', rememberLayout);
    cleanup(() => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', rememberLayout);
    });
  });

  // ⌘K / Ctrl+K opens the command palette. The browser's own use of the
  // shortcut is stopped synchronously; opening runs as a normal handler.
  useOnDocument(
    'keydown',
    sync$((e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') e.preventDefault();
    }),
  );
  useOnDocument(
    'keydown',
    $((e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') ws.showPalette = !ws.showPalette;
    }),
  );

  const activeTab = activeTabOf(ws);

  return (
    <div class="min-h-screen bg-slate-900 text-slate-100">
      <AppHeader
        placeholder={!ws.restored || (linking.value && !activeTab) ? 'loading' : crossfade.value && ws.tabs.length > 0 ? 'fading' : 'none'}
      />

      {/* Until this browser's tabs are known, the server sends both the homepage
          and the planner's skeleton, and a script in the head shows the right
          one before anything paints (src/lib/layoutMemory.ts): so the homepage
          is there at once, and stays the same element once the tabs are known.
          A page naming characters is the planner whatever the browser has (even
          without JavaScript): only its skeleton is sent. */}
      {(!ws.restored || (linking.value && !activeTab)) && (
        <div class={ws.restored || linking.value ? '' : 'gf-if-planner'}>
          <PageSkeleton />
        </div>
      )}
      {!linking.value && (!ws.restored || !activeTab) && (
        /* Nothing open yet: what this is, then import or start from a class. */
        <div class={`mx-auto max-w-5xl px-4 py-5 sm:py-6 ${ws.restored ? '' : 'gf-if-home'}`}>
          {/* Stacked on a phone; side by side on a wide screen, to leave room for all the classes. */}
          <div class="text-center lg:flex lg:items-center lg:justify-center lg:gap-8 lg:text-left">
            <Logo
              alt="Sweaty Sim"
              class="mx-auto mb-2 h-20 w-20 lg:mx-0 lg:mb-0 lg:h-32 lg:w-32 lg:shrink-0"
              sizes="(min-width: 1024px) 128px, 80px"
              loading="eager"
            />
            <div class="lg:max-w-2xl">
            <p class="text-xs font-semibold uppercase tracking-[0.2em] text-amber-400/90">World of Warcraft: Forever</p>
            <h1 class="mt-1.5 text-3xl font-bold tracking-tight text-slate-100 sm:text-4xl">DPS simulator and gear planner</h1>
            <p class="mx-auto mt-2 max-w-2xl text-sm leading-relaxed text-slate-400 lg:mx-0">
              Import your character from the Armory and find your cheapest DPS upgrades: the gear you can buy or craft at your
              auction house, simulated on your build.{' '}
              <a href="#cheap-upgrades" class="text-amber-300 underline decoration-amber-300/40 underline-offset-2 hover:text-amber-200">
                See what it finds
              </a>
              . Or start from any class's preset build, and see what every change of gear, enchants, talents and rotation does to
              your DPS, with wowsims' official engine.
            </p>
            {/* Your character, or your guild's. */}
            <div class="mt-4 flex flex-wrap items-center justify-center gap-2 lg:justify-start">
              <button
                onClick$={() => (ws.showImport = true)}
                class="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-sky-500"
              >
                <Download class="h-4 w-4" />
                Import your character
              </button>
              <GuildLookup />
            </div>
            </div>
          </div>
          <h2 class="mb-2.5 mt-5 text-sm font-semibold uppercase tracking-wide text-slate-400">Or start from a class</h2>
          <ClassPicker layout="cards" onPick$={config => openTab(ws, { ...blankTab(ws.homeRegion), config })} />
          <HomeShowcase />
        </div>
      )}
      {ws.restored && activeTab && (
        // Relative for what's drawn at <main>'s place: the skeleton it fades in over.
        <div class="relative">
        {/* Always there, only emptied: taking it out would have <main> re-created
            in a production build, its fade in replaying (a flash). */}
        <div
          class={crossfade.value ? 'pointer-events-none absolute inset-x-0 top-0 motion-safe:animate-fade-out motion-reduce:hidden' : 'hidden'}
          aria-hidden="true"
        >
          {crossfade.value && <PageSkeleton />}
        </div>
        {/* Relative, so it's drawn over the skeleton above. */}
        <main class="relative mx-auto grid min-h-screen max-w-7xl grid-cols-1 content-start gap-6 px-4 py-6 motion-safe:animate-fade-in">
          {/* An upgrade someone sent, to try (a character's link only). */}
          {links.length > 0 && <SharedUpgrade />}
          {/* The two columns, a grid of their own: the right one's stickiness
              ends with them, not over the fight results under both. */}
          <div class="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
          {/* Left column: build editing */}
          <div class="space-y-6">
            <section data-scroll-anchor="gear" data-sk="gear" class="rounded-xl border border-slate-800 bg-slate-800/40 p-5">
              {/* Keyed by tab: their preset lists track the tab's own config store. */}
              <GearPanel
                key={activeTab.key}
                config={activeTab.config}
                imported={activeTab.imported}
                armoryAsOf={activeTab.armoryAsOf}
                onChange$={gear => {
                  activeTab.config.gear = plain(gear);
                }}
              />
            </section>

            <section data-scroll-anchor="talents" data-sk="talents" class="rounded-xl border border-slate-800 bg-slate-800/40 p-5">
              <Pending delay={120} fallback$={() => <TalentsSkeleton />}>
              <TalentPanel
                key={activeTab.key}
                config={activeTab.config}
                imported={activeTab.imported}
                onChange$={talents => {
                  activeTab.config.talents = talents;
                }}
                onSpec$={async spec => {
                  // A new spec brings its own consumables, buffs and rotation;
                  // a blank build takes its preset gear and talents too.
                  replaceConfig(
                    activeTab,
                    activeTab.imported
                      ? { ...withSpec(plain(activeTab.config), spec), rotation: { version: 2, prepull: [], priority: [] } }
                      : await blankConfigFor(spec, plain(activeTab.config)),
                  );
                }}
                onClass$={
                  activeTab.imported
                    ? undefined
                    : $(async (classId: number) => {
                        replaceConfig(activeTab, await blankConfigForClass(classId, plain(activeTab.config)));
                      })
                }
              />
              </Pending>
            </section>

            {/* Rules with conditions need the wide column */}
            <section data-scroll-anchor="rotation" data-sk="rotation" class="rounded-xl border border-slate-800 bg-slate-800/40 p-5">
              <Pending delay={120} fallback$={() => <RotationSkeleton />}>
              <RotationBuilder
                config={activeTab.config}
                result={activeTab.simResult}
                onChange$={rot => {
                  activeTab.config.rotation = plain(rot);
                }}
                onPreset$={key => {
                  activeTab.config.rotationKey = key;
                  activeTab.config.rotation = { version: 2, prepull: [], priority: [] };
                }}
              />
              </Pending>
            </section>
          </div>

          {/* Right column: simulation, settings + timeline. On a wide screen the
              Simulation panel stays in view (SimulationPanel), so a change down
              the left shows its DPS; the rest scrolls with the page. */}
          <div class="space-y-6">
            <SimulationPanel />

            <section data-scroll-anchor="settings" data-sk="settings" class="rounded-xl border border-slate-800 bg-slate-800/40 p-5">
              <SettingsPanel
                settings={simSettingsOf(activeTab.config)}
                spec={specOf(activeTab.config)}
                onChange$={s => {
                  activeTab.config.simSettings = plain(s);
                }}
                character={{
                  race: activeTab.config.race,
                  classId: activeTab.config.classId,
                  profession1: activeTab.config.profession1,
                  profession2: activeTab.config.profession2,
                }}
                onCharacter$={patch => {
                  Object.assign(activeTab.config, patch);
                }}
              />
            </section>

            <section data-scroll-anchor="timeline" data-sk="timeline" class="rounded-xl border border-slate-800 bg-slate-800/40 p-5">
              <div class={TIMELINE_HEAD} data-sk="timeline-head">
                <Clock class="h-4 w-4 text-sky-400" />
                <h3 class={TIMELINE_TITLE}>Progress timeline</h3>
              </div>
              <Timeline
                runs={activeTab.runs}
                activeRunId={activeTab.activeRunId}
                onSelect$={run => {
                  activeTab.activeRunId = run.id;
                }}
                onRestore$={run => {
                  replaceConfig(activeTab, plain(run.config));
                  activeTab.activeRunId = run.id;
                }}
                onDelete$={run => {
                  activeTab.runs = activeTab.runs.filter(x => x.id !== run.id);
                  if (activeTab.activeRunId === run.id) activeTab.activeRunId = null;
                  if (activeTab.simResultRunId === run.id) {
                    activeTab.simResult = null;
                    activeTab.simResultRunId = null;
                  }
                }}
              />
            </section>
          </div>

          </div>

          {activeTab.simResult && <FightResults result={activeTab.simResult} />}
        </main>
        </div>
      )}

      {ws.showPalette && <CommandPalette />}

      <ConfirmDialog />

      {ws.showImport && (
        <ImportDialog
          onClose$={() => (ws.showImport = false)}
          onImported$={(result, lookup) => {
            ws.showImport = false;
            openTab(ws, tabFromImport(result, lookup));
          }}
          onStartBlank$={() => {
            ws.showImport = false;
            ws.showBlank = true;
          }}
        />
      )}

      {ws.showBlank && (
        <StartBlankDialog
          onClose$={() => (ws.showBlank = false)}
          onPick$={config => {
            ws.showBlank = false;
            openTab(ws, { ...blankTab(ws.homeRegion), config });
          }}
        />
      )}


      {/* A spec's page: its own words, under the planner (for search). */}
      {specPage && <SpecAbout />}
      <SiteFooter />
      {/* Under the footer, on a phone or tablet: room for the Simulation panel's bottom bar. */}
      {ws.restored && activeTab && <div class="h-[calc(4.5rem+env(safe-area-inset-bottom))] lg:hidden" aria-hidden="true" />}
    </div>
  );
});

const TITLE = 'Sweaty Sim — WoW Forever DPS Simulator';
const DESCRIPTION = "Import your WoW Forever character, find your cheapest DPS upgrades at your realm's auction house, and simulate every change with wowsims' engine. Free, no addon.";

// What search engines read about the site: a free web app.
const STRUCTURED_DATA = JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'WebApplication',
  name: 'Sweaty Sim',
  url: `${SITE}/`,
  description: DESCRIPTION,
  applicationCategory: 'GameApplication',
  operatingSystem: 'Any (in the browser)',
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  image: `${SITE}/logo-512.png`,
});

// The homepage's questions and answers (HomeShowcase), for search results.
const FAQ_DATA = JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: FAQ.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
});

// The homepage, or a character link's page, named after its characters
// ("Hylobatidae Monkey (EU · PvP)"), each with its one canonical address.
export const head: DocumentHead = ({ params, url, resolveValue }) => {
  const characters = parseCharacterLinks(params.characters).map(
    l => `${characterDisplayName(l.name)}${l.region || l.ruleset ? ` (${[l.region?.toUpperCase(), l.ruleset && rulesetLabel(l.ruleset)].filter(Boolean).join(' · ')})` : ''}`,
  );
  // A shared build's link: the homepage's route only (the others don't load it).
  const build = !params.characters && url.searchParams.has('build') ? resolveValue(useSharedBuildPreview) : null;
  const buildTitle = build && `${build.who ? `${build.who}: ` : ''}${build.spec ?? 'A'} build${build.dps ? ` · ${build.dps.toLocaleString('en-US')} DPS` : ''}`;
  const title = buildTitle ? `${buildTitle} · Sweaty Sim` : characters.length ? `${characters.join(', ')} — WoW Forever DPS · Sweaty Sim` : TITLE;
  const description = build
    ? `${build.spec ?? 'A'} build${build.talents ? ` (${build.talents} talents)` : ''}${build.items.length ? `: ${build.items.join(', ')}${build.more > 0 ? ` and ${build.more} more` : ''}` : ''}. Open it on Sweaty Sim to simulate it, change anything and see what it does to the DPS.`
    : characters.length
      ? `${characters.join(', ')} on WoW Forever: DPS simulated from the Armory's gear and talents. Swap gear, enchants and talents and see what each change does.`
      : DESCRIPTION;
  const canonical = `${SITE}${url.pathname}`;
  return {
    title,
    meta: [
      { name: 'description', content: description },
      // How a shared link previews (Discord, Slack…).
      { property: 'og:site_name', content: 'Sweaty Sim' },
      { property: 'og:title', content: buildTitle || title },
      { property: 'og:description', content: description },
      { property: 'og:type', content: 'website' },
      { property: 'og:url', content: canonical },
      // The planner itself (public/og.jpg, from the homepage's showcase screenshots).
      { property: 'og:image', content: `${SITE}/og.jpg` },
      { property: 'og:image:width', content: '1200' },
      { property: 'og:image:height', content: '630' },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
    links: [{ rel: 'canonical', href: canonical }],
    scripts: characters.length
      ? []
      : [
          { type: 'application/ld+json', script: STRUCTURED_DATA },
          { type: 'application/ld+json', script: FAQ_DATA },
        ],
  };
};
