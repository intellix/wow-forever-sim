// GET /api/item/:id: an item wowsims' database lacks (Forever's own quest
// rewards, much low-level gear), from Wowhead's Forever item data, as the
// site's item files have it: { item, sim } (src/lib/wowheadItem.ts). So an
// imported character's whole gear can be shown and simulated. Items don't
// change, so the answer is kept for a day.

import type { RequestHandler } from '@qwik.dev/router';
import { ITEM_TTL as TTL, wowheadGear } from '~/server/items';

export const onGet: RequestHandler = async ({ params, json, cacheControl }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) {
    json(400, { error: 'Expected /api/item/:id' });
    return;
  }
  const found = await wowheadGear(id).catch(() => undefined);

  if (found === undefined) {
    json(502, { error: 'Wowhead could not be reached' });
    return;
  }
  cacheControl({ public: true, maxAge: TTL, sMaxAge: TTL });
  json(found ? 200 : 404, found ?? { error: 'Not found' });
};
