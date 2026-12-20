# Sweaty Sim

A free DPS simulator and gear planner for World of Warcraft: Forever, live at **[sweatysim.com](https://sweatysim.com)**.

![Sweaty Sim](public/og.jpg)

Import a character from the WoW Forever Armory, change its gear, enchants, talents or rotation, and see what each change does to its DPS. Simulations run in the browser on the open-source [wowsims/forever](https://github.com/wowsims/forever) engine, so the numbers match wowsims.com/forever for the same setup.

## What it does

- **Imports a character** with its gear, enchants, race, professions and both talent specs (dual spec). Paste a name or open `/<first>-<last>[-<region>][-<ruleset>]/`, e.g. [`/hylobatidae-monkey-eu-pvp/`](https://sweatysim.com/hylobatidae-monkey-eu-pvp/).
- **Starts a build of any spec** from wowsims' presets at `/sim/<spec>/`, e.g. [`/sim/mage/`](https://sweatysim.com/sim/mage/).
- **Keeps a progress timeline** of every run: what changed and how much DPS it gained or lost.
- **Finds cheap upgrades.** Set a gold budget and it simulates every slot's best gear you can buy or craft at your realm's auction house, then lists what adds DPS, with a link per upgrade to send.
- **Ranks items** for a slot by the spec's stat weights. *Sim top 10* simulates the build with each of the ten and orders them by DPS.
- **Shows only gear the class can use**, along with GearScore, average item level and what crafted gear costs at the character's auction house.
- **Breaks a fight down** into damage by spell, casts, crits and misses, buff and debuff uptimes, mana, a cast-by-cast timeline and the combat log.
- **Simulates a whole guild** at `/guild/<region>/<guild-name>/`, running every level 60 member in the gear they wear now.
- **Needs no account.** Builds are kept in the browser, and a share link carries a whole build.

## Stack

- [Qwik v2](https://qwik.dev) and Qwik Router, [Vite](https://vite.dev), [Tailwind CSS 4](https://tailwindcss.com)
- A [Cloudflare Worker](https://developers.cloudflare.com/workers/) renders pages and proxies the APIs below. Everything in `dist/` is served as static assets.
- The wowsims engine (Go compiled to WebAssembly) runs in Web Workers in the browser.

## Development

Requires Node 20.3 or later.

```sh
npm install
npm run dev          # http://localhost:5173
npm run typecheck
npm run lint
npm test             # smoke tests in a browser (Playwright), against the dev server
npm run build
npm run serve        # the production build in wrangler's local Workers runtime
```

Character and guild lookups use Blizzard's Profile API, which needs a [Battle.net API client](https://develop.battle.net/access/clients). Put its credentials in `.env.local`, which is git-ignored and read by both `npm run dev` and `npm run serve`:

```sh
BLIZZARD_CLIENT_ID=...
BLIZZARD_CLIENT_SECRET=...
```

Without them, imports still work but have no talent groups or last-login time, and guild pages don't load.

### Tests

`npm test` runs the smoke tests in [`tests/`](tests/). They check that every spec's page loads its preset build and simulates it, that enchants count in the planner and in the engine, and that the item database's enchants and consumables have stats the planner can read. These catch a wowsims update that changes the shape of its data, which the build alone can't. Locally they use your installed Chrome; run `npx playwright install chromium` to use Playwright's own browser instead.

## Data

| Source | What comes from it |
| --- | --- |
| [wowsims/forever](https://github.com/wowsims/forever) (MIT) | The simulation engine, item database, talent trees, presets and stat weights |
| WoW Forever Armory and [Blizzard's Profile API](https://develop.battle.net/documentation/world-of-warcraft-classic) | Characters, talent groups and guild rosters |
| [Wowhead](https://www.wowhead.com/forever/) | Items missing from wowsims' database, plus item and spell tooltips |
| [Umbral Market](https://umbralmarket.com/forever) | Auction house prices and recipes for crafting costs. Optional: the site works without it. |

The browser only talks to this site. The worker's API routes, in `src/routes/api/`, proxy and cache each source:

| Route | Proxies |
| --- | --- |
| `/api/armory/:region/:name` | A character from the Armory, plus Blizzard's talent groups |
| `/api/guild/:region/:name` | A guild roster |
| `/api/item/:id` | An item from Wowhead that wowsims lacks |
| `/api/wowhead/:kind/:id` | A spell's or item's name and icon |
| `/api/prices/:region/:set/:faction` | Auction house prices |
| `/api/recipes` | Recipes and their reagents |

### Syncing wowsims

The site serves its own snapshot of the wowsims engine and item database from `public/wowsims/<version>/`. Each snapshot is versioned, so it can be cached forever.

```sh
npm run sync:wowsims
```

This fetches the latest release's `lib.wasm` and database and splits the database into the pieces the site loads on demand. It pre-compresses everything with Brotli and gzip, then re-extracts the presets, talents and stat weights (`scripts/`).

The [Sync wowsims](.github/workflows/sync-wowsims.yml) workflow runs the sync twice a day. When anything changed, it runs the smoke tests and opens a pull request. If the tests fail, the pull request's title starts with "⚠️ Tests fail" and the run fails, so you get GitHub's email.

## Deployment

Every push to `main` deploys to Cloudflare through the [Deploy](.github/workflows/deploy.yml) workflow, once the smoke tests pass. This needs the `CLOUDFLARE_API_TOKEN` secret and the `CLOUDFLARE_ACCOUNT_ID` variable, plus the Blizzard credentials set as Worker secrets:

```sh
npx wrangler secret put BLIZZARD_CLIENT_ID
npx wrangler secret put BLIZZARD_CLIENT_SECRET
```

To deploy by hand, run `npm run deploy`.

## Credits

Built on [wowsims/forever](https://github.com/wowsims/forever) by the wowsims team. This site is not affiliated with wowsims or Blizzard Entertainment. World of Warcraft is a trademark of Blizzard Entertainment.
