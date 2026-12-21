/*
 * The Cloudflare entry: `npm run build` bundles it into dist/_worker.js, which
 * `npm run deploy` ships as a Worker serving dist/ as static assets.
 * Everything a visitor keeps lives in their browser, so the server only
 * renders pages, proxies Armory and Wowhead lookups, and serves the wowsims
 * engine and database pre-compressed (src/wowsimsAssets.ts); it needs no
 * secrets.
 */
import { createQwikRouter, type PlatformCloudflarePages } from '@qwik.dev/router/middleware/cloudflare-pages';
import render from './entry.ssr';
import { wowsimsAsset } from './wowsimsAssets';
import { sitemapXml } from './server/sitemap';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface QwikRouterPlatform extends PlatformCloudflarePages {}
}

const qwikRouter = createQwikRouter({ render });

const SITE_HOST = 'sweatysim.com';
const OLD_HOST = 'guild-forge.intellix.workers.dev';

type Env = Parameters<typeof qwikRouter>[1];

const fetch = async (request: Request, env: Env, ctx: PlatformCloudflarePages['ctx']): Promise<Response> => {
  const url = new URL(request.url);
  // One address for the site, https://sweatysim.com: www., plain http and
  // the old workers.dev address go there in one step, path and query and all
  // (an old link's #build= stays in the browser). Version previews
  // (<id>-guild-forge.….workers.dev) and local dev are served as they are.
  // Plain http as the visitor sent it: Cloudflare's headers say (the URL
  // can't: wrangler dev's is http://sweatysim.com for everything, and has none).
  const scheme = request.headers.get('X-Forwarded-Proto') ?? /"scheme":"(\w+)"/.exec(request.headers.get('CF-Visitor') ?? '')?.[1];
  const ours = url.hostname === SITE_HOST || url.hostname === `www.${SITE_HOST}`;
  if (url.hostname === OLD_HOST || (ours && (url.hostname !== SITE_HOST || scheme === 'http'))) {
    url.hostname = SITE_HOST;
    url.protocol = 'https:';
    return Response.redirect(url.toString(), 301);
  }
  if (url.pathname === '/sitemap.xml') {
    return new Response(sitemapXml(), { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
  }
  const asset = wowsimsAsset(url.pathname, request.headers.get('Accept-Encoding'));
  if (asset) {
    const stored = await env.ASSETS.fetch(new Request(new URL(asset.file, url)));
    if (!stored.ok || !stored.body) return new Response('Not found', { status: 404 });
    // Already compressed: sent as is ("manual"), not compressed again.
    return new Response(stored.body, { headers: asset.headers, encodeBody: 'manual' } as ResponseInit);
  }
  // A file the snapshot doesn't have (an item the database lacks): a bare
  // 404, not the site's page.
  if (url.pathname.startsWith('/wowsims/')) return new Response('Not found', { status: 404 });
  const response = await qwikRouter(request, env, ctx);
  // A version preview (<id>-guild-forge.….workers.dev): not for search engines.
  if (url.hostname.endsWith('.workers.dev')) {
    const marked = new Response(response.body, response);
    marked.headers.set('X-Robots-Tag', 'noindex');
    return marked;
  }
  return response;
};

export { fetch };
