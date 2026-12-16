// Rotation conditions in plain English. A phrase is text with spell, aura and
// item references kept as tokens, so the UI can show them as small icon chips:
//   aura stacks (Fire Vulnerability on target) < 5
//   → "Fire Vulnerability on the target has fewer than 5 stacks"
// Shapes without a dedicated wording fall back to the generic text form.

import { valueBody, valueKind, valueToText, isTargetUnit, type AplValue, type Namer } from './rotation';

export interface PhraseRef {
  ref: { spellId?: number; itemId?: number };
}
export type Phrase = Array<string | PhraseRef>;

const refOf = (body: Record<string, any>, field: 'spellId' | 'auraId' | 'talentId'): PhraseRef => ({ ref: body[field] ?? {} });

// "5" → "5s" for durations; values with a unit ("1.5s", "500ms", "99%") stay.
const time = (v: AplValue) => {
  const val = String(valueBody(v).val ?? '0');
  return /^-?\d+(\.\d+)?$/.test(val) ? `${val}s` : val;
};
const pct = (v: AplValue) => {
  const val = String(valueBody(v).val ?? '0');
  return val.endsWith('%') ? val : `${val}%`;
};
const num = (v: AplValue) => String(valueBody(v).val ?? '0');
const plural = (n: string, word: string) => `${n} ${word}${n === '1' ? '' : 's'}`;

const isConst = (v: AplValue) => valueKind(v) === 'const';

// The subject of an aura metric: "Heating Up" or "Fire Vulnerability on the target".
const auraSubject = (body: Record<string, any>): Phrase =>
  isTargetUnit(body.sourceUnit) ? [refOf(body, 'auraId'), ' on the target'] : [refOf(body, 'auraId')];

const OP_WORDS: Record<string, string> = { OpLt: 'is below', OpLe: 'is at most', OpGt: 'is above', OpGe: 'is at least', OpEq: 'is', OpNe: "isn't" };
const INVERSE: Record<string, string> = { OpLt: 'OpGe', OpLe: 'OpGt', OpGt: 'OpLe', OpGe: 'OpLt', OpEq: 'OpNe', OpNe: 'OpEq' };

// A metric as a noun phrase, for comparisons without a dedicated wording.
function metricPhrase(v: AplValue, namer?: Namer): Phrase {
  const b = valueBody(v);
  switch (valueKind(v)) {
    case 'const':
      return [num(v)];
    case 'currentMana':
      return ['mana'];
    case 'currentManaPercent':
      return ['mana'];
    case 'remainingTime':
      return ['time left in the fight'];
    case 'remainingTimePercent':
      return ['the share of the fight left'];
    case 'currentRage':
      return ['rage'];
    case 'currentEnergy':
      return ['energy'];
    case 'currentComboPoints':
      return ['combo points'];
    case 'currentHealth':
    case 'currentHealthPercent':
      return [isTargetUnit(b.sourceUnit) ? "the target's health" : 'your health'];
    case 'maxMana':
      return ['your max mana'];
    case 'unitDistance':
      return ['your distance to the target'];
    case 'timeUntilTargetDies':
      return ['time until the target dies'];
    case 'gcdTimeToReady':
      return ['time until the global cooldown is ready'];
    case 'spellFullCooldown':
      return [refOf(b, 'spellId'), "'s full cooldown"];
    case 'autoTimeToNext':
      return ['time to your next auto attack'];
    case 'autoTimeSinceLast':
      return ['time since your last auto attack'];
    case 'inputDelay':
      return ['your reaction time'];
    case 'currentTime':
      return ['fight time'];
    case 'numberTargets':
      return ['the number of targets'];
    case 'auraNumStacks':
      return [...auraSubject(b), "'s stacks"];
    case 'auraRemainingTime':
      return [...auraSubject(b), "'s time left"];
    case 'dotRemainingTime':
      return [refOf(b, 'spellId'), "'s DoT time left"];
    case 'spellTimeToReady':
      return [refOf(b, 'spellId'), "'s cooldown"];
    case 'spellCastTime':
      return [refOf(b, 'spellId'), "'s cast time"];
    case 'spellCurrentCost':
      return [refOf(b, 'spellId'), "'s mana cost"];
    case 'spellTravelTime':
      return [refOf(b, 'spellId'), "'s travel time"];
    case 'spellGcdHastedDuration':
      return ['a global cooldown'];
    case 'auraDuration':
      return [...auraSubject(b), "'s duration"];
    case 'math': {
      const sym: Record<string, string> = { OpAdd: '+', OpSub: '−', OpMul: '×', OpDiv: '÷' };
      return [...metricPhrase(b.lhs, namer), ` ${sym[b.op] ?? b.op} `, ...metricPhrase(b.rhs, namer)];
    }
    default:
      return [valueToText(v, namer)];
  }
}

const sameName = (a: PhraseRef, b: PhraseRef, namer?: Namer) => {
  const name = (r: PhraseRef) => (r.ref.spellId !== undefined ? namer?.('spell', r.ref.spellId) : undefined);
  return a.ref.spellId === b.ref.spellId || (!!namer && !!name(a) && name(a) === name(b));
};

function comparePhrase(op: string, lhs: AplValue, rhs: AplValue, namer?: Namer): Phrase {
  const l = valueBody(lhs);
  const r = valueBody(rhs);
  const lk = valueKind(lhs);
  const rk = valueKind(rhs);
  const below = op === 'OpLt' || op === 'OpLe';
  const above = op === 'OpGt' || op === 'OpGe';

  // Metric against metric: the shapes the official rotations use.
  if (lk === 'currentMana' && rk === 'spellCurrentCost') {
    if (op === 'OpLt') return ["there isn't enough mana for ", refOf(r, 'spellId')];
    if (op === 'OpGe') return ["there's enough mana for ", refOf(r, 'spellId')];
  }
  if (lk === 'auraRemainingTime' && rk === 'spellCastTime') {
    // Arcane Blast's debuff vs casting Arcane Blast: "another" reads naturally.
    const another = sameName(refOf(l, 'auraId'), refOf(r, 'spellId'), namer) ? 'another ' : '';
    if (below) return [...auraSubject(l), ` runs out before ${another}`, refOf(r, 'spellId'), ' would finish casting'];
    if (above) return [...auraSubject(l), ' outlasts ', refOf(r, 'spellId'), "'s cast time"];
  }
  if (lk === 'dotRemainingTime' && rk === 'spellCastTime' && below) {
    return [refOf(l, 'spellId'), "'s DoT runs out before ", refOf(r, 'spellId'), ' would finish casting'];
  }
  if (lk === 'spellTimeToReady' && rk === 'spellCastTime') {
    if (above) return [refOf(l, 'spellId'), " won't be ready before ", refOf(r, 'spellId'), ' finishes casting'];
    if (below) return [refOf(l, 'spellId'), ' will be ready before ', refOf(r, 'spellId'), ' finishes casting'];
  }

  if (isConst(rhs)) {
    const n = num(rhs);
    switch (lk) {
      case 'auraNumStacks': {
        const words: Record<string, string> = {
          OpLt: `has fewer than ${plural(n, 'stack')}`,
          OpLe: `has at most ${plural(n, 'stack')}`,
          OpGt: `has more than ${plural(n, 'stack')}`,
          OpGe: `has at least ${plural(n, 'stack')}`,
          OpEq: `is at ${plural(n, 'stack')}`,
          OpNe: `isn't at ${plural(n, 'stack')}`,
        };
        return [...auraSubject(l), ` ${words[op] ?? `${OP_WORDS[op]} ${n}`}`];
      }
      case 'auraRemainingTime':
      case 'dotRemainingTime': {
        const subject: Phrase = lk === 'auraRemainingTime' ? auraSubject(l) : [refOf(l, 'spellId'), "'s DoT"];
        if (below) return [...subject, ` has ${op === 'OpLt' ? 'under' : 'at most'} ${time(rhs)} left`];
        if (above) return [...subject, ` has ${op === 'OpGt' ? 'over' : 'at least'} ${time(rhs)} left`];
        break;
      }
      case 'spellTimeToReady':
        if (below) return [refOf(l, 'spellId'), ` is ready within ${time(rhs)}`];
        if (above) return [refOf(l, 'spellId'), ` has more than ${time(rhs)} of cooldown left`];
        break;
      case 'currentManaPercent':
        return [`mana ${OP_WORDS[op]} ${pct(rhs)}`];
      case 'currentMana':
        return [`mana ${OP_WORDS[op]} ${n}`];
      case 'remainingTime':
        if (below) return [`less than ${time(rhs)} of the fight is left`];
        if (above) return [`more than ${time(rhs)} of the fight is left`];
        break;
      case 'currentTime':
        if (below) return [`the fight is in its first ${time(rhs)}`];
        if (above) return [`the fight is past ${time(rhs)}`];
        break;
      case 'numberTargets': {
        const words: Record<string, string> = { OpLt: 'fewer than', OpLe: 'at most', OpGt: 'more than', OpGe: 'at least', OpEq: 'exactly', OpNe: 'not exactly' };
        return [`there are ${words[op] ?? OP_WORDS[op]} ${plural(n, 'target')}`];
      }
    }
  }
  return [...metricPhrase(lhs, namer), ` ${OP_WORDS[op] ?? op} `, ...metricPhrase(rhs, namer)];
}

// True/false metrics, and their negations.
function boolPhrase(v: AplValue, negated: boolean): Phrase | null {
  const b = valueBody(v);
  const target = isTargetUnit(b.sourceUnit);
  switch (valueKind(v)) {
    case 'auraIsActive':
    case 'auraIsInactive': {
      const active = (valueKind(v) === 'auraIsActive') !== negated;
      return [refOf(b, 'auraId'), target ? (active ? ' is on the target' : " isn't on the target") : active ? ' is up' : " isn't up"];
    }
    case 'spellIsReady':
      return [refOf(b, 'spellId'), negated ? ' is on cooldown' : ' is ready'];
    case 'spellIsCasting':
      return negated ? ["you're not already casting ", refOf(b, 'spellId')] : ["you're casting ", refOf(b, 'spellId')];
    case 'spellIsKnown':
      return negated ? ["you don't know ", refOf(b, 'spellId')] : ['you know ', refOf(b, 'spellId')];
    case 'dotIsActive':
      return [refOf(b, 'spellId'), negated ? "'s DoT isn't ticking" : "'s DoT is ticking"];
    case 'gcdIsReady':
      return [negated ? 'the global cooldown is running' : 'the global cooldown is ready'];
    case 'talentIsKnown':
      return negated ? ["you don't have ", refOf(b, 'talentId')] : ['you have ', refOf(b, 'talentId')];
    case 'spellCanCast':
      return [refOf(b, 'spellId'), negated ? " can't be cast" : ' can be cast'];
    case 'spellInRange':
      return [refOf(b, 'spellId'), negated ? ' is out of range' : ' is in range'];
    case 'auraIsKnown':
      return negated ? ["you don't have ", refOf(b, 'auraId')] : ['you have ', refOf(b, 'auraId')];
    case 'unitIsMoving':
      return [negated ? "you're standing still" : "you're moving"];
    case 'frontOfTarget':
      return [negated ? "you're behind the target" : "you're in front of the target"];
    case 'targetIsBleedImmune':
      return [negated ? 'the target can bleed' : "the target can't bleed"];
    case 'sequenceIsComplete':
      return [`sequence “${b.sequenceName}” is ${negated ? 'not ' : ''}done`];
    case 'isExecutePhase':
      return [`the target is ${negated ? 'above' : 'below'} ${b.threshold === 'E20' ? '20' : '35'}% health`];
    // A preset's named condition ("Use Backstab"), set in its valueVariables.
    case 'variableRef':
      return negated ? [`not “${b.name}”`] : [`“${b.name}”`];
    default:
      return null;
  }
}

const startsWithRef = (p: Phrase): PhraseRef | null => (typeof p[0] === 'object' ? p[0] : null);

// Joins clauses; a clause about the same aura or spell as the one before it
// says "it" instead of repeating the name (and its "on the target").
function join(parts: Phrase[], word: string): Phrase {
  return parts.flatMap((p, i) => {
    if (!i) return p;
    const prev = startsWithRef(parts[i - 1]);
    const cur = startsWithRef(p);
    if (prev && cur && prev.ref.spellId === cur.ref.spellId && prev.ref.itemId === cur.ref.itemId) {
      const rest = p.slice(p[1] === ' on the target' ? 2 : 1);
      const first = rest[0];
      // "'s DoT …" possessives keep the name; everything else becomes "it …".
      if (typeof first === 'string' && !first.startsWith("'")) return [word, 'it', ...rest];
    }
    return [word, ...p];
  });
}

/** A condition as a phrase (lowercase start; the UI capitalizes it). */
export function describeCondition(v: AplValue | null | undefined, namer?: Namer, nested = false): Phrase {
  if (!v) return [];
  const kind = valueKind(v);
  const body = valueBody(v);
  switch (kind) {
    case 'and':
    case 'or': {
      const vals: AplValue[] = body.vals ?? [];
      if (vals.length === 1) return describeCondition(vals[0], namer, nested);
      const parts = vals.map(x => describeCondition(x, namer, true));
      const hasGroups = vals.some(x => ['and', 'or'].includes(valueKind(x)));
      if (!nested) return join(parts, hasGroups ? `, ${kind} ` : ` ${kind} `);
      // Inside another group: "either … or …" / "both … and …" keeps it readable.
      if (kind === 'or') return ['either ', ...join(parts, ' or ')];
      return vals.length === 2 ? ['both ', ...join(parts, ' and ')] : ['(', ...join(parts, ' and '), ')'];
    }
    case 'not': {
      const inner: AplValue = body.val;
      const ik = valueKind(inner);
      if (ik === 'cmp') {
        const c = valueBody(inner);
        return comparePhrase(INVERSE[c.op] ?? c.op, c.lhs, c.rhs, namer);
      }
      return boolPhrase(inner, true) ?? ['not (', ...describeCondition(inner, namer, true), ')'];
    }
    case 'cmp':
      return comparePhrase(body.op, body.lhs, body.rhs, namer);
    default:
      return boolPhrase(v, false) ?? [valueToText(v, namer)];
  }
}

/**
 * A condition with several parts as a list: "all"/"any" of the items, each a
 * phrase of its own (an "or" inside an item stays inline). Null for a single
 * condition, which reads fine as one sentence.
 */
export function describeConditionList(v: AplValue | null | undefined, namer?: Namer): { join: 'and' | 'or'; items: Phrase[] } | null {
  const kind = valueKind(v);
  if (kind !== 'and' && kind !== 'or') return null;
  const vals: AplValue[] = valueBody(v).vals ?? [];
  if (vals.length < 2) return null;
  return { join: kind, items: vals.map(x => describeCondition(x, namer)) };
}

/**
 * When a prepull action happens. The presets time spells by their cast time
 * ("cast time × -1"), which means: finish casting exactly as the pull starts.
 */
export function describePrepullTiming(doAt: AplValue, actionRef: { spellId?: number; itemId?: number } | undefined, namer?: Namer): Phrase {
  const { op, lhs, rhs } = valueBody(doAt);
  if (valueKind(doAt) === 'math' && op === 'OpMul' && valueKind(rhs) === 'const' && valueBody(rhs).val === '-1' && valueKind(lhs) === 'spellCastTime') {
    const spell = valueBody(lhs).spellId;
    if (spell?.spellId !== undefined && spell.spellId === actionRef?.spellId) return ['finishes casting as the pull starts'];
    // E.g. a trinket timed by the prepull Pyroblast: it goes off as that cast starts.
    return ['used as ', { ref: spell ?? {} }, ' starts casting'];
  }
  if (valueKind(doAt) === 'const') return [`${time(doAt).replace(/^-/, '')} before the pull`];
  if (valueKind(doAt) === 'math' && op === 'OpMul' && valueKind(rhs) === 'const' && valueBody(rhs).val === '-1') {
    return [...metricPhrase(lhs, namer), ' before the pull'];
  }
  return ['at ', ...metricPhrase(doAt, namer)];
}

/** A phrase as plain text, for labels and titles. */
export function phraseToText(phrase: Phrase, namer?: Namer): string {
  return phrase
    .map(t =>
      typeof t === 'string'
        ? t
        : t.ref.itemId !== undefined
          ? (namer?.('item', t.ref.itemId) ?? `item #${t.ref.itemId}`)
          : (namer?.('spell', t.ref.spellId!) ?? `#${t.ref.spellId}`),
    )
    .join('');
}
