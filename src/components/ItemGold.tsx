// What an item costs in gold, as the item lists (the gear picker, ⌘K) show it:
// a crafted item's reagents at the character's auction house (bright when the
// character has the profession), else its own price there. Shown with
// PRICES_CREDIT wherever it appears (Umbral Market's terms).

import { noSerialize, useContext, useSignal, useVisibleTask$, type NoSerialize } from '@qwik.dev/core';
import { PRICES_CREDIT, craftCost, formatGold, loadHouse, loadRecipes, professionLabel, type House, type Recipe } from '~/lib/prices';
import { raceFaction, type WowItem } from '~/lib/wowDb';
import { WorkspaceContext, activeTabOf } from '~/lib/workspace';
import type { Region, RulesetKey } from '~/lib/types';

export { PRICES_CREDIT };

/** The recipes and the open tab's auction house, loaded when the list first shows; and its professions. */
export function useItemGold() {
  const ws = useContext(WorkspaceContext);
  const recipes = useSignal<NoSerialize<Map<number, Recipe>>>();
  const house = useSignal<NoSerialize<House>>();
  // eslint-disable-next-line qwik/no-use-visible-task -- prices load in the browser, when the list opens
  useVisibleTask$(async () => {
    const tab = activeTabOf(ws);
    if (!tab) return;
    const [r, h] = await Promise.all([
      loadRecipes().catch(() => null),
      loadHouse(tab.region as Region, tab.ruleset as RulesetKey, raceFaction(tab.config.race)).catch(() => null),
    ]);
    if (r) recipes.value = noSerialize(r);
    if (h) house.value = noSerialize(h);
  });
  const config = activeTabOf(ws)?.config;
  const professions = [config?.profession1, config?.profession2].filter(Boolean).map(p => p!.toLowerCase());
  return { recipes, house, professions };
}

/** An item's cost (with a trailing " ·", before its source), or nothing when there's no price. */
export const ItemGold = ({
  item,
  recipes,
  house,
  professions,
}: {
  item: WowItem;
  recipes: Map<number, Recipe> | undefined;
  house: House | undefined;
  professions: string[];
}) => {
  if (!house) return null;
  const recipe = recipes?.get(item.id);
  if (recipe) {
    const cost = craftCost(recipe, house);
    if (cost.copper <= 0) return null;
    const known = professions.includes(recipe.profession);
    return (
      <span
        class={`mr-1.5 font-medium ${known ? 'text-amber-300' : 'text-slate-400'}`}
        title={`To craft one (${professionLabel(recipe.profession)}${known ? '' : ", which this character doesn't have"}), at the ${house.label} auction house:\n${cost.lines.join('\n')}`}
      >
        ≈ {formatGold(cost.copper)}
        {cost.unpriced ? '+' : ''} to craft ·
      </span>
    );
  }
  const price = house.price.get(item.id);
  return price ? (
    <span class="mr-1.5 font-medium text-amber-300" title={`Market value at the ${house.label} auction house`}>
      AH {formatGold(price)} ·
    </span>
  ) : null;
};
