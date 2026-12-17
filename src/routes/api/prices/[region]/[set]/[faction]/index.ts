// GET /api/prices/:region/:set/:faction: every price at one WoW Forever
// auction house (Umbral Market's /items: set A PvP, B PvE, D RP, E RP-PvP;
// faction alliance, horde or neutral), passed through and kept for an hour.

import type { RequestHandler } from '@qwik.dev/router';
import { passUmbral } from '~/server/umbral';

export const onGet: RequestHandler = async event => {
  const { region, set, faction } = event.params;
  if (!['eu', 'us'].includes(region) || !/^[A-E]$/.test(set) || !['alliance', 'horde', 'neutral'].includes(faction)) {
    event.json(400, { error: 'Expected /api/prices/(eu|us)/(A-E)/(alliance|horde|neutral)' });
    return;
  }
  await passUmbral(event, `/items?region=${region}&set=${set}&faction=${faction}`, 3600);
};
