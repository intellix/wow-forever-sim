// /guild/:region/:name: a guild's members and their DPS (src/components/
// GuildPage.tsx). The roster is loaded here, so the page arrives filled in
// and a shared link previews with the guild's name.

import { component$ } from '@qwik.dev/core';
import { routeLoader$, type DocumentHead } from '@qwik.dev/router';
import { GuildPage } from '~/components/GuildPage';
import { Brand } from '~/components/Brand';
import type { GuildRoster } from '~/lib/guild';
import { guildSlug, loadGuild, validGuild } from '~/server/guild';

export const useGuild = routeLoader$(async ({ params, env, status }): Promise<{ roster: GuildRoster } | { error: string }> => {
  const region = params.region.toLowerCase();
  const slug = guildSlug(decodeURIComponent(params.name));
  if (!validGuild(region, slug)) {
    status(404);
    return { error: 'That isn’t a guild address: it should look like /guild/eu/invictus-reborn' };
  }
  try {
    const roster = await loadGuild(env, region, slug);
    if (!roster) {
      status(404);
      return { error: `There’s no guild called “${slug}” in ${region.toUpperCase()} on the Armory.` };
    }
    return { roster };
  } catch (e) {
    status(502);
    return { error: e instanceof Error ? e.message : 'The Armory could not be reached.' };
  }
});

export default component$(() => {
  const data = useGuild();
  if ('roster' in data.value) return <GuildPage roster={data.value.roster} />;
  return (
    <div class="min-h-screen bg-slate-900 text-slate-100">
      <header class="border-b border-slate-800 bg-slate-950/80">
        <div class="mx-auto flex max-w-5xl items-center px-4 py-2">
          <Brand />
        </div>
      </header>
      <main class="mx-auto max-w-md px-4 py-24 text-center">
        <h1 class="text-lg font-semibold">Guild not found</h1>
        <p class="mt-2 text-sm text-slate-400">{data.value.error}</p>
        <a href="/" class="mt-6 inline-block rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-500">
          Open the planner
        </a>
      </main>
    </div>
  );
});

export const head: DocumentHead = ({ resolveValue, url }) => {
  const data = resolveValue(useGuild);
  if (!('roster' in data)) return { title: 'Guild not found — Sweaty Sim', meta: [{ name: 'robots', content: 'noindex' }] };
  const canonical = `https://sweatysim.com${url.pathname}`;
  const g = data.roster;
  const title = `${g.name} — Sweaty Sim`;
  const description = `${g.name}, a ${g.faction} guild on WoW Forever (${g.region.toUpperCase()}): ${g.members.length} members. Simulate everyone's DPS side by side.`;
  return {
    title,
    meta: [
      { name: 'description', content: description },
      { property: 'og:site_name', content: 'Sweaty Sim' },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { property: 'og:url', content: canonical },
      { property: 'og:image', content: 'https://sweatysim.com/logo-512.png' },
      { name: 'twitter:card', content: 'summary' },
    ],
    links: [{ rel: 'canonical', href: canonical }],
  };
};
