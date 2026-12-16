/**
 * Base Vite config. When building for a deployment target, the adapter config
 * (added with `npm run qwik add`) loads this file and extends it.
 */
import { qwikVite } from '@qwik.dev/core/optimizer';
import { qwikRouter } from '@qwik.dev/router/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin, type UserConfig } from 'vite';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync } from 'node:fs';
import { wowsimsAsset } from './src/wowsimsAssets.ts';
import { sitemapXml } from './src/server/sitemap.ts';

// The dev server's side of src/wowsimsAssets.ts: the wowsims engine and
// database pieces from public/, pre-compressed, as the Cloudflare entry serves them.
const wowsimsAssets = (): Plugin => ({
  name: 'guild-forge:wowsims-assets',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const pathname = (req.url ?? '').split('?')[0];
      if (pathname === '/sitemap.xml') {
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        return res.end(sitemapXml());
      }
      const asset = wowsimsAsset(pathname, String(req.headers['accept-encoding'] ?? ''));
      const file = asset ? `public${asset.file}` : `public${pathname}`;
      // A file the snapshot doesn't have: a bare 404, as on Cloudflare.
      if (pathname.startsWith('/wowsims/') && !existsSync(file)) {
        res.statusCode = 404;
        return res.end('Not found');
      }
      if (!asset) return next();
      for (const [name, value] of Object.entries(asset.headers)) res.setHeader(name, value);
      createReadStream(file).pipe(res);
    });
  },
});

// This build of the site, for the footer: its UTC date and the commit it's
// built from (empty outside a git checkout).
const gitCommit = () => {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return '';
  }
};
const SITE_BUILD = { date: new Date().toISOString().slice(0, 10), commit: gitCommit() };

export default defineConfig((): UserConfig => {
  return {
    // <Pending> boundaries and out-of-order streaming (experimental in Qwik 2).
    plugins: [wowsimsAssets(), qwikRouter(), qwikVite({ experimental: ['pendingBoundary'] }), tailwindcss()],
    resolve: { tsconfigPaths: true },
    // The sim engine worker imports the Go runtime glue; bundle it as an ES module.
    worker: { format: 'es' },
    define: { __SITE_BUILD__: JSON.stringify(SITE_BUILD) },
    server: {
      headers: {
        // Don't cache the server response in dev mode
        'Cache-Control': 'public, max-age=0',
      },
    },
    preview: {
      headers: {
        'Cache-Control': 'public, max-age=600',
      },
    },
  };
});
