import { component$, useContext, useSignal } from "@qwik.dev/core";
import { useLocation } from "@qwik.dev/router";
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
  armoryAgeNote,
} from "~/lib/workspace";
import { Check, Download, Link, Search, X } from "./icons";
import { Brand } from "./Brand";
import { useConfirm } from "./ConfirmDialog";

// Brand, search and Share on top; the open-character tabs on their own row
// below. Sticky: both stay in view as the page scrolls.
/**
 * placeholder: the placeholder pill once the page knows (routes/index.tsx):
 * 'loading' while the tabs are on their way, 'fading' as they arrive (it fades
 * out under them), else 'none'. Before then, the server's guess.
 */
export const AppHeader = component$<{ placeholder?: "loading" | "fading" | "none" }>(({ placeholder = "none" }) => {
  const ws = useContext(WorkspaceContext);
  // A page naming characters (/hreta-theal-eu) is the planner, even before any script runs.
  const characterPage = !!useLocation().params.characters;
  const activeTab = activeTabOf(ws);
  const copied = useSignal(false);
  const confirm = useConfirm();

  return (
    <header class="sticky top-0 z-40 border-b border-slate-800 bg-slate-950/80 backdrop-blur-sm">
      <div class="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2 sm:gap-4">
        <Brand />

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
          class="relative mx-auto flex min-h-11 max-w-7xl flex-wrap items-center gap-1.5 px-4 py-2"
          aria-label="Open characters"
        >
          {/* Until this browser's tabs are restored: one placeholder pill, so
              the row only grows as they arrive, never shrinks. */}
          {/* The one placeholder pill, start to end (two would leave a gap between
              them): in the row while the tabs load, then where it was, fading out
              under them. Always there, only hidden, so the tabs after it are never re-created. */}
          <span
            aria-hidden="true"
            class={`h-7 w-36 rounded-full bg-slate-800/80 ${
              !ws.restored
                ? `${characterPage ? "" : "gf-if-planner "}animate-pulse`
                : placeholder === "loading"
                  ? "animate-pulse"
                  : placeholder === "fading"
                    ? "pointer-events-none absolute left-4 top-2 motion-safe:animate-fade-out motion-reduce:hidden"
                    : "hidden"
            }`}
          />
          {ws.tabs.map((t) => (
            <span
              key={t.key}
              class={`group/tab flex max-w-60 shrink-0 items-center rounded-full border text-xs transition-colors motion-safe:animate-fade-in ${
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
                title={`${tabTitle(t)}${buildIcon(t.config)?.name ? ` · ${buildIcon(t.config)!.name}` : ""}${t.armoryAsOf ? `\n${armoryAgeNote(t.armoryAsOf)}` : ""}`}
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
                onClick$={async (_, el) => {
                  const runs = t.runs.filter((r) => !r.pending).length;
                  // Asked right under this ✕, not across the page.
                  const at = el.getBoundingClientRect();
                  if (
                    runs &&
                    !(await confirm({
                      anchor: { x: at.left + at.width / 2, y: at.bottom },
                      title: `Close ${tabLabel(t)}?`,
                      message: `Its timeline (${runs} simulation run${runs === 1 ? "" : "s"}) is only kept in this browser, and goes with the tab. A share link keeps the build itself.`,
                      confirmLabel: "Close tab",
                      danger: true,
                    }))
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
