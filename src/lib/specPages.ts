// A page per spec, /sim/<slug>/: a new build of that spec in the planner, with
// its own title and an "about" section (its presets), so each can stand in
// search results on its own, as wowsims.com's spec pages do. (Under /sim/: a
// bare /fury-warrior/ would read as a character.)
//
// Kept free of the spec data, so the sitemap (built in the dev server's config
// too, outside Vite) can list them.

export interface SpecPage {
  slug: string;
  /** specs.ts's SpecKey. */
  key: string;
  classId: number;
  /** "Enhancement Shaman", "Mage". */
  label: string;
}

export const SPEC_PAGES: SpecPage[] = [
  { slug: 'warrior', key: 'SpecDpsWarrior', classId: 1, label: 'Arms / Fury Warrior' },
  { slug: 'protection-warrior', key: 'SpecProtectionWarrior', classId: 1, label: 'Protection Warrior' },
  { slug: 'retribution-paladin', key: 'SpecRetributionPaladin', classId: 2, label: 'Retribution Paladin' },
  { slug: 'protection-paladin', key: 'SpecProtectionPaladin', classId: 2, label: 'Protection Paladin' },
  { slug: 'hunter', key: 'SpecHunter', classId: 3, label: 'Hunter' },
  { slug: 'rogue', key: 'SpecRogue', classId: 4, label: 'Rogue' },
  { slug: 'shadow-priest', key: 'SpecDpsPriest', classId: 5, label: 'Shadow Priest' },
  { slug: 'elemental-shaman', key: 'SpecElementalShaman', classId: 7, label: 'Elemental Shaman' },
  { slug: 'enhancement-shaman', key: 'SpecEnhancementShaman', classId: 7, label: 'Enhancement Shaman' },
  { slug: 'mage', key: 'SpecMage', classId: 8, label: 'Mage' },
  { slug: 'warlock', key: 'SpecWarlock', classId: 9, label: 'Warlock' },
  { slug: 'balance-druid', key: 'SpecBalanceDruid', classId: 11, label: 'Balance Druid' },
  { slug: 'feral-druid', key: 'SpecFeralCatDruid', classId: 11, label: 'Feral (Cat) Druid' },
  { slug: 'bear-druid', key: 'SpecFeralBearDruid', classId: 11, label: 'Feral (Bear) Druid' },
];

export const specPageBySlug = (slug: string | undefined) => SPEC_PAGES.find(p => p.slug === slug);
export const specPagePath = (p: SpecPage) => `/sim/${p.slug}/`;
