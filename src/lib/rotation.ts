// The rotation the builder edits. It is stored as the engine's own APL JSON
// (actions, conditions, prepull timings, action groups), so an official preset
// loaded into the builder simulates exactly like the preset itself: nothing the
// builder can't edit is dropped, it's just shown read-only.

/** One APL value, e.g. `{ cmp: { op, lhs, rhs } }` or `{ currentMana: {} }`. */
export type AplValue = Record<string, any>;
/** One APL action without its condition, e.g. `{ castSpell: { spellId: { spellId: 10151 } } }`. */
export type AplAction = Record<string, any>;

export interface RotRule {
  id: string; // stable per rule, for keys
  action: AplAction;
  condition: AplValue | null;
  /** Other fields of the APL list item (notes, hide…), passed through. */
  extra?: Record<string, unknown>;
}

export interface RotPrepull {
  id: string;
  action: AplAction;
  /** When to cast, relative to the pull (negative = before). */
  doAt: AplValue;
}

export interface Rotation {
  version: 2;
  prepull: RotPrepull[];
  priority: RotRule[];
  /** Named action groups that groupReference actions run, passed through. */
  groups?: Array<Record<string, any>>;
  /** The APL's other top-level fields (valueVariables…), passed through. */
  extra?: Record<string, any>;
  /** Picked "None": no rules at all, rather than the preset's (see rotationIsEmpty). */
  none?: true;
}

export const EMPTY_ROTATION: Rotation = { version: 2, prepull: [], priority: [] };
/** The "None" preset: a rotation of no rules, which the sim runs as such. */
export const NO_ROTATION: Rotation = { version: 2, prepull: [], priority: [], none: true };

let seq = 0;
export function newRuleId(): string {
  return `r${Date.now().toString(36)}-${(seq++).toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
}

export const valueKind = (v: AplValue | null | undefined): string => Object.keys(v ?? {})[0] ?? '';
export const valueBody = (v: AplValue | null | undefined): Record<string, any> => v?.[valueKind(v)] ?? {};

// An action's kind is its one key besides `condition` (which, inside action
// groups, can come first).
export const actionKind = (action: AplAction | null | undefined): string =>
  Object.keys(action ?? {}).find(k => k !== 'condition') ?? '';
export const actionBody = (action: AplAction | null | undefined): Record<string, any> => action?.[actionKind(action)] ?? {};

// ---------------------------------------------------------------------------
// Metrics the condition editor offers, by APL value kind
// ---------------------------------------------------------------------------

export interface MetricDef {
  kind: string;
  label: string;
  /** Field holding the spell/aura reference, as `{ spellId: n }`. */
  ref?: 'spellId' | 'auraId';
  /** Auras can be checked on the player (field omitted) or on the target. */
  unitField?: 'sourceUnit';
  bool?: boolean;
  threshold?: boolean;
}

export const METRIC_DEFS: MetricDef[] = [
  { kind: 'currentManaPercent', label: 'Mana %' },
  { kind: 'currentMana', label: 'Mana' },
  { kind: 'remainingTime', label: 'Time remaining' },
  { kind: 'remainingTimePercent', label: 'Time remaining %' },
  { kind: 'currentTime', label: 'Fight time' },
  { kind: 'numberTargets', label: 'Target count' },
  { kind: 'gcdIsReady', label: 'GCD ready', bool: true },
  { kind: 'auraNumStacks', label: 'Aura stacks', ref: 'auraId', unitField: 'sourceUnit' },
  { kind: 'auraRemainingTime', label: 'Aura time left', ref: 'auraId', unitField: 'sourceUnit' },
  { kind: 'auraIsActive', label: 'Aura active', ref: 'auraId', unitField: 'sourceUnit', bool: true },
  { kind: 'auraIsInactive', label: 'Aura missing', ref: 'auraId', unitField: 'sourceUnit', bool: true },
  { kind: 'dotRemainingTime', label: 'DoT time left', ref: 'spellId' },
  { kind: 'dotIsActive', label: 'DoT active', ref: 'spellId', bool: true },
  { kind: 'spellTimeToReady', label: 'Spell cooldown', ref: 'spellId' },
  { kind: 'spellIsReady', label: 'Spell ready', ref: 'spellId', bool: true },
  { kind: 'spellIsCasting', label: 'Casting spell', ref: 'spellId', bool: true },
  { kind: 'spellIsKnown', label: 'Spell known', ref: 'spellId', bool: true },
  { kind: 'spellCastTime', label: 'Spell cast time', ref: 'spellId' },
  { kind: 'spellCurrentCost', label: 'Spell mana cost', ref: 'spellId' },
  { kind: 'isExecutePhase', label: 'Execute phase', bool: true, threshold: true },
];

export const metricDef = (v: AplValue | null | undefined) => METRIC_DEFS.find(m => m.kind === valueKind(v));

export const OP_DEFS: Array<{ id: string; label: string }> = [
  { id: 'OpLt', label: '<' },
  { id: 'OpLe', label: '≤' },
  { id: 'OpGt', label: '>' },
  { id: 'OpGe', label: '≥' },
  { id: 'OpEq', label: '=' },
  { id: 'OpNe', label: '≠' },
];

const MATH_TEXT: Record<string, string> = { OpAdd: '+', OpSub: '−', OpMul: '×', OpDiv: '÷' };

export const isTargetUnit = (unit: unknown) => {
  const type = (unit as { type?: string } | undefined)?.type;
  return !!type && type !== 'Self' && type !== 'Player';
};

// Switching metric keeps the spell/aura and unit when the new metric has them.
export function changeMetric(prev: AplValue | null, kind: string): AplValue {
  const from = metricDef(prev);
  const to = METRIC_DEFS.find(m => m.kind === kind)!;
  const old = valueBody(prev);
  const body: Record<string, unknown> = {};
  if (to.ref && from?.ref && old[from.ref]) body[to.ref] = old[from.ref];
  if (to.unitField && from?.unitField && old[from.unitField]) body[to.unitField] = old[from.unitField];
  if (to.threshold) body.threshold = 'E35';
  return { [kind]: body };
}

export const DEFAULT_CLAUSE: AplValue = {
  cmp: { op: 'OpLt', lhs: { currentManaPercent: {} }, rhs: { const: { val: '20%' } } },
};

// ---------------------------------------------------------------------------
// Value -> readable text
// ---------------------------------------------------------------------------

export type Namer = (kind: 'spell' | 'item', id: number) => string | undefined;

function refText(ref: { spellId?: number; itemId?: number } | undefined, namer?: Namer): string {
  if (!ref) return '?';
  if (ref.itemId !== undefined) return namer?.('item', ref.itemId) ?? `item #${ref.itemId}`;
  if (ref.spellId !== undefined) return namer?.('spell', ref.spellId) ?? `#${ref.spellId}`;
  return '?';
}

export function valueToText(v: AplValue | null | undefined, namer?: Namer): string {
  if (!v) return '';
  const kind = valueKind(v);
  const body = valueBody(v);
  const nested = (x: AplValue) => (['and', 'or'].includes(valueKind(x)) ? `(${valueToText(x, namer)})` : valueToText(x, namer));
  switch (kind) {
    case 'const':
      return String(body.val ?? '0');
    case 'cmp':
      return `${valueToText(body.lhs, namer)} ${OP_DEFS.find(o => o.id === body.op)?.label ?? body.op} ${valueToText(body.rhs, namer)}`;
    case 'math':
      return `${valueToText(body.lhs, namer)} ${MATH_TEXT[body.op] ?? body.op} ${valueToText(body.rhs, namer)}`;
    case 'and':
    case 'or':
      return (body.vals ?? []).map(nested).join(` ${kind} `);
    case 'not':
      return valueKind(body.val) === 'cmp' ? `not (${valueToText(body.val, namer)})` : `not ${nested(body.val)}`;
    case 'isExecutePhase':
      return body.threshold === 'E20' ? 'execute phase (<20%)' : 'execute phase (<35%)';
    // The preset's named values (its valueVariables), by name.
    case 'variableRef':
      return `“${body.name}”`;
    default: {
      const def = metricDef(v);
      // Kinds without a label read as words: spellGcdHastedDuration → "spell gcd hasted duration".
      const label = (def?.label ?? kind.replace(/([a-z])([A-Z])/g, '$1 $2')).toLowerCase();
      const ref = def?.ref ? ` (${refText(body[def.ref], namer)}${isTargetUnit(body.sourceUnit) ? ' on target' : ''})` : '';
      return `${label}${ref}`;
    }
  }
}

// ---------------------------------------------------------------------------
// APL <-> rotation
// ---------------------------------------------------------------------------

type AplJson = Record<string, any>;

// Top-level APL fields the model has its own place for (or drops: `type`).
const APL_MODELLED = new Set(['type', 'prepullActions', 'priorityList', 'groups', 'simple']);

export function aplToRotation(apl: AplJson): Rotation {
  const extra = Object.fromEntries(Object.entries(apl ?? {}).filter(([k]) => !APL_MODELLED.has(k)));
  return {
    version: 2,
    prepull: (apl?.prepullActions ?? []).map((p: AplJson) => ({
      id: newRuleId(),
      action: p.action ?? {},
      doAt: p.doAtValue ?? { const: { val: '-1' } },
    })),
    priority: (apl?.priorityList ?? []).map((li: AplJson) => {
      const { action = {}, ...extra } = li ?? {};
      const { condition, ...rest } = action;
      return { id: newRuleId(), action: rest, condition: condition ?? null, ...(Object.keys(extra).length ? { extra } : {}) };
    }),
    ...(apl?.groups?.length ? { groups: apl.groups } : {}),
    ...(Object.keys(extra).length ? { extra } : {}),
  };
}

const actionIsEmpty = (a: AplAction) => {
  const kind = actionKind(a);
  if (!kind) return true;
  const ref = actionBody(a).spellId;
  return (kind === 'castSpell' || kind === 'channelSpell') && ref?.spellId === undefined && ref?.itemId === undefined;
};

export function rotationToApl(rot: Rotation): AplJson {
  return {
    ...(rot.extra ?? {}),
    type: 'TypeAPL',
    prepullActions: rot.prepull.filter(p => !actionIsEmpty(p.action)).map(p => ({ action: p.action, doAtValue: p.doAt })),
    priorityList: rot.priority
      .filter(r => !actionIsEmpty(r.action))
      .map(r => ({ ...(r.extra ?? {}), action: { ...(r.condition ? { condition: r.condition } : {}), ...r.action } })),
    ...(rot.groups?.length ? { groups: rot.groups } : {}),
  };
}

// A rotation with no user rules falls back to its preset, unless it's "None".
export function rotationIsEmpty(rot: Rotation | null | undefined): boolean {
  return !rot || (!rot.none && !rot.prepull.length && !rot.priority.length);
}

export const castAction = (ref: { spellId?: number; itemId?: number }): AplAction => ({ castSpell: { spellId: ref } });

// ---------------------------------------------------------------------------
// Builds saved before version 2 used a simplified, lossy rule model. Convert
// them on read; their dropped "advanced" rows were never simulated, so they
// stay dropped.
// ---------------------------------------------------------------------------

interface LegacyValue {
  kind: string;
  spellId?: number;
  auraId?: number;
  unit?: 'Target' | 'Player';
  val?: string;
  op?: string;
  lhs?: LegacyValue;
  rhs?: LegacyValue;
  vals?: LegacyValue[];
  includeReactionTime?: boolean;
  threshold?: string;
}

function legacyValueToApl(v: LegacyValue): AplValue {
  switch (v.kind) {
    case 'const':
      return { const: { val: v.val ?? '0' } };
    case 'cmp':
    case 'math':
      return { [v.kind]: { op: v.op, lhs: legacyValueToApl(v.lhs!), rhs: legacyValueToApl(v.rhs!) } };
    case 'and':
    case 'or':
      return { [v.kind]: { vals: (v.vals ?? []).map(legacyValueToApl) } };
    case 'not':
      return { not: { val: legacyValueToApl(v.lhs!) } };
    case 'isExecutePhase':
      return { isExecutePhase: { threshold: v.threshold ?? 'E35' } };
    default: {
      const body: Record<string, unknown> = {};
      if (v.auraId !== undefined) body.auraId = { spellId: v.auraId };
      else if (v.spellId !== undefined) body.spellId = { spellId: v.spellId };
      if (v.unit === 'Target') body[v.kind.startsWith('dot') ? 'targetUnit' : 'sourceUnit'] = { type: 'Target' };
      if (v.includeReactionTime) body.includeReactionTime = true;
      return { [v.kind]: body };
    }
  }
}

export function normalizeRotation(rot: any): Rotation {
  if (!rot) return EMPTY_ROTATION;
  if (rot.version === 2) return rot as Rotation;
  const ref = (x: { spellId?: number; itemId?: number }) => (x.itemId ? { itemId: x.itemId } : { spellId: x.spellId });
  return {
    version: 2,
    prepull: (rot.prepull ?? []).map((p: any) => ({
      id: p.id ?? newRuleId(),
      action: castAction(ref(p)),
      doAt: { const: { val: String(-Math.abs(p.atSeconds || 0)) } },
    })),
    priority: (rot.priority ?? [])
      .filter((r: any) => !r.hidden && (r.spellId || r.itemId))
      .map((r: any) => ({
        id: r.id ?? newRuleId(),
        action: castAction(ref(r)),
        condition: r.condition ? legacyValueToApl(r.condition) : null,
        ...(r.notes ? { extra: { notes: r.notes } } : {}),
      })),
  };
}
