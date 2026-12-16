// Builds src/data/talents/<class>.json: each class's talent trees at the
// engine's version, plus every talent's tooltip text per rank (and an
// ability talent's cost/cast/cooldown lines), from wowsims' tooltip files,
// all at the engine's version. Run by `npm run sync:wowsims`.
//
// Each tree's background picture is saved to src/media/talents/<id>.jpg,
// which the site serves itself as WebP (src/lib/talents.ts).
//
// wowsims writes numbers that grow with the player as formulas over their
// stats; here those are worked out at level 60 with no stats, i.e. each
// talent's base numbers.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The engine version the site serves (scripts/sync-wowsims.mjs).
const VERSION = JSON.parse(readFileSync(new URL('../src/data/wowsims.json', import.meta.url), 'utf8')).version;
const REPO = `https://raw.githubusercontent.com/wowsims/forever/${VERSION}`;
const TREES = `${REPO}/ui/sim/talents/trees`;
const TOOLTIPS = [`${REPO}/assets/database/tooltips.json`, `${REPO}/assets/database/tooltips_extra.json`];
const CLASSES = ['warrior', 'paladin', 'hunter', 'rogue', 'priest', 'shaman', 'mage', 'warlock', 'druid'];
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/data/talents');
const BACKGROUNDS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/media/talents');

// A tree's background, kept once (its id names the picture).
async function saveBackground(url) {
  const id = /\/(\d+)\.jpg$/.exec(url ?? '')?.[1];
  if (!id || existsSync(path.join(BACKGROUNDS, `${id}.jpg`))) return;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  writeFileSync(path.join(BACKGROUNDS, `${id}.jpg`), Buffer.from(await r.arrayBuffer()));
}

const json = async url => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
};

// A formula's value: numbers, the player's level (60), stats as 0, another
// talent's rank as 0, a talent-modified value as its base.
function value(e) {
  if (typeof e === 'number') return e;
  if (!e || typeof e !== 'object') return 0;
  if ('v' in e) return e.v === 'PL' ? 60 : 0;
  if ('t' in e) return 0;
  if ('fx' in e) return value(e.fx.b);
  if ('o' in e) {
    const a = (e.a ?? []).map(value);
    switch (e.o) {
      case '+': return a.reduce((x, y) => x + y, 0);
      case '-': return a.length === 1 ? -a[0] : a.slice(1).reduce((x, y) => x - y, a[0]);
      case '*': return a.reduce((x, y) => x * y, 1);
      case '/': return a[1] ? a[0] / a[1] : 0;
      case 'floor': return Math.floor(a[0]);
      case 'round': return Math.round(a[0]);
      case '>=': return +(a[0] >= a[1]);
      case '>': return +(a[0] > a[1]);
      case '=': return +(a[0] === a[1]);
      case 'or': return +a.some(Boolean);
      case 'cond': return a[0] ? a[1] : a[2];
      default: return a[0] ?? 0;
    }
  }
  return 0;
}

// A run of text and numbers as one string.
function text(segments) {
  if (typeof segments === 'string') return segments;
  return (segments ?? [])
    .map(s => {
      if (typeof s === 'string') return s;
      if (s && 'if' in s) return text(value(s.if) ? s.y : s.n);
      if (s && 'n' in s) {
        let n = value(s.n);
        if (s.abs) n = Math.abs(n);
        const out = n.toFixed(s.p ?? 0);
        return s.t ? String(Number(out)) : out;
      }
      return '';
    })
    .join('');
}

const tooltips = await Promise.all(TOOLTIPS.map(json));
const spell = id => tooltips.map(t => t.spells?.[id]).find(Boolean);

mkdirSync(OUT, { recursive: true });
mkdirSync(BACKGROUNDS, { recursive: true });
for (const cls of CLASSES) {
  const trees = await json(`${TREES}/${cls}.json`);
  for (const tree of trees) await saveBackground(tree.backgroundUrl);
  const tips = {};
  let missing = 0;
  for (const tree of trees) {
    for (const t of tree.talents) {
      const tip = spell(t.spellId);
      if (!tip) {
        missing++;
        continue;
      }
      // Per rank (x), else the one description (d) every rank shares.
      const ranks = (tip.x ?? [tip.d]).map(text).map(s => s.trim());
      // Cost, range, cast time, cooldown: an ability talent's header lines.
      const header = (tip.h ?? []).map(([l, r]) => [text(l), text(r)].filter(Boolean).join(' · ')).filter(Boolean);
      tips[t.spellId] = { ranks, ...(header.length ? { header } : {}) };
    }
  }
  writeFileSync(path.join(OUT, `${cls}.json`), JSON.stringify({ version: VERSION, trees, tips }) + '\n');
  console.log(`${cls.padEnd(8)} ${trees.map(t => t.talents.length).join('+')} talents, ${Object.keys(tips).length} with text${missing ? `, ${missing} without` : ''}`);
}
