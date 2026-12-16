// GET /api/wowhead/spell/:id and /api/wowhead/item/:id: a spell's or item's
// name and icon from Wowhead's Forever tooltips, for the few the item
// database lacks (pets' abilities, Forever's own items). Proxied so the
// browser only talks to this site, and cached for 5 minutes so a refresh
// storm reaches Wowhead once.

import type { RequestHandler } from '@qwik.dev/router';
import { cached } from '~/server/cache';

const TTL = 300;

export const onGet: RequestHandler = async ({ params, json, cacheControl }) => {
  const kind = params.kind;
  const id = Number(params.id);
  if ((kind !== 'spell' && kind !== 'item') || !Number.isInteger(id) || id <= 0) {
    json(400, { error: 'Expected /api/wowhead/spell/:id or /api/wowhead/item/:id' });
    return;
  }
  const found = await cached(`wowhead:${kind}:${id}`, TTL, async () => {
    const r = await fetch(`https://nether.wowhead.com/forever/tooltip/${kind}/${id}?lvl=60&dataEnv=16`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Wowhead answered HTTP ${r.status}`);
    const body = (await r.json()) as { name?: string; icon?: string };
    // Only what the site uses: not the tooltip's HTML.
    return body.name ? { name: body.name, icon: body.icon ?? '' } : null;
  }).catch(() => undefined);

  if (found === undefined) {
    json(502, { error: 'Wowhead could not be reached' });
    return;
  }
  cacheControl({ public: true, maxAge: TTL, sMaxAge: TTL });
  json(found ? 200 : 404, found ?? { error: 'Not found' });
};
