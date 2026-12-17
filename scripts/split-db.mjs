// Splits wowsims' item database (3.3 MB of JSON, nearly all of it items no
// one has equipped) into the pieces the site loads when it needs them:
//
//   core.json          enchants, consumables, spell and consumable icons, the
//                      raids items drop in, item-granted aura names: loaded
//                      with the page (what every panel shows)
//   index/<type>.json  every item of one item type (1 Head … 14 Ranged), as
//                      the item search shows it: loaded when a picker for that
//                      slot, or the command palette, first searches
//   items/<id>.json    one item: as shown, and the row the sim engine needs:
//                      loaded for equipped and preset gear
//
// Items are shown as src/lib/wowDb.ts's WowItem: stats by name, the item
// level of its highest scaling tier, and its sources described ("Naxxramas ·
// Sapphiron"), so the browser needs no zone, npc or faction lists.
//
// Used by scripts/sync-wowsims.mjs; run alone, it splits the current
// snapshot's database again (from wowsims' repository at its version):
//   node scripts/split-db.mjs

import { createHash } from 'node:crypto';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STAT_NAMES = JSON.parse(readFileSync(path.join(ROOT, 'src/data/statNames.json'), 'utf8'));

const brotli = buf =>
  brotliCompressSync(buf, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 22, [constants.BROTLI_PARAM_SIZE_HINT]: buf.length },
  });

// What the pieces hold, hashed as they're written: the site asks for them with
// it (src/lib/wowDb.ts), so browsers, which keep them for good, get new files
// when they change, even within one wowsims version (a new field per item…).
let contents = createHash('sha256');

/** A JSON file stored twice, Brotli and gzip (src/wowsimsAssets.ts picks one). */
function writeCompressed(file, value) {
  const buf = Buffer.from(JSON.stringify(value));
  contents.update(buf);
  const br = brotli(buf);
  writeFileSync(`${file}.br`, br);
  const gz = gzipSync(buf, { level: 9 });
  // The header names the system it was made on (byte 9: 3 on Linux, 19 on
  // macOS); always Unix, so a sync gives the same files wherever it runs.
  gz[9] = 3;
  writeFileSync(`${file}.gz`, gz);
  return br.length;
}

const PROFESSION_NAMES = ['', 'Alchemy', 'Blacksmithing', 'Enchanting', 'Engineering', 'Herbalism', 'Inscription', '', 'Leatherworking', 'Mining', 'Skinning', 'Tailoring'];
const REP_LEVELS = ['', 'Hated', 'Hostile', 'Unfriendly', 'Neutral', 'Friendly', 'Honored', 'Revered', 'Exalted'];

// Reads a db source row ({drop: {...}}, {crafted: {...}}…) as a kind and a label.
function sourceDescriber(db) {
  const zones = new Map((db.zones ?? []).map(z => [z.id, z.name]));
  const npcs = new Map((db.npcs ?? []).map(n => [n.id, n.name]));
  const factions = new Map((db.factions ?? []).map(f => [f.id, f.name]));
  const join = (...parts) => parts.filter(Boolean).join(' · ');
  return src => {
    const [kind, v = {}] = Object.entries(src)[0] ?? ['', {}];
    switch (kind) {
      case 'crafted':
        return { kind: 'crafted', label: join('Crafted', PROFESSION_NAMES[v.profession]) };
      case 'quest':
        return { kind: 'quest', label: join('Quest', v.name) };
      case 'rep':
        return { kind: 'rep', label: join(REP_LEVELS[v.repLevel], factions.get(v.repFactionId)) };
      case 'soldBy':
        return { kind: 'soldBy', label: join(`Sold by ${v.npcName ?? npcs.get(v.npcId) ?? 'a vendor'}`, zones.get(v.zoneId)) };
      case 'pvp':
        return { kind: 'pvp', label: 'PvP' };
      case 'drop': {
        // Difficulty 2 is a raid, 1 a dungeon; none, an open-world drop.
        const where = v.difficulty === 2 ? 'raid' : v.difficulty === 1 ? 'dungeon' : 'world';
        const label = where === 'world' ? join(npcs.get(v.npcId) ?? 'World drop', zones.get(v.zoneId)) : join(zones.get(v.zoneId), npcs.get(v.npcId));
        return { kind: where, label: label || 'World drop', ...(v.zoneId ? { zoneId: v.zoneId } : {}) };
      }
      default:
        return { kind: 'world', label: 'World drop' };
    }
  };
}

function namedStats(into, stats) {
  for (const [k, v] of Object.entries(stats ?? {})) {
    const name = STAT_NAMES[k];
    if (name && v) into[name] = (into[name] ?? 0) + v;
  }
  return into;
}

// An item as the site shows it (WowItem in src/lib/wowDb.ts).
function shown(r, describe) {
  // scalingOptions keys are level tiers; the highest is the one shown.
  const tiers = Object.values(r.scalingOptions ?? {});
  const top = tiers[tiers.length - 1];
  const stats = namedStats(namedStats({}, top?.stats), r.stats);
  return {
    id: r.id,
    name: r.name,
    ...(r.icon ? { icon: r.icon } : {}),
    type: r.type,
    armorType: r.armorType ?? 0,
    phase: r.phase ?? 1,
    quality: r.quality,
    ...(r.classAllowlist ? { classAllowlist: r.classAllowlist } : {}),
    ...(r.setName ? { setName: r.setName, setId: r.setId } : {}),
    ilvl: top?.ilvl ?? 0,
    stats,
    ...(r.reqLvl ? { reqLvl: r.reqLvl } : {}),
    ...(r.handType ? { handType: r.handType } : {}),
    // What kind of weapon (who can use it), and its damage per second.
    ...(r.weaponType ? { weaponType: r.weaponType } : {}),
    ...(r.rangedWeaponType ? { rangedWeaponType: r.rangedWeaponType } : {}),
    ...(top?.weaponDamageMax && r.weaponSpeed ? { dps: Math.round(((top.weaponDamageMin + top.weaponDamageMax) / 2 / r.weaponSpeed) * 10) / 10 } : {}),
    ...(r.factionRestriction ? { faction: r.factionRestriction } : {}),
    sources: (r.sources ?? []).map(describe),
  };
}

/**
 * Writes the pieces into `dir` (the version's folder) and returns their sizes,
 * and `hash`: a short hash of their contents (wowsims.json's `data`).
 */
export function splitDb(db, dir) {
  contents = createHash('sha256');
  for (const sub of ['index', 'items']) {
    rmSync(path.join(dir, sub), { recursive: true, force: true });
    mkdirSync(path.join(dir, sub), { recursive: true });
  }
  const describe = sourceDescriber(db);

  const byType = new Map();
  // Each raid, and the latest content phase of its items (Naxxramas: 2, not out yet).
  const raidPhases = new Map();
  const buffNames = {};
  let itemBytes = 0;
  for (const r of db.items) {
    const item = shown(r, describe);
    for (const s of item.sources) if (s.kind === 'raid' && s.zoneId) raidPhases.set(s.zoneId, Math.max(raidPhases.get(s.zoneId) ?? 1, item.phase));
    // Item-granted auras are named only on their item.
    for (const e of r.itemEffects ?? []) if (e.buffId && e.buffName) buffNames[e.buffId] = e.buffName.replace(/\s*\(\d+\)$/, '');
    // The engine's row: everything but where it drops.
    const { sources: _, ...sim } = r;
    const json = JSON.stringify({ item, sim });
    contents.update(json);
    itemBytes += json.length;
    writeFileSync(path.join(dir, 'items', `${r.id}.json`), json);
    // Untyped rows (no slot) are never offered in a search.
    if (!r.type) continue;
    if (!byType.has(r.type)) byType.set(r.type, []);
    byType.get(r.type).push(item);
  }

  const sizes = { 'core.json': 0, 'index/*.json': 0 };
  for (const [type, items] of byType) sizes['index/*.json'] += writeCompressed(path.join(dir, 'index', `${type}.json`), items);

  sizes['core.json'] = writeCompressed(path.join(dir, 'core.json'), {
    enchants: db.enchants,
    // As the engine takes them; every consumable's icon is in itemIcons.
    consumables: db.consumables,
    itemIcons: db.itemIcons,
    spellIcons: db.spellIcons,
    itemEffectRandPropPoints: db.itemEffectRandPropPoints ?? [],
    raids: (db.zones ?? [])
      .filter(z => raidPhases.has(z.id))
      .map(z => ({ id: z.id, name: z.name, phase: raidPhases.get(z.id) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    buffNames,
  });
  return { sizes: { ...sizes, [`items/*.json (${db.items.length}, uncompressed)`]: itemBytes }, hash: contents.digest('hex').slice(0, 10) };
}

/** wowsims' item database at a release tag. */
export async function fetchDb(version) {
  const url = `https://raw.githubusercontent.com/wowsims/forever/${version}/assets/database/db.json`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

export function printSizes(sizes) {
  for (const [name, n] of Object.entries(sizes)) console.log(`  ${name.padEnd(34)} ${(n / 1e3).toFixed(1)} kB`);
}

// Run alone: split the current snapshot's database again.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = path.join(ROOT, 'src/data/wowsims.json');
  const release = JSON.parse(readFileSync(file, 'utf8'));
  const { sizes, hash } = splitDb(await fetchDb(release.version), path.join(ROOT, 'public/wowsims', release.version));
  writeFileSync(file, JSON.stringify({ ...release, data: hash }, null, 2) + '\n');
  printSizes(sizes);
  console.log(`  data ${hash}`);
}
