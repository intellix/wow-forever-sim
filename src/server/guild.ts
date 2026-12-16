// A WoW Forever guild's roster from Blizzard's Profile API, trimmed to what
// the guild page shows. Used by the guild page (rendered with it) and by
// GET /api/guild/:region/:name. Cached for 5 minutes per guild.

import { cached } from './cache';
import { fetchForever } from './blizzard';
import { REGIONS } from '~/lib/types';
import type { GuildRoster } from '~/lib/guild';

const TTL = 300;
// Guild names as the Armory writes them in links: lowercase words joined by dashes.
const SAFE_GUILD = /^[\p{L}\d'-]{2,40}$/u;

/** A guild name as links and the API write it: "Invictus Reborn" → "invictus-reborn". */
export const guildSlug = (name: string) => name.toLowerCase().trim().replace(/\s+/g, '-');

export const validGuild = (region: string, slug: string) => (REGIONS as readonly string[]).includes(region) && SAFE_GUILD.test(slug);

interface ProfileRoster {
  guild: { name: string; faction?: { type?: string } };
  members: Array<{
    rank: number;
    character: { slug: string; name: string; surname?: string; level: number; playable_class?: { id: number }; playable_race?: { id: number } };
  }>;
}

/** The guild, or null when Blizzard has none by that name. Throws when Blizzard can't be reached. */
export function loadGuild(env: { get(key: string): string | undefined }, region: string, slug: string): Promise<GuildRoster | null> {
  // TEMPORARY: also the secrets' first spelling (BLIZARD_…), until they're renamed.
  const clientId = env.get('BLIZZARD_CLIENT_ID') ?? env.get('BLIZARD_CLIENT_ID');
  const clientSecret = env.get('BLIZZARD_CLIENT_SECRET') ?? env.get('BLIZARD_CLIENT_SECRET');
  if (!clientId || !clientSecret) throw new Error('Guild lookups are not set up on this server');
  return cached(`guild:${region}:${slug}`, TTL, async () => {
    const doc = await fetchForever<ProfileRoster>({ clientId, clientSecret }, region, `/data/wow/guild/${encodeURIComponent(slug)}/roster`);
    if (!doc) return null;
    return {
      name: doc.guild.name,
      slug,
      region,
      faction: doc.guild.faction?.type === 'ALLIANCE' ? 'Alliance' : 'Horde',
      members: doc.members
        .map(m => ({
          slug: m.character.slug,
          name: [m.character.name, m.character.surname].filter(Boolean).join(' '),
          level: m.character.level,
          classId: m.character.playable_class?.id ?? 0,
          raceId: m.character.playable_race?.id ?? 0,
          rank: m.rank,
        }))
        .sort((a, b) => a.rank - b.rank || b.level - a.level || a.name.localeCompare(b.name)),
    };
  });
}
