// Upgrades found by a sim (Sim top 10, Cheap upgrades), as a message to
// send: who and what they are, what they cost, and a link that opens the
// character with them ready to try (src/components/SharedUpgrade.tsx).

import { formatGold, type ItemCost } from './prices';
import { SLOTS, SLOT_LABELS, slotSlug } from './types';
import { characterLink } from './wowClient';
import { characterDisplayName, type WorkspaceTab } from './workspace';

export interface FoundUpgrade {
  slot: number;
  item: { id: number; name: string };
  /** DPS it adds, as simulated. */
  gain: number;
  cost: ItemCost | null;
}

const slotName = (slot: number) => SLOT_LABELS[SLOTS[slot]].toLowerCase();
// A craft's cost is an estimate (its reagents'); an auction house price is the price.
const priceOf = (cost: ItemCost | null) => (!cost ? '' : cost.recipe ? ` for ≈ ${formatGold(cost.copper)} to craft` : ` for ${formatGold(cost.copper)} on the AH`);

/** The link that opens the tab's character with these upgrades to try. */
function upgradesLink(tab: WorkspaceTab, upgrades: FoundUpgrade[]): string {
  const params = new URLSearchParams({
    try: upgrades.map(u => `${slotSlug(u.slot)}.${u.item.id}`).join(','),
    dps: upgrades.map(u => Math.round(u.gain)).join(','),
  });
  if (upgrades.some(u => u.cost)) {
    // In gold, to the copper.
    params.set('gold', upgrades.map(u => (u.cost ? Math.round(u.cost.copper) / 10000 : '')).join(','));
    if (upgrades.some(u => u.cost?.recipe)) params.set('craft', upgrades.map(u => (u.cost?.recipe ? 1 : 0)).join(','));
  }
  // Its commas, readable: the link is pasted where people see it.
  return `${location.origin}/${characterLink({ name: tab.characterName, region: tab.region, ruleset: tab.ruleset })}/?${params.toString().replace(/%2C/g, ',')}`;
}

/** One upgrade of a character's tab: "Name's chest: Item, +11 DPS for ≈ 6g to craft" and its link. */
export function upgradeMessage(tab: WorkspaceTab, upgrade: FoundUpgrade): string {
  const { slot, item, gain, cost } = upgrade;
  return `${characterDisplayName(tab.characterName)}'s ${slotName(slot)}: ${item.name}, +${Math.round(gain)} DPS${priceOf(cost)}\n${upgradesLink(tab, [upgrade])}`;
}

/** Several, one line each, and one link to try them all. */
export function upgradesMessage(tab: WorkspaceTab, upgrades: FoundUpgrade[]): string {
  const lines = upgrades.map(u => `• ${u.item.name} (${slotName(u.slot)}): +${Math.round(u.gain)} DPS${priceOf(u.cost)}`);
  return `${characterDisplayName(tab.characterName)}'s cheapest DPS upgrades:\n${lines.join('\n')}\n${upgradesLink(tab, upgrades)}`;
}

/** Copies text to send; where the clipboard can't be written, shows it to copy by hand. Resolves true once copied. */
export async function copyToSend(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    window.prompt('Copy this upgrade to send:', text);
    return false;
  }
}
