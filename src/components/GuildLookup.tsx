import { component$, useContext, useSignal, useVisibleTask$ } from '@qwik.dev/core';
import { WorkspaceContext } from '~/lib/workspace';
import { loadLastImport } from '~/lib/characters';
import { guildPath } from '~/lib/guild';
import { REGIONS, type Region } from '~/lib/types';

// A guild's page, by name: its members and their DPS. The region starts as
// the last import's, else where the visitor most likely plays.
export const GuildLookup = component$(() => {
  const region = useSignal<Region>(useContext(WorkspaceContext).homeRegion);
  const name = useSignal('');
  // eslint-disable-next-line qwik/no-use-visible-task -- browser storage
  useVisibleTask$(() => {
    const last = loadLastImport().region;
    if (last) region.value = last;
  });
  return (
    <form
      preventdefault:submit
      onSubmit$={() => {
        const slug = name.value.trim().toLowerCase().replace(/\s+/g, '-');
        if (slug) window.location.href = guildPath(region.value, slug);
      }}
      class="flex items-center overflow-hidden rounded-lg border border-slate-600 bg-slate-900 focus-within:border-sky-500"
    >
      <select
        aria-label="Region"
        onChange$={(_, el) => (region.value = el.value as Region)}
        class="border-r border-slate-700 bg-slate-800/60 py-2.5 pl-3 pr-7 text-xs font-medium text-slate-300 outline-hidden"
      >
        {REGIONS.map(r => (
          <option key={r} value={r} selected={region.value === r}>
            {r.toUpperCase()}
          </option>
        ))}
      </select>
      <input
        bind:value={name}
        aria-label="Guild name"
        placeholder="Look up a guild"
        class="w-44 min-w-0 bg-transparent px-3 py-2 text-sm text-slate-100 outline-hidden placeholder:text-slate-500"
      />
      <button type="submit" disabled={!name.value.trim()} class="px-3 py-2 text-sm text-sky-300 hover:text-sky-200 disabled:text-slate-600">
        View
      </button>
    </form>
  );
});
