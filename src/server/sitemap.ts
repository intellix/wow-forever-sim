// sitemap.xml: the homepage, and the featured players' pages (src/lib/featured.ts),
// whose links never change. Served by the worker (src/entry.cloudflare-pages.tsx)
// and the dev server (vite.config.ts).

import { FEATURED_CHARACTERS } from '../lib/featured';
import { SITE } from '../lib/site';

// A character's address, as character links write it (wowClient's characterLink).
const characterPath = (c: { name: string; region: string; ruleset: string }) =>
  `/${[c.name.toLowerCase(), c.region !== 'us' ? c.region : '', c.ruleset !== 'pve' ? c.ruleset : ''].filter(Boolean).join('-')}/`;

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function sitemapXml(): string {
  const urls = [
    { loc: `${SITE}/`, priority: '1.0', changefreq: 'weekly' },
    ...FEATURED_CHARACTERS.map(c => ({ loc: `${SITE}${encodeURI(characterPath(c))}`, priority: '0.6', changefreq: 'daily' })),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url><loc>${escape(u.loc)}</loc><changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`).join('\n')}
</urlset>
`;
}
