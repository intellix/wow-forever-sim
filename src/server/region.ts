// Where a visitor most likely plays, from Cloudflare's guess at where the
// request came from: Europe, Africa and the Middle East on EU realms, Korea
// and Taiwan on their own, everywhere else (the Americas, Oceania) on US.
// Only a default (blank builds, the import box): any region can be picked.

import type { Region } from '~/lib/types';

// Asian countries whose players are on EU realms.
const EU_IN_ASIA = new Set(['TR', 'IL', 'AE', 'SA', 'QA', 'KW', 'BH', 'OM', 'JO', 'LB', 'GE', 'AM', 'AZ', 'KZ', 'IQ', 'IR', 'CY']);

export function regionFor(cf: { country?: string; continent?: string } | undefined): Region {
  const country = cf?.country ?? '';
  if (country === 'KR') return 'kr';
  if (country === 'TW' || country === 'HK' || country === 'MO') return 'tw';
  if (cf?.continent === 'EU' || cf?.continent === 'AF' || EU_IN_ASIA.has(country)) return 'eu';
  return 'us';
}
