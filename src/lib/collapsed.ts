// Small per-browser preferences: which sections are collapsed (Rotation,
// Settings…), and switches such as auto-simulate. Read on a component's
// first render, which is in the browser, so nothing shows one way first.

function readFlag(key: string): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function writeFlag(key: string, value: boolean) {
  try {
    if (value) localStorage.setItem(key, '1');
    else localStorage.removeItem(key);
  } catch {
    // Storage off-limits (a private window): for this visit only.
  }
}

const collapsedKey = (section: string) => `guildforge.${section}Collapsed`;
export const readCollapsed = (section: string) => readFlag(collapsedKey(section));
export const writeCollapsed = (section: string, value: boolean) => writeFlag(collapsedKey(section), value);

const AUTO_SIM_KEY = 'guildforge.autoSimulate';
export const readAutoSim = () => readFlag(AUTO_SIM_KEY);
export const writeAutoSim = (value: boolean) => writeFlag(AUTO_SIM_KEY, value);
