// What a wowsims update could break without the site failing to build: the
// planner showing a build (its gear, enchants and consumables as the data now
// has them), and the engine simulating it with everything the gear gives.
// wowsims v1.0.94 moved enchants' stats (unitStats): every page with an
// enchant crashed, and the engine was sent none. These catch that kind of thing.

import { expect, test, type Page } from '@playwright/test';
import { SPEC_PAGES } from '../src/lib/specPages';

/** The page's errors as they happen: thrown ones, and Qwik's own (logged). */
function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error' && /QWIK ERROR/.test(m.text())) errors.push(m.text());
  });
  return errors;
}

/** The site's own modules, as the dev server serves them, in the page. */
type Modules = {
  workspace: typeof import('../src/lib/workspace');
  wowDb: typeof import('../src/lib/wowDb');
  statsEngine: typeof import('../src/lib/statsEngine');
  simEngine: typeof import('../src/lib/simEngine');
};
declare global {
  interface Window {
    sweatyModules?: () => Promise<Modules>;
  }
}

async function openSpecPage(page: Page, slug: string) {
  await page.goto(`/sim/${slug}/`);
  await expect(page.getByRole('button', { name: 'Cheap upgrades' })).toBeVisible();
  // For the engine-level checks: the same module instances the page runs.
  await page.evaluate(() => {
    const load = (path: string) => import(/* @vite-ignore */ path);
    window.sweatyModules = async () => ({
      workspace: await load('/src/lib/workspace.ts'),
      wowDb: await load('/src/lib/wowDb.ts'),
      statsEngine: await load('/src/lib/statsEngine.ts'),
      simEngine: await load('/src/lib/simEngine.ts'),
    });
  });
}

test.describe('every spec', () => {
  for (const spec of SPEC_PAGES) {
    test(`${spec.label}: its page shows the preset build and simulates it`, async ({ page }) => {
      const errors = collectErrors(page);
      await openSpecPage(page, spec.slug);
      // The gear panel, enchants and all.
      await expect(page.locator('[data-scroll-anchor="gear"]')).toContainText(/Head/i);
      await page.getByRole('button', { name: 'Simulate', exact: true }).first().click();
      // The panel's result (the phone's bottom bar has the words too).
      await expect(page.getByText(/average DPS ·/)).toBeVisible({ timeout: 60_000 });
      const dps = await page.evaluate(async key => {
        const { workspace, simEngine } = await window.sweatyModules!();
        const config = await workspace.blankConfigFor(key);
        return (await simEngine.simulateBuild(config, { iterations: 100 })).dps;
      }, spec.key);
      expect(dps).toBeGreaterThan(0);
      expect(errors).toEqual([]);
    });
  }
});

test('enchants count: in the gear stats the planner shows, and in the engine', async ({ page }) => {
  const errors = collectErrors(page);
  await openSpecPage(page, 'mage');
  const r = await page.evaluate(async () => {
    const { workspace, wowDb, statsEngine, simEngine } = await window.sweatyModules!();
    const config = await workspace.blankConfigFor('SpecMage');
    const bare = { ...config, gear: config.gear.map(g => g && { id: g.id }) };
    const db = await wowDb.getItemDb();
    await wowDb.loadItems(config.gear.flatMap(g => (g ? [g.id] : [])));
    const total = (stats: Record<string, number> | number[]) => Object.values(stats).reduce((a, b) => a + b, 0);
    return {
      enchanted: config.gear.filter(g => g?.enchant).length,
      // The gear stats the Simulation panel shows.
      stats: total(statsEngine.gearStats(db, config.gear)),
      bareStats: total(statsEngine.gearStats(db, bare.gear)),
      // The engine's, which its simulations run on: sent the enchants in a shape it doesn't
      // take, it drops their stats without a word.
      engine: total(await simEngine.engineGearStats(config)),
      bareEngine: total(await simEngine.engineGearStats(bare)),
    };
  });
  expect(r.enchanted, 'the preset Mage gear has enchants to test with').toBeGreaterThan(3);
  expect(r.stats).toBeGreaterThan(r.bareStats);
  expect(r.engine).toBeGreaterThan(r.bareEngine);
  // Both count the same enchants: the engine adds what the planner shows, give or take its derived stats.
  expect(r.engine - r.bareEngine).toBeGreaterThan((r.stats - r.bareStats) * 0.5);
  expect(errors).toEqual([]);
});

test('the item database: enchants and consumables have stats the planner can read', async ({ page }) => {
  await openSpecPage(page, 'mage');
  const r = await page.evaluate(async () => {
    const { wowDb } = await window.sweatyModules!();
    const db = await wowDb.getItemDb();
    const enchants = [...db.enchantsById.values()];
    const consumables = [...db.consumablesById.values()];
    return {
      enchants: enchants.length,
      enchantsWithStats: enchants.filter(e => Object.keys(wowDb.enchantStatList(e)).length > 0).length,
      consumables: consumables.length,
      consumablesWithStats: consumables.filter(c => /\+\d/.test(wowDb.consumableSummary(c))).length,
    };
  });
  expect(r.enchants).toBeGreaterThan(100);
  // Most enchants and many consumables give stats; none would, if their shape changed.
  expect(r.enchantsWithStats / r.enchants).toBeGreaterThan(0.5);
  expect(r.consumablesWithStats).toBeGreaterThan(10);
});

test('Sim top 10: an item list simulates its items in the build', async ({ page }) => {
  const errors = collectErrors(page);
  await openSpecPage(page, 'mage');
  await page.locator('button[title^="Change Chest"]').first().click();
  await page.getByRole('button', { name: 'Sim top 10' }).click();
  await expect(page.getByRole('button', { name: 'Re-sim top 10' })).toBeVisible({ timeout: 80_000 });
  // Each simulated item shows its DPS against the build's: +12, −3.
  await expect(page.getByText(/^[+−]\d+$/).first()).toBeVisible();
  expect(errors).toEqual([]);
});
