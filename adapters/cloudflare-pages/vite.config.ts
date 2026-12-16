// Production build for Cloudflare: the client bundle plus a worker
// (dist/_worker.js) that renders pages and answers the Armory proxy.
import { cloudflarePagesAdapter } from '@qwik.dev/router/adapters/cloudflare-pages/vite';
import { extendConfig } from '@qwik.dev/router/vite';
import baseConfig from '../../vite.config.ts';

export default extendConfig(baseConfig, () => {
  return {
    build: {
      ssr: true,
      rollupOptions: {
        input: ['src/entry.cloudflare-pages.tsx', '@qwik-router-config'],
      },
    },
    // No sitemap from the adapter (it lists only pre-rendered pages: none);
    // the worker serves its own (src/server/sitemap.ts).
    plugins: [cloudflarePagesAdapter({ ssg: { sitemapOutFile: null } })],
  };
});
