// GET /api/armory/:region/:name: a character from the WoW Forever Armory
// worker (which only serves known origins, so browsers can't call it
// directly). A plain GET named by the character, so the browser keeps the
// answer for 5 minutes too, and so does Cloudflare's CDN on a custom domain;
// behind that, the server's own 5-minute cache, so a refresh storm (or a
// guild all opening one link) reaches the Armory once.

import type { RequestHandler } from '@qwik.dev/router';
import { cached } from '~/server/cache';
import { REGIONS } from '~/lib/types';
import { SAFE_NAME } from '~/lib/wowClient';

const ARMORY_UPSTREAM = 'https://wowsims-armory.wowsimulators.workers.dev';
const TTL = 300;

export const onGet: RequestHandler = async ({ params, json, cacheControl }) => {
  const region = params.region;
  const name = params.name.toLowerCase();
  if (!(REGIONS as readonly string[]).includes(region)) {
    json(400, { error: 'Invalid region' });
    return;
  }
  if (!SAFE_NAME.test(name) || name.length > 32) {
    json(400, { error: 'Invalid character name' });
    return;
  }
  // The Armory's own failures aren't kept; a character it doesn't know is.
  const found = await cached(`armory:${region}:${name}`, TTL, async () => {
    const upstream = await fetch(`${ARMORY_UPSTREAM}/character/${region}/${encodeURIComponent(name)}`, {
      headers: { Accept: 'application/json' },
    });
    if (upstream.status >= 500 || upstream.status === 429) throw new Error(`Armory HTTP ${upstream.status}`);
    return { status: upstream.status, body: await upstream.json().catch(() => null) };
  }).catch(() => undefined);

  if (!found) {
    json(502, { error: 'Armory lookup failed' });
    return;
  }
  cacheControl({ public: true, maxAge: TTL, sMaxAge: TTL });
  json(found.status, found.body);
};
