// The wowsims engine and the larger item database pieces, served at
// /wowsims/<version>/lib.wasm, core.json and index/<type>.json from files
// compressed ahead of time (scripts/sync-wowsims.mjs): the Brotli copy when
// the browser takes it, else the gzip one, sent as is with its
// Content-Encoding. Used by the Cloudflare entry, and by the dev server
// (vite.config.ts). Single items (items/<id>.json) are plain static files.

export const WOWSIMS_FILE = /^\/wowsims\/(v\d+\.\d+\.\d+)\/(lib\.wasm|core\.json|index\/\d+\.json)$/;

/** The stored file to send for a request path and Accept-Encoding, or null when the path isn't one. */
export function wowsimsAsset(pathname: string, acceptEncoding: string | null) {
  const m = WOWSIMS_FILE.exec(pathname);
  if (!m) return null;
  const brotli = /\bbr\b/.test(acceptEncoding ?? '');
  return {
    file: `/wowsims/${m[1]}/${m[2]}.${brotli ? 'br' : 'gz'}`,
    headers: {
      'Content-Type': m[2] === 'lib.wasm' ? 'application/wasm' : 'application/json',
      'Content-Encoding': brotli ? 'br' : 'gzip',
      // The path names the version, so it never changes.
      'Cache-Control': 'public, max-age=31536000, immutable',
      Vary: 'Accept-Encoding',
    },
  };
}
