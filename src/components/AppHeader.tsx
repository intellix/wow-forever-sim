import { component$, useContext, useSignal } from "@qwik.dev/core";
import { copyShareLink } from "~/lib/localStore";
import { beforeSwitch } from "~/lib/scrollAnchor";
import { buildIcon } from "~/lib/specs";
import { spellIconUrl } from "~/lib/wowDb";
import {
  WorkspaceContext,
  activeTabOf,
  closeTab,
  tabDps,
  tabLabel,
  tabTitle,
} from "~/lib/workspace";
import { Check, Download, Link, Search, X } from "./icons";
import Logo from "~/media/logo.png?jsx";

// Brand, search and Share on top; the open-character tabs on their own row
// below. Sticky: both stay in view as the page scrolls.
export const AppHeader = component$(() => {
  const ws = useContext(WorkspaceContext);
  const activeTab = activeTabOf(ws);
  const copied = useSignal(false);

  return (
    <header class="sticky top-0 z-40 border-b border-slate-800 bg-slate-950/80 backdrop-blur-sm">
      <div class="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2 sm:gap-4">
        <div class="flex shrink-0 items-center gap-1">
          <Logo alt="" class="h-10 w-10" sizes="40px" loading="eager" />
          {/* The line height is fixed, so the font arriving moves nothing. */}
          <span class="font-wordmark text-xl font-bold leading-10 text-slate-50">
            Sweaty Sim
          </span>
        </div>

        <div class="ml-auto flex shrink-0 items-center gap-2">
          {/* The command palette: items, characters to import, actions. */}
          <button
            onClick$={() => (ws.showPalette = true)}
            class="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-left sm:w-56 sm:pr-1.5 text-sm text-slate-500 hover:border-slate-500 hover:text-slate-300"
            title="Search items, import a character, share… (⌘K / Ctrl+K)"
            aria-label="Search or import"
          >
            <Search class="h-4 w-4 shrink-0" />
            {/* On a phone: the icon alone (and no keyboard shortcut to show). */}
            <span class="hidden flex-1 truncate sm:inline">Search or import…</span>
            <kbd class="hidden rounded-sm border border-slate-700 bg-slate-800 px-1.5 font-sans text-[10px] text-slate-400 sm:inline">
              ⌘K
            </kbd>
          </button>
          <button
            onClick$={async () => {
              const tab = activeTabOf(ws);
              if (!tab) return;
              if ((await copyShareLink(tab)) === "copied") {
                copied.value = true;
                setTimeout(() => (copied.value = false), 2000);
              }
            }}
            disabled={!activeTab}
            class="flex items-center gap-1.5 rounded-lg border border-slate-600 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800 disabled:opacity-40"
            title="Copy a link that opens this build — gear, talents, rotation and settings — for whoever follows it"
            aria-label={copied.value ? "Link copied" : "Share"}
          >
            {copied.value ? (
              <Check class="h-4 w-4 text-emerald-400" />
            ) : (
              <Link class="h-4 w-4" />
            )}
            <span class="hidden sm:inline">{copied.value ? "Link copied" : "Share"}</span>
          </button>
        </div>
      </div>
      {/* Always rendered, so the page below never shifts when the tabs arrive
          (they restore from this browser after the first paint). */}
      <div class="border-t border-slate-800/70">
        {/* Character tabs: one pill per open character, Import adds another.
              Tabs live in this browser; closing one drops it and its timeline.
              Their own row, so any number of them wrap onto more lines. */}
        <nav
          class="mx-auto flex min-h-11 max-w-7xl flex-wrap items-center gap-1.5 px-4 py-2"
          aria-label="Open characters"
        >
          {/* Until this browser's tabs are restored: placeholder pills. */}
          {!ws.restored &&
            [7, 9, 6].map((w, i) => (
              <span
                key={i}
                class="h-7 animate-pulse rounded-full bg-slate-800/80"
                style={{ width: `${w}rem` }}
              />
            ))}
          {ws.tabs.map((t) => (
            <span
              key={t.key}
              class={`group/tab flex max-w-60 shrink-0 items-center rounded-full border text-xs transition-colors ${
                t.key === ws.activeKey
                  ? "border-amber-400/60 bg-amber-400/10 text-amber-200"
                  : "border-slate-700 bg-slate-800/60 text-slate-300 hover:bg-slate-800"
              }`}
            >
              <button
                onClick$={() => {
                  if (t.key === ws.activeKey) return;
                  beforeSwitch();
                  ws.activeKey = t.key;
                }}
                class={`flex min-w-0 items-center gap-1.5 py-1 pr-1 ${buildIcon(t.config) ? "pl-1" : "pl-3.5"}`}
                title={`${tabTitle(t)}${buildIcon(t.config)?.name ? ` · ${buildIcon(t.config)!.name}` : ""}`}
              >
                {/* The build at a glance: its main talent tree's icon. */}
                {buildIcon(t.config) && (
                  <img
                    src={spellIconUrl(buildIcon(t.config)!.icon)}
                    alt=""
                    width={20}
                    height={20}
                    class="h-5 w-5 shrink-0 rounded-full"
                  />
                )}
                <span class="truncate">{tabLabel(t)}</span>
                {/* The latest simulated DPS, once there is one. */}
                {tabDps(t) !== null && (
                  <span
                    class={`shrink-0 font-semibold tabular-nums ${t.key === ws.activeKey ? "text-amber-300" : "text-slate-400"}`}
                  >
                    {Math.round(tabDps(t)!).toLocaleString("en-US")}
                  </span>
                )}
              </button>
              <button
                onClick$={() => {
                  const runs = t.runs.filter((r) => !r.pending).length;
                  if (
                    runs &&
                    !confirm(
                      `Close ${tabLabel(t)}? Its timeline (${runs} run${runs === 1 ? "" : "s"}) is only kept in this browser and goes with it.`,
                    )
                  )
                    return;
                  closeTab(ws, t.key);
                }}
                class="mr-1 rounded-full p-0.5 opacity-50 hover:bg-slate-700 hover:opacity-100"
                title={`Close ${tabLabel(t)}`}
                aria-label={`Close ${tabLabel(t)}`}
              >
                <X class="h-3 w-3" />
              </button>
            </span>
          ))}
          <button
            onClick$={() => (ws.showImport = true)}
            class="flex shrink-0 items-center gap-1 rounded-full border border-dashed border-slate-600 py-1.5 pl-2.5 pr-3 text-xs text-slate-400 transition-colors hover:border-sky-500 hover:text-sky-300"
            title="Import a character into a new tab (or start blank)"
          >
            Import
            <Download class="h-3 w-3" />
          </button>
        </nav>
      </div>
    </header>
  );
});
