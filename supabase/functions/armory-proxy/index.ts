// Proxies the WoW Forever Armory character lookup. The upstream worker only
// serves known origins, so the browser cannot call it directly from the
// preview; this function fetches it server-side. Only the upstream host is
// reachable, and only the two path segments of a character lookup.

const UPSTREAM = 'https://wowsims-armory.wowsimulators.workers.dev';

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const SAFE_SEGMENT = /^[a-zA-Z0-9'​-]+$/; // names like Hylobatidea-Monkey; letters, apostrophes, hyphens

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const url = new URL(req.url);
    // The client appends the upstream's path shape: /character/<region>/<name>.
    const match = url.pathname.match(/\/character\/([^/]+)\/([^/]+)\/?$/);
    if (!match) {
      return new Response(JSON.stringify({ error: "Expected /armory-proxy/<region>/<character-name>" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const [, region, rawName] = match;
    const name = decodeURIComponent(rawName);

    if (!["us", "eu", "kr", "tw"].includes(region)) {
      return new Response(JSON.stringify({ error: "Invalid region" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!SAFE_SEGMENT.test(name) || name.length > 32) {
      return new Response(JSON.stringify({ error: "Invalid character name" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const upstream = await fetch(`${UPSTREAM}/character/${region}/${encodeURIComponent(name)}`, {
      headers: { Accept: "application/json" },
    });

    const body = await upstream.text();
    return new Response(body, {
      status: upstream.status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (_err) {
    return new Response(JSON.stringify({ error: "Armory lookup failed" }), {
      status: 502,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
