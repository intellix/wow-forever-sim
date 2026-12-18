// /sim/mage/, /sim/enhancement-shaman/…: the planner with a new build of that
// spec (src/lib/specPages.ts), its own title and description, and an "about"
// section under it (SpecAbout), so each spec's page stands on its own in search.
import type { DocumentHead } from '@qwik.dev/router';
import { specPageBySlug } from '~/lib/specPages';
import { SITE } from '~/lib/site';

export { default, useHomeRegion } from '../../index';
export { useSpecPage } from '~/components/SpecAbout';

export const head: DocumentHead = ({ params }) => {
  const page = specPageBySlug(params.spec);
  const label = page?.label ?? 'DPS';
  const title = `WoW Forever ${label} DPS Simulator · Sweaty Sim`;
  const description = page
    ? `Simulate a ${page.label} on World of Warcraft: Forever: start from wowsims' presets or import your own from the Armory, then swap gear, enchants, talents and rotation and see what each does to your DPS.`
    : 'A DPS simulator and gear planner for World of Warcraft: Forever.';
  const canonical = `${SITE}/sim/${params.spec}/`;
  return {
    title,
    meta: [
      { name: 'description', content: description },
      { property: 'og:site_name', content: 'Sweaty Sim' },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { property: 'og:type', content: 'website' },
      { property: 'og:url', content: canonical },
      { property: 'og:image', content: `${SITE}/og.jpg` },
      { property: 'og:image:width', content: '1200' },
      { property: 'og:image:height', content: '630' },
      { name: 'twitter:card', content: 'summary_large_image' },
    ],
    links: [{ rel: 'canonical', href: canonical }],
    scripts: page
      ? [
          {
            type: 'application/ld+json',
            script: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'WebApplication',
              name: `Sweaty Sim: WoW Forever ${page.label} simulator`,
              url: canonical,
              description,
              applicationCategory: 'GameApplication',
              operatingSystem: 'Any (in the browser)',
              offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
            }),
          },
        ]
      : [],
  };
};
