// Everything Sweaty Sim keeps lives in this browser: the open tabs with
// their timelines. Builds travel between people as share links, which carry
// the whole build in the URL's #hash (compressed, like the Qwik playground's
// links), so no server ever stores one.

import type { BuildConfig } from './types';
import { EMPTY_ROTATION, NO_ROTATION, aplToRotation, normalizeRotation, rotationIsEmpty, rotationToApl } from './rotation';
import { blankTab, plain, tabDps, type WorkspaceTab } from './workspace';
import { baselineRun } from './runs';

const WORKSPACE_KEY = 'guildforge.workspace.v1';

interface SavedWorkspace {
  tabs: WorkspaceTab[];
  activeKey: string | null;
}

/** The tabs saved in this browser, or null when there are none (or storage is unavailable). */
export function loadWorkspace(): SavedWorkspace | null {
  try {
    const saved = JSON.parse(localStorage.getItem(WORKSPACE_KEY) ?? 'null') as SavedWorkspace | null;
    if (!saved || !Array.isArray(saved.tabs)) return null;
    // Tabs saved before the timeline started at the import get their baseline.
    for (const t of saved.tabs) {
      if (t.imported && !t.runs?.length) t.runs = [baselineRun({ ...t.config, gear: t.imported.gear, talents: t.imported.talents })];
    }
    return saved;
  } catch {
    return null;
  }
}

/**
 * Saves the tabs. Only each tab's latest result is kept in full (older runs
 * keep their DPS and setup), and never the fight log; if the browser's quota
 * is still exceeded, results are dropped too.
 */
export function saveWorkspace(tabs: WorkspaceTab[], activeKey: string | null) {
  const slim = (keepResults: boolean) =>
    tabs.map(t => ({
      ...t,
      simResult: keepResults && t.simResult ? { ...t.simResult, log: undefined } : null,
      runs: t.runs.map((r, i) => (keepResults && i === t.runs.length - 1 && r.result ? { ...r, result: { ...r.result, log: undefined } } : { ...r, result: undefined })),
    }));
  for (const keepResults of [true, false]) {
    try {
      localStorage.setItem(WORKSPACE_KEY, JSON.stringify({ tabs: slim(keepResults), activeKey }));
      return;
    } catch {
      // over quota (or storage blocked): try again without results
    }
  }
}

// --- Share links --------------------------------------------------------------

/** What a share link carries: who it is and the whole build. */
export interface SharedBuild {
  v: 1;
  name: string;
  region: string;
  ruleset: string;
  buildName: string;
  /** Its DPS when it was shared (the sender's last run), for the link's preview. */
  dps?: number;
  /** The config, its custom rotation as engine APL (no rule ids). */
  config: Omit<BuildConfig, 'rotation'> & { apl?: Record<string, any> };
}

const toBase64Url = (bytes: Uint8Array) => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromBase64Url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

/** A link that opens this tab's build for whoever follows it. */
export async function shareLink(tab: WorkspaceTab): Promise<string> {
  const { rotation, ...config } = plain(tab.config);
  const custom = normalizeRotation(rotation);
  const shared: SharedBuild = {
    v: 1,
    name: tab.characterName,
    region: tab.region,
    ruleset: tab.ruleset,
    buildName: tab.buildName,
    ...(tabDps(tab) ? { dps: Math.round(tabDps(tab)!) } : {}),
    config: { ...config, ...(rotationIsEmpty(custom) ? {} : { apl: rotationToApl(custom) }) },
  };
  const packed = await pipe(new TextEncoder().encode(JSON.stringify(shared)), new CompressionStream('deflate-raw'));
  // In the query, not the hash: the server sees it, so the link previews as the build (routes/index.tsx).
  return `${location.origin}/?build=${toBase64Url(packed)}`;
}

/** The packed build a link carries: ?build=… (or #build=…, as links were shared before), else null. */
export function sharedBuildParam(where: { search: string; hash: string }): string | null {
  return new URLSearchParams(where.search).get('build') ?? /[#&]build=([\w-]+)/.exec(where.hash)?.[1] ?? null;
}

/** A share link's build, unpacked (in the browser, or on the server for its preview); null when it doesn't read. */
export async function readSharedBuild(packed: string): Promise<SharedBuild | null> {
  try {
    const json = new TextDecoder().decode(await pipe(fromBase64Url(packed), new DecompressionStream('deflate-raw')));
    const shared = JSON.parse(json) as SharedBuild;
    return shared.v === 1 && shared.config ? shared : null;
  } catch {
    return null;
  }
}

/** Copies the tab's share link: 'copied', or 'shown' when the clipboard is off-limits and it was offered to copy by hand. */
export async function copyShareLink(tab: WorkspaceTab): Promise<'copied' | 'shown'> {
  const link = await shareLink(tab);
  try {
    await navigator.clipboard.writeText(link);
    return 'copied';
  } catch {
    // No clipboard access (an insecure origin, a denied permission): copy by hand.
    prompt('Copy this link to share the build:', link);
    return 'shown';
  }
}

/** The tab a share link's build (sharedBuildParam) opens, or null when it doesn't read. */
export async function tabFromShare(packed: string): Promise<WorkspaceTab | null> {
  const shared = await readSharedBuild(packed);
  if (!shared) return null;
  try {
    const { apl, ...rest } = shared.config;
    // A shared APL of no rules is the "None" rotation; no APL, the preset's.
    const rotation = apl ? aplToRotation(apl) : EMPTY_ROTATION;
    const config: BuildConfig = { ...rest, rotation: apl && rotationIsEmpty(rotation) ? NO_ROTATION : rotation };
    return {
      ...blankTab(),
      config,
      runs: [baselineRun(config)],
      // "Imported" in the preset menus goes back to the build as shared.
      imported: plain({ gear: config.gear, talents: config.talents }),
      characterName: shared.name,
      region: shared.region,
      ruleset: shared.ruleset,
      buildName: shared.buildName,
    };
  } catch {
    return null;
  }
}
