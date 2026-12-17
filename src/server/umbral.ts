// Umbral Market's free WoW Forever auction house data (umbralmarket.com/forever):
// every house's prices, read from Blizzard about once an hour, and every
// profession's recipes. Passed through as they come, not parsed (a house's
// list is ~4 MB of JSON), and kept by Cloudflare for an hour: so Umbral sees
// about one request per house per hour, as it asks, and the browser reads
// only what it needs (src/lib/prices.ts). Shown with "Data by Umbral Market".

import type { RequestEvent } from '@qwik.dev/router';
import { SITE } from '~/lib/site';

const API = 'https://umbralmarket.com/api/forever/v1';

/** Answers with Umbral's response to `path`, kept `ttl` seconds here and in the browser. */
export async function passUmbral({ send }: Pick<RequestEvent, 'send'>, path: string, ttl: number) {
  const upstream = await fetch(`${API}${path}`, {
    headers: { Accept: 'application/json', 'User-Agent': `SweatySim/1.0 (+${SITE})` },
    // Cloudflare keeps it (on the custom domain); every visitor shares it.
    // Only answers that worked: a failure is asked again next time.
    cf: { cacheTtlByStatus: { '200-299': ttl, '300-599': 0 }, cacheEverything: true },
    // Down or slow: no prices (the item lists work without them), not a hung request.
    signal: AbortSignal.timeout(10000),
  } as RequestInit).catch(() => null);
  if (!upstream?.ok) {
    send(new Response(JSON.stringify({ error: 'Prices could not be reached' }), { status: 502, headers: { 'Content-Type': 'application/json' } }));
    return;
  }
  send(new Response(upstream.body, { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttl}, s-maxage=${ttl}` } }));
}
