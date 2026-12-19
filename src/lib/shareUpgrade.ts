// An upgrade found by a sim (Sim top 10, Cheap upgrades), as a message to
// send: who and what it is, what it costs, and a link that opens the
// character with it ready to try (src/components/SharedUpgrade.tsx).

import { formatGold, type ItemCost } from './prices';
import { SLOTS, SLOT_LABELS, slotSlug } from './types';
import { characterLink } from './wowClient';
import { characterDisplayName, type WorkspaceTab } from './workspace';

/** The message for an upgrade of a character's tab: "Name's chest: Item, +11 DPS for ≈ 6g to craft" and its link. */
export function upgradeMessage(tab: WorkspaceTab, slot: number, item: { id: number; name: string }, gain: number, cost: ItemCost | null): string {
  const dps = Math.round(gain);
  const params = new URLSearchParams({ try: `${slotSlug(slot)}.${item.id}`, dps: String(dps) });
  if (cost) params.set('gold', String(Math.round(cost.copper / 100) / 100));
  const link = `${location.origin}/${characterLink({ name: tab.characterName, region: tab.region, ruleset: tab.ruleset })}/?${params}${cost?.recipe ? '&craft' : ''}`;
  const price = cost ? ` for ≈ ${formatGold(cost.copper)}${cost.recipe ? ' to craft' : ''}` : '';
  return `${characterDisplayName(tab.characterName)}'s ${SLOT_LABELS[SLOTS[slot]].toLowerCase()}: ${item.name}, +${dps} DPS${price}\n${link}`;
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
