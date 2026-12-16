// Parses the engine's text log of one fight (simOptions.debugFirstIteration)
// into the events the timeline and the combat log show. Lines look like:
//   [1.50] [Player (#1)] Casting {SpellID: 10207} (Cost = 150.000, Cast Time = 1.5s, GCD = 1.5s, Effective Time = 1.5s) APL: priority 4
//   [3.00] [Player (#1)] [Target 1] {SpellID: 10207} Crit for 569.103 damage (SpellSchool: 4). (Threat: 569.103)
//   [3.00] [Player (#1)] Spent 150.000 mana from {SpellID: 10207} (5375.483 --> 5225.483) of 5928 total.
//   [7.50] [Player (#1)] Aura faded: {SpellID: 12536}
// A pet's lines carry its owner: [Player (#1) - Imp].

export interface LogRef {
  spellId?: number;
  itemId?: number;
  otherId?: number;
  tag?: number;
}

export type LogKind = 'cast' | 'damage' | 'resource' | 'aura' | 'cooldown' | 'stat' | 'other';

export interface LogEntry {
  t: number;
  source: string;
  target?: string;
  kind: LogKind;
  /** The line after its time and unit brackets, refs still as {SpellID: n}. */
  text: string;
}

export interface CastEvent {
  t: number;
  ref: LogRef;
  castTime: number;
  gcd: number;
  cost: number;
  /** The rotation rule (1-based priority) that chose it; absent for procs. */
  rule?: number;
}

export interface HitEvent {
  t: number;
  ref: LogRef;
  outcome: string;
  amount: number;
  tick: boolean;
  school?: number;
  /** The pet that dealt it; absent for the player's own. */
  pet?: string;
}

export interface ResourcePoint {
  t: number;
  /** The bar before and after the change. */
  from: number;
  value: number;
  max: number;
}

export interface AuraSpan {
  ref: LogRef;
  onTarget: boolean;
  start: number;
  end: number;
}

export interface ParsedLog {
  duration: number;
  entries: LogEntry[];
  casts: CastEvent[];
  hits: HitEvent[];
  /** The player's resource bars over the fight, by resource (mana, rage, energy…). */
  resources: Record<string, ResourcePoint[]>;
  mana: ResourcePoint[];
  auras: AuraSpan[];
  cooldowns: Array<{ t: number; ref: LogRef }>;
}

const LINE = /^\[(-?[\d.]+)\] \[([^\]]+)\] (.*)$/;
const REF = /\{(SpellID|ItemID|OtherID): (-?\d+)(?:, Tag: (-?\d+))?\}/;
const CASTING = /^Casting \{[^}]+\} \(Cost = ([\d.]+), Cast Time = ([^,]+), GCD = ([^,]+), Effective Time = ([^)]+)\)(?: APL: priority (\d+))?/;
const HIT = /^(tick )?(Hit|Crit|Miss|Dodge|Parry|Glance|Block|BlockedCrit|Crush)\b(?:.*? for ([\d.]+) damage)?(?:.*?\(SpellSchool: (\d+)\))?/;
const RESOURCE = /^(Gained|Spent) [\d.]+ ([a-z ]+?) from .*\(([\d.]+) --> ([\d.]+)\) of ([\d.]+) total/;
const AURA = /^Aura (gained|faded|refreshed): /;

export function parseRef(text: string): LogRef | undefined {
  const m = REF.exec(text);
  if (!m) return undefined;
  const id = Number(m[2]);
  const ref: LogRef = m[1] === 'SpellID' ? { spellId: id } : m[1] === 'ItemID' ? { itemId: id } : { otherId: id };
  if (m[3] !== undefined) ref.tag = Number(m[3]);
  return ref;
}

export const refKey = (r: LogRef | undefined) => `${r?.spellId ?? ''}|${r?.itemId ?? ''}|${r?.otherId ?? ''}|${r?.tag ?? ''}`;

// Go durations as the engine prints them: "1.5s", "500ms", "0s", "1m30s".
function seconds(d: string): number {
  let total = 0;
  for (const [, n, unit] of d.trim().matchAll(/([\d.]+)(ms|h|m|s)/g)) {
    total += Number(n) * (unit === 'ms' ? 0.001 : unit === 'm' ? 60 : unit === 'h' ? 3600 : 1);
  }
  return total;
}

const isPlayer = (unit: string) => /^Player \(#\d+\)$/.test(unit);
const petOf = (unit: string) => /^Player \(#\d+\) - (.+)$/.exec(unit)?.[1];
const isTarget = (unit: string) => unit.startsWith('Target');

export function parseCombatLog(text: string, duration: number): ParsedLog {
  const parsed: ParsedLog = { duration, entries: [], casts: [], hits: [], resources: {}, mana: [], auras: [], cooldowns: [] };
  const open = new Map<string, { ref: LogRef; onTarget: boolean; start: number }>();

  for (const line of text.split('\n')) {
    const m = LINE.exec(line);
    if (!m) continue;
    const t = Number(m[1]);
    const source = m[2];
    let rest = m[3];
    let target: string | undefined;
    if (rest.startsWith('[')) {
      const close = rest.indexOf('] ');
      target = rest.slice(1, close);
      rest = rest.slice(close + 2);
    }

    let kind: LogKind = 'other';
    if (rest.startsWith('Casting ')) {
      kind = 'cast';
      const c = CASTING.exec(rest);
      const ref = parseRef(rest);
      if (c && ref && isPlayer(source)) {
        parsed.casts.push({ t, ref, cost: Number(c[1]), castTime: seconds(c[2]), gcd: seconds(c[3]), ...(c[5] ? { rule: Number(c[5]) } : {}) });
      }
    } else if (rest.startsWith('Completed cast') || rest.startsWith('Queueing up')) {
      kind = 'cast';
    } else if (target && /\b(Hit|Crit|Miss|Dodge|Parry|Glance|Block|Crush)\b/.test(rest) && / damage|Miss/.test(rest)) {
      kind = 'damage';
      const ref = parseRef(rest);
      const h = HIT.exec(rest.slice(rest.indexOf('} ') + 2));
      const pet = petOf(source);
      if (ref && h && (isPlayer(source) || pet)) {
        parsed.hits.push({ t, ref, tick: !!h[1], outcome: h[2], amount: h[3] ? Number(h[3]) : 0, ...(h[4] ? { school: Number(h[4]) } : {}), ...(pet ? { pet } : {}) });
      }
    } else if (rest.startsWith('Gained ') || rest.startsWith('Spent ')) {
      kind = 'resource';
      const g = RESOURCE.exec(rest);
      if (g && isPlayer(source)) (parsed.resources[g[2]] ??= []).push({ t, from: Number(g[3]), value: Number(g[4]), max: Number(g[5]) });
    } else if (AURA.test(rest) || / stacks: \d+ --> \d+/.test(rest)) {
      kind = 'aura';
      const a = AURA.exec(rest);
      const ref = parseRef(rest);
      // The player's own auras and the target's; pets' are left out.
      if (a && ref && a[1] !== 'refreshed' && (isPlayer(source) || isTarget(source))) {
        const onTarget = isTarget(source);
        const key = `${source}|${refKey(ref)}`;
        if (a[1] === 'gained' && !open.has(key)) open.set(key, { ref, onTarget, start: t });
        else if (a[1] === 'faded' && open.has(key)) {
          parsed.auras.push({ ...open.get(key)!, end: t });
          open.delete(key);
        }
      }
    } else if (rest.startsWith('Major cooldown used')) {
      kind = 'cooldown';
      const ref = parseRef(rest);
      if (ref && isPlayer(source)) parsed.cooldowns.push({ t, ref });
    } else if (rest.startsWith('Dynamic ')) {
      kind = 'stat';
    }
    parsed.entries.push({ t, source, ...(target ? { target } : {}), kind, text: rest });
  }
  // Auras still up when the fight ends.
  for (const span of open.values()) parsed.auras.push({ ...span, end: duration });
  parsed.mana = parsed.resources.mana ?? [];
  return parsed;
}

/** Damage per second over a trailing window, sampled every `step` seconds. */
export function rollingDps(hits: HitEvent[], duration: number, window = 10, step = 1): Array<{ t: number; dps: number }> {
  const sorted = [...hits].sort((a, b) => a.t - b.t);
  const out: Array<{ t: number; dps: number }> = [];
  let start = 0;
  let sum = 0;
  let end = 0;
  for (let t = step; t <= duration + 1e-6; t += step) {
    while (end < sorted.length && sorted[end].t <= t) sum += sorted[end++].amount;
    while (start < end && sorted[start].t <= t - window) sum -= sorted[start++].amount;
    out.push({ t, dps: sum / Math.min(window, t) });
  }
  return out;
}
