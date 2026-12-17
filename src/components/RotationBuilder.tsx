// Rotation builder: an editable priority list of actions with conditions,
// prepull actions, and the official presets as a starting point. Edits the
// engine's APL JSON directly (see lib/rotation.ts), so loaded presets keep
// everything — parts the builder can't edit are shown read-only.

import { $, Fragment, component$, useComputed$, useContext, useContextProvider, useSignal, useVisibleTask$, type QRL } from '@qwik.dev/core';
import type { BuildConfig } from '~/lib/types';
import {
  EMPTY_ROTATION,
  DEFAULT_CLAUSE,
  METRIC_DEFS,
  OP_DEFS,
  actionBody,
  actionKind,
  aplToRotation,
  castAction,
  changeMetric,
  isTargetUnit,
  metricDef,
  newRuleId,
  NO_ROTATION,
  normalizeRotation,
  rotationIsEmpty,
  valueBody,
  valueKind,
  valueToText,
  type AplAction,
  type AplValue,
  type Namer,
  type Rotation,
  type RotRule,
} from '~/lib/rotation';
import { loadRotationPreset, rotationKeyOf } from '~/lib/simRequest';
import { buildIcon, loadSpecPresets, specIcon, specOf, treeIconForName } from '~/lib/specs';
import { PresetMenu } from './PresetMenu';
import { itemIconFor, itemName, spellIconUrl } from '~/lib/wowDb';
import { ItemDbContext, plain } from '~/lib/workspace';
import { getCharacterMeta } from '~/lib/simEngine';
import { ActionPicker, PickListsContext, RankChip, buildPickLists, type PickLists } from './ActionPicker';
import { describeCondition, describeConditionList, describePrepullTiming, phraseToText, type Phrase } from '~/lib/rotationPhrases';
import type { SimResult } from '~/lib/simEngine';
import { Check, ChevronDown, ChevronUp, Pencil, Plus, RotateCcw, Route, Trash2, X } from './icons';
import { readCollapsed, writeCollapsed } from '~/lib/collapsed';
import { useConfirm } from './ConfirmDialog';
import { Bar, PresetSkeleton, TextBar, TextShape } from './SkeletonParts';

interface Props {
  config: BuildConfig;
  /** The build's own rules (an empty rotation: use the preset as is). */
  onChange$: QRL<(rot: Rotation) => void>;
  /** Switch to an official preset, used as is. */
  onPreset$: QRL<(key: string) => void>;
  /** The last simulation's result, for how often each rule fired. */
  result?: SimResult | null;
}

// Spell and item names/icons for labels. Render-time only (never captured).
const useNames = () => {
  const db = useContext(ItemDbContext);
  const lists = useContext(PickListsContext);
  const namer: Namer = (kind, id) =>
    kind === 'item' ? (db.value ? itemName(db.value, id) : undefined) : (db.value?.spellIconsById.get(id)?.name ?? lists.value?.names[id]);
  const icon = (ref: { spellId?: number; itemId?: number } | undefined) => {
    if (ref?.itemId !== undefined) return db.value ? itemIconFor(db.value, ref.itemId) : undefined;
    const spell = ref?.spellId !== undefined ? db.value?.spellIconsById.get(ref.spellId) : undefined;
    return spell ? spellIconUrl(spell.icon) : undefined;
  };
  return { namer, icon };
};

const refName = (ref: { spellId?: number; itemId?: number } | undefined, namer: Namer) =>
  ref?.itemId !== undefined
    ? (namer('item', ref.itemId) ?? `Item ${ref.itemId}`)
    : ref?.spellId !== undefined
      ? (namer('spell', ref.spellId) ?? `Spell ${ref.spellId}`)
      : 'Pick a spell';

type SpellRef = { spellId?: number; itemId?: number };
type Groups = Rotation['groups'];

// Every spell/item an action runs, in order, following sequences and the
// action groups it references.
function actionRefs(action: AplAction, groups: Groups, seen = new Set<string>()): SpellRef[] {
  const kind = actionKind(action);
  const body = actionBody(action);
  if (kind === 'castSpell' || kind === 'channelSpell') return body.spellId ? [body.spellId] : [];
  if (kind === 'strictSequence' || kind === 'sequence') return (body.actions ?? []).flatMap((a: AplAction) => actionRefs(a, groups, seen));
  if (kind === 'groupReference' && !seen.has(body.groupName)) {
    seen.add(body.groupName);
    const group = groups?.find(g => g.name === body.groupName);
    return (group?.actions ?? []).flatMap((li: { action?: AplAction }) => actionRefs(li.action ?? {}, groups, seen));
  }
  return [];
}

// What an action does, in words, and the spell whose icon represents it;
// castSpell actions are editable spells.
const POTION_SLOTS: Record<string, { label: string; icon: string }> = {
  OtherActionOffensivePotion: { label: 'Drink your offensive potion', icon: 'inv_potion_41' },
  OtherActionResourcePotion: { label: 'Drink your mana / rage potion', icon: 'inv_potion_76' },
  OtherActionDefensivePotion: { label: 'Drink your defensive potion', icon: 'inv_potion_69' },
};

function actionLabel(
  action: AplAction,
  namer: Namer,
  groups?: Groups,
): { label: string; ref?: SpellRef; iconName?: string; editable: boolean } {
  const kind = actionKind(action);
  const body = actionBody(action);
  switch (kind) {
    case 'castSpell': {
      // Potion placeholders: the potion of that kind picked in Settings.
      const potion = POTION_SLOTS[body.spellId?.otherId as string];
      if (potion) return { label: potion.label, iconName: potion.icon, editable: false };
      return { label: refName(body.spellId, namer), ref: body.spellId, editable: true };
    }
    case 'channelSpell':
      return {
        label: `Channel ${refName(body.spellId, namer)}${body.interruptIf ? ` until ${phraseToText(describeCondition(body.interruptIf, namer), namer)}` : ''}`,
        ref: body.spellId,
        editable: false,
      };
    case 'move': {
      const range = valueToText(body.rangeFromTarget);
      return { label: `Move to ${/^[\d.]+$/.test(range) ? `${range} yd` : range} from the target`, iconName: 'ability_rogue_sprint', editable: false };
    }
    case 'autocastOtherCooldowns':
      return { label: 'Use other cooldowns (trinkets, racials…)', iconName: 'inv_misc_pocketwatch_01', editable: false };
    case 'groupReference': {
      // Shown with the spell the group is named after (Evocation), else its first.
      const refs = actionRefs(action, groups);
      const named = refs.find(r => r.spellId !== undefined && namer('spell', r.spellId) === body.groupName);
      const label = `Run group “${body.groupName}”`;
      if (named ?? refs[0]) return { label, ref: named ?? refs[0], editable: false };
      // A group that casts nothing (weapon swaps, waits…) takes its first step's icon.
      const first = groups?.find(g => g.name === body.groupName)?.actions?.[0]?.action;
      const iconName = first && actionKind(first) !== 'groupReference' ? actionLabel(first, namer, groups).iconName : undefined;
      return { label, ...(iconName ? { iconName } : {}), editable: false };
    }
    case 'strictSequence':
    case 'sequence':
      return {
        label: (body.actions ?? []).map((a: AplAction) => actionLabel(a, namer, groups).label).join(', then '),
        ref: actionRefs(action, groups)[0],
        editable: false,
      };
    case 'multidot':
    case 'strictMultidot':
      return { label: `Keep ${refName(body.spellId, namer)} on up to ${body.maxDots ?? 1} targets`, ref: body.spellId, editable: false };
    case 'cancelAura':
      return { label: `Cancel ${refName(body.auraId, namer)}`, ref: body.auraId, editable: false };
    case 'castFriendlySpell':
      return { label: refName(body.spellId, namer), ref: body.spellId, editable: false };
    case 'resetSequence':
      return { label: `Restart sequence “${body.sequenceName}”`, editable: false };
    case 'itemSwap':
      return { label: body.swapSet === 'Swap1' ? 'Swap to your second weapon set' : 'Swap back to your main weapons', iconName: 'inv_sword_04', editable: false };
    case 'wait':
      return { label: `Wait ${valueToText(body.duration)}`, iconName: 'inv_misc_pocketwatch_01', editable: false };
    case 'waitUntil':
      return { label: `Wait until ${phraseToText(describeCondition(body.condition, namer), namer)}`, iconName: 'inv_misc_pocketwatch_01', editable: false };
    case 'startAttack':
      return { label: 'Start auto attacking', iconName: 'inv_sword_04', editable: false };
    case 'petAttack':
      return { label: 'Send your pet in', iconName: 'ability_hunter_beastcall', editable: false };
    case 'castAllStatBuffCooldowns':
      return { label: 'Use every stat-boosting cooldown', iconName: 'inv_misc_pocketwatch_01', editable: false };
    case 'castWarlockAssignedCurse':
      return { label: 'Cast your assigned curse', iconName: 'spell_shadow_chilltouch', editable: false };
    default:
      // Anything else reads as words: changeTarget → "Change target".
      return { label: kind ? kind.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^\w/, c => c.toUpperCase()).replace(/ (\w)/g, (_, c) => ` ${c.toLowerCase()}`) : 'Empty action', editable: false };
  }
}

// A phrase with its spells/auras/items as small inline icon chips.
// Render-time only: takes the names/icons from useNames().
function renderPhrase(phrase: Phrase, namer: Namer, icon: (ref: SpellRef | undefined) => string | undefined) {
  return phrase.map((t, i) => {
    if (typeof t === 'string') return t;
    const src = icon(t.ref);
    return (
      <span key={i} class="whitespace-nowrap font-medium text-slate-200">
        {src && <img src={src} alt="" width={14} height={14} class="mr-1 inline-block h-3.5 w-3.5 rounded-[2px] align-[-3px]" draggable={false} />}
        {refName(t.ref, namer)}
      </span>
    );
  });
}

// "When …" for one condition; "When all of these are true:" plus a bullet
// per part when there are several.
function renderCondition(
  condition: AplValue,
  lead: string,
  namer: Namer,
  icon: (ref: SpellRef | undefined) => string | undefined,
) {
  const list = describeConditionList(condition, namer);
  if (!list) return <>{lead} {renderPhrase(describeCondition(condition, namer), namer, icon)}</>;
  return (
    <>
      {lead} <span class="text-slate-300">{list.join === 'and' ? 'all' : 'any'}</span> of these {list.join === 'and' ? 'are' : 'is'} true:
      <ul class="mt-0.5 space-y-0.5">
        {list.items.map((item, i) => (
          <li key={i} class="flex gap-2">
            <span class="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-slate-500" />
            <span>{renderPhrase(typeof item[0] === 'string' ? [item[0].replace(/^\w/, c => c.toUpperCase()), ...item.slice(1)] : item, namer, icon)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

const formatCasts = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: n < 10 ? 1 : 0 });

const SELECT = 'rounded-sm border border-slate-700 bg-slate-900 py-1 pl-1.5 pr-6 text-[11px] text-slate-200 outline-hidden focus:border-sky-500';
// The rotation menu's "None" (no preset can have this name).
const NONE_KEY = '__none__';

// Bigger to tap on a phone.
const ICON_BTN = 'rounded-sm p-1.5 text-slate-500 hover:bg-slate-800 sm:p-1';

// The builder's layout, shared with RotationSkeleton so the two stay the same shape.
const HEAD = 'flex flex-wrap items-center justify-between gap-2';
const HEAD_START = 'flex items-center gap-2';
const TITLE = 'text-sm font-semibold uppercase tracking-wide text-slate-300';
const COUNT = 'text-[11px] text-slate-500';
const INTRO = 'text-[11px] leading-relaxed text-slate-500';
const RULE = 'rounded-lg border border-slate-700/70 bg-slate-900/60 px-2.5 py-2';
// On a phone the controls take their own line under the rule, so its text keeps the width.
const RULE_LINE = 'flex flex-wrap items-start gap-x-2 gap-y-1 sm:flex-nowrap';
const RULE_NUMBER = 'mt-1 w-4 shrink-0 text-right text-[11px] tabular-nums text-slate-500';
const RULE_TITLE = 'flex min-h-6 items-center gap-1.5';
const RULE_WHEN = 'text-[11px] leading-relaxed text-slate-400';
const RULE_CONTROLS = 'flex w-full shrink-0 items-start justify-end gap-2 sm:w-auto';
const RULE_BUTTONS = 'flex shrink-0 items-center gap-0.5';
// The gap above each rule, where a rule can be added.
const INSERT_POINT = 'relative h-1.5';
const INTRO_TEXT = (
  <>
    At every moment, the sim casts the <span class="text-slate-300">first rule from the top</span> that's ready and whose condition is met.
  </>
);
const CHIP = 'rounded-sm bg-slate-800 px-1.5 py-1 text-[11px] text-slate-300';

// ---------------------------------------------------------------------------
// Condition editor: a tree of all/any groups, "not", comparisons and
// true/false metrics, edited in place as APL JSON.
// ---------------------------------------------------------------------------

// One metric: which value, which spell/aura, on whom.
const MetricEditor = component$<{ value: AplValue; allowBool: boolean; onChange$: QRL<(v: AplValue) => void> }>(
  ({ value, allowBool, onChange$ }) => {
    const { namer } = useNames();
    const def = metricDef(value);
    if (!def) return <span class={CHIP}>{valueToText(value, namer)}</span>;
    const body = valueBody(value);
    const kind = def.kind;
    const refField = def.ref;
    const unitField = def.unitField;
    const ref = refField ? body[refField] : undefined;

    return (
      <>
        <select onChange$={(_, el) => onChange$(changeMetric(value, el.value))} class={`${SELECT} min-w-32`}>
          {METRIC_DEFS.filter(m => allowBool || !m.bool || m.kind === kind).map(m => (
            <option key={m.kind} value={m.kind} selected={m.kind === kind}>
              {m.label}
            </option>
          ))}
        </select>
        {refField && (
          <ActionPicker
            kind={refField === 'auraId' ? 'aura' : 'action'}
            value={ref}
            side={unitField && isTargetUnit(body[unitField]) ? 'target' : 'me'}
            placeholder={refField === 'auraId' ? 'pick aura…' : 'pick spell…'}
            fallbackName={ref ? refName(ref, namer) : undefined}
            onChange$={(next, side) =>
              onChange$({
                [kind]: {
                  ...body,
                  [refField]: next,
                  // Picking from "On target" checks the target, "On you" yourself.
                  ...(unitField && side ? { [unitField]: side === 'target' ? { type: 'CurrentTarget' } : undefined } : {}),
                },
              })
            }
          />
        )}
        {unitField && (
          <select
            onChange$={(_, el) =>
              onChange$({ [kind]: { ...body, [unitField]: el.value === 'target' ? { type: 'CurrentTarget' } : undefined } })
            }
            class={SELECT}
          >
            <option value="me" selected={!isTargetUnit(body[unitField])}>
              on me
            </option>
            <option value="target" selected={isTargetUnit(body[unitField])}>
              on target
            </option>
          </select>
        )}
        {def.threshold && (
          <select onChange$={(_, el) => onChange$({ [kind]: { ...body, threshold: el.value } })} class={SELECT}>
            <option value="E35" selected={body.threshold !== 'E20'}>
              below 35%
            </option>
            <option value="E20" selected={body.threshold === 'E20'}>
              below 20%
            </option>
          </select>
        )}
      </>
    );
  },
);

// "metric op value" / "metric op metric", or a true/false metric on its own.
const ClauseEditor = component$<{ value: AplValue; onChange$: QRL<(v: AplValue) => void> }>(({ value, onChange$ }) => {
  const { namer } = useNames();

  // A true/false metric used directly as the condition.
  if (valueKind(value) !== 'cmp') {
    return (
      <MetricEditor
        value={value}
        allowBool
        onChange$={next =>
          // Picking a numeric metric turns it into a comparison.
          onChange$(metricDef(next)?.bool ? next : { cmp: { op: 'OpGt', lhs: next, rhs: { const: { val: '0' } } } })
        }
      />
    );
  }

  const { op, lhs, rhs } = valueBody(value);
  const rhsIsConst = valueKind(rhs) === 'const';

  return (
    <>
      <MetricEditor
        value={lhs}
        allowBool
        // Picking a true/false metric replaces the comparison with it; a
        // percentage left over from a % metric resets for any other metric.
        onChange$={next => {
          if (metricDef(next)?.bool) return onChange$(next);
          const stalePct = rhsIsConst && String(valueBody(rhs).val).endsWith('%') && !valueKind(next).endsWith('Percent');
          onChange$({ cmp: { op, lhs: next, rhs: stalePct ? { const: { val: '1' } } : rhs } });
        }}
      />
      <select onChange$={(_, el) => onChange$({ cmp: { op: el.value, lhs, rhs } })} class={SELECT}>
        {OP_DEFS.map(o => (
          <option key={o.id} value={o.id} selected={op === o.id}>
            {o.label}
          </option>
        ))}
      </select>
      <select
        onChange$={(_, el) =>
          onChange$({ cmp: { op, lhs, rhs: el.value === 'const' ? { const: { val: '0' } } : { currentManaPercent: {} } } })
        }
        class={SELECT}
      >
        <option value="const" selected={rhsIsConst}>
          value
        </option>
        <option value="metric" selected={!rhsIsConst}>
          metric
        </option>
      </select>
      {rhsIsConst ? (
        <input
          value={valueBody(rhs).val ?? '0'}
          onInput$={(_, el) => onChange$({ cmp: { op, lhs, rhs: { const: { val: el.value } } } })}
          title="A number, or with a unit: 20%, 1.5s, 500ms"
          class="w-20 rounded-sm border border-slate-700 bg-slate-900 px-1.5 py-1 text-[11px] text-slate-100 outline-hidden focus:border-sky-500"
        />
      ) : metricDef(rhs) ? (
        <MetricEditor value={rhs} allowBool={false} onChange$={next => onChange$({ cmp: { op, lhs, rhs: next } })} />
      ) : (
        <span class={CHIP}>{valueToText(rhs, namer)}</span>
      )}
    </>
  );
});

// One node of the condition tree. Groups recurse; anything the editor doesn't
// understand stays intact as a read-only chip.
// Negating a negation cancels out: "not not X" is X.
const negate = (v: AplValue): AplValue => (valueKind(v) === 'not' ? valueBody(v).val : { not: { val: v } });

const CondNode = component$<{
  value: AplValue;
  depth: number;
  /** Already inside a "not": its own toggle undoes it, so no second one here. */
  negated?: boolean;
  onChange$: QRL<(v: AplValue | null) => void>;
}>(
  ({ value, depth, negated = false, onChange$ }) => {
    const { namer } = useNames();
    const kind = valueKind(value);
    const body = valueBody(value);

    if (kind === 'not') {
      return (
        <div class="flex items-start gap-1.5">
          <button
            onClick$={() => onChange$(valueBody(value).val ?? null)}
            title="Remove “not”"
            class="mt-1.5 rounded-sm bg-rose-900/50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-200 hover:bg-rose-900"
          >
            not
          </button>
          <div class="min-w-0 flex-1">
            <CondNode value={body.val} depth={depth} negated onChange$={v => onChange$(v ? negate(v) : null)} />
          </div>
        </div>
      );
    }

    const actions = (
      <>
        {!negated && (
          <button
            onClick$={() => onChange$(negate(value))}
            title="Negate (not)"
            class="rounded-sm px-1 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-600 hover:bg-slate-800 hover:text-rose-300"
          >
            not
          </button>
        )}
        <button onClick$={() => onChange$(null)} class={`${ICON_BTN} hover:text-rose-300`} title="Remove">
          <X class="h-3.5 w-3.5" />
        </button>
      </>
    );

    if (kind === 'and' || kind === 'or') {
      const vals: AplValue[] = body.vals ?? [];
      const other = kind === 'and' ? 'or' : 'and';
      return (
        <div class={`rounded-lg border p-2 ${depth % 2 ? 'border-slate-700 bg-slate-950/40' : 'border-slate-700/70 bg-slate-900/40'}`}>
          <div class="flex flex-wrap items-center gap-1.5">
            <select
              onChange$={(_, el) => onChange$({ [el.value]: { vals } })}
              class={`${SELECT} font-medium`}
              title="Whether all or any of these must hold"
            >
              <option value="and" selected={kind === 'and'}>
                all of
              </option>
              <option value="or" selected={kind === 'or'}>
                any of
              </option>
            </select>
            <span class="text-[11px] text-slate-500">these</span>
            <div class="ml-auto flex items-center gap-1">
              <button
                onClick$={() => onChange$({ [kind]: { vals: [...vals, DEFAULT_CLAUSE] } })}
                class="flex items-center gap-1 rounded-sm border border-slate-600 px-1.5 py-0.5 text-[11px] text-slate-300 hover:bg-slate-800"
              >
                <Plus class="h-3 w-3" /> clause
              </button>
              <button
                onClick$={() => onChange$({ [kind]: { vals: [...vals, { [other]: { vals: [DEFAULT_CLAUSE] } }] } })}
                class="flex items-center gap-1 rounded-sm border border-slate-600 px-1.5 py-0.5 text-[11px] text-slate-300 hover:bg-slate-800"
              >
                <Plus class="h-3 w-3" /> group
              </button>
              {depth > 0 && actions}
            </div>
          </div>
          <div class="mt-1.5 space-y-1.5">
            {vals.map((v, i) => (
              <CondNode
                key={i}
                value={v}
                depth={depth + 1}
                onChange$={next => {
                  const nextVals = next ? vals.map((x, j) => (j === i ? next : x)) : vals.filter((_, j) => j !== i);
                  onChange$(nextVals.length ? { [kind]: { vals: nextVals } } : null);
                }}
              />
            ))}
            {!vals.length && <p class="text-[11px] text-slate-500">No clauses — the rule always runs.</p>}
          </div>
        </div>
      );
    }

    const editable = kind === 'cmp' ? !!metricDef(body.lhs) : !!metricDef(value);
    return (
      <div class="flex items-start gap-1.5 rounded-lg border border-slate-700/70 bg-slate-900/60 px-2 py-1.5">
        <div class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          {editable ? (
            <ClauseEditor value={value} onChange$={onChange$} />
          ) : (
            <span class={CHIP} title="Not editable here; kept as is">
              {valueToText(value, namer)}
            </span>
          )}
        </div>
        <div class="flex shrink-0 items-center pt-0.5">{actions}</div>
      </div>
    );
  },
);

// The root is always shown as a group, so clauses can be added to a single
// condition; a one-clause group is stored as just that clause.
const ConditionEditor = component$<{
  condition: AplValue | null;
  onChange$: QRL<(v: AplValue | null) => void>;
  onClose$: QRL<() => void>;
}>(({ condition, onChange$, onClose$ }) => {
  const kind = valueKind(condition);
  const root: AplValue = condition && (kind === 'and' || kind === 'or') ? condition : { and: { vals: condition ? [condition] : [] } };
  return (
    <div class="mt-2 rounded-lg border border-sky-900/60 bg-slate-950/60 p-2">
      <div class="mb-1.5 flex items-center justify-between">
        <span class="text-[11px] text-slate-400">Run only when</span>
        <button onClick$={onClose$} title="Done" class={`${ICON_BTN} text-slate-400 hover:text-slate-200`}>
          <Check class="h-3.5 w-3.5" />
        </button>
      </div>
      <CondNode
        value={root}
        depth={0}
        onChange$={next => {
          const nextKind = valueKind(next);
          const vals: AplValue[] | undefined = nextKind === 'and' || nextKind === 'or' ? valueBody(next).vals : undefined;
          onChange$(vals?.length === 1 ? vals[0] : next);
        }}
      />
    </div>
  );
});

// ---------------------------------------------------------------------------
// Rule row
// ---------------------------------------------------------------------------

const RuleRow = component$<{
  rule: RotRule;
  index: number;
  isLast: boolean;
  groups: Groups;
  /** Casts per fight in the last simulation (null: no result to show). */
  casts: { value: number; shared: boolean } | null;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onChange$: QRL<(r: RotRule) => void>;
  onRemove$: QRL<() => void>;
  onMove$: QRL<(dir: -1 | 1) => void>;
}>(({ rule, index, isLast, groups, casts, canMoveUp, canMoveDown, onChange$, onRemove$, onMove$ }) => {
  const editingCond = useSignal(false);
  const showSteps = useSignal(false);
  const lists = useContext(PickListsContext);
  const { namer, icon } = useNames();

  const kind = actionKind(rule.action);
  const { label, ref, iconName, editable } = actionLabel(rule.action, namer, groups);
  // A new rule without a spell yet opens straight on its spell picker.
  const needsSpell = editable && kind === 'castSpell' && ref?.spellId === undefined && ref?.itemId === undefined;
  const iconUrl = iconName ? spellIconUrl(iconName) : icon(ref);
  const notes = rule.extra?.notes as string | undefined;

  // Spells and items this character doesn't have are skipped by the sim.
  const options = lists.value?.actions.flatMap(g => g.options);
  const unavailable =
    !!options &&
    (kind === 'castSpell' || kind === 'channelSpell') &&
    !needsSpell &&
    ref !== undefined &&
    !options.some(o => (ref?.itemId !== undefined ? o.itemId === ref.itemId : o.ranks.some(r => r.id === ref?.spellId)));

  const group = kind === 'groupReference' ? groups?.find(g => g.name === actionBody(rule.action).groupName) : undefined;

  return (
    <div data-sk="rotation-rule" class={`group/rule ${RULE} ${unavailable ? 'opacity-60' : ''}`}>
      <div class={RULE_LINE}>
        <span class={RULE_NUMBER} title="Priority: checked top to bottom">
          {index + 1}
        </span>
        {iconUrl ? (
          <img src={iconUrl} alt="" width={24} height={24} class="h-6 w-6 shrink-0 rounded-sm" draggable={false} />
        ) : (
          <span class="h-6 w-6 shrink-0 rounded-sm border border-dashed border-slate-700" />
        )}
        <div class="min-w-0 flex-1">
          <div class={RULE_TITLE}>
            {/* The spell's name is its picker. */}
            {editable ? (
              <ActionPicker
                variant="title"
                kind="action"
                value={ref}
                placeholder="Pick a spell…"
                fallbackName={label}
                startOpen={needsSpell}
                onChange$={next => onChange$({ ...rule, action: castAction(next ?? {}) })}
              />
            ) : (
              <span class="text-xs font-medium text-amber-200/90" title="Kept from the preset as is">
                {label}
              </span>
            )}
            {group && (
              <button
                onClick$={() => (showSteps.value = !showSteps.value)}
                class="flex items-center gap-0.5 rounded-sm px-1 text-[10px] text-slate-500 hover:bg-slate-800 hover:text-slate-300"
              >
                {`${group.actions?.length ?? 0} steps`}
                <ChevronDown class={`h-3 w-3 transition-transform ${showSteps.value ? 'rotate-180' : ''}`} />
              </button>
            )}
          </div>
          {/* What makes the rule fire, in words. */}
          <div class="text-[11px] leading-relaxed text-slate-400">
            {rule.condition ? (
              renderCondition(rule.condition, 'When', namer, icon)
            ) : isLast ? (
              <span class="italic">Filler — when nothing above applies</span>
            ) : (
              <span class="italic">Whenever it's ready</span>
            )}
          </div>
          {unavailable && (
            <p class="text-[11px] text-amber-300/90">
              {ref?.itemId !== undefined ? 'Not equipped' : "Your character doesn't have this (missing talent or rank)"} — the sim skips it.
            </p>
          )}
          {notes && <p class="text-[11px] italic text-slate-500">{notes}</p>}
          {group && showSteps.value && (
            <ol class="mt-1.5 space-y-2 border-l border-slate-700 pl-2.5">
              {(group.actions ?? []).map((li: { action?: AplAction }, j: number) => {
                const step = actionLabel(li.action ?? {}, namer, groups);
                const stepIcon = step.iconName ? spellIconUrl(step.iconName) : icon(step.ref);
                return (
                  <li key={j} class="text-[11px] leading-relaxed text-slate-400">
                    <div class="font-medium text-slate-200">
                      {stepIcon && <img src={stepIcon} alt="" width={14} height={14} class="mr-1 inline-block h-3.5 w-3.5 rounded-[2px] align-[-3px]" />}
                      {step.label}
                    </div>
                    {li.action?.condition && <div>{renderCondition(li.action.condition, 'When', namer, icon)}</div>}
                  </li>
                );
              })}
            </ol>
          )}
        </div>
        <div class={RULE_CONTROLS}>
          {/* How often it actually fired in the last simulation. */}
          {casts && (
            <span
              class={`mt-1 w-14 shrink-0 text-right text-[11px] tabular-nums ${casts.value < 0.05 ? 'text-amber-300/80' : 'text-slate-400'}`}
              title={`Casts per fight in your last simulation${casts.shared ? ' — counted across every rule using this spell' : ''}`}
            >
              {casts.value < 0.05 ? 'never' : `${formatCasts(casts.value)}×${casts.shared ? '*' : ''}`}
            </span>
          )}
          {/* A fixed slot, so the chip appearing on hover moves nothing. */}
          <div class="mt-0.5 flex w-12 shrink-0 justify-end">
            {editable && <RankChip value={ref} onChange$={next => onChange$({ ...rule, action: castAction(next) })} />}
          </div>
          <div class={RULE_BUTTONS}>
            <button onClick$={() => onMove$(-1)} disabled={!canMoveUp} class={`${ICON_BTN} hover:text-slate-200 disabled:opacity-25`} title="Move up">
              <ChevronUp class="h-3.5 w-3.5" />
            </button>
            <button onClick$={() => onMove$(1)} disabled={!canMoveDown} class={`${ICON_BTN} hover:text-slate-200 disabled:opacity-25`} title="Move down">
              <ChevronDown class="h-3.5 w-3.5" />
            </button>
            <button
              onClick$={() => (editingCond.value = !editingCond.value)}
              class={`rounded-sm p-1.5 hover:bg-slate-800 sm:p-1 ${editingCond.value ? 'text-sky-300' : 'text-slate-500 hover:text-slate-200'}`}
              title="Edit condition"
            >
              <Pencil class="h-3.5 w-3.5" />
            </button>
            <button onClick$={onRemove$} class={`${ICON_BTN} hover:text-rose-300`} title="Remove rule">
              <Trash2 class="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {editingCond.value && (
        <ConditionEditor
          condition={rule.condition}
          onChange$={condition => onChange$({ ...rule, condition })}
          onClose$={() => (editingCond.value = false)}
        />
      )}
    </div>
  );
});

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------

// A spell to start a new rule with: the one the rotation casts most (the
// filler, usually), else the character's first castable spell, at its
// highest rank.
const starterSpell = (lists: PickLists | null, rot: Rotation): number | undefined => {
  const options = lists?.actions.flatMap(g => g.options) ?? [];
  const known = new Set(options.flatMap(o => o.ranks.map(r => r.id)));
  const used = rot.priority.map(r => actionBody(r.action).spellId?.spellId).filter((id): id is number => id !== undefined && known.has(id));
  return used[used.length - 1] ?? options.find(o => o.itemId === undefined)?.ranks[0]?.id;
};

// The gap above a rule, which adds one there: a line and "+ Add rule here"
// on hover (on a touch screen, a faint "+" always).
const InsertPoint = ({ index, onInsert$ }: { index: number; onInsert$: QRL<(at: number) => void> }) => {
  const label = index === 0 ? 'Add a rule at the top' : `Add a rule above rule ${index + 1}`;
  return (
    <div class={INSERT_POINT}>
      <button
        onClick$={() => onInsert$(index)}
        class="absolute inset-x-0 -inset-y-1.5 z-10 flex items-center justify-center opacity-0 transition-opacity hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-70"
        title={label}
        aria-label={label}
      >
        <span class="absolute inset-x-2 top-1/2 h-px -translate-y-1/2 bg-sky-500/70 pointer-coarse:hidden" aria-hidden="true" />
        <span class="relative flex items-center gap-1 rounded-full border border-sky-500/70 bg-slate-900 px-1.5 py-px text-[10px] font-medium text-sky-300 pointer-coarse:px-0.5">
          <Plus class="h-3 w-3" />
          <span class="pointer-coarse:hidden">Add rule here</span>
        </span>
      </button>
    </div>
  );
};

export const RotationBuilder = component$<Props>(({ config, onChange$, onPreset$, result }) => {
  const showPrepull = useSignal(false);
  const confirm = useConfirm();
  // Collapsed (a Rogue's rules are long): remembered in this browser.
  const collapsed = useSignal(readCollapsed('rotation'));
  const db = useContext(ItemDbContext);
  const lists = useSignal<PickLists | null>(null);
  useContextProvider(PickListsContext, lists);
  const { namer, icon } = useNames();

  // What this character can cast, straight from the engine: re-read when
  // anything that grants spells or auras changes (class, talents, gear,
  // consumables, buffs).
  // eslint-disable-next-line qwik/no-use-visible-task -- the engine runs in the browser only
  useVisibleTask$(({ track, cleanup }) => {
    track(() => [config.classId, config.race, config.talents, JSON.stringify(config.gear), JSON.stringify(config.simSettings)]);
    const itemDb = track(() => db.value);
    if (!itemDb) return;
    let alive = true;
    const timer = setTimeout(async () => {
      try {
        const meta = await getCharacterMeta(plain(config));
        if (alive) lists.value = buildPickLists(meta, itemDb);
      } catch (e) {
        console.warn('Could not read the character’s spells from the engine:', e);
      }
    }, 300);
    cleanup(() => {
      alive = false;
      clearTimeout(timer);
    });
    // Load as soon as the page is ready, not when the section scrolls into
    // view, so the list is there by the time anyone opens a picker.
  }, { strategy: 'document-ready' });

  // The selected official preset's rules (also fetched during SSR). An
  // untouched build simulates exactly these, so they're shown as its rules;
  // editing any of them turns them into the build's own copy.
  const preset = useComputed$(async ({ track }) => {
    const build = track(() => ({ classId: config.classId, spec: config.spec, talents: config.talents, rotationKey: config.rotationKey }));
    const spec = specOf(build);
    const specPresets = spec ? await loadSpecPresets(spec.key) : null;
    const names = specPresets?.rotations.map(r => r.name) ?? [];
    // The talents each rotation goes with, for an icon when its name has none.
    const talentsFor = Object.fromEntries((specPresets?.talents ?? []).filter(t => t.rotation).map(t => [t.rotation!, t.talents]));
    try {
      const apl = await loadRotationPreset(build as BuildConfig);
      return { rotation: aplToRotation(apl), key: (await rotationKeyOf(build as BuildConfig)) ?? '', names, talentsFor, error: null };
    } catch (e) {
      return { rotation: EMPTY_ROTATION, key: '', names, talentsFor, error: e instanceof Error ? e.message : 'Preset failed to load.' };
    }
  });

  const own = normalizeRotation(config.rotation);
  const customized = !rotationIsEmpty(own);
  // "None": no rules at all; any rules of the build's own, to confirm before replacing.
  const none = !!own.none && !own.priority.length && !own.prepull.length;
  const hasRules = !!(own.priority.length || own.prepull.length);
  const rot: Rotation = customized ? own : preset.value.rotation;
  const presets = preset.value.names;
  const currentKey = preset.value.key;

  // Casts per fight by spell/item in the last result, and how many rules use each.
  const refKey = (r: SpellRef) => (r.itemId !== undefined ? `i${r.itemId}` : `s${r.spellId}`);
  const castsBy = new Map<string, number>();
  for (const a of result?.actions ?? []) {
    const key = a.itemId !== undefined ? `i${a.itemId}` : `s${a.spellId}`;
    castsBy.set(key, (castsBy.get(key) ?? 0) + a.casts);
  }
  const ruleRefs = rot.priority.map(r => [...new Set(actionRefs(r.action, rot.groups).map(refKey))]);
  const usedBy = new Map<string, number>();
  ruleRefs.forEach(keys => keys.forEach(k => usedBy.set(k, (usedBy.get(k) ?? 0) + 1)));
  const castsFor = (i: number) =>
    result?.actions && ruleRefs[i].length
      ? { value: ruleRefs[i].reduce((sum, k) => sum + (castsBy.get(k) ?? 0), 0), shared: ruleRefs[i].some(k => (usedBy.get(k) ?? 0) > 1) }
      : null;

  // A new rule (a spell the character has, no condition) at a place in the list.
  const insertRule = $((at: number) => {
    const rule: RotRule = { id: newRuleId(), action: castAction({ spellId: starterSpell(lists.value, rot) }), condition: null };
    onChange$({ ...rot, priority: [...rot.priority.slice(0, at), rule, ...rot.priority.slice(at)] });
  });

  return (
    <div class="space-y-3">
      <div class={HEAD} data-sk="rotation-head">
        <div class={HEAD_START}>
          <Route class="h-4 w-4 text-sky-400" />
          <h3 class={TITLE}>
            <button
              onClick$={() => {
                collapsed.value = !collapsed.value;
                writeCollapsed('rotation', collapsed.value);
              }}
              class="flex items-center gap-1 uppercase hover:text-slate-100"
              aria-expanded={!collapsed.value}
              title={collapsed.value ? 'Show the rules' : 'Hide the rules'}
            >
              Rotation
              <ChevronDown class={`h-4 w-4 text-slate-500 transition-transform ${collapsed.value ? '-rotate-90' : ''}`} />
            </button>
          </h3>
          <span class={COUNT}>
            {rot.priority.length} rules · {rot.prepull.length} prepull
          </span>
          {customized && !none && (
            <span class="rounded-sm bg-sky-900/50 px-1.5 py-px text-[10px] font-medium text-sky-300" title={`Your own rules, started from the ${currentKey} preset`}>
              customized
            </span>
          )}
        </div>
        <div class="flex items-center gap-2">
          <PresetMenu
            title="The official rotation to use — edit any rule below to make it your own"
            options={[
              { key: NONE_KEY, label: 'None', trigger: 'No rotation', sub: 'Start from scratch: no rules, so nothing is cast' },
              ...presets.map(p => {
                const talents = preset.value.talentsFor[p];
                const tree =
                  treeIconForName(config.classId, p) ??
                  (talents ? buildIcon({ classId: config.classId, talents })?.icon : undefined) ??
                  specIcon(specOf(config)?.key);
                return { key: p, label: p, ...(tree ? { icon: spellIconUrl(tree) } : {}) };
              }),
            ]}
            activeKey={none ? NONE_KEY : currentKey}
            none="Pick a preset"
            suffix=" preset"
            onPick$={async key => {
              if (key === NONE_KEY) {
                if (hasRules && !(await confirm({ title: 'Remove all your rules?', message: 'The rotation starts empty, so nothing is cast until you add rules.', confirmLabel: 'Remove rules', danger: true }))) return;
                onChange$(NO_ROTATION);
                return;
              }
              if (hasRules && !(await confirm({ title: `Use the ${key} preset?`, message: 'It replaces the rules you made.', confirmLabel: 'Replace rules', danger: true }))) return;
              onPreset$(key);
            }}
          />
          {customized && (
            <button
              onClick$={() => onChange$(EMPTY_ROTATION)}
              class="flex items-center gap-1 rounded-lg border border-slate-600 px-2 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
              title={none ? `Use the ${currentKey} preset again` : `Discard your changes and use the ${currentKey} preset as is`}
            >
              <RotateCcw class="h-3.5 w-3.5" />
              Reset
            </button>
          )}
        </div>
      </div>
      {!collapsed.value && (
        <>
          {!customized && preset.value.error && (
            <p class="text-xs text-rose-400">Could not load the {currentKey} preset: {preset.value.error}</p>
          )}
          <p class={INTRO} data-sk="rotation-intro">
            {INTRO_TEXT}
            {result?.actions ? ' The numbers on the right are casts per fight in your last simulation.' : ''}
          </p>

          {/* Priority list: the engine runs the first rule whose condition holds.
              Each gap (and above the first rule) can add a rule right there. */}
          <div>
            {rot.priority.map((r, i) => (
              <Fragment key={r.id}>
              <InsertPoint index={i} onInsert$={insertRule} />
              <RuleRow
                rule={r}
                index={i}
                isLast={i === rot.priority.length - 1}
                casts={castsFor(i)}
                groups={rot.groups}
                canMoveUp={i > 0}
                canMoveDown={i < rot.priority.length - 1}
                onChange$={next => onChange$({ ...rot, priority: rot.priority.map(x => (x.id === r.id ? next : x)) })}
                onRemove$={() => onChange$({ ...rot, priority: rot.priority.filter(x => x.id !== r.id) })}
                onMove$={dir => {
                  const next = [...rot.priority];
                  const to = i + dir;
                  if (to < 0 || to >= next.length) return;
                  [next[i], next[to]] = [next[to], next[i]];
                  onChange$({ ...rot, priority: next });
                }}
              />
              </Fragment>
            ))}
            {!rot.priority.length && (
              <p class="rounded-lg border border-dashed border-slate-700 px-3 py-4 text-center text-xs text-slate-500">
                No rules — add one: the sim runs the topmost rule whose condition holds, top to bottom.
              </p>
            )}
          </div>

          <button
            onClick$={() => insertRule(rot.priority.length)}
            class="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-600 py-2 text-xs text-slate-400 transition-colors hover:border-sky-500 hover:text-sky-300"
          >
            <Plus class="h-3.5 w-3.5" />
            Add rule
          </button>

          {/* Prepull: actions before the fight starts */}
          <div class="rounded-lg border border-slate-700/70">
            <button onClick$={() => (showPrepull.value = !showPrepull.value)} class="flex w-full items-center justify-between px-3 py-2 text-left">
              <span class="text-xs font-semibold uppercase tracking-wide text-slate-400">Prepull casts</span>
              <span class="text-[11px] text-slate-500">{rot.prepull.length ? `${rot.prepull.length} set` : 'none'}</span>
            </button>
            {showPrepull.value && (
              <div class="border-t border-slate-700/70 p-3">
                <div class="space-y-1.5">
                  {rot.prepull.map(p => {
                    const { label, ref, iconName, editable } = actionLabel(p.action, namer, rot.groups);
                    const iconUrl = iconName ? spellIconUrl(iconName) : icon(ref);
                    const isConst = valueKind(p.doAt) === 'const';
                    const timing = describePrepullTiming(p.doAt, ref, namer);
                    const options = lists.value?.actions.flatMap(g => g.options);
                    const unavailable =
                      !!options &&
                      (ref?.spellId !== undefined || ref?.itemId !== undefined) &&
                      !options.some(o => (ref?.itemId !== undefined ? o.itemId === ref.itemId : o.ranks.some(r => r.id === ref?.spellId)));
                    return (
                      <div key={p.id} class="flex flex-wrap items-center gap-2 rounded-lg border border-slate-700/70 bg-slate-900/60 px-2.5 py-1.5">
                        {/* The picker shows its own icon. */}
                        {!editable && iconUrl && <img src={iconUrl} alt="" width={20} height={20} class="h-5 w-5 rounded-sm" draggable={false} />}
                        {editable ? (
                          <ActionPicker
                            kind="action"
                            value={ref}
                            placeholder="Pick a spell…"
                            fallbackName={label}
                            onChange$={next =>
                              onChange$({
                                ...rot,
                                prepull: rot.prepull.map(x => (x.id === p.id ? { ...x, action: castAction(next ?? {}) } : x)),
                              })
                            }
                          />
                        ) : (
                          <span class="text-xs text-slate-100">{label}</span>
                        )}
                        {isConst ? (
                          <>
                            <input
                              type="number"
                              step="0.5"
                              min={0}
                              value={Math.abs(parseFloat(valueBody(p.doAt).val) || 0)}
                              onInput$={(_, el) =>
                                onChange$({
                                  ...rot,
                                  prepull: rot.prepull.map(x =>
                                    x.id === p.id ? { ...x, doAt: { const: { val: String(-Math.abs(Number(el.value) || 0)) } } } : x,
                                  ),
                                })
                              }
                              class="w-16 rounded-sm border border-slate-700 bg-slate-900 px-1.5 py-1 text-[11px] text-slate-100 outline-hidden focus:border-sky-500"
                            />
                            <span class="text-[11px] text-slate-500">s before the pull</span>
                          </>
                        ) : (
                          <button
                            onClick$={() =>
                              onChange$({ ...rot, prepull: rot.prepull.map(x => (x.id === p.id ? { ...x, doAt: { const: { val: '-1' } } } : x)) })
                            }
                            title="Timed by the preset — click to use a fixed time instead"
                            class="rounded-sm px-1 py-1 text-left text-[11px] text-slate-400 hover:bg-slate-800"
                          >
                            {renderPhrase(timing, namer, icon)}
                          </button>
                        )}
                        {unavailable && (
                          <span class="text-[11px] text-amber-300/90">
                            {ref?.itemId !== undefined ? 'not equipped' : "your character doesn't have this"} — skipped
                          </span>
                        )}
                        <button
                          onClick$={() => onChange$({ ...rot, prepull: rot.prepull.filter(x => x.id !== p.id) })}
                          class={`ml-auto ${ICON_BTN} hover:text-rose-300`}
                          title="Remove"
                        >
                          <Trash2 class="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
                <button
                  onClick$={() =>
                    onChange$({
                      ...rot,
                      prepull: [
                        ...rot.prepull,
                        {
                          id: newRuleId(),
                          action: castAction({ spellId: starterSpell(lists.value, rot) }),
                          doAt: { const: { val: '-2' } },
                        },
                      ],
                    })
                  }
                  class="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-600 py-1.5 text-xs text-slate-400 hover:border-sky-500 hover:text-sky-300"
                >
                  <Plus class="h-3.5 w-3.5" />
                  Add prepull cast
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
});

/**
 * RotationBuilder while it loads: its header, the same introduction (so it
 * wraps the same), and rules shaped like real ones. How many rules there are
 * isn't known yet; the page skeleton's card keeps the height it had last time.
 */
export const RotationSkeleton = () => (
  <div class="space-y-3">
    <div class={HEAD} data-sk="rotation-head">
      <div class={HEAD_START}>
        <Bar class="h-4 w-4" />
        <h3 class={TITLE}>
          <TextBar class="w-24" />
        </h3>
        <span class={COUNT}>
          <TextBar class="w-24" />
        </span>
      </div>
      <PresetSkeleton label={false} />
    </div>
    <p class={INTRO} data-sk="rotation-intro">
      <TextShape>{INTRO_TEXT}</TextShape>
    </p>
    <div>
      {Array.from({ length: 8 }, (_, i) => (
        <Fragment key={i}>
          <div class={INSERT_POINT} />
          <div data-sk="rotation-rule" class={RULE}>
            <div class={RULE_LINE}>
              <span class={RULE_NUMBER}>
                <TextBar class="w-2" />
              </span>
              <Bar class="h-6 w-6 shrink-0" />
              <div class="min-w-0 flex-1">
                <div class={RULE_TITLE}>
                  <TextBar class={`text-xs ${i % 3 ? 'w-28' : 'w-36'}`} />
                </div>
                <div class={RULE_WHEN}>
                  <TextBar class={i % 2 ? 'w-56' : 'w-40'} />
                </div>
              </div>
              <div class={RULE_CONTROLS}>
                <div class={RULE_BUTTONS}>
                  {[0, 1, 2, 3].map(b => (
                    <span key={b} class={ICON_BTN}>
                      <span class="block h-3.5 w-3.5" />
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </Fragment>
      ))}
    </div>
  </div>
);
