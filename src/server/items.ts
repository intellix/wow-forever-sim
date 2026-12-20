// Items on the server: Wowhead's Forever data for an item wowsims' database
// lacks (/api/item), and an item's name for a page's preview (a shared
// upgrade's, src/components/SharedUpgrade.tsx).

import wowsims from '~/data/wowsims.json';
import { cached } from './cache';
import { wowheadItem } from '~/lib/wowheadItem';
import { SITE } from '~/lib/site';
import type { WowItem } from '~/lib/wowDb';

// Items don't change: kept for a day.
export const ITEM_TTL = 86400;

/** Wowhead's Forever data for an item, as the site's item files have it; null when it has none. Throws when Wowhead can't be reached. */
export const wowheadGear = (id: number) =>
  cached(`wowhead:gear:${id}`, ITEM_TTL, async () => {
    // Wowhead turns away requests that don't say who they are.
    const r = await fetch(`https://www.wowhead.com/forever/item=${id}&xml`, { headers: { 'User-Agent': `SweatySim/1.0 (+${SITE})` } });
    if (!r.ok) throw new Error(`Wowhead answered HTTP ${r.status}`);
    // An unknown item is still a 200, without an <item>; so is one that isn't gear.
    return wowheadItem(await r.text());
  });

type Assets = { fetch(request: Request): Promise<Response> };

/**
 * An item's name, quality and item level: from the site's snapshot of the wowsims
 * database (the Worker's static files; in dev, the dev server), else Wowhead.
 * Null when neither has it, or it can't be read.
 */
export async function itemSummary(id: number, origin: URL, platform: unknown): Promise<{ name: string; quality: number; ilvl: number } | null> {
  try {
    const assets = (platform as { env?: { ASSETS?: Assets } } | undefined)?.env?.ASSETS;
    const file = new URL(`/wowsims/${wowsims.version}/items/${id}.json`, origin);
    const res = await (assets ? assets.fetch(new Request(file)) : fetch(file));
    const found = res.ok ? ((await res.json()) as { item: WowItem }) : await wowheadGear(id);
    return found ? { name: found.item.name, quality: found.item.quality, ilvl: found.item.ilvl } : null;
  } catch {
    return null;
  }
}
