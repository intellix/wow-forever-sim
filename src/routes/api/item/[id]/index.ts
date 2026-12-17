// GET /api/item/:id: an item wowsims' database lacks (Forever's own quest
// rewards, much low-level gear), from Wowhead's Forever item data, as the
// site's item files have it: { item, sim } (src/lib/wowheadItem.ts). So an
// imported character's whole gear can be shown and simulated. Items don't
// change, so the answer is kept for a day.

import type { RequestHandler } from '@qwik.dev/router';
import { cached } from '~/server/cache';
import { wowheadItem } from '~/lib/wowheadItem';
import { SITE } from '~/lib/site';

const TTL = 86400;

export const onGet: RequestHandler = async ({ params, json, cacheControl }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    json(400, { error: 'Expected /api/item/:id' });
    return;
  }
  const found = await cached(`wowhead:gear:${id}`, TTL, async () => {
    // Wowhead turns away requests that don't say who they are.
    const r = await fetch(`https://www.wowhead.com/forever/item=${id}&xml`, { headers: { 'User-Agent': `SweatySim/1.0 (+${SITE})` } });
    if (!r.ok) throw new Error(`Wowhead answered HTTP ${r.status}`);
    // An unknown item is still a 200, without an <item>; so is one that isn't gear.
    return wowheadItem(await r.text());
  }).catch(() => undefined);

  if (found === undefined) {
    json(502, { error: 'Wowhead could not be reached' });
    return;
  }
  cacheControl({ public: true, maxAge: TTL, sMaxAge: TTL });
  json(found ? 200 : 404, found ?? { error: 'Not found' });
};
