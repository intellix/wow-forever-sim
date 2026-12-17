// The pieces skeletons are made of (see Skeletons.tsx): in a file of their
// own, so each panel's skeleton can use them and PageSkeleton the panels'.

import { ChevronDown } from './icons';
import { HEADER_TRIGGER, PRESET_FIELD, PRESET_LABEL } from './PresetMenu';

/** A grey placeholder block. */
export const Bar = ({ class: cls = '' }: { class?: string }) => <span class={`block animate-pulse rounded-sm bg-slate-700/50 ${cls}`} />;

/**
 * A line of text's placeholder, inside an element with that text's classes:
 * the zero-width space gives it the text's own line height, the bar its width.
 */
export const TextBar = ({ class: cls = '' }: { class?: string }) => (
  // One element, so in a flex row it's one item (bar and line height together).
  <span>
    <span class={`inline-block h-[0.75em] animate-pulse rounded-sm bg-slate-700/50 align-middle ${cls}`} />
    {'\u200b'}
  </span>
);

/**
 * Copy that's always the same, as bars: the very text, invisible on a grey
 * background, so it wraps onto exactly the lines the real text does.
 */
export const TextShape = ({ children }: { children: any }) => (
  <span class="animate-pulse rounded-sm bg-slate-700/50 text-transparent [box-decoration-break:clone] [&_*]:text-transparent">{children}</span>
);

/**
 * A section header's preset picker while it loads: its "Preset" label (Gear
 * and Talents have one), then the menu's trigger with an icon, a name and
 * its chevron, all in the real trigger's box.
 */
export const PresetSkeleton = ({ label = true }: { label?: boolean }) => (
  <div class={PRESET_FIELD}>
    {label && <span class={PRESET_LABEL}>Preset</span>}
    <span class={`${HEADER_TRIGGER} border-slate-700 text-slate-600`}>
      <Bar class="h-5 w-5 shrink-0" />
      <TextBar class="w-[51px]" />
      <ChevronDown class="ml-auto h-3.5 w-3.5 shrink-0" />
    </span>
  </div>
);
