// The command palette (⌘K / Ctrl+K, or the header's search box). One box for:
// - a character: type "hreta-theal" (or "Hreta Theal", "hreta-theal-eu-pvp")
//   to import them, or switch to their open tab;
// - an item for any slot, equipped straight away (keeping the slot's
//   enchant; rings, trinkets and one-handers offer their other slot too);
// - a few actions: share, import, start blank.

import { $, component$, useContext, useOnDocument, useSignal, useTask$, useVisibleTask$ } from '@qwik.dev/core';
import { CLASS_COLORS, CLASS_NAMES, SLOTS, SLOT_LABELS, type GearEntry, type Region, type RulesetKey } from '~/lib/types';
import { DEFAULT_ITEM_FILTERS, QUALITY_COLORS, equipItem, raceFaction, searchItems, slotsForItem, spellIconUrl, type ItemFilters, type ItemSort, type WowItem } from '~/lib/wowDb';
import { characterLink, linkMatches, parseCharacterLinks } from '~/lib/wowClient';
import { characterKey, knownCharacters, loadLastImport, loadRecent, rememberImport, rulesetLabel, type KnownCharacter } from '~/lib/characters';
import { importCharacter } from '~/lib/importCharacter';
import { copyShareLink } from '~/lib/localStore';
import { ItemDbContext, WorkspaceContext, activeTabOf, blankConfigFor, blankTab, characterDisplayName, openTab, plain, specLabel, tabFromImport, tabLabel } from '~/lib/workspace';
import { SPECS, classCrest, specIcon, specOf } from '~/lib/specs';
import { chosenWeights } from '~/lib/weights';
import { FILTERS_KEY, SORT_KEY, loadSaved } from './ItemPicker';
import { ItemIcon } from './ItemIcon';
import { ItemTooltip } from './ItemTooltip';
import { ItemGold, PRICES_CREDIT, useItemGold } from './ItemGold';
import { wowheadUrl } from '~/lib/wowhead';
import { WowheadLink } from './WowheadLink';
import { beforeSwitch } from '~/lib/scrollAnchor';
import { guildPath } from '~/lib/guild';

/** The slot an item goes in by default: an empty one, else the one holding the lower item level. */
function defaultSlot(slots: number[], gear: Array<GearEntry | null>, ilvlOf: (id: number) => number): number {
  const empty = slots.find(i => !gear[i]);
  if (empty !== undefined) return empty;
  return [...slots].sort((a, b) => ilvlOf(gear[a]!.id) - ilvlOf(gear[b]!.id))[0];
}


/** The character a query names, when it reads as "first last" (with an optional region and ruleset). */
function characterInQuery(q: string) {
  const text = q.trim().toLowerCase().replace(/\s+/g, '-');
  if (!/^[\p{L}'-]+$/u.test(text)) return null;
  const [link] = parseCharacterLinks(text);
  return link && link.name.split('-').every(part => part.length >= 2) ? link : null;
}

type ActionId = 'share' | 'import' | 'blank' | 'guild';
const ACTIONS: Array<{ id: ActionId; label: string; words: string }> = [
  { id: 'share', label: 'Share this build', words: 'share link copy url' },
  { id: 'import', label: 'Import a character…', words: 'import character armory add new tab' },
  { id: 'guild', label: 'Look up a guild…', words: 'guild roster members raid team' },
  { id: 'blank', label: 'Start a blank build', words: 'blank new empty build start' },
];

// A new build to start: each spec the sim supports, as "Protection Warrior",
// or by its class alone when that's its only one ("Hunter").
const NEW_BUILDS = SPECS.filter(s => s.supported).map(s => ({
  specKey: s.key,
  classId: s.classId,
  label: specLabel({ classId: s.classId, talents: '', spec: s.key }) ?? s.name,
}));
// Every word typed starts a word of the build's name ("prot", "feral cat", "hunt").
const buildMatches = (label: string, q: string) => {
  const words = label.toLowerCase().split(/[\s/()]+/).filter(Boolean);
  return q.split(/\s+/).filter(Boolean).every(w => words.some(x => x.startsWith(w)));
};

// "guild invictus reborn" (or "g: …"): a guild to look up.
const guildInQuery = (q: string) => /^(?:guild|g:)\s+(.{2,40})$/i.exec(q)?.[1].trim();

// One selectable line of the list.
type Row =
  | { kind: 'import'; name: string; region: Region; ruleset: RulesetKey; classId?: number; detail?: string }
  | { kind: 'tab'; key: string; label: string; detail: string; classId: number }
  | { kind: 'item'; item: WowItem }
  | { kind: 'action'; id: ActionId; label: string }
  | { kind: 'guild'; name: string; region: Region }
  | { kind: 'build'; specKey: string; classId: number; label: string };

export const CommandPalette = component$(() => {
  const ws = useContext(WorkspaceContext);
  const db = useContext(ItemDbContext);
  const query = useSignal('');
  const items = useSignal<WowItem[]>([]);
  // The stats searched for ("hit"), to show how much of them each item gives.
  const itemStats = useSignal<string[]>([]);
  const filters = useSignal<ItemFilters | null>(null);
  // Matches the item filters (the item lists', which apply here too) leave
  // out; and whether to show them anyway, for this search.
  const hidden = useSignal(0);
  const unfiltered = useSignal(false);
  const sort = useSignal<ItemSort>('ilvl');
  const recent = useSignal<KnownCharacter[]>([]);
  const last = useSignal<{ region?: Region; ruleset?: RulesetKey }>({});
  const active = useSignal(0);
  // Gold: what items cost, at the open character's auction house.
  const gold = useItemGold();
  // The row was chosen with ↑/↓, not the mouse: its item shows its tooltip.
  const byKeyboard = useSignal(false);
  const busy = useSignal<string | null>(null);
  const note = useSignal<string | null>(null);
  const inputRef = useSignal<HTMLInputElement>();

  // eslint-disable-next-line qwik/no-use-visible-task -- browser storage, and focus the search box
  useVisibleTask$(() => {
    filters.value = loadSaved(FILTERS_KEY, DEFAULT_ITEM_FILTERS);
    // The item lists' sort, except Cheapest: a search by name would put
    // everything without a price (every raid drop) at the bottom.
    const saved = loadSaved<{ sort: ItemSort }>(SORT_KEY, { sort: 'score' }).sort;
    sort.value = saved === 'price' ? 'score' : saved;
    recent.value = loadRecent();
    last.value = loadLastImport();
    inputRef.value?.focus();
  });

  const tab = activeTabOf(ws);
  const gear = tab?.config.gear ?? [];

  useTask$(async ({ track, cleanup }) => {
    const q = track(query).trim();
    const saved = track(filters);
    const f = track(unfiltered) ? DEFAULT_ITEM_FILTERS : saved;
    const s = track(sort);
    const t = track(() => activeTabOf(ws));
    let alive = true;
    cleanup(() => {
      alive = false;
    });
    active.value = 0;
    if (!f || !t || q.length < 2) {
      items.value = [];
      hidden.value = 0;
      return;
    }
    const search = (filters: ItemFilters) =>
      searchItems({
        classId: t.config.classId,
        faction: raceFaction(t.config.race),
        query: q,
        filters,
        sort: s,
        weights: chosenWeights(specOf(t.config)?.key),
        limit: 25,
      });
    const r = await search(f);
    // What the filters hide: the same search without them.
    const all = f === DEFAULT_ITEM_FILTERS ? r : await search(DEFAULT_ITEM_FILTERS);
    if (alive) {
      items.value = r.items;
      itemStats.value = r.stats;
      hidden.value = Math.max(0, all.total - r.total);
    }
  });

  const q = query.value.trim();
  const named = characterInQuery(q);
  const words = q.toLowerCase();
  const tabOf = (link: { name: string; region?: Region; ruleset?: RulesetKey }) =>
    ws.tabs.find(t => t.characterName && linkMatches(link, { name: t.characterName, region: t.region, ruleset: t.ruleset }));
  const sections: Array<{ title: string; rows: Row[] }> = [];

  const characterRows: Row[] = [];
  if (named) {
    const open = tabOf(named);
    if (open) characterRows.push({ kind: 'tab', key: open.key, label: tabLabel(open), detail: 'open tab', classId: open.config.classId });
    else characterRows.push({ kind: 'import', name: named.name, region: named.region ?? last.value.region ?? ws.homeRegion, ruleset: named.ruleset ?? last.value.ruleset ?? 'pve' });
  }
  for (const t of ws.tabs) {
    if (!t.characterName || !q || !t.characterName.toLowerCase().replace(/-/g, ' ').includes(words.replace(/-/g, ' '))) continue;
    if (characterRows.some(r => r.kind === 'tab' && r.key === t.key)) continue;
    characterRows.push({ kind: 'tab', key: t.key, label: tabLabel(t), detail: 'open tab', classId: t.config.classId });
  }
  for (const c of knownCharacters(recent.value, named ? named.name : q).slice(0, q ? 6 : 5)) {
    if (tabOf(c) || characterRows.some(r => r.kind === 'import' && characterKey(r) === characterKey(c))) continue;
    characterRows.push({ kind: 'import', name: c.name, region: c.region, ruleset: c.ruleset, classId: c.classId, detail: c.detail ?? c.group });
  }
  // A guild asked for by name: its page, in the region of the open character
  // (else the last import's).
  const guildName = guildInQuery(q);
  const guildRows: Row[] = guildName ? [{ kind: 'guild', name: guildName, region: (tab?.region as Region) ?? last.value.region ?? ws.homeRegion }] : [];
  const itemRows: Row[] = guildName ? [] : items.value.map(item => ({ kind: 'item', item }));
  const actionRows: Row[] = ACTIONS.filter(a => (a.id !== 'share' || tab) && (!q || `${a.label} ${a.words}`.toLowerCase().includes(words))).map(a => ({
    kind: 'action',
    id: a.id,
    label: a.label,
  }));
  // Order: an action whose name starts like the query ("share") first; then
  // characters you have open or know, which are few and specific; a typed
  // name that's only a guess ("elemental mage" reads as one) goes after the
  // items it also matches.
  const actionFirst = q.length >= 2 && actionRows.some(r => r.kind === 'action' && r.label.toLowerCase().split(/\s+/).some(w => w.startsWith(words)));
  const knownMatch = characterRows.some(r => r.kind === 'tab' || (r.kind === 'import' && r.detail));
  const charactersFirst = !!q && characterRows.length > 0 && (knownMatch || !itemRows.length);
  const characters = { title: 'Characters', rows: characterRows };
  const itemSection = { title: 'Items', rows: itemRows };
  const actions = { title: 'Actions', rows: actionRows };
  if (guildRows.length) sections.push({ title: 'Guilds', rows: guildRows });
  // New builds, for a class or spec typed ("hunter", "prot"): first.
  const buildRows: Row[] =
    q.length >= 3 && !guildName ? NEW_BUILDS.filter(b => buildMatches(b.label, words)).map(b => ({ kind: 'build', ...b })) : [];
  if (buildRows.length) sections.push({ title: 'New builds', rows: buildRows });
  sections.push(...(actionFirst ? [actions] : []), ...(charactersFirst ? [characters, itemSection] : [itemSection, characters]), ...(actionFirst ? [] : [actions]));
  const visible = sections.filter(s => s.rows.length);
  const rows = visible.flatMap(s => s.rows);

  const ilvlOf = (id: number) => db.value?.itemsById.get(id)?.ilvl ?? 0;
  const nameOf = (id: number) => db.value?.itemsById.get(id)?.name ?? `item #${id}`;

  const close = $(() => {
    ws.showPalette = false;
  });
  // Esc closes it wherever focus is (after a click, it has left the search box).
  useOnDocument(
    'keydown',
    $((e: KeyboardEvent) => {
      if (e.key === 'Escape') ws.showPalette = false;
    }),
  );

  const run = $(async (row: Row, slot?: number) => {
    note.value = null;
    const current = activeTabOf(ws);
    if (row.kind === 'item') {
      if (!current) return;
      const g = current.config.gear;
      const target = slot ?? defaultSlot(slotsForItem(row.item, current?.config.classId), g, id => db.value?.itemsById.get(id)?.ilvl ?? 0);
      current.config.gear = plain(equipItem(g, row.item, target, db.value?.itemsById));
      ws.showPalette = false;
    } else if (row.kind === 'tab') {
      if (row.key !== ws.activeKey) beforeSwitch();
      ws.activeKey = row.key;
      ws.showPalette = false;
    } else if (row.kind === 'import') {
      const lookup = { name: row.name, region: row.region, ruleset: row.ruleset };
      busy.value = characterKey(lookup);
      try {
        const result = await importCharacter(lookup);
        rememberImport({ ...lookup, classId: result.config.classId });
        openTab(ws, tabFromImport(result, lookup));
        ws.showPalette = false;
      } catch (e) {
        note.value = e instanceof Error ? e.message : 'Import failed.';
      } finally {
        busy.value = null;
      }
    } else if (row.kind === 'build') {
      busy.value = row.specKey;
      try {
        openTab(ws, { ...blankTab(ws.homeRegion), config: await blankConfigFor(row.specKey) });
        ws.showPalette = false;
      } finally {
        busy.value = null;
      }
    } else if (row.kind === 'guild') {
      window.location.href = guildPath(row.region, row.name.toLowerCase().replace(/\s+/g, '-'));
    } else if (row.id === 'share') {
      if (current && (await copyShareLink(current)) === 'copied') note.value = 'Link copied — anyone who opens it gets this build.';
    } else if (row.id === 'import') {
      ws.showPalette = false;
      ws.showImport = true;
    } else if (row.id === 'guild') {
      // Type the guild's name after it.
      query.value = 'guild ';
      active.value = 0;
    } else if (row.id === 'blank') {
      ws.showPalette = false;
      ws.showBlank = true;
    }
  });

  const rowClass = (i: number) => `flex items-center gap-2.5 px-4 py-2 ${i === active.value ? 'bg-slate-800' : ''}`;
  let index = -1;

  return (
    <div class="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-[12vh]" onClick$={close}>
      <div class="w-full max-w-xl overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl" stoppropagation:click>
        <input
          ref={inputRef}
          bind:value={query}
          onInput$={() => (byKeyboard.value = false)}
          placeholder={tab ? 'Search items, characters (hreta-theal), actions…' : 'Import a character (hreta-theal), or an action…'}
          class="w-full border-b border-slate-700 bg-slate-800 px-4 py-3 text-sm text-slate-100 outline-hidden placeholder:text-slate-500"
          onKeyDown$={(e: KeyboardEvent) => {
            const n = rows.length;
            if (e.key === 'Escape') close();
            else if (e.key === 'ArrowDown' && n) {
              active.value = (active.value + 1) % n;
              byKeyboard.value = true;
            } else if (e.key === 'ArrowUp' && n) {
              active.value = (active.value - 1 + n) % n;
              byKeyboard.value = true;
            } else if (e.key === 'Enter' && rows[active.value]) run(rows[active.value]);
          }}
        />
        {note.value && <div class="border-b border-slate-800 px-4 py-2 text-xs text-amber-200">{note.value}</div>}
        {/* Never a silent gap: what the item filters leave out, and a way to see it. */}
        {hidden.value > 0 && (
          <div class="flex items-center gap-2 border-b border-slate-800 px-4 py-2 text-xs text-slate-400">
            <span class="min-w-0 flex-1">
              {hidden.value === 1 ? '1 more item matches' : `${hidden.value.toLocaleString('en-US')} more items match`}, hidden by your item filters.
            </span>
            <button onClick$={() => (unfiltered.value = true)} class="shrink-0 text-sky-400 hover:text-sky-300">
              Show {hidden.value === 1 ? 'it' : 'them'}
            </button>
          </div>
        )}
        <div class="max-h-[60vh] overflow-y-auto">
          {visible.map(section => (
            <div key={section.title}>
              <div class="px-4 pb-1 pt-2.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">{section.title}</div>
              {section.rows.map(row => {
                index++;
                const i = index;
                if (row.kind === 'item') {
                  const slots = slotsForItem(row.item, tab?.config.classId);
                  const target = defaultSlot(slots, gear, ilvlOf);
                  const replacing = gear[target];
                  return (
                    // Its tooltip, beside the palette: on hover, or while it's the row chosen with ↑/↓.
                    <ItemTooltip key={`i${row.item.id}`} item={row.item} side="right" block open={byKeyboard.value && i === active.value}>
                      <div
                        class={`group/prow w-full ${rowClass(i)}`}
                        onMouseEnter$={() => {
                          active.value = i;
                          byKeyboard.value = false;
                        }}
                      >
                        <button onClick$={() => run(row)} class="flex min-w-0 flex-1 items-center gap-2.5 text-left">
                          <ItemIcon item={row.item} size={28} />
                          <span class="min-w-0 flex-1">
                            <span class="flex min-w-0 items-baseline gap-2">
                              <span class="truncate text-sm font-medium" style={{ color: QUALITY_COLORS[row.item.quality] ?? '#9d9d97' }}>
                                {row.item.name}
                              </span>
                              {itemStats.value.map(st =>
                                row.item.stats[st] ? (
                                  <span key={st} class="shrink-0 text-[11px] font-medium tabular-nums text-amber-300">
                                    +{Math.round(row.item.stats[st])} {st}
                                  </span>
                                ) : null,
                              )}
                            </span>
                            <span class="block truncate text-[11px] text-slate-500">
                              <ItemGold item={row.item} recipes={gold.recipes.value} house={gold.house.value} professions={gold.professions} />
                              {SLOT_LABELS[SLOTS[target]]}
                              {replacing ? ` · replaces ${nameOf(replacing.id)}` : ' · empty slot'}
                              {row.item.sources[0] ? ` · ${row.item.sources[0].label}` : ''}
                            </span>
                          </span>
                          {row.item.ilvl ? <span class="shrink-0 text-xs font-semibold tabular-nums text-slate-300">{row.item.ilvl}</span> : null}
                        </button>
                        <WowheadLink
                          href={wowheadUrl('item', row.item.id)}
                          name={row.item.name}
                          class={i === active.value ? '' : 'opacity-0 focus:opacity-100 group-hover/prow:opacity-100 pointer-coarse:opacity-100'}
                        />
                        {/* Two-slot items: the other slot, one click away. */}
                        {slots
                          .filter(s => s !== target)
                          .map(s => (
                            <button
                              key={s}
                              onClick$={() => run(row, s)}
                              class="shrink-0 rounded-md border border-slate-700 px-2 py-0.5 text-[11px] text-slate-400 hover:border-sky-500 hover:text-sky-300"
                              title={gear[s] ? `Replace ${nameOf(gear[s]!.id)} instead` : `Put it in the empty ${SLOT_LABELS[SLOTS[s]]} slot`}
                            >
                              {SLOT_LABELS[SLOTS[s]]}
                            </button>
                          ))}
                      </div>
                    </ItemTooltip>
                  );
                }
                if (row.kind === 'import') {
                  const key = characterKey(row);
                  return (
                    <div key={`c${key}`} class={rowClass(i)} onMouseEnter$={() => (active.value = i)}>
                      <button onClick$={() => run(row)} disabled={!!busy.value} class="flex min-w-0 flex-1 items-baseline gap-2 text-left disabled:opacity-60">
                        <span class="shrink-0 text-xs text-slate-500">{busy.value === key ? 'Importing…' : 'Import'}</span>
                        <span class="truncate text-sm font-medium" style={{ color: row.classId ? CLASS_COLORS[row.classId] : '#e2e8f0' }}>
                          {characterDisplayName(row.name)}
                        </span>
                        <span class="shrink-0 text-[11px] text-slate-500">
                          {row.region.toUpperCase()} · {rulesetLabel(row.ruleset)}
                          {row.classId ? ` · ${CLASS_NAMES[row.classId]}` : ''}
                        </span>
                        {row.detail && <span class="ml-auto truncate text-[11px] text-slate-400">{row.detail}</span>}
                      </button>
                      {/* A typed name: the other region, one click away (a suffix like -eu-pvp picks both). */}
                      {named &&
                        !row.detail &&
                        (['us', 'eu'] as const)
                          .filter(r => r !== row.region)
                          .map(r => (
                            <button
                              key={r}
                              onClick$={() => run({ ...row, region: r })}
                              disabled={!!busy.value}
                              class="shrink-0 rounded-md border border-slate-700 px-2 py-0.5 text-[11px] text-slate-400 hover:border-sky-500 hover:text-sky-300"
                              title={`Import from ${r.toUpperCase()} instead (or type ${characterLink({ name: row.name, region: r, ruleset: row.ruleset })})`}
                            >
                              {r.toUpperCase()}
                            </button>
                          ))}
                    </div>
                  );
                }
                if (row.kind === 'tab') {
                  return (
                    <div key={`t${row.key}`} class={rowClass(i)} onMouseEnter$={() => (active.value = i)}>
                      <button onClick$={() => run(row)} class="flex min-w-0 flex-1 items-baseline gap-2 text-left">
                        <span class="shrink-0 text-xs text-slate-500">Switch to</span>
                        <span class="truncate text-sm font-medium" style={{ color: CLASS_COLORS[row.classId] ?? '#e2e8f0' }}>
                          {row.label}
                        </span>
                        <span class="ml-auto shrink-0 text-[11px] text-slate-500">{row.detail}</span>
                      </button>
                    </div>
                  );
                }
                if (row.kind === 'build') {
                  const icon = specIcon(row.specKey) ?? classCrest(row.classId);
                  return (
                    <div key={`b${row.specKey}`} class={rowClass(i)} onMouseEnter$={() => (active.value = i)}>
                      <button onClick$={() => run(row)} class="flex min-w-0 flex-1 items-center gap-2.5 text-left">
                        {icon ? (
                          <img src={spellIconUrl(icon)} alt="" width={28} height={28} class="h-7 w-7 shrink-0 rounded-md" />
                        ) : (
                          <span class="h-7 w-7 shrink-0 rounded-md bg-slate-800" />
                        )}
                        <span class="min-w-0 flex-1">
                          <span class="block truncate text-sm">
                            <span class="text-slate-400">New </span>
                            <span class="font-medium" style={{ color: CLASS_COLORS[row.classId] ?? '#e2e8f0' }}>
                              {row.label}
                            </span>
                            <span class="text-slate-400"> build</span>
                          </span>
                          <span class="block truncate text-[11px] text-slate-500">
                            {busy.value === row.specKey ? 'Opening…' : 'A new tab with its preset gear, talents and rotation'}
                          </span>
                        </span>
                      </button>
                    </div>
                  );
                }
                if (row.kind === 'guild') {
                  return (
                    <div key={`g${row.name}`} class={rowClass(i)} onMouseEnter$={() => (active.value = i)}>
                      <button onClick$={() => run(row)} class="flex min-w-0 flex-1 items-baseline gap-2 text-left">
                        <span class="shrink-0 text-xs text-slate-500">View guild</span>
                        <span class="truncate text-sm font-medium text-slate-100">{row.name}</span>
                        <span class="ml-auto shrink-0 text-[11px] text-slate-500">{row.region.toUpperCase()} · members and their DPS</span>
                      </button>
                    </div>
                  );
                }
                return (
                  <div key={`a${row.id}`} class={rowClass(i)} onMouseEnter$={() => (active.value = i)}>
                    <button onClick$={() => run(row)} class="flex-1 text-left text-sm text-slate-200">
                      {row.label}
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
          {!rows.length && <p class="px-4 py-4 text-xs text-slate-500">Nothing matches — the slot picker's filters apply to items here too.</p>}
        </div>
        <div class="flex items-center justify-between border-t border-slate-800 px-4 py-2 text-[10px] text-slate-500">
          {/* Keyboard hints, where there is a keyboard. */}
          <span class="pointer-coarse:hidden">↑↓ to choose · Enter to run · Esc to close</span>
          <span class="flex items-center gap-2">
            items keep the slot's enchant
            {/* Their terms: credited wherever their prices show. */}
            {gold.house.value && items.value.length > 0 && (
              <a href={PRICES_CREDIT.url} target="_blank" rel="noopener" class="hover:text-slate-300" title="Gold prices: WoW Forever auction houses, about hourly">
                · {PRICES_CREDIT.label}
              </a>
            )}
          </span>
        </div>
      </div>
    </div>
  );
});
