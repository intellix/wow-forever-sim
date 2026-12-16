// GET /api/guild/:region/:name: a WoW Forever guild and its members
// (src/server/guild.ts), cached 5 minutes here, in the browser and on
// Cloudflare's edge.

import type { RequestHandler } from '@qwik.dev/router';
import { BlizzardError } from '~/server/blizzard';
import { guildSlug, loadGuild, validGuild } from '~/server/guild';

const TTL = 300;

export const onGet: RequestHandler = async ({ params, env, json, cacheControl }) => {
  const region = params.region;
  const slug = guildSlug(decodeURIComponent(params.name));
  if (!validGuild(region, slug)) {
    json(400, { error: 'Expected /api/guild/<region>/<guild-name>' });
    return;
  }
  try {
    const roster = await loadGuild(env, region, slug);
    if (!roster) {
      json(404, { error: `No guild "${slug}" in ${region.toUpperCase()}` });
      return;
    }
    cacheControl({ public: true, maxAge: TTL, sMaxAge: TTL });
    json(200, roster);
  } catch (e) {
    json(e instanceof BlizzardError && e.status < 500 ? e.status : 502, { error: e instanceof Error ? e.message : 'Guild lookup failed' });
  }
};
