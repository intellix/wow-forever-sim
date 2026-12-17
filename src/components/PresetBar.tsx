import { component$, useComputed$, useContext, useSignal, type QRL } from '@qwik.dev/core';
import { armoryToConfig, fetchArmoryCharacter, loadGearPresets, loadTalentPresets, type GearPreset, type TalentPreset } from '~/lib/wowClient';
import { FEATURED_CHARACTERS } from '~/lib/featured';
import { rulesetLabel } from '~/lib/characters';
import { SLOTS, type BuildConfig, type GearEntry } from '~/lib/types';
import { buildIcon, classCrest, treeIconForName, treePoints } from '~/lib/specs';
import { gearExists, itemIconUrl, spellIconUrl } from '~/lib/wowDb';
import { ItemDbContext, characterDisplayName, type ImportedBuild } from '~/lib/workspace';
import { PresetMenu, type MenuOption, PRESET_FIELD, PRESET_LABEL } from './PresetMenu';

// Each menu's "None": no gear, no talents (no preset can have this key).
const NONE_KEY = '__none__';

const sameGear = (a: Array<GearEntry | null>, b: Array<GearEntry | null>): boolean =>
  a.length === b.length &&
  a.every((entry, i) => {
    const other = b[i];
    if (!entry && !other) return true;
    if (!entry || !other) return false;
    return entry.id === other.id && entry.enchant === other.enchant;
  });

// Compact preset menus shown in the Gear / Talents section headers.
// Applying one touches ONLY its own category — the fix for the official
// site's "clicked Fire gear and my talents reset" problem. "Imported"
// restores the character exactly as imported.

// Top players' gear, fetched from the Armory when first picked, by option key.
const playerGear = new Map<string, Array<GearEntry | null>>();
const playerKey = (p: { name: string; region: string; ruleset: string }) => `player:${p.name}|${p.region}|${p.ruleset}`;

interface PresetSelectProps {
  config: BuildConfig;
  // Gear/talents exactly as imported, for the "Imported" option (and the other spec's).
  imported: ImportedBuild | null;
}

export const GearPresetSelect = component$<
  PresetSelectProps & { onApplyGear$: QRL<(items: Array<GearEntry | null>, label: string) => void> }
>(({ config, imported, onApplyGear$ }) => {
  const db = useContext(ItemDbContext);
  const fetching = useSignal<string | null>(null);
  const failed = useSignal<string | null>(null);
  // Fetched on the server during SSR, then cached per class.
  const gearPresets = useComputed$(async ({ track }) => {
    const build = { classId: track(() => config.classId), talents: track(() => config.talents), spec: track(() => config.spec) };
    return loadGearPresets(build).catch(() => [] as GearPreset[]);
  });

  const presets = gearPresets.value;
  if (!presets.length) return null;

  // How the current gear compares to each preset, shown in the options.
  const matchState = (items: Array<GearEntry | null>): 'full' | 'partial' | 'none' => {
    let same = 0;
    let total = 0;
    items.forEach((entry, i) => {
      if (!entry || !entry.id) return;
      total++;
      const current = config.gear[i];
      if (current && current.id === entry.id && current.enchant === entry.enchant) same++;
    });
    if (total === 0) return 'none';
    if (same === total) return 'full';
    if (same > 0) return 'partial';
    return 'none';
  };

  // A set at a glance: its weapon's icon, and its average item level.
  const iconOf = (items: Array<GearEntry | null>) => {
    const id = (items[14] ?? items[0] ?? items.find(Boolean))?.id;
    const item = id !== undefined ? db.value?.itemsById.get(id) : undefined;
    return item ? itemIconUrl(item.icon) : undefined;
  };
  const avgIlvl = (items: Array<GearEntry | null>) => {
    const levels = items.flatMap(e => (e ? [db.value?.itemsById.get(e.id)?.ilvl ?? 0] : [])).filter(Boolean);
    return levels.length ? Math.round(levels.reduce((a, b) => a + b, 0) / levels.length) : null;
  };
  const sub = (items: Array<GearEntry | null>) => {
    const ilvl = avgIlvl(items);
    return ilvl ? `average item level ${ilvl}` : undefined;
  };
  const badge = (items: Array<GearEntry | null>) => {
    const state = matchState(items);
    return state === 'partial' ? 'partly equipped' : undefined;
  };

  // Wowsims' sets come summed up (their items load only when equipped).
  const presetSub = (p: GearPreset) => (p.ilvl ? `average item level ${p.ilvl}` : undefined);
  const options: MenuOption[] = [
    { key: NONE_KEY, label: 'None', sub: 'Every slot empty' },
    ...(imported ? [{ key: 'imported', label: 'Imported', icon: iconOf(imported.gear), sub: sub(imported.gear) }] : []),
    // Each group's sets together (pre-raid and raid), groups in first-seen order.
    ...[...presets]
      .sort((a, b) => presets.findIndex(x => x.spec === a.spec) - presets.findIndex(x => x.spec === b.spec))
      .map(p => {
      const groupIcon = p.spec ? treeIconForName(config.classId, p.spec) : undefined;
      return {
        key: p.key,
        label: p.label,
        ...(p.spec ? { group: p.spec } : {}),
        ...(groupIcon ? { groupIcon: spellIconUrl(groupIcon) } : {}),
        icon: p.icon ? itemIconUrl(p.icon) : undefined,
        sub: presetSub(p),
        badge: badge(p.items),
      };
    }),
  ];

  // The class's top players (see featured.ts): their gear as worn, raid sets
  // where wowsims has none.
  const players = FEATURED_CHARACTERS.filter(f => f.classId === config.classId);
  const crest = classCrest(config.classId);
  options.push(
    ...players.map(p => {
      const gear = playerGear.get(playerKey(p));
      return {
        key: playerKey(p),
        label: characterDisplayName(p.name),
        group: 'Top players',
        ...(crest ? { groupIcon: spellIconUrl(crest) } : {}),
        icon: gear ? iconOf(gear) : crest ? spellIconUrl(crest) : undefined,
        sub: [p.note, `${p.region.toUpperCase()} · ${rulesetLabel(p.ruleset)}`, gear ? sub(gear) : 'from the Armory'].filter(Boolean).join(' · '),
        badge: gear ? badge(gear) : undefined,
      };
    }),
  );

  const activeKey = config.gear.every(e => !e)
    ? NONE_KEY
    : imported && sameGear(config.gear, imported.gear)
      ? 'imported'
      : (presets.find(p => matchState(p.items) === 'full')?.key ?? players.map(playerKey).find(k => playerGear.has(k) && matchState(playerGear.get(k)!) === 'full') ?? '');

  return (
    <div class={PRESET_FIELD}>
      {(fetching.value || failed.value) && (
        <span class={`max-w-56 truncate text-[11px] ${failed.value ? 'text-rose-300' : 'text-slate-400'}`} title={failed.value ?? undefined}>
          {fetching.value ? `Fetching ${fetching.value}'s gear…` : failed.value}
        </span>
      )}
      <span class={PRESET_LABEL}>Preset</span>
      <PresetMenu
        title="Gear preset: replaces the gear only"
        options={options.map(o => ({ ...o, label: o.key === activeKey && o.group ? `${o.group} · ${o.label}` : o.label }))}
        activeKey={activeKey}
        onPick$={async key => {
          if (key === NONE_KEY) {
            onApplyGear$(SLOTS.map(() => null), 'No gear');
            return;
          }
          if (key === 'imported' && imported) {
            onApplyGear$(imported.gear, 'Imported gear');
            return;
          }
          const player = players.find(x => playerKey(x) === key);
          if (player) {
            failed.value = null;
            fetching.value = characterDisplayName(player.name);
            try {
              let gear = playerGear.get(key);
              if (!gear) {
                const character = await fetchArmoryCharacter({ name: player.name, region: player.region, ruleset: player.ruleset });
                gear = armoryToConfig(character, await gearExists(character.items.map(i => i.id))).config.gear;
                playerGear.set(key, gear);
              }
              onApplyGear$(gear, `${characterDisplayName(player.name)}'s gear`);
            } catch (e) {
              failed.value = `${characterDisplayName(player.name)}: ${e instanceof Error ? e.message : 'not found'}`;
            } finally {
              fetching.value = null;
            }
            return;
          }
          const p = presets.find(x => x.key === key);
          if (p) onApplyGear$(p.items, `${p.spec ? `${p.spec} · ${p.label}` : p.label} gear`);
        }}
      />
    </div>
  );
});

export const TalentPresetSelect = component$<
  PresetSelectProps & { onApplyTalents$: QRL<(talents: string, label: string) => void> }
>(({ config, imported, onApplyTalents$ }) => {
  const loaded = useComputed$(async ({ track }) => {
    // Talents pick the spec only while none is chosen; the list follows the spec.
    const spec = track(() => config.spec);
    const build = { classId: track(() => config.classId), talents: spec ? '' : track(() => config.talents), spec };
    return loadTalentPresets(build).catch(() => [] as TalentPreset[]);
  });
  const talentPresets = loaded.value;
  if (!talentPresets.length) return null;

  // A build at a glance: its main tree's icon, and its points per tree.
  const iconOf = (talents: string) => {
    const b = buildIcon({ classId: config.classId, talents, spec: config.spec });
    return b ? spellIconUrl(b.icon) : undefined;
  };
  const sub = (talents: string) => {
    const b = buildIcon({ classId: config.classId, talents, spec: config.spec });
    return `${treePoints(talents).join(' / ')}${b?.name ? ` · ${b.name}` : ''}`;
  };

  const options: MenuOption[] = [
    { key: NONE_KEY, label: 'None', sub: 'No points spent' },
    ...(imported ? [{ key: 'imported', label: 'Imported', icon: iconOf(imported.talents), sub: sub(imported.talents) }] : []),
    // Dual spec: the character's other talents, as the Armory has them.
    ...(imported?.otherTalents
      ? [{ key: 'imported-other', label: 'Imported · other spec', icon: iconOf(imported.otherTalents), sub: sub(imported.otherTalents) }]
      : []),
    ...talentPresets.map(t => ({ key: t.key, label: t.label, icon: iconOf(t.talents), sub: sub(t.talents) })),
  ];
  const activeKey = !treePoints(config.talents).some(Boolean)
    ? NONE_KEY
    : imported && config.talents === imported.talents
      ? 'imported'
      : imported?.otherTalents && config.talents === imported.otherTalents
        ? 'imported-other'
        : (talentPresets.find(t => config.talents === t.talents)?.key ?? '');

  return (
    <div class={PRESET_FIELD}>
      <span class={PRESET_LABEL}>Preset</span>
      <PresetMenu
        title="Talent preset: replaces the talents only"
        options={options}
        activeKey={activeKey}
        onPick$={key => {
          if (key === NONE_KEY) {
            onApplyTalents$('', 'No talents');
            return;
          }
          if (key === 'imported' && imported) {
            onApplyTalents$(imported.talents, 'Imported talents');
            return;
          }
          if (key === 'imported-other' && imported?.otherTalents) {
            onApplyTalents$(imported.otherTalents, 'Other spec talents');
            return;
          }
          const t = talentPresets.find(x => x.key === key);
          if (t) onApplyTalents$(t.talents, `${t.label} talents`);
        }}
      />
    </div>
  );
});
