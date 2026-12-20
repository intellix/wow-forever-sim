// The homepage's showcase, under the import box and class picker: what the
// planner does, each with a screenshot of it (src/media/showcase, taken from
// the live site), then the smaller things and questions people ask. Rendered
// on the server, so search engines read it all.

import type { JSXOutput } from '@qwik.dev/core';
import Planner from '~/media/showcase/planner.webp?w=600;1000;1500;2000&quality=82&jsx';
import SimTop from '~/media/showcase/sim-top.webp?w=400;700;1000;1500&quality=82&jsx';
import Timeline from '~/media/showcase/timeline.webp?w=400;700;1000;1500&quality=82&jsx';
import Results from '~/media/showcase/results.webp?w=600;1000;1500;2000&quality=82&jsx';
import FightTimeline from '~/media/showcase/fight-timeline.webp?w=600;1000;1500;2000&quality=82&jsx';
import Cheap from '~/media/showcase/cheap-upgrades.webp?w=400;700;1000;1344&quality=82&jsx';
import Guild from '~/media/showcase/guild.webp?w=600;1000;1500;2000&quality=82&jsx';
import Palette from '~/media/showcase/palette.webp?w=400;700;1000;1500&quality=82&jsx';
import { SPECS, classCrest, specIcon, type SpecKey } from '~/lib/specs';
import { SPEC_PAGES, specPagePath } from '~/lib/specPages';
import { spellIconUrl } from '~/lib/wowDb';
import { CLASS_COLORS, CLASS_NAMES } from '~/lib/types';
import { PRICES_CREDIT } from '~/lib/prices';

// Every spec that can be simulated, by class: "Warrior (Fury/Arms, Protection)…".
const SUPPORTED = Object.entries(
  SPECS.filter(s => s.supported).reduce<Record<number, string[]>>((by, s) => ({ ...by, [s.classId]: [...(by[s.classId] ?? []), s.name] }), {}),
)
  .map(([classId, names]) => {
    const cls = CLASS_NAMES[Number(classId)];
    const own = names.filter(n => n !== cls);
    return own.length ? `${cls} (${own.join(', ')})` : cls;
  })
  .join(', ');

/** The questions people ask, shown on the page and given to search engines (routes/index.tsx). */
export const FAQ: Array<{ q: string; a: string }> = [
  {
    q: 'Is Sweaty Sim free?',
    a: 'Yes. There is no account and nothing to install: your characters and builds are kept in your browser, and a share link gives anyone your exact build.',
  },
  {
    q: 'Which simulator does it use?',
    a: "wowsims' open-source engine for World of Warcraft: Forever, the same one wowsims.com runs, kept up to date with its releases. It runs in your browser, thousands of fights in seconds.",
  },
  {
    q: 'Which classes and specs can I simulate?',
    a: `${SUPPORTED}. Healing specs can't be simulated yet; a healer's talents are simulated as the class's damage spec.`,
  },
  {
    q: 'How accurate is the DPS?',
    a: 'Each result is the average of thousands of simulated fights against a level 63 raid boss, with its 95% confidence range shown, and every character is simulated at level 60. Comparing two setups on the same fight length is the most reliable way to read it.',
  },
  {
    q: 'How does Cheap upgrades find upgrades?',
    a: "For every slot, it takes the best items you can buy or craft within your budget at your realm's auction house (by your spec's stat weights, a couple a slot), then simulates your character with each one in turn. Only those that add DPS are listed, with what they cost.",
  },
  {
    q: 'Where do the gold prices come from?',
    a: "Umbral Market's free WoW Forever auction house data, read from Blizzard about once an hour, for your region, realm type and faction's auction house.",
  },
];

interface Feature {
  /** For a link to it (the hero's "see what it finds"). */
  id?: string;
  eyebrow: string;
  title: string;
  body: string;
  points: string[];
  shot: JSXOutput;
  /** A screenshot of a whole page or panel: the full width, under its text, rather than beside it. */
  wide?: boolean;
  /** Shown under the screenshot. */
  note?: JSXOutput;
}

// The screenshots: 2x captures, shown at most at their column's width, in
// sizes up to a retina screen's (the full-width ones up to 2,000px wide), at a
// quality that keeps their small text sharp.
const SHOT = 'block h-auto w-full';
const HALF = '(min-width: 1024px) 480px, (min-width: 640px) 90vw, 100vw';
const FULL = '(min-width: 1024px) 992px, 100vw';

const FEATURES: Feature[] = [
  {
    eyebrow: 'Simulate',
    title: 'Your real character, simulated',
    body: "Type your character's name and Sweaty Sim pulls everything from the WoW Forever Armory: gear, enchants, talents, race and professions. Simulate it with wowsims' engine, then change anything and simulate again.",
    points: ['Thousands of fights in seconds, in your browser', 'A tab per character, or start from any spec’s preset build', 'Gear stats that light up the items giving them'],
    shot: <Planner alt="The planner: a character's gear on the left, its simulated DPS and gear stats on the right" class={SHOT} sizes={FULL} loading="lazy" decoding="async" />,
    wide: true,
  },
  {
    id: 'cheap-upgrades',
    eyebrow: 'Cheap upgrades',
    title: 'Your cheapest DPS upgrades',
    body: "Set a budget, and every slot's best gear you can buy or craft for it at your realm's auction house is simulated on your character, one item at a time. What adds DPS is listed together, most DPS or most DPS per gold first, to equip, or to send to a guildmate as a link.",
    points: [
      'Auction house prices and crafting costs, for your region, realm type and faction',
      'Crafts bright when your character has the profession',
      'Each upgrade a link that previews in Discord: "+15 DPS for ≈ 11g"',
    ],
    shot: (
      <Cheap
        alt="Cheap upgrades for a Feral Druid with a 50g budget: Idol of the Dream +17 DPS for about 27g to craft, Warbear Woolies +15 for 11g, Pylon Poker +15 for 33g on the auction house"
        class={SHOT}
        sizes={HALF}
        loading="lazy"
        decoding="async"
      />
    ),
    note: (
      <>
        Prices:{' '}
        <a href={PRICES_CREDIT.url} target="_blank" rel="noopener" class="underline decoration-dotted hover:text-slate-300">
          {PRICES_CREDIT.label}
        </a>
      </>
    ),
  },
  {
    eyebrow: 'Upgrades',
    title: 'Upgrades, ranked by real DPS',
    body: "Every item list shows only what your class can use, best first by your spec's stat weights, with what each costs at your auction house. Then Sim top 10 puts each of the ten in your build and ranks them by what they actually do to your DPS.",
    points: ['Stat weights from wowsims for each spec', 'A gold budget, and the cheapest first', 'Search by stat: type "hit" to see the most hit first'],
    shot: <SimTop alt="Sim top 10: two-handed weapons ranked by simulated DPS gain, +34 at the top" class={SHOT} sizes={HALF} loading="lazy" decoding="async" />,
  },
  {
    eyebrow: 'Progress',
    title: 'See what every change was worth',
    body: 'Each simulation lands on your progress timeline with what changed since the last one and how much DPS it gained or lost. Step back to any earlier setup with one click.',
    points: ['"Unstoppable Force → Rotcleaver: ▲ 31 DPS" at a glance', 'Nothing changed? The last result is shown again, no wait', 'Auto run: simulate after every change'],
    shot: <Timeline alt="The progress timeline: a baseline, then two upgrades each with its DPS gain" class={SHOT} sizes="(min-width: 1024px) 380px, 80vw" loading="lazy" decoding="async" />,
  },
  {
    eyebrow: 'Fight breakdown',
    title: 'Every fight, broken down',
    body: 'Damage by spell, casts, hits, crits and misses, buff and debuff uptimes, mana, and the spread of DPS across all the fights. Then replay one fight cast by cast on its timeline, or read its full combat log.',
    points: ['Damage per execute time for every ability', 'Time out of mana, and when it runs out', 'A searchable combat log'],
    shot: (
      <div class="grid">
        <Results alt="Fight results: average DPS, its range, and damage by spell" class={SHOT} sizes={FULL} loading="lazy" decoding="async" />
        <FightTimeline alt="One simulated fight's timeline: rolling DPS, mana, and every cast" class={`${SHOT} border-t border-slate-700/80`} sizes={FULL} loading="lazy" decoding="async" />
      </div>
    ),
    wide: true,
  },
  {
    eyebrow: 'Guilds',
    title: 'Your whole guild, side by side',
    body: "Look up a guild and simulate every level 60 member with the gear they're wearing now, one after another, all on the same fight. The best gets a badge, and the page is a link you can drop in your guild's Discord.",
    points: ['Filter by class, sort by DPS', 'Open anyone in the planner', 'Results kept for your next visit'],
    shot: <Guild alt="A guild's page: members with their simulated DPS, the best marked BEST" class={SHOT} sizes={FULL} loading="lazy" decoding="async" />,
    wide: true,
  },
  {
    eyebrow: 'Fast',
    title: 'Everything from the keyboard',
    body: 'Press ⌘K (Ctrl+K) anywhere: search items and equip them, import a character, start a new build of any spec, look up a guild or share your build.',
    points: ['Item previews as you move through the list', 'Stats you search for shown on each item', 'Arrow keys, Enter, done'],
    shot: <Palette alt="The command palette, searching for hunter: a new Hunter build, and hunter items" class={SHOT} sizes={HALF} loading="lazy" decoding="async" />,
  },
];

const MORE = [
  { title: 'Rotations in plain words', body: "wowsims' rotation presets as rules you can read, reorder and change, or build your own from scratch." },
  { title: 'Talents, presets and BiS lists', body: 'Every spec’s preset gear and talents, and top players’ gear to compare against.' },
  { title: 'Share any build', body: 'One link holds the whole build: gear, talents, rotation and settings. An upgrade gets its own, ready to try.' },
  { title: 'Content phases', body: 'Gear from raids that aren’t out yet is hidden, until you ask for it.' },
  { title: 'Consumables and buffs', body: 'Flasks, elixirs, food, world buffs and raid buffs, as wowsims sets them for your spec.' },
  { title: 'Works on your phone', body: 'The whole planner, on any screen.' },
];

export const HomeShowcase = () => (
  <div class="mt-14 sm:mt-20">
    <div class="mx-auto max-w-2xl text-center">
      <p class="text-xs font-semibold uppercase tracking-[0.2em] text-amber-400/90">What you can do</p>
      <h2 class="mt-2 text-2xl font-bold tracking-tight text-slate-100 sm:text-3xl">Find every last point of DPS</h2>
      <p class="mt-3 text-sm leading-relaxed text-slate-400">
        A gear planner and DPS simulator for World of Warcraft: Forever, from your character as it is today to the last upgrade worth
        chasing.
      </p>
    </div>

    <div class="mt-10 space-y-16 sm:mt-14 sm:space-y-24">
      {FEATURES.map((f, i) => {
        // Side by side, alternating which side the screenshot is on.
        const flip = FEATURES.slice(0, i).filter(x => !x.wide).length % 2 === 1;
        const text = (
          <>
            <p class="text-xs font-semibold uppercase tracking-[0.18em] text-sky-400/90">{f.eyebrow}</p>
            <h3 class="mt-1.5 text-xl font-semibold tracking-tight text-slate-100 sm:text-2xl">{f.title}</h3>
            <p class="mt-3 text-sm leading-relaxed text-slate-400">{f.body}</p>
          </>
        );
        const points = (
          <ul class="space-y-1.5 text-sm text-slate-300">
            {f.points.map(p => (
              <li key={p} class="flex gap-2">
                <span class="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400/80" aria-hidden="true" />
                {p}
              </li>
            ))}
          </ul>
        );
        const shot = (
          <figure>
            {/* A soft glow behind, the screenshot framed like a window. */}
            <div class="relative">
              <div class="absolute -inset-3 rounded-3xl bg-linear-to-br from-amber-500/10 via-sky-500/5 to-transparent blur-2xl" aria-hidden="true" />
              <div class={`relative overflow-hidden rounded-xl border border-slate-700/80 bg-slate-900 shadow-2xl shadow-black/50 ${f.eyebrow === 'Progress' ? 'mx-auto max-w-[380px]' : ''}`}>
                {f.shot}
              </div>
            </div>
            {f.note && <figcaption class="mt-2 text-right text-[11px] text-slate-500">{f.note}</figcaption>}
          </figure>
        );
        return f.wide ? (
          // The text above, the screenshot the full width under it.
          <section key={f.title} id={f.id} class="scroll-mt-20">
            <div class="grid gap-4 lg:grid-cols-[3fr_2fr] lg:items-end lg:gap-12">
              <div>{text}</div>
              <div class="lg:pb-1">{points}</div>
            </div>
            <div class="mt-6 sm:mt-8">{shot}</div>
          </section>
        ) : (
          <section key={f.title} id={f.id} class="grid scroll-mt-20 items-center gap-6 lg:grid-cols-2 lg:gap-12">
            <div class={flip ? 'lg:order-2' : ''}>
              {text}
              <div class="mt-4">{points}</div>
            </div>
            <div class={flip ? 'lg:order-1' : ''}>{shot}</div>
          </section>
        );
      })}
    </div>

    {/* A page per spec (/sim/<spec>/): a new build of it, and its presets. */}
    <section class="mt-16 sm:mt-24">
      <h2 class="text-center text-lg font-semibold tracking-tight text-slate-100">A simulator for every spec</h2>
      <ul class="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {SPEC_PAGES.map(p => {
          const icon = specIcon(p.key as SpecKey) ?? classCrest(p.classId);
          return (
            <li key={p.slug}>
              <a
                href={specPagePath(p)}
                class="flex items-center gap-2.5 rounded-xl border border-slate-800 bg-slate-800/30 px-3 py-2.5 text-sm font-medium hover:border-slate-600"
                style={{ color: CLASS_COLORS[p.classId] }}
              >
                {icon && <img src={spellIconUrl(icon)} alt="" width={24} height={24} loading="lazy" class="h-6 w-6 shrink-0 rounded-md" />}
                <span class="min-w-0">
                  <span class="block truncate">{p.label}</span>
                  <span class="block text-[11px] font-normal text-slate-500">simulator</span>
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </section>

    <section class="mt-16 sm:mt-24">
      <h2 class="text-center text-lg font-semibold tracking-tight text-slate-100">And the rest</h2>
      <div class="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {MORE.map(m => (
          <div key={m.title} class="rounded-xl border border-slate-800 bg-slate-800/30 p-4">
            <h3 class="text-sm font-semibold text-slate-200">{m.title}</h3>
            <p class="mt-1 text-xs leading-relaxed text-slate-400">{m.body}</p>
          </div>
        ))}
      </div>
    </section>

    <section class="mx-auto mt-16 max-w-3xl sm:mt-24">
      <h2 class="text-center text-lg font-semibold tracking-tight text-slate-100">Questions</h2>
      <div class="mt-6 divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-800/20">
        {FAQ.map(item => (
          <details key={item.q} class="group px-4 py-3">
            <summary class="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-medium text-slate-200 marker:hidden">
              {item.q}
              <span class="text-slate-500 transition-transform group-open:rotate-45" aria-hidden="true">
                +
              </span>
            </summary>
            <p class="mt-2 text-sm leading-relaxed text-slate-400">{item.a}</p>
          </details>
        ))}
      </div>
    </section>
  </div>
);
