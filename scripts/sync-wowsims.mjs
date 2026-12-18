// Takes a snapshot of the wowsims/forever engine and item database into
// public/wowsims/<version>/, so the site serves them itself: no request to
// wowsims at runtime, cached for good (the path names the version), and the
// engine always matches the presets and talents extracted with it.
//
//   npm run sync:wowsims   (this, which then runs extract-presets, extract-talents and extract-weights)
//
// The engine (lib.wasm) is only published built on wowsims.com; the item
// database comes from their repository at the engine's exact version, split
// into the pieces the site loads as it needs them (scripts/split-db.mjs).
//
// The engine and the larger pieces are stored compressed twice, ahead of
// time: Brotli at its strongest (what browsers get: 30% smaller than
// wowsims' gzip for the engine, and smaller than Cloudflare's on-the-fly
// compression) and gzip for the rest. The worker serves whichever the
// browser accepts (src/entry.cloudflare-pages.tsx; vite.config.ts in dev).

import { brotliCompressSync, constants, gunzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchDb, printSizes, splitDb } from './split-db.mjs';
import { fetchReleaseInfo } from './release-info.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public/wowsims');

const get = async url => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
};

const engine = await get('https://www.wowsims.com/forever/lib.wasm.gz');
// The engine names its own release ("v1.0.69") among other version strings
// it carries (Go modules…): the one that is a wowsims release tag.
// In GitHub Actions, the workflow's token: GitHub's API allows few anonymous calls per runner.
const github = process.env.GITHUB_TOKEN ? { headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } } : {};
const fetchTags = async () => new Set((await (await fetch('https://api.github.com/repos/wowsims/forever/tags?per_page=100', github)).json()).map(t => t.name));
const candidates = [...new Set(gunzipSync(engine).toString('latin1').match(/v\d+\.\d+\.\d+/g) ?? [])];
// wowsims.com is updated a little before the release is tagged on GitHub (and
// the database is read at the tag): wait for the tag, a while, else skip this
// time (the next run picks the release up) rather than fail.
const WAIT_MINUTES = Number(process.env.SYNC_WAIT_MINUTES ?? 25);
let version;
for (let waited = 0; ; waited++) {
  const tags = await fetchTags();
  version = candidates.find(v => tags.has(v));
  if (version || waited >= WAIT_MINUTES) break;
  if (!waited) console.log(`wowsims.com runs ${candidates.join(', ')}, not tagged yet: waiting for the tag (up to ${WAIT_MINUTES} min)…`);
  await new Promise(r => setTimeout(r, 60_000));
}
if (!version) {
  console.log(`::notice::wowsims.com's engine (${candidates.join(', ')}) isn't a tagged release yet; skipped, the next sync will pick it up.`);
  process.exit(0);
}

const db = await fetchDb(version);
const release = await fetchReleaseInfo(version);

const wasm = gunzipSync(engine);
const files = {
  'lib.wasm.br': brotliCompressSync(wasm, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: wasm.length },
  }),
  'lib.wasm.gz': engine, // wowsims' own gzip is smaller than Node's best
};

// One version at a time: older snapshots go.
mkdirSync(PUBLIC, { recursive: true });
for (const dir of readdirSync(PUBLIC)) rmSync(path.join(PUBLIC, dir), { recursive: true, force: true });
mkdirSync(path.join(PUBLIC, version), { recursive: true });
for (const [name, data] of Object.entries(files)) writeFileSync(path.join(PUBLIC, version, name), data);
const { sizes: pieces, hash } = splitDb(db, path.join(PUBLIC, version));
// `data`: the pieces' hash, which the site asks for them by (src/lib/wowDb.ts).
writeFileSync(path.join(ROOT, 'src/data/wowsims.json'), JSON.stringify({ version, ...release, data: hash }, null, 2) + '\n');

const mb = n => `${(n / 1e6).toFixed(2)} MB`;
console.log(`wowsims ${version} (game ${release.gameVersion}) → public/wowsims/${version}/`);
for (const [name, data] of Object.entries(files)) console.log(`  ${name.padEnd(34)} ${mb(data.length)}`);
printSizes(pieces);

// Then what's read at the same version: presets, talents, stat weights. Only
// after a sync (a skipped one leaves everything as it was).
for (const script of ['extract-presets.mjs', 'extract-talents.mjs', 'extract-weights.mjs']) {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', script)], { stdio: 'inherit' });
}
