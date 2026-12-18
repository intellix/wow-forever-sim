import { GearSkeleton } from './GearPanel';
import { TalentsSkeleton } from './TalentPanel';
import { RotationSkeleton } from './RotationBuilder';
import { SimulationSkeleton } from './SimulationPanel';
import { SettingsSkeleton } from './SettingsPanel';
import { TimelineSkeleton } from './Timeline';
import { Bar } from './SkeletonParts';

// Placeholders shaped like the sections they stand in for, shown by <Pending>
// boundaries (and while this browser's tabs restore), so the page keeps its
// shape instead of jumping as content arrives.
//
// Each panel's skeleton lives beside the panel (GearSkeleton in GearPanel.tsx…)
// and is built from the panel's own layout classes, so the two can't drift
// apart; PageSkeleton composes them. Elements marked data-sk="name" in both
// can be compared box by box (the page with and without JavaScript).

// A card of the page skeleton: as tall as that section was last time (its
// --sk-<name> variable, from src/lib/layoutMemory.ts), else its own content.
const Card = ({ name, children }: { name: string; children: any }) => (
  <section data-sk={name} class="overflow-hidden rounded-xl border border-slate-800 bg-slate-800/40 p-5" style={{ height: `var(--sk-${name}, auto)` }}>
    {children}
  </section>
);

/** The whole planner's shape, while this browser's tabs are restored: each panel's own skeleton. */
export const PageSkeleton = () => (
  <main class="mx-auto grid min-h-screen max-w-7xl grid-cols-1 content-start gap-6 px-4 py-6" aria-busy="true" aria-label="Loading your characters">
    {/* The two columns, a grid of their own, as on the page. */}
    <div class="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
    <div class="space-y-6">
      <Card name="gear">
        <GearSkeleton />
      </Card>
      <Card name="talents">
        <TalentsSkeleton />
      </Card>
      <Card name="rotation">
        <RotationSkeleton />
      </Card>
    </div>
    <div class="space-y-6">
      <SimulationSkeleton />
      {/* Settings starts collapsed to its title line. */}
      <Card name="settings">
        <SettingsSkeleton />
      </Card>
      <Card name="timeline">
        <TimelineSkeleton />
      </Card>
    </div>
    </div>
    {/* Fight results, under both columns: only when there were some last time. */}
    <div style={{ display: 'var(--sk-results-display, none)' }}>
      <Card name="results">
        <Bar class="h-4 w-28" />
      </Card>
    </div>
  </main>
);
