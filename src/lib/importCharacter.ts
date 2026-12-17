// A character imported from the Armory, ready for a tab: gear, and talents
// turned into the sim's talent string. Browser-only (it reads the item db).

import { armoryToConfig, fetchArmoryCharacter, type ArmoryLookup, type ImportResult } from './wowClient';
import { gearExists } from './wowDb';
import { talentStringFromArmory } from './talents';

export async function importCharacter(lookup: ArmoryLookup): Promise<ImportResult> {
  const character = await fetchArmoryCharacter(lookup);
  const result = armoryToConfig(character, await gearExists(character.items.map(i => i.id)));
  // The Armory's talent spell IDs become the sim's positional talent string,
  // so the talent panel opens with the character's real build: the active
  // group's, from Blizzard when it said (a step fresher), and the other spec's too.
  const active = character.talentGroups?.find(g => g.active && g.talents.length);
  const other = character.talentGroups?.find(g => !g.active && g.talents.length);
  result.config.talents = await talentStringFromArmory(result.config.classId, active?.talents ?? character.talents);
  if (other) result.otherTalents = await talentStringFromArmory(result.config.classId, other.talents);
  return result;
}
