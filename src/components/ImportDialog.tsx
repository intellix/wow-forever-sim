import { $, component$, useContext, useSignal, useVisibleTask$, type QRL } from '@qwik.dev/core';
import { WorkspaceContext } from '~/lib/workspace';
import { parseCharacterName, type ImportResult } from '~/lib/wowClient';
import { importCharacter } from '~/lib/importCharacter';
import { CLASS_COLORS, CLASS_NAMES, REGIONS, RULESETS, type Region, type RulesetKey } from '~/lib/types';
import { characterKey, knownCharacters, loadLastImport, loadRecent, rememberImport, rulesetLabel, type KnownCharacter } from '~/lib/characters';
import { characterDisplayName } from '~/lib/workspace';
import { guildPath } from '~/lib/guild';

interface ImportDialogProps {
  onClose$: QRL<() => void>;
  onImported$: QRL<(result: ImportResult, lookup: { region: string; ruleset: string; name: string }) => void>;
  /** Opens a blank (non-imported) tab instead of importing. */
  onStartBlank$?: QRL<() => void>;
}

const SELECT = 'mt-1 w-full rounded-lg border border-slate-600 bg-slate-800 py-2 pl-3 pr-8 text-sm text-slate-100 outline-hidden focus:border-sky-500';

// Rendered only while open, so each opening starts fresh.
export const ImportDialog = component$<ImportDialogProps>(({ onClose$, onImported$, onStartBlank$ }) => {
  // Where the visitor most likely plays, until they've imported from somewhere.
  const region = useSignal<Region>(useContext(WorkspaceContext).homeRegion);
  const guild = useSignal('');
  const ruleset = useSignal<RulesetKey>('pve');
  const nameInput = useSignal('');
  const busy = useSignal(false);
  const error = useSignal<string | null>(null);
  const inputRef = useSignal<HTMLInputElement>();
  const recent = useSignal<KnownCharacter[]>([]);
  const listRef = useSignal<HTMLElement>();
  const listAtEnd = useSignal(true);

  // Whether the list has more below its fold, re-measured as it filters.
  // eslint-disable-next-line qwik/no-use-visible-task -- measures layout
  useVisibleTask$(({ track }) => {
    track(nameInput);
    track(recent);
    requestAnimationFrame(() => {
      const el = listRef.value;
      listAtEnd.value = !el || el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
    });
  });

  // The last region/ruleset lives in this browser only.
  // eslint-disable-next-line qwik/no-use-visible-task -- localStorage + focus
  useVisibleTask$(() => {
    recent.value = loadRecent();
    const last = loadLastImport();
    if (last.region) region.value = last.region;
    if (last.ruleset) ruleset.value = last.ruleset;
    inputRef.value?.focus();
  });

  const submit = $(async (picked?: Pick<KnownCharacter, 'name' | 'region' | 'ruleset'>) => {
    error.value = null;
    const parsed = picked ?? parseCharacterName(nameInput.value);
    if (!parsed) {
      error.value = 'Enter a two-part name, e.g. "Lucenia Stormsong" or "Lucenia-Stormsong".';
      return;
    }
    busy.value = true;
    try {
      const lookup = { region: parsed.region ?? region.value, name: parsed.name, ruleset: parsed.ruleset ?? ruleset.value };
      const result = await importCharacter(lookup);
      rememberImport({ ...lookup, classId: result.config.classId });
      await onImported$(result, { region: lookup.region, ruleset: lookup.ruleset ?? 'pve', name: lookup.name });
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Import failed.';
    } finally {
      busy.value = false;
    }
  });

  // Featured first, then this browser's recent imports; each person once.
  const suggestions = knownCharacters(recent.value, nameInput.value);

  return (
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick$={onClose$}>
      <div class="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 p-6 shadow-2xl" stoppropagation:click>
        <h2 class="mb-1 text-lg font-semibold text-slate-100">Import character</h2>
        <p class="mb-4 text-xs text-slate-400">
          Pulls your live gear, enchants, level, race and professions from the WoW Forever Armory — the same service the
          official simulator uses.
        </p>

        <label class="mb-3 block text-xs font-medium text-slate-300">
          Character
          <input
            ref={inputRef}
            bind:value={nameInput}
            placeholder="Lucenia-Stormsong"
            class="mt-1 w-full rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 outline-hidden focus:border-sky-500"
            onKeyDown$={e => {
              if (e.key === 'Enter') submit();
              if (e.key === 'Escape') onClose$();
            }}
          />
        </label>

        {suggestions.length > 0 && (
          <div class="relative mb-3 overflow-hidden rounded-lg border border-slate-700/70 bg-slate-950/40">
          <div
            ref={listRef}
            onScroll$={(_, el) => (listAtEnd.value = el.scrollTop + el.clientHeight >= el.scrollHeight - 2)}
            class="max-h-80 overflow-y-auto"
          >
            {suggestions.map((s, i) => (
              <div key={characterKey(s)}>
                {(i === 0 || suggestions[i - 1].group !== s.group) && (
                  <div class="sticky top-0 bg-slate-900 px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500">{s.group}</div>
                )}
                <button
                  onClick$={() => submit({ name: s.name, region: s.region, ruleset: s.ruleset })}
                  disabled={busy.value}
                  class="flex w-full items-baseline gap-2 px-3 py-1.5 text-left hover:bg-slate-800 disabled:opacity-50"
                  title={`Import a copy of ${characterDisplayName(s.name)}`}
                >
                  <span class="truncate text-sm font-medium" style={{ color: s.classId ? CLASS_COLORS[s.classId] : '#e2e8f0' }}>
                    {characterDisplayName(s.name)}
                  </span>
                  <span class="shrink-0 text-[10px] text-slate-500">
                    {s.region.toUpperCase()} · {rulesetLabel(s.ruleset)}
                    {s.classId ? ` · ${CLASS_NAMES[s.classId]}` : ''}
                  </span>
                  {s.detail && <span class="ml-auto shrink-0 truncate text-[11px] text-slate-400">{s.detail}</span>}
                </button>
              </div>
            ))}
          </div>
          {/* More below: the last rows fade out, so the list reads as scrollable. */}
          {!listAtEnd.value && (
            <div class="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-linear-to-t from-slate-900 to-transparent" />
          )}
          </div>
        )}

        <div class="mb-4 grid grid-cols-2 gap-3">
          <label class="block text-xs font-medium text-slate-300">
            Region
            <select onChange$={(_, el) => (region.value = el.value as Region)} class={SELECT}>
              {REGIONS.map(r => (
                <option key={r} value={r} selected={region.value === r}>
                  {r.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
          <label class="block text-xs font-medium text-slate-300">
            Ruleset
            <select onChange$={(_, el) => (ruleset.value = el.value as RulesetKey)} class={SELECT}>
              {RULESETS.map(r => (
                <option key={r.key} value={r.key} selected={ruleset.value === r.key}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* A whole guild: its members and their DPS, on its own (shareable) page. */}
        <form
          preventdefault:submit
          onSubmit$={() => {
            const slug = guild.value.trim().toLowerCase().replace(/\s+/g, '-');
            if (slug) window.location.href = guildPath(region.value, slug);
          }}
          class="mb-4 flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-800/30 px-3 py-2"
        >
          <span class="shrink-0 text-xs text-slate-400">Or a guild</span>
          <input
            bind:value={guild}
            placeholder={`Guild name (${region.value.toUpperCase()}), e.g. Invictus Reborn`}
            class="min-w-0 flex-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100 outline-hidden placeholder:text-slate-500 focus:border-sky-500"
          />
          <button type="submit" disabled={!guild.value.trim()} class="shrink-0 rounded-md bg-slate-700 px-2.5 py-1 text-xs text-slate-100 hover:bg-slate-600 disabled:opacity-40">
            View members
          </button>
        </form>

        {error.value && (
          <div class="mb-3 rounded-lg border border-rose-700 bg-rose-900/40 px-3 py-2 text-xs text-rose-200">{error.value}</div>
        )}

        <div class="flex justify-between gap-2">
          {onStartBlank$ && (
            <button onClick$={onStartBlank$} class="rounded-lg px-4 py-2 text-sm text-slate-400 hover:bg-slate-800">
              Start blank instead
            </button>
          )}
          <div class="flex gap-2">
            <button onClick$={onClose$} class="rounded-lg px-4 py-2 text-sm text-slate-300 hover:bg-slate-800">
              Cancel
            </button>
            <button
              onClick$={() => submit()}
              disabled={busy.value}
              class="rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-500 disabled:opacity-50"
            >
              {busy.value ? 'Importing…' : 'Import'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
});
