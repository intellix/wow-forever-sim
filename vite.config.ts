/**
 * Base Vite config. When building for a deployment target, the adapter config
 * (added with `npm run qwik add`) loads this file and extends it.
 */
import { qwikVite } from '@qwik.dev/core/optimizer';
import { qwikRouter } from '@qwik.dev/router/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, type Plugin, type UserConfig } from 'vite';
import { createReadStream, existsSync } from 'node:fs';
import { wowsimsAsset } from './src/wowsimsAssets.ts';

// The dev server's side of src/wowsimsAssets.ts: the wowsims engine and
// database pieces from public/, pre-compressed, as the Cloudflare entry serves them.
const wowsimsAssets = (): Plugin => ({
  name: 'guild-forge:wowsims-assets',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const pathname = (req.url ?? '').split('?')[0];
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

export default defineConfig((): UserConfig => {
  return {
    // <Pending> boundaries and out-of-order streaming (experimental in Qwik 2).
    plugins: [wowsimsAssets(), qwikRouter(), qwikVite({ experimental: ['pendingBoundary'] }), tailwindcss()],
    resolve: { tsconfigPaths: true },
    // The sim engine worker imports the Go runtime glue; bundle it as an ES module.
    worker: { format: 'es' },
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
