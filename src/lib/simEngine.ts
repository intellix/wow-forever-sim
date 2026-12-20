// Runs simulations on the official wowsims/forever engine: the project's
// compiled WASM binary, executed in a pool of web workers. Requests and
// responses are plain JSON in protojson field naming.
//
// A run is split into small fixed blocks of iterations, each with its own
// seed, handed out to whichever worker is free — like the upstream site, this
// uses several cores and reports progress often. Blocks and seeds depend only
// on the iteration count, so the same setup gives the same DPS on any machine.
//
// Seeds are hashed from the block index: the engine's random streams for
// consecutive seeds are correlated (30 blocks seeded 12345, 12346, … averaged
// 629 DPS against a true ~636, with far too little spread between blocks).

import type { BuildConfig } from './types';
import { buildRaidSimRequest, type EngineSimOptions } from './simRequest';
import { computeBuildStats } from './statsEngine';
import wowsims from '~/data/wowsims.json';
import { encounterKey, encounterLabel } from './runs';
import type { EngineWorkerMessage, EngineWorkerReply } from './simWorker';

// The wowsims engine, served by this site at a fixed version (scripts/sync-wowsims.mjs).
const ENGINE_WASM_URL = `/wowsims/${wowsims.version}/lib.wasm`;
// splitmix32-style hash: unrelated, non-zero seeds for neighbouring blocks.
function blockSeed(index: number): number {
  let z = (0x9e3779b9 * (index + 1)) >>> 0;
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
  return (z ^ (z >>> 16)) >>> 0 || 1;
}
// About 40 progress steps per run, but never blocks so small that the
// engine's fixed per-call setup (~25 ms) dominates.
const TARGET_BLOCKS = 40;
const MIN_BLOCK_ITERATIONS = 100;

// How precisely to simulate. What to simulate (fight length, target, buffs…)
// is the build's own simSettings.
export interface SimOptions {
  iterations: number;
}

export const DEFAULT_SIM_OPTIONS: SimOptions = {
  iterations: 3000,
};

// A single cast/ability row in the fight breakdown (from the engine's
// player.actions[] metrics).
export interface ActionRow {
  spellId?: number;
  otherId?: string;
  itemId?: number;
  /** Tells apart rows of one spell, e.g. Pyroblast's hit and its DoT. */
  tag?: number;
  /** The pet that did it (Imp, Wolf…); absent for the player's own. */
  pet?: string;
  isMelee?: boolean;
  isPassive?: boolean;
  /** The engine's school bit flags (game values: 4 fire, 16 frost, 64 arcane…). */
  spellSchool?: number;
  // All per fight (iteration) averages:
  casts: number;
  /** Hit attempts: what crit % is out of (casts for a DoT that only ticks). */
  hits: number;
  crits: number;
  misses: number;
  damage: number;
  landedHits?: number;
  landedTicks?: number;
  critTicks?: number;
  tickDamage?: number;
  /** Time spent casting it, in ms. */
  castTimeMs?: number;
  /** Casts the rotation chose (not procs), for APM. */
  manualCasts?: number;
}

/** A buff or debuff: average seconds up per fight and times applied. */
export interface AuraRow {
  spellId?: number;
  itemId?: number;
  tag?: number;
  uptime: number;
  procs: number;
}

/** A mana source or spend, per fight. */
export interface ResourceRow {
  spellId?: number;
  itemId?: number;
  otherId?: string;
  tag?: number;
  type: string;
  events: number;
  gain: number;
  actualGain: number;
}

export interface SimResult {
  dps: number;
  dpsLow: number;
  dpsHigh: number;
  iterations: number;
  stats: Record<string, number>;
  // Fight breakdown, all averages per fight (iteration):
  totalDamage: number;
  actions: ActionRow[]; // sorted by damage desc
  secondsOom: number; // avg seconds spent out of mana per fight
  timeToOom: number | null; // avg time until mana first runs out (null: never OOM)
  manaSpent: number;
  manaGained: number;
  /** The encounter simulated (see runs.ts); absent on results saved before it existed. */
  encounter?: { key: string; label: string };
  // Richer results (absent on results saved before they existed):
  /** Average fight length in seconds. */
  duration?: number;
  /** DPS distribution: bucket (DPS, rounded down to 5) → iterations. */
  histogram?: Record<string, number>;
  auras?: AuraRow[];
  /** Auras on the target (debuffs, DoTs). */
  targetAuras?: AuraRow[];
  resources?: ResourceRow[];
  /** The engine's log of fight #1, for the timeline and combat log. Not saved. */
  log?: { text: string; duration: number };
}

export interface SimProgress {
  /** 'loading' while the engine downloads and starts (first run only). */
  phase: 'loading' | 'running';
  iterationsDone: number;
  totalIterations: number;
  partialDps: number | null; // null until the first block finishes
}

// ---------------------------------------------------------------------------
// Worker pool
// ---------------------------------------------------------------------------

// Half the cores, capped: each worker holds its own engine instance (~45 MB),
// and the upstream site picks a similar default.
const poolSize = () => Math.min(6, Math.max(1, Math.floor((navigator.hardwareConcurrency || 2) / 2)));

// Downloads, decompresses and compiles the engine once; every worker
// instantiates the same compiled module.
async function compileEngine(): Promise<WebAssembly.Module> {
  const response = await fetch(ENGINE_WASM_URL);
  // Served decompressed by the browser (Content-Encoding) as application/wasm:
  // compiled while it downloads.
  if (response.ok && response.headers.get('Content-Type')?.startsWith('application/wasm')) {
    return WebAssembly.compileStreaming(response);
  }
  if (!response.ok || !response.body) throw new Error(`Engine download failed (HTTP ${response.status})`);
  // The module ships gzipped; decompress it ourselves when the server did not
  // already do so via Content-Encoding.
  let bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Response(bytes).body!.pipeThrough(new DecompressionStream('gzip') as unknown as TransformStream<Uint8Array, Uint8Array>);
    bytes = new Uint8Array(await new Response(stream as unknown as ReadableStream).arrayBuffer());
  }
  return WebAssembly.compile(bytes);
}

function startWorker(module: WebAssembly.Module): Promise<Worker> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./simWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<EngineWorkerReply>) => {
      worker.onmessage = null;
      worker.onerror = null;
      if (event.data.type === 'ready') resolve(worker);
      else reject(new Error(event.data.type === 'error' ? event.data.error : 'Engine failed to start'));
    };
    worker.onerror = e => reject(new Error(e.message || 'Engine failed to start'));
    worker.postMessage({ type: 'init', module } satisfies EngineWorkerMessage);
  });
}

let pool: Promise<Worker[]> | null = null;
let poolReady = false;
// Workers not running anything, and requests waiting for one. A worker runs
// one request at a time; holding it per request (not per run) lets a quick
// stats request slip in between a simulation's blocks.
const idle: Worker[] = [];
const waiting: Array<(worker: Worker) => void> = [];

function getPool(): Promise<Worker[]> {
  if (!pool) {
    pool = compileEngine().then(module => Promise.all(Array.from({ length: poolSize() }, () => startWorker(module))));
    pool.then(
      workers => {
        poolReady = true;
        workers.forEach(release);
      },
      () => (pool = null), // let the next run retry
    );
  }
  return pool;
}

async function acquire(): Promise<Worker> {
  await getPool();
  return idle.pop() ?? new Promise(resolve => waiting.push(resolve));
}

function release(worker: Worker) {
  const next = waiting.shift();
  if (next) next(worker);
  else idle.push(worker);
}

/** Runs one request on the next free worker. */
async function runOnPool(type: 'sim' | 'stats', request: unknown): Promise<any> {
  const worker = await acquire();
  try {
    return await runOn(worker, type, request);
  } finally {
    release(worker);
  }
}

/** Starts the engine in the background so the first Simulate doesn't wait for it. */
export function warmEngine(): void {
  getPool().catch(() => undefined);
}

/** Resolves once the engine is loaded and its workers started: before timing a run, so the timing is the run's alone. */
export const engineReady = (): Promise<void> => getPool().then(() => undefined);

// One request on one worker; a worker only ever runs one request at a time.
function runOn(worker: Worker, type: 'sim' | 'stats', request: unknown): Promise<any> {
  return new Promise((resolve, reject) => {
    worker.onmessage = (event: MessageEvent<EngineWorkerReply>) => {
      worker.onmessage = null;
      worker.onerror = null;
      if (event.data.type === 'result') resolve(event.data.result);
      else reject(new Error(event.data.type === 'error' ? event.data.error : 'Simulation failed'));
    };
    worker.onerror = e => {
      worker.onmessage = null;
      worker.onerror = null;
      reject(new Error(e.message || 'Simulation failed'));
    };
    worker.postMessage({ type, request } satisfies EngineWorkerMessage);
  });
}

// ---------------------------------------------------------------------------
// Reading results
// ---------------------------------------------------------------------------

interface PlayerMetrics {
  dps?: { avg?: number; stdev?: number; hist?: Record<string, number> };
  secondsOomAvg?: { avg?: number };
  tto?: { avg?: number };
  actions?: Array<Record<string, any>>;
  auras?: Array<Record<string, any>>;
  resources?: Array<Record<string, any>>;
  /** Pets and guardians; the player's DPS includes theirs. */
  pets?: Array<PlayerMetrics & { name?: string }>;
}

function playerMetrics(result: any): PlayerMetrics | null {
  const raid = result?.raidMetrics;
  return raid?.parties?.[0]?.players?.[0] ?? raid ?? null;
}

const idKey = (id: Record<string, any> = {}) => `${id.spellId ?? ''}|${id.otherId ?? ''}|${id.itemId ?? ''}|${id.tag ?? ''}`;

// Action totals over the call's iterations, summed across targets. Read as
// the upstream UI does: `damage` is the whole total (critDamage and
// tickDamage are parts of it), `hits` are the non-crit hits, and crit % is out
// of every attempt that could land.
function extractActions(p: PlayerMetrics, pet?: string): ActionRow[] {
  const rows: ActionRow[] = [];
  for (const a of p.actions ?? []) {
    const id = a?.id ?? {};
    const row: ActionRow = {
      spellId: id.spellId,
      otherId: id.otherId,
      itemId: id.itemId,
      tag: id.tag,
      ...(pet ? { pet } : {}),
      isMelee: a.isMelee,
      isPassive: a.isPassive || undefined,
      spellSchool: a.spellSchool,
      casts: 0,
      hits: 0,
      crits: 0,
      misses: 0,
      damage: 0,
      landedHits: 0,
      landedTicks: 0,
      critTicks: 0,
      tickDamage: 0,
      castTimeMs: 0,
      manualCasts: 0,
    };
    for (const t of (a?.targets ?? []) as Array<Record<string, any>>) {
      const landedHits = (t.hits ?? 0) + (t.crits ?? 0) + (t.blocks ?? 0) + (t.blockedCrits ?? 0) + (t.glances ?? 0) + (t.crushes ?? 0);
      const landedTicks = (t.ticks ?? 0) + (t.critTicks ?? 0);
      const failed = (t.misses ?? 0) + (t.dodges ?? 0) + (t.parries ?? 0);
      row.casts += t.casts ?? 0;
      row.hits += landedHits === 0 && landedTicks > 0 ? (t.casts ?? 0) : failed + landedHits;
      row.crits += t.crits ?? 0;
      row.misses += failed;
      row.damage += t.damage ?? 0;
      row.landedHits! += landedHits;
      row.landedTicks! += landedTicks;
      row.critTicks! += t.critTicks ?? 0;
      row.tickDamage! += t.tickDamage ?? 0;
      row.castTimeMs! += t.castTimeMs ?? 0;
      row.manualCasts! += t.manualCasts ?? 0;
    }
    // Skip zero-activity rows (the engine emits placeholder entries).
    if (!row.casts && !row.damage) continue;
    rows.push(row);
  }
  // Pets' damage counts toward the player's DPS, so their rows belong in the breakdown.
  if (!pet) for (const pp of p.pets ?? []) rows.push(...extractActions(pp, pp.name || 'Pet'));
  return rows;
}

function extractMana(p: PlayerMetrics): { spent: number; gained: number } {
  let spent = 0;
  let gained = 0;
  for (const r of p.resources ?? []) {
    if (r?.type !== 'ResourceTypeMana') continue;
    // One row per mana source/spend event; negative gain = spend.
    const g = typeof r.gain === 'number' ? r.gain : 0;
    const ag = typeof r.actualGain === 'number' ? r.actualGain : g;
    if (g > 0) gained += ag > 0 ? ag : g;
    else if (g < 0) spent += -g;
  }
  return { spent, gained };
}

const toAura = (a: Record<string, any>): AuraRow => ({
  spellId: a.id?.spellId,
  itemId: a.id?.itemId,
  tag: a.id?.tag || undefined,
  uptime: a.uptimeSecondsAvg ?? 0,
  procs: a.procsAvg ?? 0,
});

// What one block contributes; all values are averages per fight (iteration).
interface BlockSummary {
  n: number;
  dps: number;
  stdev: number;
  duration: number;
  histogram: Record<string, number>;
  actions: ActionRow[];
  auras: AuraRow[];
  targetAuras: AuraRow[];
  resources: ResourceRow[];
  secondsOom: number;
  timeToOom: number | null;
  manaSpent: number;
  manaGained: number;
  log?: { text: string; duration: number };
}

const ACTION_COUNTS = ['casts', 'hits', 'crits', 'misses', 'damage', 'landedHits', 'landedTicks', 'critTicks', 'tickDamage', 'castTimeMs', 'manualCasts'] as const;

/**
 * An item wowsims' database gives an effect their engine doesn't have (an
 * on-use trinket, say): any run with it equipped fails.
 */
export class UnsupportedItemError extends Error {
  constructor(readonly itemId: number) {
    super(`Item ${itemId} can't be simulated: wowsims' engine doesn't have its effect yet.`);
    this.name = 'UnsupportedItemError';
  }
}

/** The engine's error as one to show: its own words, without the Go stack trace (for wowsims' developers). */
function engineError(message: string): Error {
  const unsupported = /No effects data for item with ID: (\d+)/.exec(message);
  if (unsupported) return new UnsupportedItemError(Number(unsupported[1]));
  return new Error(`Simulation error: ${message.split(/\s*Stack Trace:/)[0].trim()}`);
}

/** A failed run's message, with the item's name when it's an item the engine can't simulate. */
export function simErrorMessage(e: unknown, nameOf?: (id: number) => string | undefined): string {
  if (e instanceof UnsupportedItemError) {
    return `${nameOf?.(e.itemId) ?? `Item ${e.itemId}`} can't be simulated: wowsims' engine doesn't have its effect yet. Take it off to simulate.`;
  }
  return e instanceof Error ? e.message : String(e);
}

function summarize(result: any, n: number): BlockSummary {
  if (result?.error?.message) throw engineError(result.error.message);
  const p = playerMetrics(result);
  // No DPS is an answer too: a rotation of no rules casts nothing.
  if (!p) throw new Error('Simulation returned no player.');
  const dps = p.dps?.avg ?? 0;
  const mana = extractMana(p);
  // The engine reports action and resource metrics as totals over all of the
  // call's iterations; uptimes, OOM time and time-to-OOM are already averages.
  const perFight = (total: number) => total / n;
  return {
    n,
    dps,
    stdev: p.dps?.stdev ?? 0,
    duration: result?.avgIterationDuration ?? 0,
    histogram: p.dps?.hist ?? {},
    actions: extractActions(p).map(a => {
      const row = { ...a };
      for (const k of ACTION_COUNTS) row[k] = perFight(a[k] ?? 0);
      return row;
    }),
    auras: (p.auras ?? []).map(toAura),
    targetAuras: (result?.encounterMetrics?.targets?.[0]?.auras ?? []).map(toAura),
    resources: (p.resources ?? []).map(r => ({
      spellId: r.id?.spellId,
      itemId: r.id?.itemId,
      otherId: r.id?.otherId,
      tag: r.id?.tag || undefined,
      type: r.type,
      events: perFight(r.events ?? 0),
      gain: perFight(r.gain ?? 0),
      actualGain: perFight(r.actualGain ?? r.gain ?? 0),
    })),
    secondsOom: p.secondsOomAvg?.avg ?? 0,
    timeToOom: p.tto?.avg ?? null,
    manaSpent: perFight(mana.spent),
    manaGained: perFight(mana.gained),
    ...(result?.logs ? { log: { text: result.logs as string, duration: result.firstIterationDuration ?? 0 } } : {}),
  };
}

const weighted = (blocks: BlockSummary[], value: (b: BlockSummary) => number) =>
  blocks.reduce((sum, b) => sum + value(b) * b.n, 0) / blocks.reduce((sum, b) => sum + b.n, 0);

// Weighted per-fight averages of keyed rows (actions, auras, resources).
function mergeRows<T extends object>(blocks: BlockSummary[], pick: (b: BlockSummary) => T[], key: (row: T) => string, fields: ReadonlyArray<keyof T>): T[] {
  const n = blocks.reduce((sum, b) => sum + b.n, 0);
  const rows = new Map<string, T>();
  for (const b of blocks) {
    for (const r of pick(b)) {
      const k = key(r);
      const row = rows.get(k) ?? ({ ...r, ...Object.fromEntries(fields.map(f => [f, 0])) } as T);
      for (const f of fields) (row[f] as number) += ((r[f] as number) ?? 0) * (b.n / n);
      rows.set(k, row);
    }
  }
  return [...rows.values()];
}

// Merges blocks (in block order, so the sums are the same on every machine)
// into one result, as if the engine had run all iterations at once.
function mergeBlocks(blocks: BlockSummary[]) {
  const n = blocks.reduce((sum, b) => sum + b.n, 0);
  const dps = weighted(blocks, b => b.dps);
  // 95% CI from the spread of the block means. The engine's own per-call
  // stdev understates it: iterations within one call share some randomness.
  const k = blocks.length;
  const ci =
    k > 1
      ? 1.96 * Math.sqrt((blocks.reduce((sum, b) => sum + (b.n / n) ** 2 * (b.dps - dps) ** 2, 0) * k) / (k - 1))
      : (1.96 * blocks[0].stdev) / Math.sqrt(n);

  const actions = mergeRows<ActionRow>(blocks, b => b.actions, r => `${idKey(r as Record<string, any>)}|${r.pet ?? ''}`, ACTION_COUNTS).sort((a, b) => b.damage - a.damage);
  const auraKey = (a: AuraRow) => idKey(a as Record<string, any>);
  const auras = mergeRows<AuraRow>(blocks, b => b.auras, auraKey, ['uptime', 'procs'] as const);
  const targetAuras = mergeRows<AuraRow>(blocks, b => b.targetAuras, auraKey, ['uptime', 'procs'] as const);
  const resources = mergeRows<ResourceRow>(blocks, b => b.resources, r => `${idKey(r as Record<string, any>)}|${r.type}`, ['events', 'gain', 'actualGain'] as const);
  const histogram: Record<string, number> = {};
  for (const b of blocks) for (const [bucket, count] of Object.entries(b.histogram)) histogram[bucket] = (histogram[bucket] ?? 0) + count;
  const oomBlocks = blocks.filter(b => b.timeToOom !== null);

  return {
    n,
    dps,
    ci,
    actions,
    auras,
    targetAuras,
    resources,
    histogram,
    duration: weighted(blocks, b => b.duration),
    secondsOom: weighted(blocks, b => b.secondsOom),
    timeToOom: oomBlocks.length ? weighted(oomBlocks, b => b.timeToOom!) : null,
    manaSpent: weighted(blocks, b => b.manaSpent),
    manaGained: weighted(blocks, b => b.manaGained),
    log: blocks.find(b => b.log)?.log,
  };
}

// ---------------------------------------------------------------------------
// Running a simulation
// ---------------------------------------------------------------------------

/**
 * Simulates a build across the worker pool. An abort `signal` stops handing
 * out blocks: the run ends as soon as the blocks already running finish,
 * rejecting with an AbortError (a newer setup is on its way).
 */
export async function simulateBuild(
  config: BuildConfig,
  options: Partial<SimOptions> = {},
  onProgress?: (p: SimProgress) => void,
  signal?: AbortSignal,
): Promise<SimResult> {
  const opts = { ...DEFAULT_SIM_OPTIONS, ...options };
  const engineOpts: EngineSimOptions = { iterations: opts.iterations };
  // Build one request; each block patches its iterations and seed.
  const baseRequest = (await buildRaidSimRequest(config, engineOpts)) as Record<string, any>;
  const total = opts.iterations;

  if (!poolReady) onProgress?.({ phase: 'loading', iterationsDone: 0, totalIterations: total, partialDps: null });
  const workers = await getPool();
  onProgress?.({ phase: 'running', iterationsDone: 0, totalIterations: total, partialDps: null });

  const blockSize = Math.max(MIN_BLOCK_ITERATIONS, Math.ceil(total / TARGET_BLOCKS));
  const blocks: Array<{ index: number; n: number }> = [];
  for (let start = 0; start < total; start += blockSize) blocks.push({ index: blocks.length, n: Math.min(blockSize, total - start) });

  const summaries: BlockSummary[] = [];
  let next = 0;
  let done = 0;
  let dpsSum = 0;
  let failed = false;

  // One lane per worker; each takes the next block until none are left.
  await Promise.all(
    workers.map(async () => {
      while (!failed && !signal?.aborted && next < blocks.length) {
        const block = blocks[next++];
        const request = {
          ...baseRequest,
          // Block 0 also logs its first fight, for the timeline and combat log.
          simOptions: { ...baseRequest.simOptions, iterations: block.n, randomSeed: blockSeed(block.index), ...(block.index === 0 ? { debugFirstIteration: true } : {}) },
        };
        try {
          const summary = summarize(await runOnPool('sim', request), block.n);
          summaries[block.index] = summary;
          done += block.n;
          dpsSum += summary.dps * block.n;
          onProgress?.({ phase: 'running', iterationsDone: done, totalIterations: total, partialDps: Math.round(dpsSum / done) });
        } catch (e) {
          failed = true;
          throw e;
        }
      }
    }),
  );

  if (signal?.aborted) throw new DOMException('Simulation replaced by a newer one', 'AbortError');
  const merged = mergeBlocks(summaries);
  const { stats } = await computeBuildStats(config);

  return {
    dps: Math.round(merged.dps),
    dpsLow: Math.round(merged.dps - merged.ci),
    dpsHigh: Math.round(merged.dps + merged.ci),
    iterations: merged.n,
    stats,
    totalDamage: Math.round(merged.actions.reduce((s, a) => s + a.damage, 0)),
    actions: merged.actions,
    secondsOom: merged.secondsOom,
    timeToOom: merged.timeToOom,
    manaSpent: Math.round(merged.manaSpent),
    manaGained: Math.round(merged.manaGained),
    encounter: { key: encounterKey(config), label: encounterLabel(config) },
    duration: merged.duration,
    histogram: merged.histogram,
    auras: merged.auras,
    targetAuras: merged.targetAuras,
    resources: merged.resources,
    ...(merged.log ? { log: merged.log } : {}),
  };
}

// ---------------------------------------------------------------------------
// What a character has: castable spells, its auras and the target's
// ---------------------------------------------------------------------------

/** A spell, item or aura as the engine names it (see proto ActionID). */
export interface MetaAction {
  spellId?: number;
  itemId?: number;
  tag?: number;
  rank?: number;
  category?: string;
  hasDot?: boolean;
}

export interface CharacterMeta {
  /** What the character can cast or use, every rank included. */
  spells: MetaAction[];
  /** Auras that can be on the character. */
  auras: MetaAction[];
  /** Auras (debuffs, DoTs) that can be on the target. */
  targetAuras: MetaAction[];
}

const toMetaAction = (entry: Record<string, any>): MetaAction | null => {
  const id = entry?.id ?? {};
  if (id.spellId === undefined && id.itemId === undefined) return null; // engine-internal "other" actions
  return { spellId: id.spellId, itemId: id.itemId, tag: id.tag || undefined, rank: id.rank || undefined, category: entry.category, hasDot: entry.hasDot || undefined };
};

/** What the engine makes of the gear: its stats, items and enchants together, indexed by Stat (for the smoke tests, tests/). */
export async function engineGearStats(config: BuildConfig): Promise<number[]> {
  const request = (await buildRaidSimRequest(config, { iterations: 1 })) as Record<string, any>;
  const out = await runOnPool('stats', { raid: request.raid, encounter: request.encounter });
  if (out?.errorResult) throw engineError(out.errorResult);
  return out?.raidStats?.parties?.[0]?.players?.[0]?.gearStats?.stats ?? [];
}

/** Asks the engine what the configured character has; the rotation builder offers just those. */
export async function getCharacterMeta(config: BuildConfig): Promise<CharacterMeta> {
  const request = (await buildRaidSimRequest(config, { iterations: 1 })) as Record<string, any>;
  const out = await runOnPool('stats', { raid: request.raid, encounter: request.encounter });
  if (out?.errorResult) throw engineError(out.errorResult);
  const player = out?.raidStats?.parties?.[0]?.players?.[0]?.metadata ?? {};
  const target = out?.encounterStats?.targets?.[0]?.metadata ?? {};
  const list = (entries: unknown, keep: (e: Record<string, any>) => boolean = () => true) =>
    ((entries ?? []) as Array<Record<string, any>>)
      .filter(keep)
      .map(toMetaAction)
      .filter((a): a is MetaAction => !!a);
  return {
    spells: list(player.spells, e => e.isCastable),
    auras: list(player.auras),
    targetAuras: list(target.auras),
  };
}
