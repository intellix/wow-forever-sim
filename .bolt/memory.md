# Project memory

## Product intent & audience

- **Guild Forge**: rebuilt, more intuitive version of the WoW Forever DPS simulator (wowsims.com/forever) for use within the user's guild.
- Primary workflow: import a character from the WoW Armory, swap items/enchants/talents, re-simulate, compare DPS against previous runs to progressively improve the character.
- Key fixes over the official site: presets touch **only their own category** (gear vs talents), never reset everything; simulation history is a visible progress timeline with deltas and restore.
- Audience: guild members, mage-focused initially (Fire spec presets), other classes/specs later.
- **Character tabs**: importing a character creates its own pill tab (default name = character name); "+"-style Import button at the tab row end opens import dialog with a "Start blank instead" option. Switching tabs preserves each character's gear, talents, presets state, sim result, and timeline — enabling side-by-side comparison between two characters.
- **Tabs are switch-only, non-destructive**: user felt ✕ on tabs was nervy; tabs have no close affordance — one click anywhere switches. Removing a build happens only via the delete button on the right, which also closes its tab and activates a neighbor.

## Brand personality & voice

- Tool-like, focused, gamer-friendly; progress-oriented ("deltas vs previous run", upgrade/downgrade framing).
- Assumes WoW player familiarity (specs, enchants, talent trees).
- Minimize friction: prefer automation over manual input; UI should match in-game/official-site conventions so players feel at home.
- Avoid boilerplate UI and nervous-making affordances: user dislikes redundant blocks, unnecessary prompts, and destructive controls placed on switching surfaces — strip anything not immediately useful.

## Visual design & UX direction

- React + Vite + Tailwind + lucide-react; `@/` path alias.
- **Header is a character tab bar** (replaced the old build dropdown + separate character-info block + import button):
  - One pill tab per open character; active tab highlighted amber; tooltip shows full "Name (EU · PVP) · Mage" line.
  - **No close ✕ on tabs** (user request) — tabs are purely for switching; destructive action lives only in the delete button on the right.
  - Closing/removing the last tab shows a welcome screen with "Import character" and "Start blank" buttons.
- Page starts directly with the Gear section, then Talents. Per-tab Save/delete works on the active tab.
- **Save flow**: no persistent name field. First Save on an unsaved build opens a small "Name this build" dialog (default "Charactername build"); subsequent saves update in place silently.
- Presets condensed into **two compact dropdowns** (one per category) instead of preset chips:
  - **Gear preset** dropdown in the "Gear" header: Imported + class gear presets, options marked "equipped"/"partly equipped".
  - **Talent preset** dropdown in the "Talents" header (next to points counter): Imported + class talent presets, active option marked.
  - "Imported" appears only after an import/saved build; "Custom / no preset" entry shows after hand-tweaks.
- Progress timeline reads **bottom-up**: baseline at bottom, later runs stacked above; each shows DPS, ▲/▼ delta vs the run below, best/worst highlighting, one-click "Restore this setup". Auto-labels with changed items (up to three); first run "Baseline", unchanged re-runs "Re-run (no changes)".
- **Gear rows**: three stacked lines — slot type ("Chest", "Ring 1"…), item name, enchant with bonuses. Rarity-framed icons. Hover pencil = swap; enchant line clickable opens replacement picker; "+ add enchant" on empty enchantable slots; remove (✕) on hover. Item swaps preserve compatible enchants. Empty slots show slot type with "empty" underneath.
- **Icons**: real item/enchant/talent icons from Wowhead CDN (`wow.zamimg.com`); talent icons keyed by `spellId` via `spellIcons` in upstream `db.json`; no external tooltip API (Wowhead blocks datacenter requests).
- **Tooltips**: anchored beside hovered element, flip/clamp at screen edges; item image, stats, enchant. Unlearned-talent tooltips mention prerequisites (also explains blocked clicks).
- **Talent trees**: three panes styled like in-game/wowsims — official CDN tree background art, square icons with game-style frames (corner rank counter, gold ring when maxed), rank badges. Left-click learn, right-click unlearn, shift-click max.
- **Prerequisite arrows** drawn from `prereqLocation` (7 mage-tree arrows); line + triangular arrowhead, brightening when prerequisite has a point.
- **Placement rules enforced in UI**: tier gates by points spent, arrowed prerequisites, blocked unlearn when dependents exist, 51-point cap. Rules gate clicks only; saved/imported talent strings display as-is (grandfathered).
- Panes sized exactly to grid (no edge clipping); trees stack vertically on narrow screens.
- Attribution link to upstream repo (https://github.com/wowsims/forever) in footer.

## Decisions, constraints & rationale

- Built on the open-source **wowsims/forever** repo (attribution required). Reuses its item DB JSON, talent tree definitions, and mage presets (applied gear-only or talents-only).
- Character import goes through **our own server-side proxy** (upstream Armory service origin allowlist; direct browser calls CORS-blocked). Proxy validates region + name. Import confirmed working.
- Item DB / talent data services allow all origins — direct browser fetches.
- **Real simulation engine:** official WASM (`lib.wasm.gz`, ~33MB) + `wasm_exec.js` glue, loaded in a hidden web worker; `raidSimJson` JSON in/out; requires `wasmready` callback before startup; engine panics without spec oneof (`mage: {}`) and an actual APL rotation. First sim after load is slow; later runs fast.
- **Engine ships without built-in item DB** (`with_db` build tag omitted upstream). Request builder attaches full SimItem/SimEnchant definitions from the UI database JSON to every sim request, stripping fields the engine's strict parser rejects (e.g. `icon`, `phase`). Sending only item IDs causes "No item with id" panics.
- Official default raid buffs, encounter target, mage APL rotations; consumables currently empty. Max-rank spell IDs from repo spelldata/rotation files.
- Verified ~900 DPS range matching upstream tests; end-to-end gear-set simulation verified after item-DB fix; no exact side-by-side vs wowsims for a real imported character yet.
- Builds and timelines stored in Supabase (RLS-protected tables), shared across the guild rather than per-browser. Keep auth/secure-storage requirements if introduced; no secrets of any kind stored in code or memory.
- **Tab architecture**: app start loads all saved builds as tabs (with their timelines); each tab holds its own character, config, presets state, sim result, timeline. Delete now also closes the tab (activates neighbor). Production build and typecheck pass.

## Open questions & assumptions

- Validate real-engine DPS against wowsims.com for the user's actual imported character; tune consumables and non-Fire rotations if divergent.
- Mage-only coverage; other classes/specs (engine rotations) unaddressed.
- Enchant presets and further spec coverage are natural next steps.
- Assumption: shared Supabase builds suffice; scaling/auth needs for broader use unverified.
- Character-import error handling (invalid names, missing realms, region rulesets) not stress-tested.
- Saved builds may contain talent strings violating placement rules (grandfathered display); cleanup/migration path unclear.
- Tab behavior around many open tabs (overflow, persistence of open-tab set across sessions) not yet designed; note: with no tab-close affordance, the set of open tabs may grow until builds are explicitly deleted.