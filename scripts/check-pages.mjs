// The production build's pages answer with the status they should: what the
// smoke tests (tests/, on the dev server) can't see. A loader of one route
// once ran on the homepage in production only, and answered it 404, so
// Google wouldn't index it. Run against the build, served by wrangler dev:
//
//   npm run build && npx wrangler dev --port 8799
//   node scripts/check-pages.mjs http://localhost:8799
//
// The deploy runs it before it deploys (.github/workflows/deploy.yml).

const base = process.argv[2] ?? 'http://localhost:8799';

const EXPECT = [
  ['/', 200],
  ['/sim/mage/', 200],
  ['/sim/enhancement-shaman/', 200],
  ['/sim/no-such-spec/', 404],
  ['/hylobatidae-monkey-eu-pvp/', 200],
  ['/?build=not-a-build', 200],
  ['/sitemap.xml', 200],
  ['/robots.txt', 200],
  ['/llms.txt', 200],
];

let failed = 0;
for (const [path, want] of EXPECT) {
  const res = await fetch(new URL(path, base), { redirect: 'manual' });
  const ok = res.status === want;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${res.status} ${path}${ok ? '' : ` (expected ${want})`}`);
}
if (failed) {
  console.error(`\n${failed} page(s) answered with the wrong status.`);
  process.exit(1);
}
