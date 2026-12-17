// GET /api/armory/:region/:name: a character from the WoW Forever Armory
// worker (which only serves known origins, so browsers can't call it
// directly), with Blizzard's talent groups (both specs) and last logout. A plain GET named by the character, so the browser keeps the
// answer for 5 minutes too, and so does Cloudflare's CDN on a custom domain;
// behind that, the server's own 5-minute cache, so a refresh storm (or a
// guild all opening one link) reaches the Armory once.

import type { RequestHandler } from '@qwik.dev/router';
import { cached } from '~/server/cache';
import { fetchForever } from '~/server/blizzard';
import { REGIONS } from '~/lib/types';
import { SAFE_NAME } from '~/lib/wowClient';

const ARMORY_UPSTREAM = 'https://wowsims-armory.wowsimulators.workers.dev';
const TTL = 300;

// Blizzard's own record of the character: both talent groups (dual spec),
// which is active, and when it last logged out (when the Armory updates).
interface Specializations {
  specialization_groups?: Array<{
    is_active: boolean;
    specializations?: Array<{ talents?: Array<{ talent?: { id: number }; spell_tooltip?: { spell?: { id: number } }; talent_rank?: number }> }>;
  }>;
}

async function fromBlizzard(env: { get(key: string): string | undefined }, region: string, name: string) {
  const clientId = env.get('BLIZZARD_CLIENT_ID');
  const clientSecret = env.get('BLIZZARD_CLIENT_SECRET');
  if (!clientId || !clientSecret) return {};
  const creds = { clientId, clientSecret };
  const path = `/profile/wow/character/${encodeURIComponent(name)}`;
  // Without it the import still works, as before: it's extra.
  const [specs, profile] = await Promise.all([
    fetchForever<Specializations>(creds, region, `${path}/specializations`).catch(() => null),
    fetchForever<{ last_login_timestamp?: number }>(creds, region, path).catch(() => null),
  ]);
  const talentGroups = specs?.specialization_groups?.map(g => ({
    active: g.is_active,
    talents: (g.specializations ?? []).flatMap(s =>
      (s.talents ?? []).map(t => ({ talentId: t.talent?.id ?? 0, spellId: t.spell_tooltip?.spell?.id ?? 0, rank: t.talent_rank ?? 0 })),
    ),
  }));
  return { ...(talentGroups?.length ? { talentGroups } : {}), ...(profile?.last_login_timestamp ? { lastLogin: profile.last_login_timestamp } : {}) };
}

export const onGet: RequestHandler = async ({ params, json, cacheControl, env }) => {
  const region = params.region;
  const name = params.name.toLowerCase();
  if (!(REGIONS as readonly string[]).includes(region)) {
    json(400, { error: 'Invalid region' });
    return;
  }
  if (!SAFE_NAME.test(name) || name.length > 32) {
    json(400, { error: 'Invalid character name' });
    return;
  }
  // The Armory's own failures aren't kept; a character it doesn't know is.
  const found = await cached(`armory:${region}:${name}`, TTL, async () => {
    const upstream = await fetch(`${ARMORY_UPSTREAM}/character/${region}/${encodeURIComponent(name)}`, {
      headers: { Accept: 'application/json' },
    });
    if (upstream.status >= 500 || upstream.status === 429) throw new Error(`Armory HTTP ${upstream.status}`);
    const body = await upstream.json().catch(() => null);
    // A character found: Blizzard's talent groups and last logout too.
    return { status: upstream.status, body: upstream.ok && body ? { ...body, ...(await fromBlizzard(env, region, name)) } : body };
  }).catch(() => undefined);

  if (!found) {
    json(502, { error: 'Armory lookup failed' });
    return;
  }
  cacheControl({ public: true, maxAge: TTL, sMaxAge: TTL });
  json(found.status, found.body);
};
