import { Fragment } from '@qwik.dev/core';

// Placeholders shaped like the sections they stand in for, shown by <Pending>
// boundaries (and while this browser's tabs restore), so the page keeps its
// shape instead of jumping as content arrives.

const Bar = ({ class: cls = '' }: { class?: string }) => <span class={`block animate-pulse rounded-sm bg-slate-700/50 ${cls}`} />;

/** A section header: icon, title, and a control on the right. */
const Head = ({ control = true }: { control?: boolean }) => (
  <div class="mb-4 flex items-center justify-between">
    <Bar class="h-4 w-28" />
    {control && <Bar class="h-7 w-40 rounded-lg" />}
  </div>
);

/** A preset menu's trigger in a section header. */
export const PresetSkeleton = () => <Bar class="h-[30px] w-40 rounded-lg" />;

const SlotSkeleton = () => (
  <div class="flex items-center gap-3 px-2 py-1.5">
    <Bar class="h-12 w-12 shrink-0 rounded-sm" />
    <div class="flex-1 space-y-1.5">
      <Bar class="h-2.5 w-14" />
      <Bar class="h-3.5 w-40" />
      <Bar class="h-2.5 w-28" />
    </div>
  </div>
);

/** The gear panel's exact layout: 17 slots in two columns, a rule before rings, trinkets and weapons. */
export const GearSkeleton = () => (
  <div>
    <Head />
    <div class="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
      {Array.from({ length: 17 }, (_, i) => (
        <Fragment key={i}>
          {(i === 10 || i === 12 || i === 14) && <div class="my-2.5 h-px bg-slate-700/25 sm:col-span-2" />}
          <SlotSkeleton />
        </Fragment>
      ))}
    </div>
  </div>
);

export const TalentsSkeleton = () => (
  <div>
    <Head />
    <div class="grid grid-cols-1 gap-4 xl:grid-cols-3">
      {[0, 1, 2].map(t => (
        <div key={t} class="overflow-hidden rounded-xl border border-slate-700 bg-slate-900">
          <div class="flex justify-between border-b border-slate-800 px-3 py-2.5">
            <Bar class="h-3 w-20" />
            <Bar class="h-3 w-10" />
          </div>
          <div class="grid grid-cols-4 gap-2 p-2.5">
            {Array.from({ length: 24 }, (_, i) => (
              <Bar key={i} class={`h-[50px] w-[50px] rounded-md ${(i * 7 + t) % 3 === 0 ? 'opacity-0' : ''}`} />
            ))}
          </div>
        </div>
      ))}
    </div>
  </div>
);

export const RotationSkeleton = () => (
  <div>
    <Head />
    <Bar class="mb-3 h-2.5 w-3/4" />
    <div class="space-y-1.5">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} class="flex items-center gap-3 rounded-lg border border-slate-700/70 bg-slate-900/60 px-3 py-2.5">
          <Bar class="h-3 w-4" />
          <Bar class="h-8 w-8 shrink-0 rounded-sm" />
          <div class="flex-1 space-y-1.5">
            <Bar class="h-3 w-36" />
            <Bar class={`h-2.5 ${i % 2 ? 'w-56' : 'w-40'}`} />
          </div>
        </div>
      ))}
    </div>
  </div>
);

const Card = ({ children }: { children: any }) => <section class="rounded-xl border border-slate-800 bg-slate-800/40 p-5">{children}</section>;

/** The whole planner's shape, while this browser's tabs are restored. */
export const PageSkeleton = () => (
  <main class="mx-auto grid min-h-screen max-w-7xl grid-cols-1 gap-6 px-4 py-6 lg:grid-cols-[minmax(0,1fr)_380px]" aria-busy="true" aria-label="Loading your characters">
    <div class="space-y-6">
      <Card>
        <GearSkeleton />
      </Card>
      <Card>
        <TalentsSkeleton />
      </Card>
    </div>
    {/* The right column: Simulation, Settings and the timeline, each shaped like the real card. */}
    <div class="space-y-6">
      <Card>
        <Head control={false} />
        {/* Iterations and fight length, Simulate, Auto run. */}
        <div class="grid grid-cols-2 gap-3">
          {[0, 1].map(i => (
            <div key={i} class="space-y-1.5">
              <Bar class="h-3 w-16" />
              <Bar class="h-8 rounded-lg" />
            </div>
          ))}
        </div>
        <Bar class="mt-3 h-10 rounded-lg" />
        <div class="mt-2 flex items-center justify-between">
          <Bar class="h-3 w-16" />
          <Bar class="h-5 w-9 rounded-full" />
        </div>
        {/* Gear stats. */}
        <Bar class="mt-5 h-2.5 w-20" />
        <div class="mt-2 grid grid-cols-2 gap-x-4 gap-y-2">
          {Array.from({ length: 8 }, (_, i) => (
            <Bar key={i} class="h-3" />
          ))}
        </div>
      </Card>
      <Card>
        <Head control={false} />
        {/* Character and Encounter open, the other groups closed. */}
        {[3, 2].map((fields, g) => (
          <div key={g} class="mb-2 rounded-lg border border-slate-700/50 p-3">
            <Bar class="mb-3 h-3 w-24" />
            <div class="grid grid-cols-2 gap-3">
              {Array.from({ length: fields }, (_, i) => (
                <div key={i} class={`space-y-1.5 ${fields === 3 && i === 0 ? 'col-span-2' : ''}`}>
                  <Bar class="h-3 w-16" />
                  <Bar class="h-8 rounded-lg" />
                </div>
              ))}
            </div>
          </div>
        ))}
        {Array.from({ length: 5 }, (_, i) => (
          <Bar key={i} class="mb-2 h-9 rounded-lg" />
        ))}
      </Card>
      <Card>
        <Head control={false} />
        <Bar class="h-30 rounded-lg" />
      </Card>
    </div>
  </main>
);
