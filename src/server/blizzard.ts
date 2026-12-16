// Blizzard's official Profile API, with this site's Battle.net API client
// (the Worker secrets BLIZZARD_CLIENT_ID and BLIZZARD_CLIENT_SECRET, which
// never leave the server). WoW Forever lives in the profile-forever-<region>
// namespaces, and has no realms: characters and guilds go by name alone.
// The same calls wowsims' Armory worker makes (its workers/armory/src/blizzard.ts).

const TOKEN_URL = 'https://oauth.battle.net/token';
// Renewed well before it lapses, so no request goes out with an expiring token.
const TOKEN_MARGIN_MS = 5 * 60 * 1000;

export class BlizzardError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export interface Credentials {
  clientId: string;
  clientSecret: string;
}

// One client-credentials token, shared by this server instance's requests
// (it serves every region, and carries no visitor's data).
let token: Promise<{ value: string; expiresAt: number }> | null = null;

async function requestToken({ clientId, clientSecret }: Credentials) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  });
  if (!res.ok) throw new BlizzardError(`Battle.net sign-in failed (HTTP ${res.status})`, res.status);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  return { value: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 - TOKEN_MARGIN_MS };
}

async function accessToken(creds: Credentials): Promise<string> {
  const current = token && (await token.catch(() => null));
  if (current && current.expiresAt > Date.now()) return current.value;
  token = requestToken(creds);
  return (await token).value;
}

/** A Profile API document for WoW Forever, or null when there is none (404). */
export async function fetchForever<T>(creds: Credentials, region: string, path: string): Promise<T | null> {
  const url = new URL(path, `https://${region}.api.blizzard.com`);
  url.searchParams.set('namespace', `profile-forever-${region}`);
  url.searchParams.set('locale', 'en_US');
  const res = await fetch(url, { headers: { Authorization: `Bearer ${await accessToken(creds)}` } });
  // A token revoked early: the next request signs in again.
  if (res.status === 401) token = null;
  if (res.status === 404) return null;
  if (!res.ok) throw new BlizzardError(`Profile API ${url.pathname} failed (HTTP ${res.status})`, res.status);
  return (await res.json()) as T;
}
