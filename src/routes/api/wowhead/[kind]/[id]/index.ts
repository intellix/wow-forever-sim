// GET /api/wowhead/spell/:id and /api/wowhead/item/:id: a spell's or item's
// name and icon from Wowhead's Forever tooltips, for the few the item
// database lacks (pets' abilities, Forever's own items); and an item's
// effects, its Equip, Use and Chance on hit lines (the item tooltip's).
// Proxied so the browser only talks to this site. They don't change: kept
// for a day, so a refresh storm reaches Wowhead once.

import type { RequestHandler } from '@qwik.dev/router';
import { cached } from '~/server/cache';

const TTL = 86400;

/** An item tooltip's effects as Wowhead marks them (id="useText…"), not its plain stat lines: "Equip: Chance on hit to…". */
function effectLines(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<span id="useText\d+"[^>]*>([\s\S]*?)(?=<br|<\/div>|<\/td>|$)/g)) {
    const text = m[1]
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&#39;|&apos;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) out.push(/[.!]$/.test(text) ? text : `${text}.`);
  }
  return out;
}

export const onGet: RequestHandler = async ({ params, json, cacheControl }) => {
  const kind = params.kind;
  const id = Number(params.id);
  if ((kind !== 'spell' && kind !== 'item') || !Number.isInteger(id) || id <= 0) {
    json(400, { error: 'Expected /api/wowhead/spell/:id or /api/wowhead/item/:id' });
    return;
  }
  const found = await cached(`wowhead:${kind}:${id}:v2`, TTL, async () => {
    const r = await fetch(`https://nether.wowhead.com/forever/tooltip/${kind}/${id}?lvl=60&dataEnv=16`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Wowhead answered HTTP ${r.status}`);
    const body = (await r.json()) as { name?: string; icon?: string; tooltip?: string };
    // Only what the site uses: not the tooltip's HTML.
    if (!body.name) return null;
    return { name: body.name, icon: body.icon ?? '', ...(kind === 'item' ? { effects: effectLines(body.tooltip ?? '') } : {}) };
  }).catch(() => undefined);

  if (found === undefined) {
    json(502, { error: 'Wowhead could not be reached' });
    return;
  }
  cacheControl({ public: true, maxAge: TTL, sMaxAge: TTL });
  json(found ? 200 : 404, found ?? { error: 'Not found' });
};
