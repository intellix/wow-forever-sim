// Settings section: encounter setup, consumables and raid buffs — the same
// controls the upstream sim exposes, feeding SimSettings on the build.

import { component$, Slot, useContext, useSignal, type QRL } from '@qwik.dev/core';
import type { BuildConfig, SimSettings } from '~/lib/types';
import { CLASS_RACES, PROFESSIONS, RACES, raceKey, specSettings } from '~/lib/types';
import type { SpecInfo } from '~/lib/specs';
import { consumableSummary, consumablesOfType, itemIconUrl, spellIconUrl, type Consumable } from '~/lib/wowDb';
import { PresetMenu, type MenuOption } from './PresetMenu';
import { ItemDbContext } from '~/lib/workspace';
import { formatFightLength } from '~/lib/runs';
import { readCollapsed, writeCollapsed } from '~/lib/collapsed';
import { consumableIds } from '~/lib/simRequest';
import { ChevronDown, Settings2 } from './icons';
import { Bar, TextBar } from './SkeletonParts';

// The panel's layout, shared with SettingsSkeleton so the two stay the same shape.
// flex + gap, not space-y: Qwik parks collapsed groups' slot content in a
// trailing <q:template>, which would break space-y's :last-child rule.
const PANEL = 'flex flex-col gap-2';
const HEAD = 'flex items-center gap-2';
const TITLE = 'text-sm font-semibold uppercase tracking-wide text-slate-300';
const SUMMARY = 'truncate text-[11px] text-slate-500';

type Character = Pick<BuildConfig, 'race' | 'classId' | 'profession1' | 'profession2'>;

interface Props {
  settings: SimSettings;
  /** The spec simulated: its defaults, and which consumables it has use for. */
  spec?: SpecInfo;
  onChange$: QRL<(s: SimSettings) => void>;
  /** Race and professions: they change racials, profession bonuses and which items fit. */
  character: Character;
  onCharacter$: QRL<(patch: Partial<Character>) => void>;
}

const FIELD = 'mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 py-1.5 text-xs text-slate-100 outline-hidden focus:border-sky-500';

// A consumable as a picker option: its icon, and what it gives.
const consumableOption = (c: Consumable): MenuOption => ({
  key: String(c.id),
  label: c.name,
  ...(c.icon ? { icon: itemIconUrl(c.icon) } : {}),
  sub: consumableSummary(c),
});

// One consumable of a kind (or none), picked from a searchable list.
const ConsumableSelect = component$<{
  label: string;
  value: number;
  options: Consumable[];
  onChange$: QRL<(id: number) => void>;
}>(({ label, value, options, onChange$ }) => (
  <div class="block text-xs text-slate-400">
    {label}
    <PresetMenu
      title={label}
      variant="field"
      searchable={options.length > 5}
      none="None"
      options={[{ key: '0', label: 'None' }, ...options.map(consumableOption)]}
      activeKey={value ? String(value) : '0'}
      onPick$={key => onChange$(Number(key))}
    />
  </div>
));

// Any number of consumables of a kind (elixirs, and the extras used in the fight).
const ChipList = component$<{
  label: string;
  addLabel: string;
  ids: number[];
  options: Consumable[];
  onChange$: QRL<(ids: number[]) => void>;
}>(({ label, addLabel, ids, options, onChange$ }) => {
  const db = useContext(ItemDbContext);
  return (
    <div class="sm:col-span-2">
      <div class="text-xs text-slate-400">{label}</div>
      <div class="mt-1 flex flex-wrap items-center gap-1.5">
        {ids.map(id => (
          <span key={id} class="flex items-center gap-1.5 rounded-sm border border-slate-700 bg-slate-900 py-0.5 pl-1 pr-1 text-xs text-slate-100">
            {db.value?.consumablesById.get(id)?.icon && (
              <img src={itemIconUrl(db.value.consumablesById.get(id)!.icon!)} alt="" width={16} height={16} class="h-4 w-4 rounded-sm" />
            )}
            {db.value?.consumablesById.get(id)?.name ?? `#${id}`}
            <button onClick$={() => onChange$(ids.filter(x => x !== id))} class="rounded-sm px-1 text-slate-500 hover:bg-slate-800 hover:text-rose-300" title="Remove">
              ✕
            </button>
          </span>
        ))}
        <PresetMenu
          title={label}
          variant="add"
          searchable
          none={addLabel}
          options={options.filter(c => !ids.includes(c.id)).map(consumableOption)}
          activeKey=""
          onPick$={key => onChange$([...ids, Number(key)])}
        />
      </div>
    </div>
  );
});

// Collapsible group with a summary value so the section stays compact.
const Group = component$<{ title: string; summary: string; defaultOpen?: boolean }>(
  ({ title, summary, defaultOpen = false }) => {
    const open = useSignal(defaultOpen);
    return (
      <div class="rounded-lg border border-slate-700/70 bg-slate-900/50">
        <button onClick$={() => (open.value = !open.value)} class="flex w-full items-center justify-between px-3 py-2 text-left">
          <span class="text-xs font-semibold uppercase tracking-wide text-slate-300">{title}</span>
          <span class="flex items-center gap-2 text-[11px] text-slate-500">
            {summary}
            <ChevronDown class={`h-3.5 w-3.5 transition-transform ${open.value ? 'rotate-180' : ''}`} />
          </span>
        </button>
        {open.value && (
          <div class="border-t border-slate-700/70 px-3 py-3">
            <Slot />
          </div>
        )}
      </div>
    );
  },
);

interface BuffOption {
  key: string;
  label: string;
  /** A count (1..max) rather than on/off. */
  max?: number;
  /** Regular or improved (by talents), rather than on/off. */
  tristate?: boolean;
}

// Checkbox rows for boolean buffs; number-valued buffs get a small count
// selector (e.g. number of Innervates, Mana Tide totems).
const BuffList = component$<{
  options: BuffOption[];
  values: Record<string, boolean | number>;
  onChange$: QRL<(values: Record<string, boolean | number>) => void>;
}>(({ options, values, onChange$ }) => (
  <div class="grid gap-1.5 sm:grid-cols-2">
    {options.map(o => {
      const v = values[o.key];
      const levels = o.tristate ? ['Regular', 'Improved'] : o.max ? Array.from({ length: o.max }, (_, i) => String(i + 1)) : null;
      const on = levels ? typeof v === 'number' && v > 0 : v === true;
      return (
        <label key={o.key} class="flex items-center justify-between gap-2 text-xs text-slate-300">
          <span class="flex items-center gap-2">
            <input
              type="checkbox"
              checked={on}
              onChange$={(_, el) => onChange$({ ...values, [o.key]: levels ? (el.checked ? 1 : 0) : el.checked })}
              class="h-3.5 w-3.5 accent-amber-500"
            />
            {o.label}
          </span>
          {levels && on && (
            <select
              onChange$={(_, el) => onChange$({ ...values, [o.key]: Number(el.value) })}
              class="rounded-sm border border-slate-700 bg-slate-900 py-0.5 pl-1 pr-6 text-[11px] text-slate-200"
            >
              {levels.map((label, i) => (
                <option key={label} value={i + 1} selected={(typeof v === 'number' ? v : 1) === i + 1}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </label>
      );
    })}
  </div>
));

const RAID_BUFF_OPTS: BuffOption[] = [
  { key: 'arcaneIntellect', label: 'Arcane Intellect' },
  { key: 'prayerOfSpirit', label: 'Prayer of Spirit' },
  { key: 'markOfTheWild', label: 'Mark of the Wild' },
  { key: 'powerWordFortitude', label: 'Power Word: Fortitude' },
  { key: 'shadowProtection', label: 'Shadow Protection' },
  { key: 'battleShout', label: 'Battle Shout', max: 5 },
  { key: 'trueshotAura', label: 'Trueshot Aura' },
  { key: 'leaderOfThePack', label: 'Leader of the Pack' },
  { key: 'moonkinAura', label: 'Moonkin Aura' },
  { key: 'windfuryTotem', label: 'Windfury Totem' },
  { key: 'graceOfAirTotem', label: 'Grace of Air Totem', max: 3 },
  { key: 'strengthOfEarthTotem', label: 'Strength of Earth Totem', max: 3 },
  { key: 'furiousHowl', label: 'Furious Howl' },
  { key: 'aspectOfTheWild', label: 'Aspect of the Wild' },
  { key: 'flametongueTotem', label: 'Flametongue Totem' },
];

const PARTY_BUFF_OPTS: BuffOption[] = [
  { key: 'bloodPact', label: 'Blood Pact' },
  { key: 'devotionAura', label: 'Devotion Aura' },
  { key: 'manaSpringTotem', label: 'Mana Spring Totem', tristate: true },
  { key: 'manaTideTotems', label: 'Mana Tide Totems', max: 4 },
  { key: 'retributionAura', label: 'Retribution Aura' },
  { key: 'concentrationAura', label: 'Concentration Aura' },
  { key: 'darkInspiration', label: 'Dark Inspiration (Atiesh)', max: 5 },
  { key: 'stoneskinTotem', label: 'Stoneskin Totem', tristate: true },
];

const INDIVIDUAL_BUFF_OPTS: BuffOption[] = [
  { key: 'greaterBlessingOfKings', label: 'Greater Blessing of Kings' },
  { key: 'greaterBlessingOfMight', label: 'Greater Blessing of Might', max: 5 },
  { key: 'greaterBlessingOfWisdom', label: 'Greater Blessing of Wisdom', max: 5 },
  { key: 'greaterBlessingOfSalvation', label: 'Greater Blessing of Salvation' },
  { key: 'greaterBlessingOfLight', label: 'Greater Blessing of Light' },
  { key: 'innervates', label: 'Innervates', max: 4 },
  { key: 'powerInfusions', label: 'Power Infusions', max: 4 },
  { key: 'thorns', label: 'Thorns' },
];

const DEBUFF_OPTS: BuffOption[] = [
  { key: 'huntersMark', label: "Hunter's Mark" },
  { key: 'judgementOfTheCrusader', label: 'Judgement of the Crusader', tristate: true },
  { key: 'judgementOfLight', label: 'Judgement of Light' },
  { key: 'judgementOfWisdom', label: 'Judgement of Wisdom' },
  { key: 'curseOfElements', label: 'Curse of the Elements' },
  { key: 'curseOfRecklessness', label: 'Curse of Recklessness' },
  { key: 'faerieFire', label: 'Faerie Fire' },
  { key: 'sunderArmor', label: 'Sunder Armor' },
  { key: 'exposeArmor', label: 'Expose Armor' },
  { key: 'giftOfArthas', label: 'Gift of Arthas' },
  { key: 'scorpidSting', label: 'Scorpid Sting' },
  { key: 'insectSwarm', label: 'Insect Swarm' },
  { key: 'curseOfWeakness', label: 'Curse of Weakness' },
  { key: 'demoralizingShout', label: 'Demoralizing Shout' },
  { key: 'demoralizingRoar', label: 'Demoralizing Roar' },
  { key: 'thunderClap', label: 'Thunder Clap' },
  { key: 'vindication', label: 'Vindication' },
];

// The game's icons for the races and professions. Forever's two Skyborne
// races have no race portrait; they show their own racial ability's icon
// (Read Leyline, Skysight: wowsims' sim/core/racials.go).
const RACE_ICONS: Record<string, string> = {
  Human: 'race_human_male',
  Dwarf: 'race_dwarf_male',
  'Night Elf': 'race_nightelf_male',
  Gnome: 'race_gnome_male',
  Orc: 'race_orc_male',
  Undead: 'race_scourge_male',
  Tauren: 'race_tauren_male',
  Troll: 'race_troll_male',
  'High Order Skyborne': 'ability_mage_incantersabsorbtion',
  'Windshaper Skyborne': 'ability_skyreach_lens_flare',
};
const PROFESSION_ICONS: Record<string, string> = {
  Alchemy: 'trade_alchemy',
  Blacksmithing: 'trade_blacksmithing',
  Enchanting: 'trade_engraving',
  Engineering: 'trade_engineering',
  Herbalism: 'trade_herbalism',
  Inscription: 'inv_inscription_tradeskill01',
  Leatherworking: 'trade_leatherworking',
  Mining: 'trade_mining',
  Skinning: 'inv_misc_pelt_wolf_01',
  Tailoring: 'trade_tailoring',
};
// The professions menus' "None".
const NO_PROFESSION = 'none';

const iconOf = (icons: Record<string, string>, name: string) => (icons[name] ? { icon: spellIconUrl(icons[name]) } : {});

// Race and professions, for min/maxing: another race's racials, a
// profession's bonuses. Open by default, so it's easy to find.
const CharacterGroup = component$<{ character: Character; onCharacter$: QRL<(patch: Partial<Character>) => void> }>(({ character, onCharacter$ }) => {
  const { race, classId, profession1 = '', profession2 = '' } = character;
  const allowed = CLASS_RACES[classId] ?? RACES.map(r => r.name);
  // The current race always shows, even one the list doesn't have for the class.
  const current = RACES.find(r => raceKey(r.name) === raceKey(race))?.name ?? race;
  const races: MenuOption[] = RACES.filter(r => allowed.includes(r.name) || r.name === current).map(r => ({
    key: r.name,
    label: r.name,
    group: r.faction === 1 ? 'Alliance' : 'Horde',
    ...iconOf(RACE_ICONS, r.name),
  }));
  if (current && !races.some(r => r.key === current)) races.unshift({ key: current, label: current });
  const professions = [profession1, profession2].filter(Boolean).join(', ');
  return (
    <Group title="Character" summary={[current, professions].filter(Boolean).join(' · ')} defaultOpen>
      <div class="grid grid-cols-2 gap-3">
        <div class="col-span-2 block text-xs text-slate-400">
          Race
          <PresetMenu title="Race" variant="field" searchable none="Pick a race" options={races} activeKey={current} onPick$={key => onCharacter$({ race: key })} />
        </div>
        {(['profession1', 'profession2'] as const).map((field, i) => {
          const value = field === 'profession1' ? profession1 : profession2;
          const other = field === 'profession1' ? profession2 : profession1;
          return (
            <div key={field} class="block text-xs text-slate-400">
              Profession {i + 1}
              <PresetMenu
                title={`Profession ${i + 1}`}
                variant="field"
                searchable
                none="None"
                // The other profession isn't offered twice.
                options={[
                  { key: NO_PROFESSION, label: 'None' },
                  ...PROFESSIONS.filter(p => p !== other).map(p => ({ key: p, label: p, ...iconOf(PROFESSION_ICONS, p) })),
                ]}
                activeKey={value || NO_PROFESSION}
                onPick$={key => onCharacter$({ [field]: key === NO_PROFESSION ? undefined : key })}
              />
            </div>
          );
        })}
      </div>
    </Group>
  );
});

const buffSummary = (rec: Record<string, boolean | number>) =>
  String(Object.values(rec).filter(v => v === true || (typeof v === 'number' && v > 0)).length);

export const SettingsPanel = component$<Props>(({ settings, spec, onChange$, character, onCharacter$ }) => {
  const db = useContext(ItemDbContext);
  const consumables = (...types: number[]) =>
    db.value ? types.flatMap(t => consumablesOfType(db.value!, t)).sort((a, b) => a.name.localeCompare(b.name)) : [];

  const inUse = consumableIds(settings).length;
  const consumablesSummary = inUse ? `${inUse} in use` : 'none';
  // Off-hand and defensive picks only where they can matter (or are set).
  const melee = spec?.role === 'melee' || spec?.role === 'tank';
  const showOffHand = melee || !!settings.ohImbueId || !!settings.ohWeaponImbueId;
  const showDefensive = spec?.role === 'tank' || !!settings.defensivePotId;
  // Collapsed at first (once set up, it rarely changes, and the page's loading
  // skeleton matches it); opening it is remembered in this browser.
  const collapsed = useSignal(readCollapsed('settings', true));
  const resourcePotLabel = spec?.classId === 1 || spec?.key === 'SpecFeralBearDruid' ? 'Rage potion' : spec?.key === 'SpecRogue' ? 'Resource potion' : 'Mana potion';

  return (
    <div class={PANEL}>
      <div class={HEAD} data-sk="settings-head">
        <Settings2 class="h-4 w-4 text-emerald-400" />
        <h3 class={TITLE}>
          <button
            onClick$={() => {
              collapsed.value = !collapsed.value;
              writeCollapsed('settings', collapsed.value);
            }}
            class="flex items-center gap-1 uppercase hover:text-slate-100"
            aria-expanded={!collapsed.value}
            title={collapsed.value ? 'Show the settings' : 'Hide the settings'}
          >
            Settings
            <ChevronDown class={`h-4 w-4 text-slate-500 transition-transform ${collapsed.value ? '-rotate-90' : ''}`} />
          </button>
        </h3>
        {collapsed.value && (
          <span class={SUMMARY}>
            {[character.race, inUse ? `${inUse} consumables` : 'no consumables'].filter(Boolean).join(' · ')}
          </span>
        )}
      </div>

      {!collapsed.value && (
        <>
          <CharacterGroup character={character} onCharacter$={onCharacter$} />

          <Group
            title="Encounter"
            summary={`${formatFightLength(settings.fightLengthSec)} ± ${settings.fightLengthVariation}s · target lvl ${settings.targetLevel}`}
            defaultOpen
          >
            {/* Fight length itself is set next to Simulate. */}
            <div class="grid grid-cols-2 gap-3">
              <label class="block text-xs text-slate-400">
                Length variation (±s)
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={settings.fightLengthVariation}
                  onInput$={(_, el) => onChange$({ ...settings, fightLengthVariation: Math.max(0, Number(el.value) || 0) })}
                  class={`${FIELD} px-2`}
                />
              </label>
              <label class="block text-xs text-slate-400">
                Target level
                <select onChange$={(_, el) => onChange$({ ...settings, targetLevel: Number(el.value) })} class={`${FIELD} pl-2 pr-7`}>
                  {[60, 61, 62, 63].map(l => (
                    <option key={l} value={l} selected={settings.targetLevel === l}>
                      {`${l}${l === 63 ? ' (boss)' : ''}`}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </Group>

          <Group title="Consumables" summary={consumablesSummary}>
            <div class="grid gap-3 sm:grid-cols-2">
              <ConsumableSelect label="Flask" value={settings.flaskId} options={consumables(2)} onChange$={id => onChange$({ ...settings, flaskId: id })} />
              <ConsumableSelect label="Food" value={settings.foodId} options={consumables(3)} onChange$={id => onChange$({ ...settings, foodId: id })} />
              {/* Elixirs stack, so any number of them. */}
              <ChipList label="Elixirs" addLabel="+ Add elixir…" ids={settings.elixirIds ?? []} options={consumables(11)} onChange$={ids => onChange$({ ...settings, elixirIds: ids })} />
              <ConsumableSelect
                label={showOffHand ? 'Main-hand oil / stone' : 'Weapon oil / stone'}
                value={settings.mhImbueId ?? 0}
                options={consumables(6)}
                onChange$={id => onChange$({ ...settings, mhImbueId: id })}
              />
              <ConsumableSelect
                label={showOffHand ? 'Main-hand imbue (poison, scroll…)' : 'Weapon imbue (scroll, firestone…)'}
                value={settings.mhWeaponImbueId ?? 0}
                options={consumables(13)}
                onChange$={id => onChange$({ ...settings, mhWeaponImbueId: id })}
              />
              {showOffHand && (
                <>
                  <ConsumableSelect label="Off-hand oil / stone" value={settings.ohImbueId ?? 0} options={consumables(6)} onChange$={id => onChange$({ ...settings, ohImbueId: id })} />
                  <ConsumableSelect
                    label="Off-hand imbue (poison, scroll…)"
                    value={settings.ohWeaponImbueId ?? 0}
                    options={consumables(13)}
                    onChange$={id => onChange$({ ...settings, ohWeaponImbueId: id })}
                  />
                </>
              )}
              <ConsumableSelect
                label="Offensive potion"
                value={settings.offensivePotId}
                options={consumables(1)}
                onChange$={id => onChange$({ ...settings, offensivePotId: id })}
              />
              <ConsumableSelect
                label={resourcePotLabel}
                value={settings.resourcePotId}
                options={consumables(1)}
                onChange$={id => onChange$({ ...settings, resourcePotId: id })}
              />
              {showDefensive && (
                <ConsumableSelect
                  label="Defensive potion"
                  value={settings.defensivePotId ?? 0}
                  options={consumables(1)}
                  onChange$={id => onChange$({ ...settings, defensivePotId: id })}
                />
              )}
              <ConsumableSelect
                label="Rune / healthstone / tea"
                value={settings.conjuredId ?? 0}
                options={consumables(12)}
                onChange$={id => onChange$({ ...settings, conjuredId: id })}
              />
              <ConsumableSelect label="Explosive" value={settings.explosiveId ?? 0} options={consumables(5)} onChange$={id => onChange$({ ...settings, explosiveId: id })} />
              <ConsumableSelect label="Scroll" value={settings.scrollId} options={consumables(4)} onChange$={id => onChange$({ ...settings, scrollId: id })} />
              <ChipList
                label="Other (Juju, sapper charges, chili…)"
                addLabel="+ Add…"
                ids={settings.extraIds ?? []}
                options={consumables(0, 7, 3, 5)}
                onChange$={ids => onChange$({ ...settings, extraIds: ids })}
              />
            </div>
            <p class="mt-2 text-[11px] text-slate-500">
              Starts with wowsims.com's {spec?.name ?? ''} defaults, so numbers compare with theirs. Potions are used on cooldown.
              {spec && (
                <>
                  {' '}
                  <button
                    onClick$={() => onChange$({ ...settings, ...specSettings(spec.key) })}
                    class="text-sky-400 underline decoration-sky-700 hover:text-sky-300"
                    title="Consumables, buffs and debuffs back to the spec's defaults; the encounter stays"
                  >
                    Reset to these defaults
                  </button>
                </>
              )}
            </p>
          </Group>

          <Group title="Raid buffs" summary={buffSummary(settings.raidBuffs)}>
            <BuffList options={RAID_BUFF_OPTS} values={settings.raidBuffs} onChange$={v => onChange$({ ...settings, raidBuffs: v })} />
          </Group>

          <Group title="Party buffs" summary={buffSummary(settings.partyBuffs)}>
            <BuffList options={PARTY_BUFF_OPTS} values={settings.partyBuffs} onChange$={v => onChange$({ ...settings, partyBuffs: v })} />
          </Group>

          <Group title="Your blessings" summary={buffSummary(settings.individualBuffs)}>
            <BuffList
              options={INDIVIDUAL_BUFF_OPTS}
              values={settings.individualBuffs}
              onChange$={v => onChange$({ ...settings, individualBuffs: v })}
            />
          </Group>

          <Group title="Debuffs on the target" summary={buffSummary(settings.debuffs)}>
            <BuffList options={DEBUFF_OPTS} values={settings.debuffs} onChange$={v => onChange$({ ...settings, debuffs: v })} />
          </Group>
        </>
      )}
    </div>
  );
});

/** SettingsPanel while the page loads: collapsed, as it starts. */
export const SettingsSkeleton = () => (
  <div class={PANEL}>
    <div class={HEAD} data-sk="settings-head">
      <Bar class="h-4 w-4" />
      <h3 class={TITLE}>
        <TextBar class="w-24" />
      </h3>
      <span class={SUMMARY}>
        <TextBar class="w-32" />
      </span>
    </div>
  </div>
);
