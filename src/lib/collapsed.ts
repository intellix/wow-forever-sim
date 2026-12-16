// Which sections are collapsed (Rotation, Settings…), kept in this browser.
// Read on a section's first render, which is in the browser, so a collapsed
// section never shows open first.

const key = (section: string) => `guildforge.${section}Collapsed`;

export function readCollapsed(section: string): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(key(section)) === '1';
  } catch {
    return false;
  }
}

export function writeCollapsed(section: string, value: boolean) {
  try {
    if (value) localStorage.setItem(key(section), '1');
    else localStorage.removeItem(key(section));
  } catch {
    // Storage off-limits (a private window): collapsed for this visit only.
  }
}
