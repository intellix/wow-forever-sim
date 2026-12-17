// Pulls every spec's stat weights ("EP" presets: how much a point of each stat,
// and of weapon DPS, is worth to that spec) out of wowsims' sources at the
// synced version, into src/data/weights.json. The item pickers rank items by
// them (src/lib/weights.ts).
//
//   node scripts/extract-weights.mjs
//
// They're written in each spec's ui/specs/<class>/<spec>/presets.ts as
//   PresetUtils.makePresetEpWeights('Pre-BiS', Stats.fromMap({ [Stat.StatAgility]: 1.54, … }, { [PseudoStat.PseudoStatMainHandDps]: 14.44 }))
// (or with the Stats.fromMap in a constant it names), and read as text:
// nothing is executed. Mage, Warlock and Protection Paladin have none.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(path.join(ROOT, 'src/data/wowsims.json'), 'utf8'));
const STAT_NAMES = JSON.parse(readFileSync(path.join(ROOT, 'src/data/statNames.json'), 'utf8'));
const RAW = `https://raw.githubusercontent.com/wowsims/forever/${version}`;

// Our spec keys, by their folder in wowsims' ui/specs.
const SPEC_DIRS = {
  SpecDpsWarrior: ['warrior/dps', 'warrior/shared'],
  SpecProtectionWarrior: ['warrior/protection', 'warrior/shared'],
  SpecRetributionPaladin: ['paladin/retribution'],
  SpecProtectionPaladin: ['paladin/protection'],
  SpecHunter: ['hunter/dps'],
  SpecRogue: ['rogue/dps'],
  SpecDpsPriest: ['priest/dps'],
  SpecElementalShaman: ['shaman/elemental'],
  SpecEnhancementShaman: ['shaman/enhancement'],
  SpecMage: ['mage/dps'],
  SpecWarlock: ['warlock/dps'],
  SpecBalanceDruid: ['druid/balance'],
  SpecFeralCatDruid: ['druid/feralcat'],
  SpecFeralBearDruid: ['druid/feralbear'],
};

const text = async url => {
  const r = await fetch(url);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.text();
};

// The Stat enum's names, in order: a weight's index, then our display name.
const proto = await text(`${RAW}/proto/common.proto`);
const statEnum = /enum Stat \{([\s\S]*?)\}/.exec(proto)?.[1];
if (!statEnum) throw new Error('No Stat enum in common.proto');
const statIndex = Object.fromEntries([...statEnum.matchAll(/(Stat\w+)\s*=\s*(\d+)/g)].map(m => [m[1], Number(m[2])]));
const PSEUDO = { PseudoStatMainHandDps: 'mainHandDps', PseudoStatOffHandDps: 'offHandDps', PseudoStatRangedDps: 'rangedDps' };

// The object literal starting at `from` (its braces matched), and where it ends.
function block(src, from) {
  const start = src.indexOf('{', from);
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return { body: src.slice(start + 1, i), end: i + 1 };
  }
  throw new Error('Unbalanced braces');
}

const entries = body => [...body.matchAll(/\[(?:Pseudo)?Stat\.(\w+)\]\s*:\s*(-?[\d.]+)/g)].map(m => [m[1], Number(m[2])]);

// The weights' two object literals, from just inside `Stats.fromMap(` at `at`.
function weightsAt(src, at, name) {
  const stats = block(src, at);
  const pseudo = /^\s*,\s*\{/.test(src.slice(stats.end)) ? block(src, stats.end).body : '';
  const weights = { name, stats: {} };
  for (const [stat, w] of entries(stats.body)) {
    const display = STAT_NAMES[statIndex[stat]];
    if (display) weights.stats[display] = w;
    else console.warn(`  (${name}: ${stat} isn't one of our stats; left out)`);
  }
  for (const [stat, w] of entries(pseudo)) if (PSEUDO[stat]) weights[PSEUDO[stat]] = w;
  return weights;
}

// A constant's Stats.fromMap: in this file, through an alias (const A = B),
// or in the file it's imported from (Feral: import { CatEp } from '../feral_ep').
async function resolve(src, dir, id, depth = 0) {
  if (depth > 4) return null;
  const direct = new RegExp(`const ${id}\\s*=\\s*Stats\\.fromMap\\(`).exec(src);
  if (direct) return { src, at: direct.index + direct[0].length };
  const alias = new RegExp(`const ${id}\\s*=\\s*(\\w+)\\s*;`).exec(src);
  if (alias) return resolve(src, dir, alias[1], depth + 1);
  const imported = new RegExp(`import\\s*\\{[^}]*\\b${id}\\b[^}]*\\}\\s*from\\s*'(\\.[^']+)'`).exec(src);
  if (imported) {
    const file = path.posix.normalize(`${dir}/${imported[1]}`);
    const other = await text(`${RAW}/ui/specs/${file}.ts`);
    return other ? resolve(other, path.posix.dirname(file), id, depth + 1) : null;
  }
  return null;
}

async function presetsIn(src, dir) {
  const out = [];
  // The weights are written in the call, or in a constant it names.
  for (const m of src.matchAll(/makePresetEpWeights\(\s*'([^']+)'\s*,\s*(?:Stats\.fromMap\(|(\w+)\s*\))/g)) {
    const found = m[2] ? await resolve(src, dir, m[2]) : { src, at: m.index + m[0].length };
    if (!found) {
      console.warn(`  (${m[1]}: couldn't find ${m[2]}; left out)`);
      continue;
    }
    out.push(weightsAt(found.src, found.at, m[1]));
  }
  return out;
}

const specs = {};
for (const [key, dirs] of Object.entries(SPEC_DIRS)) {
  for (const dir of dirs) {
    const src = await text(`${RAW}/ui/specs/${dir}/presets.ts`);
    const found = src ? await presetsIn(src, dir) : [];
    if (found.length) {
      specs[key] = found;
      break;
    }
  }
  console.log(`${key}: ${specs[key] ? specs[key].map(w => `${w.name} (${Object.keys(w.stats).length} stats)`).join(', ') : 'no weights'}`);
}

writeFileSync(path.join(ROOT, 'src/data/weights.json'), JSON.stringify({ version, specs }, null, 1) + '\n');
console.log(`src/data/weights.json: ${Object.keys(specs).length} specs, wowsims ${version}`);
