// What gear costs in gold on WoW Forever: an item's price at the character's
// auction house, and for a crafted one, its reagents' (Umbral Market's data,
// through /api/prices and /api/recipes: src/server/umbral.ts). Loaded when an
// item list first needs them, and kept for the visit.

import type { Region, RulesetKey } from './types';

export const PRICES_CREDIT = { label: 'Data by Umbral Market', url: 'https://umbralmarket.com/forever' };

// Umbral's realm types ("sets") for our rulesets; Hardcore has no house there.
const SETS: Partial<Record<RulesetKey, string>> = { pvp: 'A', pve: 'B', rp: 'D', rppvp: 'E' };

export interface Recipe {
  /** "tailoring", as Umbral names professions. */
  profession: string;
  /** Items one craft makes. */
  makes: number;
  /** [item id, how many]. */
  reagents: Array<[number, number]>;
}

export interface House {
  /** "EU PvE Alliance". */
  label: string;
  /** By item id: its market value, in copper. */
  price: Map<number, number>;
  /** By item id: its name (for a reagent's line). */
  name: Map<number, string>;
}

let recipes: Promise<Map<number, Recipe>> | null = null;

/** Every recipe, by the item it makes. */
export function loadRecipes(): Promise<Map<number, Recipe>> {
  recipes ??= fetch('/api/recipes')
    .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
    .then((j: { recipes: Array<{ product: number; profession: string; qty?: number; reagents: Array<[number, number]> }> }) => {
      const out = new Map<number, Recipe>();
      // An item made by more than one recipe keeps the first.
      for (const r of j.recipes) if (!out.has(r.product)) out.set(r.product, { profession: r.profession, makes: r.qty || 1, reagents: r.reagents });
      return out;
    });
  recipes.catch(() => (recipes = null));
  return recipes;
}

const houses = new Map<string, Promise<House | null>>();

/** A character's auction house (region, ruleset, faction 1 Alliance or 2 Horde), or null where there's none (Hardcore). */
export function loadHouse(region: Region, ruleset: RulesetKey, faction: number | undefined): Promise<House | null> {
  const set = SETS[ruleset];
  const side = faction === 1 ? 'alliance' : faction === 2 ? 'horde' : null;
  if (!set || !side || (region !== 'eu' && region !== 'us')) return Promise.resolve(null);
  const key = `${region}/${set}/${side}`;
  let p = houses.get(key);
  if (!p) {
    p = fetch(`/api/prices/${key}`)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j: { label: string; fields: string[]; rows: unknown[][] }) => {
        const at = (f: string) => j.fields.indexOf(f);
        const [id, bkey, name, mkt, minp] = ['id', 'bkey', 'name', 'mkt', 'minp'].map(at);
        const house: House = { label: `${region.toUpperCase()} ${j.label} ${side === 'alliance' ? 'Alliance' : 'Horde'}`, price: new Map(), name: new Map() };
        for (const row of j.rows) {
          // The item itself, not one of its random-suffix versions ("of the Eagle").
          if (row[bkey]) continue;
          const copper = Number(row[mkt]) || Number(row[minp]);
          if (copper > 0) house.price.set(Number(row[id]), copper);
          house.name.set(Number(row[id]), String(row[name]));
        }
        return house;
      });
    p.catch(() => houses.delete(key));
    houses.set(key, p);
  }
  return p;
}

export interface CraftCost {
  /** For one item made, in copper, from the reagents that have a price. */
  copper: number;
  /** Reagents with no price at the house (so the total is a minimum). */
  unpriced: number;
  /** One line per reagent: "10 × Bolt of Runecloth: 27s 31c each". */
  lines: string[];
}

/** What crafting one of an item costs in reagents at a house. */
export function craftCost(recipe: Recipe, house: House): CraftCost {
  let copper = 0;
  let unpriced = 0;
  const lines = recipe.reagents.map(([id, n]) => {
    const each = house.price.get(id);
    const name = house.name.get(id) ?? `item ${id}`;
    if (!each) {
      unpriced++;
      return `${n} × ${name}: not on the auction house`;
    }
    copper += each * n;
    return `${n} × ${name}: ${formatGold(each)} each`;
  });
  return { copper: Math.round(copper / recipe.makes), unpriced, lines };
}

export interface ItemCost {
  copper: number;
  /** The recipe it's priced by, for a crafted item; else its own price at the house. */
  recipe: Recipe | null;
  /** Reagents with no price (so the cost is a minimum). */
  unpriced: number;
  lines: string[];
}

/** What an item costs at a house: a crafted one's reagents, else its own price; null when there's none. */
export function itemCost(id: number, recipes: Map<number, Recipe> | undefined, house: House): ItemCost | null {
  const recipe = recipes?.get(id);
  if (recipe) {
    const cost = craftCost(recipe, house);
    return cost.copper > 0 ? { ...cost, recipe } : null;
  }
  const price = house.price.get(id);
  return price ? { copper: price, recipe: null, unpriced: 0, lines: [] } : null;
}

/** Copper as gold: "12g 40s", "40s 12c", "8c". */
export function formatGold(copper: number): string {
  const g = Math.floor(copper / 10000);
  const s = Math.floor((copper % 10000) / 100);
  const c = Math.round(copper % 100);
  if (g >= 100) return `${g.toLocaleString('en-US')}g`;
  if (g) return s ? `${g}g ${s}s` : `${g}g`;
  if (s) return c ? `${s}s ${c}c` : `${s}s`;
  return `${c}c`;
}

/** Umbral's profession names, as the site writes them ("Tailoring"). */
export const professionLabel = (p: string) => p.replace(/(^|-)(\w)/g, (_, dash, ch) => (dash ? ' ' : '') + ch.toUpperCase());
