// What the site's wowsims snapshot is, for the footer: the commit its
// release tag points to (and that commit's date), and the game build its
// data comes from, as wowsims.com states it ("Game 1.60.1.71427"): the
// newest of the builds that stamp each part of their spell store
// (assets/db_inputs/spell_store_inputs.json, gzipped despite its name;
// their tools/vite/build_info.mts reads it the same way).
//
// Used by scripts/sync-wowsims.mjs; run alone, it fills these in for the
// current snapshot in src/data/wowsims.json:
//   node scripts/release-info.mjs

import { gunzipSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DATA = new URL('../src/data/wowsims.json', import.meta.url);
const REPO = 'wowsims/forever';

async function get(url) {
  // In GitHub Actions, the workflow's token: GitHub's API allows few anonymous calls per runner.
  const auth = process.env.GITHUB_TOKEN && url.startsWith('https://api.github.com/') ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {};
  const r = await fetch(url, { headers: { Accept: 'application/vnd.github+json', ...auth } });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r;
}

/** The game build of wowsims' data at a release tag, e.g. "1.60.1.71427". */
async function gameVersion(version) {
  const url = `https://raw.githubusercontent.com/${REPO}/${version}/assets/db_inputs/spell_store_inputs.json`;
  const { Builds = {} } = JSON.parse(gunzipSync(Buffer.from(await (await get(url)).arrayBuffer())).toString('utf8'));
  // Compared part by part as numbers: 1.60.1.9999 is older than 1.60.1.70450.
  const newest = Object.values(Builds).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1);
  if (!newest) throw new Error(`${url}: no game builds`);
  return newest;
}

/** A release tag's commit, its UTC date (YYYY-MM-DD), and the game build of its data. */
export async function fetchReleaseInfo(version) {
  const [commit, game] = await Promise.all([
    get(`https://api.github.com/repos/${REPO}/commits/${version}`).then(r => r.json()),
    gameVersion(version),
  ]);
  return { commit: commit.sha, date: commit.commit.committer.date.slice(0, 10), gameVersion: game };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { version } = JSON.parse(readFileSync(DATA, 'utf8'));
  const info = { version, ...(await fetchReleaseInfo(version)) };
  writeFileSync(DATA, JSON.stringify(info, null, 2) + '\n');
  console.log(info);
}
