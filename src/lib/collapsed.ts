// Small per-browser preferences: which sections are collapsed (Rotation,
// Settings…), and switches such as auto-simulate. Read on a component's
// first render, which is in the browser, so nothing shows one way first.

function readFlag(key: string, fallback = false): boolean {
  try {
    const v = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    return v === null ? fallback : v === '1';
  } catch {
    return fallback;
  }
}

function writeFlag(key: string, value: boolean) {
  try {
    localStorage.setItem(key, value ? '1' : '0');
  } catch {
    // Storage off-limits (a private window): for this visit only.
  }
}

const collapsedKey = (section: string) => `guildforge.${section}Collapsed`;
/** Whether a section is collapsed: as last left in this browser, else `fallback`. */
export const readCollapsed = (section: string, fallback = false) => readFlag(collapsedKey(section), fallback);
export const writeCollapsed = (section: string, value: boolean) => writeFlag(collapsedKey(section), value);

const AUTO_SIM_KEY = 'guildforge.autoSimulate';
export const readAutoSim = () => readFlag(AUTO_SIM_KEY);
export const writeAutoSim = (value: boolean) => writeFlag(AUTO_SIM_KEY, value);
