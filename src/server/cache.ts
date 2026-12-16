// A short shared cache in front of other sites' APIs (Wowhead tooltips, the
// Armory), so refreshing — or many people opening the same character — asks
// them once per few minutes, not once per page load.
//
// Two layers: this server instance's memory (Workers keep an instance warm
// between requests), then Cloudflare's edge cache, shared by every instance
// in a data centre. The edge cache only works on a custom domain; on
// *.workers.dev and in dev, the memory layer alone applies.

const memory = new Map<string, { expires: number; value: unknown }>();
const MEMORY_LIMIT = 2000;

// The Workers runtime's default cache, when there is one.
const edgeCache = (): Cache | undefined => (globalThis as { caches?: { default?: Cache } }).caches?.default;
const edgeKey = (key: string) => `https://cache.guild-forge.internal/${encodeURIComponent(key)}`;

/** `load()`'s result for `key`, reused for `ttlSeconds`. A load that throws is not cached. */
export async function cached<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
  const hit = memory.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as T;

  const edge = edgeCache();
  if (edge) {
    const response = await edge.match(edgeKey(key)).catch(() => undefined);
    if (response) {
      const value = (await response.json()) as T;
      remember(key, value, ttlSeconds);
      return value;
    }
  }

  const value = await load();
  remember(key, value, ttlSeconds);
  if (edge) {
    const response = new Response(JSON.stringify(value), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttlSeconds}` },
    });
    await edge.put(edgeKey(key), response).catch(() => {});
  }
  return value;
}

function remember(key: string, value: unknown, ttlSeconds: number) {
  // Oldest out first once full (Map keeps insertion order).
  if (memory.size >= MEMORY_LIMIT) memory.delete(memory.keys().next().value as string);
  memory.set(key, { expires: Date.now() + ttlSeconds * 1000, value });
}
