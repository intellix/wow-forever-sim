// Pulls every spec's presets (rotations, gear sets, talents and defaults)
// out of the live wowsims.com/forever bundle into src/data/specs: index.json
// holds each spec's default settings, <Spec>.json its preset lists.
// The site compiles its SIML and JSON presets into plain object literals, so
// they are read straight from the parsed chunks; nothing is executed.
//
//   node scripts/extract-presets.mjs [--raw <dir>]   # --raw also keeps what was read
//
// Identifiers are followed across chunk imports. An enum member (Race.RaceOrc)
// becomes its protojson name ("RaceOrc"). Anything else the bundle computes
// at runtime comes out as { $expr: '<source>' }.

import { parse } from 'acorn';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = 'https://www.wowsims.com/forever/';
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/data/specs');
// The item files of the snapshot the site serves (scripts/split-db.mjs).
const { version: VERSION } = JSON.parse(readFileSync(new URL('../src/data/wowsims.json', import.meta.url), 'utf8'));
const ITEMS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), `../public/wowsims/${VERSION}/items`);
const RAW = process.argv.includes('--raw') ? process.argv[process.argv.indexOf('--raw') + 1] : undefined;

const text = async url => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.text();
};

// Any spec page loads the shared entry, which lists every spec chunk.
const page = await text(`${SITE}mage/dps/`);
const entry = /src="\/forever\/(bundle\/[^"]+\.entry\.js)"/.exec(page)?.[1];
if (!entry) throw new Error('No spec entry script on the page');
const entrySrc = await text(SITE + entry);
const specChunks = [...new Set(entrySrc.match(/bundle\/spec-[\w-]+\.chunk\.js/g))];

// Modules by bundle path ("bundle/x.js"), parsed once.
const modules = new Map();
async function load(file) {
  if (modules.has(file)) return modules.get(file);
  const src = file === entry ? entrySrc : await text(SITE + file);
  const ast = parse(src, { ecmaVersion: 'latest', sourceType: 'module' });
  const mod = { file, src, ast, decls: new Map(), imports: new Map(), exports: new Map(), memo: new Map() };
  modules.set(file, mod);
  for (const node of ast.body) {
    if (node.type === 'VariableDeclaration') {
      for (const v of node.declarations) if (v.id.type === 'Identifier' && v.init) mod.decls.set(v.id.name, v.init);
    } else if (node.type === 'ImportDeclaration') {
      const from = path.posix.join(path.posix.dirname(file), node.source.value);
      for (const s of node.specifiers) mod.imports.set(s.local.name, { from, name: s.imported?.name ?? 'default' });
    } else if (node.type === 'ExportNamedDeclaration' && !node.source) {
      for (const s of node.specifiers) mod.exports.set(s.exported.name, s.local.name);
    }
  }
  // Load what it imports up front, so evaluation can stay synchronous.
  for (const { from } of mod.imports.values()) await load(from);
  return mod;
}

const isEnumMember = name => /^[A-Z][A-Za-z0-9]*$/.test(name);

// Reads a literal expression in mod; anything computed becomes { $expr }.
function ev(mod, n) {
  const expr = () => ({ $expr: mod.src.slice(n.start, n.end).slice(0, 200) });
  switch (n.type) {
    case 'Literal':
      return n.value;
    case 'TemplateLiteral':
      return n.expressions.length ? expr() : n.quasis[0].value.cooked;
    case 'UnaryExpression': {
      const v = ev(mod, n.argument);
      if (typeof v === 'object' && v) return expr();
      return n.operator === '-' ? -v : n.operator === '!' ? !v : n.operator === 'void' ? undefined : expr();
    }
    case 'BinaryExpression': {
      const [a, b] = [ev(mod, n.left), ev(mod, n.right)];
      if (typeof a !== 'number' || typeof b !== 'number') return expr();
      return n.operator === '*' ? a * b : n.operator === '/' ? a / b : n.operator === '+' ? a + b : n.operator === '-' ? a - b : expr();
    }
    case 'ArrayExpression':
      return n.elements.flatMap(e => (!e ? [null] : e.type === 'SpreadElement' ? [].concat(ev(mod, e.argument)) : [ev(mod, e)]));
    case 'ObjectExpression': {
      const o = {};
      for (const p of n.properties) {
        if (p.type === 'SpreadElement') Object.assign(o, ev(mod, p.argument));
        else if (!p.computed) o[p.key.type === 'Identifier' ? p.key.name : p.key.value] = ev(mod, p.value);
        else return expr();
      }
      return o;
    }
    case 'Identifier':
      return resolve(mod, n.name) ?? expr();
    case 'MemberExpression': {
      if (n.computed) return expr();
      const obj = ev(mod, n.object);
      const key = n.property.name;
      if (obj && typeof obj === 'object' && !obj.$expr && key in obj) return obj[key];
      // Message enums compile to objects the bundle builds at runtime.
      return isEnumMember(key) ? key : expr();
    }
    case 'CallExpression': {
      // The bundler writes big JSON as JSON.parse(`...`).
      if (mod.src.slice(n.callee.start, n.callee.end) === 'JSON.parse' && n.arguments.length === 1) {
        const s = ev(mod, n.arguments[0]);
        return typeof s === 'string' ? JSON.parse(s) : expr();
      }
      // Message.create({...}) and Message.fromJson({...}) keep their literal.
      if (n.callee.type === 'MemberExpression' && ['create', 'fromJson', 'fromPartial'].includes(n.callee.property.name) && n.arguments.length <= 1) {
        return n.arguments.length ? ev(mod, n.arguments[0]) : {};
      }
      // A preset maker, f(`Name`, value): read as the preset it returns, so
      // defaults that pick one (Talents.data, Gear.gear) find its value.
      const name = stringArg(n.arguments[0]);
      const value = name !== undefined && n.arguments[1] && !isSpecRef(n.arguments[1]) ? ev(mod, n.arguments[1]) : undefined;
      if (value && typeof value === 'object' && !value.$expr) return { name, data: value, gear: value, rotation: { rotation: value } };
      return expr();
    }
    default:
      return expr();
  }
}

function resolve(mod, name) {
  if (mod.decls.has(name)) {
    if (!mod.memo.has(name)) {
      mod.memo.set(name, undefined); // cycle guard
      mod.memo.set(name, ev(mod, mod.decls.get(name)));
    }
    return mod.memo.get(name);
  }
  const imp = mod.imports.get(name);
  const other = imp && modules.get(imp.from);
  const local = other?.exports.get(imp.name);
  return local ? resolve(other, local) : undefined;
}

function walk(node, visit) {
  if (!node || typeof node.type !== 'string') return;
  visit(node);
  for (const key of Object.keys(node)) {
    const v = node[key];
    if (Array.isArray(v)) v.forEach(c => walk(c, visit));
    else if (v && typeof v.type === 'string') walk(v, visit);
  }
}

const stringArg = a =>
  a?.type === 'TemplateLiteral' && !a.expressions.length ? a.quasis[0].value.cooked : a?.type === 'Literal' && typeof a.value === 'string' ? a.value : undefined;
const isSpecRef = a => a?.type === 'MemberExpression' && /^Spec[A-Z]/.test(a.property.name ?? '');

// --- Normalizing: one shape for every spec, whether its presets were SIML
// (a full IndividualSimSettings) or TypeScript (the spec config's defaults).

const CONSUME_KEYS = ['flaskId', 'foodId', 'conjuredId', 'explosiveId', 'mhImbueId', 'ohImbueId', 'mhWeaponImbueId', 'ohWeaponImbueId', 'elixirIds', 'extraIds', 'resourcePotId', 'defensivePotId', 'offensivePotId'];
const PLAYER_KEYS = ['race', 'profession1', 'profession2', 'distanceFromTarget', 'reactionTimeMs', 'reactionTimeMaxMs', 'channelClipDelayMs', 'channelClipDelayMaxMs', 'inFrontOfTarget', 'healingModel'];
const TRISTATE = { TristateEffectMissing: 0, TristateEffectRegular: 1, TristateEffectImproved: 2 };

// The APL preset each spec's built-in rotation plays with its default
// settings (the spec config's simpleRotation in the bundle). Dps Warrior
// picks by talents, which the app does too.
const SIMPLE_PICKS = {
  SpecHunter: 'Melee Weave (Max)', // playstyle Weave
  SpecRogue: 'Direct APL',
  SpecRetributionPaladin: 'Default',
};

const isExpr = v => v && typeof v === 'object' && '$expr' in v;
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o?.[k] !== undefined && !isExpr(o[k])).map(k => [k, o[k]]));
// Buff records, with tristate enum names as the numbers the app's toggles use.
const buffs = o => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => !isExpr(v)).map(([k, v]) => [k, TRISTATE[v] ?? v]));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const gearItems = g => (g.items ?? []).map(e => (e?.id ? { id: e.id, ...(e.enchant ? { enchant: e.enchant } : {}) } : null));
// A set at a glance, for the preset menu without loading its items: its
// weapon's (else first item's) icon, and its average item level.
function gearSummary(items) {
  const shown = items.flatMap(e => {
    try {
      return e ? [JSON.parse(readFileSync(path.join(ITEMS, `${e.id}.json`), 'utf8')).item] : [null];
    } catch {
      return [null];
    }
  });
  const icon = (shown[14] ?? shown[0] ?? shown.find(Boolean))?.icon;
  const levels = shown.flatMap(i => (i?.ilvl ? [i.ilvl] : []));
  return { ...(icon ? { icon } : {}), ...(levels.length ? { ilvl: Math.round(levels.reduce((a, b) => a + b, 0) / levels.length) } : {}) };
}

function normalize(spec, ts, presets) {
  const siml = presets.find(p => p.defaults)?.value;
  const player = siml?.player;
  const kind = v => (v.type && /^Type/.test(v.type) ? 'rotation' : Array.isArray(v.items) ? 'gear' : typeof v.talentsString === 'string' ? 'talents' : v.player ? 'build' : 'other');
  const of = k => presets.filter(p => !p.defaults && kind(p.value) === k);

  // Gear sets; a group (Fire, Turret…) tells same-named sets apart.
  const gear = [];
  for (const p of of('gear')) {
    const group = p.extra?.[0]?.group;
    const items = gearItems(p.value);
    if (!p.extra?.[0]?.devOnly && !gear.some(g => same(g.items, items))) gear.push({ name: p.name, ...(group ? { group } : {}), items, ...gearSummary(items) });
  }

  // Rotations: the default first, then the named presets and builds' own.
  const rotations = [];
  const addRotation = (name, rotation) => {
    if (rotation && !rotations.some(r => r.name === name || same(r.rotation, rotation))) rotations.push({ name, rotation });
  };
  const named = of('rotation');
  const builds = of('build');
  // A built-in (TypeSimple) default runs only through the site's own JS,
  // which picks one of the spec's APL presets and sets its variables; the
  // engine runs it as no rotation at all. So such a spec defaults to the
  // preset that JS picks for its default settings.
  const aplDefault = player?.rotation?.type === 'TypeAPL' ? player.rotation : ts.aplRotation && !isExpr(ts.aplRotation) ? ts.aplRotation : undefined;
  if (aplDefault) addRotation(named.find(p => same(p.value, aplDefault))?.name ?? 'Default', aplDefault);
  else if (SIMPLE_PICKS[spec]) {
    const pick = named.find(p => p.name === SIMPLE_PICKS[spec]);
    if (!pick) throw new Error(`${spec}: no preset named ${SIMPLE_PICKS[spec]} for its built-in rotation`);
    addRotation(pick.name, pick.value);
  }
  for (const p of named) addRotation(p.name, p.value);
  for (const b of builds) if (b.value.player.rotation?.type === 'TypeAPL') addRotation(b.name, b.value.player.rotation);

  // Talents: the named presets, then builds that bring their own. Each
  // keeps the rotation its build plays, so picking talents can pick that.
  const talents = [];
  const rotationNamed = r => rotations.find(x => same(x.rotation, r))?.name;
  const addTalents = (name, str, rotation) => {
    if (!str) return;
    const known = talents.find(t => t.talents === str);
    if (known) known.rotation ??= rotation;
    else talents.push({ name, talents: str, ...(rotation ? { rotation } : {}) });
  };
  for (const p of of('talents')) addTalents(p.name, p.value.talentsString);
  for (const b of builds) addTalents(b.name, b.value.player.talentsString, b.value.player.rotation && rotationNamed(b.value.player.rotation));
  for (const p of presets) {
    const t = p.value?.talents?.data?.talentsString;
    const r = p.value?.rotation?.name;
    if (t) addTalents(p.name, t, rotations.some(x => x.name === r) ? r : undefined);
  }
  const defaultTalents = player?.talentsString ?? ts.talents?.talentsString ?? ts.talents?.player?.talentsString;
  addTalents('Default', defaultTalents);
  for (const t of talents) if (!t.rotation && rotations.some(r => r.name === t.name)) t.rotation = t.name;

  const other = ts.other ?? {};
  const consumables = pick(player?.consumables ?? ts.consumables, CONSUME_KEYS);
  const settings = {
    consumables,
    raidBuffs: buffs(siml ? siml.raidBuffs : ts.raidBuffs),
    partyBuffs: buffs(siml ? siml.partyBuffs : ts.partyBuffs),
    individualBuffs: buffs(siml ? player.buffs : ts.individualBuffs),
    debuffs: buffs(siml ? siml.debuffs : ts.debuffs),
    player: siml
      ? pick(player, PLAYER_KEYS)
      : pick(
          {
            ...other,
            reactionTimeMs: other.reactionTime,
            reactionTimeMaxMs: other.reactionTimeMax,
            channelClipDelayMs: other.channelClipDelay,
            channelClipDelayMaxMs: other.channelClipDelayMax,
          },
          PLAYER_KEYS,
        ),
    specOptions: (siml ? Object.values(player).find(v => v && typeof v === 'object' && 'options' in v)?.options : ts.specOptions) ?? {},
    tanks: !!siml?.tanks?.length,
    // Some specs sim against a mob type their talents care about (Hunter: dragonkin).
    ...(siml?.encounter?.targets?.[0]?.mobType ? { mobType: siml.encounter.targets[0].mobType } : {}),
    talents: defaultTalents ?? talents[0]?.talents ?? '',
    rotation: rotations[0]?.name,
  };
  return { settings, lists: { gear, talents, rotations } };
}

mkdirSync(OUT, { recursive: true });
if (RAW) mkdirSync(RAW, { recursive: true });
const index = {};
let encounter;
for (const chunk of specChunks) {
  const mod = await load(chunk);
  const presets = [];
  let defaults;
  walk(mod.ast, n => {
    // The spec config's defaults: { gear, consumables, specOptions, ... }.
    if (n.type === 'Property' && !n.computed && n.key.name === 'defaults' && n.value.type === 'ObjectExpression') {
      defaults = ev(mod, n.value);
    }
    if (n.type !== 'CallExpression' || n.arguments.length < 2) return;
    // SIML defaults: f(Spec.X, {player: ...}).
    if (n.arguments.length === 2 && isSpecRef(n.arguments[0])) {
      const value = ev(mod, n.arguments[1]);
      if (value?.player) presets.push({ name: 'Defaults', value, defaults: true });
      return;
    }
    // Preset makers: f(`Name`, value, ...); build makers take the spec second.
    const name = stringArg(n.arguments[0]);
    if (name === undefined) return;
    const valueNode = isSpecRef(n.arguments[1]) ? n.arguments[2] : n.arguments[1];
    const value = valueNode && ev(mod, valueNode);
    if (value && typeof value === 'object' && !value.$expr) presets.push({ name, value, extra: n.arguments.slice(isSpecRef(n.arguments[1]) ? 3 : 2).map(a => ev(mod, a)) });
  });
  // A chunk names many specs in passing; its own is the one it names most.
  const counts = {};
  for (const m of mod.src.matchAll(/\.(Spec[A-Z]\w+)\b/g)) counts[m[1]] = (counts[m[1]] ?? 0) + 1;
  const spec = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Unknown';
  if (RAW) writeFileSync(path.join(RAW, `${spec}.json`), JSON.stringify({ source: SITE + chunk, spec, defaults, presets }, null, 1) + '\n');
  const { settings, lists } = normalize(spec, defaults ?? {}, presets);
  // The site's default encounter: the one a spec without its own mob type uses.
  const siml = presets.find(p => p.defaults)?.value;
  if (!encounter && siml?.encounter?.targets?.length === 1 && !siml.encounter.targets[0].mobType) {
    const { duration: _d, durationVariation: _v, ...rest } = siml.encounter;
    encounter = rest;
  }
  index[spec] = settings;
  writeFileSync(path.join(OUT, `${spec}.json`), JSON.stringify(lists) + '\n');
  console.log(`${spec.padEnd(26)} ${lists.talents.length} talents, ${lists.gear.length} gear sets, ${lists.rotations.length} rotations`);
}
if (!encounter) throw new Error('No default encounter found');
writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({ source: SITE + entry, encounter, specs: index }, null, 1) + '\n');
