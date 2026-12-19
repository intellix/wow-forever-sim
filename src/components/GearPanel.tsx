import { Pending, component$, Fragment, useContext, useSignal, useTask$, useVisibleTask$, type QRL } from '@qwik.dev/core';
import { SLOTS, SLOT_LABELS, CLASS_NAMES, type BuildConfig, type GearEntry } from '~/lib/types';
import { displayStats, enchantsForSlot, isAbsentItem, enchantStatList, formatStats, QUALITY_COLORS, type WowItem, type WowEnchant } from '~/lib/wowDb';
import { HoverStatContext, ItemDbContext, armoryAgeNote, timeAgo } from '~/lib/workspace';
import { enchantWowheadUrl, wowheadUrl } from '~/lib/wowhead';
import { WowheadLink } from './WowheadLink';
import { ItemIcon } from './ItemIcon';
import { ItemTooltip } from './ItemTooltip';
import { ItemPicker } from './ItemPicker';
import { Info, RotateCcw } from './icons';
import { CheapUpgrades, GoldCoins } from './CheapUpgrades';
import { GearPresetSelect } from './PresetBar';
import { specOf } from '~/lib/specs';
import { gearScore } from '~/lib/gearScore';
import { Bar, PresetSkeleton, TextBar, TextShape } from './SkeletonParts';

interface GearPanelProps {
  config: BuildConfig;
  imported: Pick<BuildConfig, 'gear' | 'talents'> | null;
  /** When the Armory's data was from (the character's last logout, ms). */
  armoryAsOf?: number;
  onChange$: QRL<(gear: Array<GearEntry | null>) => void>;
}

interface EnchantOption {
  effectId: number;
  name: string;
  stats: Record<string, number>;
  /** For its Wowhead page. */
  itemId: number;
  spellId: number;
}

// Forever has necklace enchants too.
const ENCHANTABLE = new Set([0, 1, 2, 3, 4, 5, 6, 8, 9, 14, 15, 16]);
// First slot of each gear group after armor: rings, trinkets, weapons.
const GROUP_STARTS = new Set([10, 12, 14]);

// The panel's layout, shared with GearSkeleton so the two stay the same shape.
const CHEAP_BUTTON = 'flex h-9 items-center gap-1.5 rounded-lg border border-amber-500/50 px-2.5 text-xs font-medium';
const HEAD = 'mb-3 flex min-h-9 items-center justify-between gap-4';
const TITLE = 'text-sm font-semibold uppercase tracking-wide text-slate-400';
// One line at any width (it's what the skeleton has): cut short on a narrow phone.
const SUBTITLE = 'mt-0.5 truncate text-xs text-slate-500';
const HEAD_TEXT = 'min-w-0';
const GRID = 'grid grid-cols-1 gap-x-6 sm:grid-cols-2';
const RULE = 'my-2.5 h-px bg-slate-700/25 sm:col-span-2';
const ROW = 'relative flex items-center gap-3 rounded-lg px-2 py-1.5';
const LABEL_LINE = 'text-[10px] font-semibold uppercase leading-tight tracking-wide text-slate-500';
const NAME_LINE = 'flex min-w-0 items-center text-sm leading-tight';
const ENCHANT_LINE = 'mt-0.5 flex h-4 min-w-0 items-center text-xs leading-tight';

// What an enchant gives, as the chips name it: its stats (Spell Power and
// Armor merged as displayed), or "Special effect" for a proc like Crusader.
const SPECIAL = 'Special effect';
const enchantTraits = (e: EnchantOption): string[] => {
  const stats = displayStats(e.stats).map(([n]) => n);
  return stats.length ? stats : [SPECIAL];
};
const statValue = (e: EnchantOption, stat: string) => displayStats(e.stats).find(([n]) => n === stat)?.[1] ?? 0;

// Enchant list for one slot: a search, and a chip per stat the slot's
// enchants give (only those), to narrow it to, say, every Intellect one.
const EnchantPicker = component$<{
  slotIndex: number;
  itemId: number;
  hasEnchant: boolean;
  onPick$: QRL<(effectId: number | undefined) => void>;
  onClose$: QRL<() => void>;
}>(({ slotIndex, itemId, hasEnchant, onPick$, onClose$ }) => {
  const options = useSignal<EnchantOption[] | null>(null);
  const query = useSignal('');
  const stat = useSignal<string | null>(null);
  const inputRef = useSignal<HTMLInputElement>();

  useTask$(async () => {
    options.value = await enchantsForSlot(slotIndex, itemId);
  });
  // eslint-disable-next-line qwik/no-use-visible-task -- focus the search box on open
  useVisibleTask$(() => inputRef.value?.focus());

  const all = options.value ?? [];
  // Chips: every stat some enchant here gives, the most common first.
  const counts = new Map<string, number>();
  for (const e of all) for (const t of enchantTraits(e)) counts.set(t, (counts.get(t) ?? 0) + 1);
  const chips = [...counts.entries()].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
  const q = query.value.trim().toLowerCase();
  const picked = stat.value;
  const shown = all
    .filter(e => !picked || enchantTraits(e).includes(picked))
    .filter(e => !q || e.name.toLowerCase().includes(q) || formatStats(e.stats).toLowerCase().includes(q))
    // With a stat picked, the most of it first.
    .sort((x, y) => (picked && picked !== SPECIAL ? statValue(y, picked) - statValue(x, picked) : 0));

  return (
    <>
      <div class="fixed inset-0 z-30" onClick$={onClose$} />
      <div class="absolute inset-x-2 top-full z-40 mt-1 rounded-lg border border-slate-700 bg-slate-900 shadow-2xl">
        <input
          ref={inputRef}
          bind:value={query}
          placeholder="Search enchants…"
          class="w-full rounded-t-lg border-b border-slate-700 bg-slate-800 px-3 py-2 text-sm text-slate-100 outline-hidden placeholder:text-gray-400"
        />
        {chips.length > 1 && (
          <div class="flex flex-wrap gap-1 border-b border-slate-800 px-2.5 py-2">
            {chips.map(([name, n]) => (
              <button
                key={name}
                onClick$={() => (stat.value = stat.value === name ? null : name)}
                class={`rounded-full border px-2 py-0.5 text-[11px] transition-colors ${
                  picked === name ? 'border-emerald-500 bg-emerald-900/40 text-emerald-200' : 'border-slate-700 text-slate-400 hover:border-slate-500 hover:text-slate-200'
                }`}
                title={`${n} enchant${n === 1 ? '' : 's'} with ${name}`}
              >
                {name}
              </button>
            ))}
          </div>
        )}
        <ul class="max-h-64 overflow-y-auto">
          {hasEnchant && !picked && !q && (
            <li>
              <button onClick$={() => onPick$(undefined)} class="w-full px-3 py-2 text-left text-xs text-slate-400 hover:bg-slate-800">
                Remove enchant
              </button>
            </li>
          )}
          {shown.map(e => (
            <li key={e.effectId} class="group/ench flex items-center pr-1.5 hover:bg-slate-800">
              <button onClick$={() => onPick$(e.effectId)} class="min-w-0 flex-1 px-3 py-2 text-left">
                <span class="block text-xs text-emerald-300">{e.name}</span>
                <span class="block text-[10px] text-slate-400">{formatStats(e.stats)}</span>
              </button>
              <WowheadLink href={enchantWowheadUrl(e)} name={e.name} class="opacity-0 focus:opacity-100 group-hover/ench:opacity-100 pointer-coarse:opacity-100" />
            </li>
          ))}
          {!options.value && <li class="px-3 py-2 text-xs text-slate-500">Loading enchants…</li>}
          {options.value && !shown.length && <li class="px-3 py-2 text-xs text-slate-500">No enchants match.</li>}
        </ul>
      </div>
    </>
  );
});

// How a slot differs from the imported gear: another item (or none), or the
// same item with another enchant.
type SlotChange = 'item' | 'enchant' | null;
function slotChange(now: GearEntry | null, was: GearEntry | null | undefined): SlotChange {
  if (was === undefined) return null; // nothing imported to compare with
  if ((now?.id ?? 0) !== (was?.id ?? 0)) return 'item';
  if ((now?.enchant ?? 0) !== (was?.enchant ?? 0)) return 'enchant';
  return null;
}

const GearSlot = component$<{
  slotIndex: number;
  entry: GearEntry | null;
  item: WowItem | null;
  enchant: WowEnchant | null;
  classId: number;
  /** The spec (SpecKey), for its stat weights in the item list. */
  spec?: string;
  race: string;
  loading: boolean;
  /** What this slot held when imported; undefined for a build with no import. */
  imported?: GearEntry | null;
  /** The imported item and enchant, in words, for the revert button. */
  importedLabel?: string;
  /** While a stat is pointed at in the Simulation panel: how much of it this slot gives (0: none). */
  highlight?: { stat: string; amount: number };
  onChange$: QRL<(next: GearEntry | null) => void>;
}>(({ slotIndex, entry, item, enchant, classId, spec, race, loading, imported, importedLabel, highlight, onChange$ }) => {
  const open = useSignal(false);
  const enchantOpen = useSignal(false);
  // Its tooltip, opened by a tap (a touch screen's ⓘ).
  const info = useSignal(false);

  const label = SLOT_LABELS[SLOTS[slotIndex]];
  const enchantStats = enchant ? formatStats(enchantStatList(enchant)) : '';
  const change = slotChange(entry, imported);

  return (
    <div
      data-sk="gear-slot"
      class={`group/slot ${ROW} transition-[background-color,opacity,box-shadow] hover:bg-slate-800/60 ${
        highlight ? (highlight.amount > 0 ? 'bg-amber-400/10 ring-1 ring-amber-400/50' : 'opacity-35') : ''
      }`}
    >
      {/* Changed from the import: an accent on the row's edge. */}
      {change && <span class="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-amber-400/80" aria-hidden="true" />}
      {/* Icon doubles as the Change button; pencil hint on hover. */}
      <button
        onClick$={() => {
          open.value = !open.value;
          enchantOpen.value = false;
        }}
        class="relative shrink-0 rounded-sm"
        title={item ? `Change ${label}` : `Add ${label}`}
      >
        <ItemIcon item={item} size={48} />
        <span class="absolute inset-0 hidden items-center justify-center rounded-sm bg-slate-950/70 group-hover/slot:flex">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="text-sky-300"
          >
            <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
          </svg>
        </span>
      </button>

      <div class="min-w-0 flex-1">
        <div class={LABEL_LINE}>
          {label}
          {change && (
            <span class="ml-1.5 font-medium normal-case tracking-normal text-amber-300/90" title={`Imported: ${importedLabel}`}>
              {change === 'enchant' ? 'enchant changed' : 'changed'}
            </span>
          )}
        </div>
        <div class={NAME_LINE}>
          {item ? (
            <ItemTooltip item={item} side="left" open={info.value} onClose$={() => (info.value = false)}>
              <button
                class="truncate font-medium hover:underline"
                style={{ color: QUALITY_COLORS[item.quality] ?? '#9d9d97' }}
                title={`Change ${label}`}
                onClick$={() => {
                  open.value = !open.value;
                  enchantOpen.value = false;
                }}
              >
                {item.name}
              </button>
            </ItemTooltip>
          ) : loading ? (
            <span class="inline-block h-3.5 w-32 animate-pulse rounded-sm bg-slate-700/70 align-middle" />
          ) : (
            <span class="italic text-slate-500">empty</span>
          )}
          {/* A touch screen has no hover: its tooltip, on a tap (no taller than the line). */}
          {item && (
            <button
              onClick$={() => (info.value = !info.value)}
              class="ml-0.5 shrink-0 rounded-sm px-1 py-0 text-slate-400 hover:text-sky-300 pointer-fine:hidden"
              aria-label={`${item.name}: its stats`}
              title="Its stats"
            >
              <Info class="h-3.5 w-3.5" />
            </button>
          )}
          {item && <WowheadLink href={wowheadUrl('item', item.id)} name={item.name} class="ml-0.5 py-0 opacity-0 focus:opacity-100 group-hover/slot:opacity-100 pointer-coarse:opacity-100" />}
        </div>
        {/* Enchant line: click to open the picker, like a second edit affordance. */}
        <div class={ENCHANT_LINE}>
          {enchant ? (
            <ItemTooltip item={null} enchant={enchant} side="left">
              <button
                onClick$={() => {
                  enchantOpen.value = !enchantOpen.value;
                  open.value = false;
                }}
                class="truncate text-emerald-400 hover:text-emerald-300 hover:underline"
                title="Change enchant"
              >
                {enchant.name}
                {enchantStats && (
                  <span class="text-emerald-600/80"> ({enchantStats})</span>
                )}
              </button>
            </ItemTooltip>
          ) : item && ENCHANTABLE.has(slotIndex) ? (
            <button
              onClick$={() => {
                enchantOpen.value = !enchantOpen.value;
                open.value = false;
              }}
              class="text-slate-500 underline decoration-dotted hover:text-emerald-400"
            >
              + add enchant
            </button>
          ) : null}
          {enchant && <WowheadLink href={enchantWowheadUrl(enchant)} name={enchant.name} class="ml-0.5 py-0 opacity-0 focus:opacity-100 group-hover/slot:opacity-100 pointer-coarse:opacity-100" />}
        </div>
      </div>

      {/* How much of the pointed-at stat this slot gives. */}
      {highlight && highlight.amount > 0 && (
        <span class="shrink-0 self-center rounded-sm bg-amber-400/15 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-amber-200" title={`${highlight.amount} ${highlight.stat} from this slot`}>
          +{highlight.amount}
        </span>
      )}

      {/* Revert to the imported item and enchant: on hover (always, on a touch screen), beside Clear. */}
      {change && (
        <button
          onClick$={() => onChange$(imported ? { ...imported } : null)}
          class="shrink-0 self-center rounded-sm p-1 text-slate-500 opacity-0 transition-opacity hover:text-amber-300 group-hover/slot:opacity-100 pointer-coarse:opacity-100"
          title={`Back to the imported ${importedLabel}`}
          aria-label={`Revert ${label} to the imported gear`}
        >
          <RotateCcw class="h-3.5 w-3.5" />
        </button>
      )}

      {/* Clear: on hover (always, on a touch screen), compact. */}
      {item && (
        <button
          onClick$={() => onChange$(null)}
          class="shrink-0 self-center rounded-sm px-1 text-slate-600 opacity-0 transition-opacity hover:text-rose-400 group-hover/slot:opacity-100 pointer-coarse:opacity-100"
          title={`Remove ${label}`}
        >
          ✕
        </button>
      )}

      {open.value && (
        <ItemPicker
          slotIndex={slotIndex}
          classId={classId}
          spec={spec}
          race={race}
          label={label}
          onPick$={r => {
            // Item swaps keep the enchant when the new item can hold it.
            onChange$({ id: r.id, enchant: entry?.enchant });
            open.value = false;
          }}
          onClose$={() => (open.value = false)}
        />
      )}
      {enchantOpen.value && entry && (
        <EnchantPicker
          slotIndex={slotIndex}
          itemId={entry.id}
          hasEnchant={!!entry.enchant}
          onPick$={effectId => {
            onChange$(effectId ? { id: entry.id, enchant: effectId } : { id: entry.id });
            enchantOpen.value = false;
          }}
          onClose$={() => (enchantOpen.value = false)}
        />
      )}
    </div>
  );
});

export const GearPanel = component$<GearPanelProps>(({ config, imported, armoryAsOf, onChange$ }) => {
  const db = useContext(ItemDbContext);
  const hoverStat = useContext(HoverStatContext);
  const cheapUpgrades = useSignal(false);
  const className = CLASS_NAMES[config.classId] ?? '';
  // The imported entry per slot, when there's an import to compare with.
  const importedAt = (i: number): GearEntry | null | undefined => (imported ? (imported.gear[i] ?? null) : undefined);
  const changed = SLOTS.filter((_, i) => slotChange(config.gear[i] ?? null, importedAt(i))).length;
  // Once every item is in: half-loaded gear would show a low number first.
  const items = SLOTS.map((_, i) => (config.gear[i] ? db.value?.itemsById.get(config.gear[i]!.id) : null));
  const worn = items.every((it, i) => it || !config.gear[i] || isAbsentItem(config.gear[i]!.id)) ? gearScore(items, config.classId) : null;
  const describe = (e: GearEntry | null | undefined) => {
    if (!e) return 'empty slot';
    const name = db.value?.itemsById.get(e.id)?.name ?? `item #${e.id}`;
    const ench = e.enchant ? db.value?.enchantsById.get(e.enchant)?.name : undefined;
    return ench ? `${name} (${ench})` : `${name}, no enchant`;
  };

  return (
    <div class="relative">
      <div class={HEAD} data-sk="gear-head">
        <div class={HEAD_TEXT}>
          <h3 class={TITLE}>
            Gear {className && <span class="font-normal normal-case text-slate-500">· {className}</span>}
            {changed > 0 && (
              <span class="ml-2 font-normal normal-case tracking-normal text-amber-300/90" title="Slots that differ from the imported gear; hover one to revert it">
                · {changed} changed from import
              </span>
            )}
          </h3>
          {/* The gear's GearScore and item level, its own line (so the header is one height at any width). */}
          <div class={SUBTITLE}>
            {worn ? (
              <span title="GearScore as the TacoTip and GearScoreLite addons count it, and the average item level of the gear worn">
                GearScore <span class="font-semibold tabular-nums text-amber-200">{worn.score.toLocaleString('en-US')}</span> · ilvl{' '}
                <span class="tabular-nums text-slate-300">{worn.ilvl}</span>
              </span>
            ) : null}
            {/* How fresh the Armory's data is: it only updates at a logout. */}
            {worn && armoryAsOf ? (
              <span title={armoryAgeNote(armoryAsOf)}> · Armory {timeAgo(armoryAsOf)}</span>
            ) : null}
            {worn ? null : config.gear.some(Boolean) ? (
              <TextBar class="w-40" />
            ) : (
              'No gear yet'
            )}
          </div>
        </div>
        <div class="flex shrink-0 items-center gap-2">
          {/* Every slot's affordable upgrades, simulated: src/components/CheapUpgrades.tsx. */}
          <button
            onClick$={() => (cheapUpgrades.value = true)}
            class={`${CHEAP_BUTTON} text-amber-300 hover:bg-amber-500/10`}
            title="Find the DPS upgrades you can buy or craft within a budget, for every slot"
            aria-label="Cheap upgrades"
          >
            <GoldCoins class="h-5 w-5" />
            <span class="hidden sm:inline">Cheap upgrades</span>
          </button>
          <Pending delay={120} fallback$={() => <PresetSkeleton />}>
            <GearPresetSelect config={config} imported={imported} onApplyGear$={items => onChange$(items)} />
          </Pending>
        </div>
      </div>
      {cheapUpgrades.value && <CheapUpgrades onClose$={() => (cheapUpgrades.value = false)} />}
      <div class={GRID}>
        {SLOTS.map((slot, i) => {
          const entry = config.gear[i] ?? null;
          const item = db.value && entry ? (db.value.itemsById.get(entry.id) ?? null) : null;
          const enchant = db.value && entry?.enchant ? (db.value.enchantsById.get(entry.enchant) ?? null) : null;
          return (
            <Fragment key={slot}>
              {/* A faint full-width rule starts each group (rings, trinkets,
                  weapons), spanning both columns so rows stay aligned. */}
              {GROUP_STARTS.has(i) && <div class={RULE} />}
              <div class="relative">
                <GearSlot
                  slotIndex={i}
                  entry={entry}
                  item={item}
                  enchant={enchant}
                  classId={config.classId}
                  spec={specOf(config)?.key}
                  race={config.race}
                  loading={!!entry && !item && !isAbsentItem(entry.id)}
                  imported={importedAt(i)}
                  importedLabel={describe(importedAt(i))}
                  highlight={
                    hoverStat.value
                      ? {
                          stat: hoverStat.value,
                          amount: Math.round((item?.stats[hoverStat.value] ?? 0) + (enchant ? (enchantStatList(enchant)[hoverStat.value] ?? 0) : 0)),
                        }
                      : undefined
                  }
                  onChange$={next => {
                    const nextGear = [...config.gear];
                    nextGear[i] = next;
                    // A two-hander takes the off hand too; an off-hand item takes a two-hander's place.
                    if (i === 14 && next && db.value?.itemsById.get(next.id)?.handType === 4) nextGear[15] = null;
                    if (i === 15 && next && config.gear[14] && db.value?.itemsById.get(config.gear[14].id)?.handType === 4) nextGear[14] = null;
                    onChange$(nextGear);
                  }}
                />
              </div>
            </Fragment>
          );
        })}
      </div>
    </div>
  );
});

/** GearPanel while it loads: its header, and every slot as a row of the same lines. */
export const GearSkeleton = () => (
  <div class="relative">
    <div class={HEAD} data-sk="gear-head">
      <div class={HEAD_TEXT}>
        <h3 class={TITLE}>
          <TextBar class="w-28" />
        </h3>
        <div class={SUBTITLE}>
          <TextBar class="w-40" />
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        {/* Cheap upgrades: the button's own box and outline, its label as a bar of the same words. */}
        <span class={CHEAP_BUTTON}>
          <Bar class="h-5 w-5" />
          <span class="hidden sm:inline">
            <TextShape>Cheap upgrades</TextShape>
          </span>
        </span>
        <PresetSkeleton />
      </div>
    </div>
    <div class={GRID}>
      {SLOTS.map((slot, i) => (
        <Fragment key={slot}>
          {GROUP_STARTS.has(i) && <div class={RULE} />}
          <div data-sk="gear-slot" class={ROW}>
            <Bar class="h-12 w-12 shrink-0" />
            <div class="min-w-0 flex-1">
              <div class={LABEL_LINE}>
                <TextBar class="w-14" />
              </div>
              <div class={NAME_LINE}>
                <TextBar class="w-40" />
              </div>
              <div class={ENCHANT_LINE}>{ENCHANTABLE.has(i) && <TextBar class="w-28" />}</div>
            </div>
          </div>
        </Fragment>
      ))}
    </div>
  </div>
);
