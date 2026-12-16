// A WoW Forever guild's members (GET /api/guild/:region/:name).

export interface GuildMember {
  /** The Armory's name form, as character links use it: "rek-wanderer". */
  slug: string;
  name: string;
  level: number;
  classId: number;
  raceId: number;
  /** 0 is the Guild Master. */
  rank: number;
}

export interface GuildRoster {
  name: string;
  slug: string;
  region: string;
  faction: 'Alliance' | 'Horde';
  members: GuildMember[];
}

/** A guild page's address: /guild/eu/invictus-reborn/. */
export const guildPath = (region: string, slug: string) => `/guild/${region}/${slug}/`;
