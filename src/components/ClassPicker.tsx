import { $, component$, useSignal, type QRL } from '@qwik.dev/core';
import { CLASS_COLORS, CLASS_NAMES, type BuildConfig } from '~/lib/types';
import { classCrest, specIcon, specsOfClass, type SpecInfo } from '~/lib/specs';
import { spellIconUrl } from '~/lib/wowDb';
import { blankConfigFor } from '~/lib/workspace';

// The classes in the game's order.
const CLASS_IDS = [1, 2, 3, 4, 5, 7, 8, 9, 11];

const ROLES: Record<SpecInfo['role'], string> = { melee: 'Melee DPS', ranged: 'Ranged DPS', caster: 'Caster DPS', tank: 'Tank', healer: 'Healer' };

// A spec's button: its name, or for a class with one spec of its own name
// (Mage, Rogue…), what it plays as.
const specLabel = (s: SpecInfo, only: boolean) => (only && s.name === CLASS_NAMES[s.classId] ? ROLES[s.role] : s.name);

interface ClassPickerProps {
  /** 'list': rows, for the dialog; 'cards': a grid of class cards, for the empty page. */
  layout: 'list' | 'cards';
  /** A blank build of the picked spec: its preset gear, talents and defaults. */
  onPick$: QRL<(config: BuildConfig) => void>;
}

// Every class, and its specs the sim supports: the class picks its first
// spec, a spec button that one.
export const ClassPicker = component$<ClassPickerProps>(({ layout, onPick$ }) => {
  const busy = useSignal<string | null>(null);

  const pick = $(async (specKey: string) => {
    if (busy.value) return;
    busy.value = specKey;
    try {
      await onPick$(await blankConfigFor(specKey));
    } finally {
      busy.value = null;
    }
  });

  const cards = layout === 'cards';

  return (
    <ul class={cards ? 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3' : ''}>
      {CLASS_IDS.map(classId => {
        const specs = specsOfClass(classId).filter(s => s.supported);
        const crest = classCrest(classId);
        const color = CLASS_COLORS[classId];
        const loading = busy.value && specs.some(s => s.key === busy.value);
        const pickClass = $(() => pick(specs[0].key));
        const crestImg = (size: number, cls: string) =>
          crest && <img src={spellIconUrl(crest)} alt="" width={size} height={size} class={cls} />;
        const specButtons = (
          <div class="flex flex-wrap gap-1.5">
            {specs.map(s => (
              <button
                key={s.key}
                onClick$={() => pick(s.key)}
                disabled={!!busy.value}
                class="flex items-center gap-1.5 rounded-full border border-slate-700 py-0.5 pl-0.5 pr-2.5 text-xs text-slate-300 hover:border-slate-500 hover:text-slate-100 disabled:opacity-60"
                title={`A blank ${s.name === CLASS_NAMES[classId] ? '' : `${s.name} `}${CLASS_NAMES[classId]} build`}
              >
                {specIcon(s.key) && <img src={spellIconUrl(specIcon(s.key)!)} alt="" width={20} height={20} class="h-5 w-5 rounded-full" />}
                {specLabel(s, specs.length === 1)}
              </button>
            ))}
          </div>
        );
        const title = `A blank ${CLASS_NAMES[classId]} build`;

        // A card: the crest beside the class's name and its specs, compact
        // enough for all nine on one screen.
        if (cards) {
          return (
            <li
              key={classId}
              class="relative flex items-center gap-3 overflow-hidden rounded-xl border border-slate-800 bg-slate-800/40 px-3.5 py-3 transition-colors hover:border-(--class) hover:bg-slate-800/70"
              style={{ '--class': color }}
            >
              {/* The class colour, as a line along the top. */}
              <span class="absolute inset-x-0 top-0 h-0.5 opacity-70" style={{ background: color }} aria-hidden="true" />
              <button onClick$={pickClass} disabled={!!busy.value} class="shrink-0 disabled:opacity-60" title={title} tabIndex={-1} aria-hidden="true">
                {crestImg(44, 'h-11 w-11 rounded-lg ring-1 ring-white/10')}
              </button>
              <div class="min-w-0 flex-1">
                <button onClick$={pickClass} disabled={!!busy.value} class="text-left text-base font-medium disabled:opacity-60" style={{ color }} title={title}>
                  {CLASS_NAMES[classId]}
                  {loading && <span class="ml-2 text-xs font-normal text-slate-500">loading…</span>}
                </button>
                <div class="mt-1.5">{specButtons}</div>
              </div>
            </li>
          );
        }

        // A list row: the class (its first spec), and spec buttons when there's a choice.
        return (
          <li key={classId} class="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg px-3 py-2 hover:bg-slate-800/60">
            <button
              onClick$={pickClass}
              disabled={!!busy.value}
              class="flex min-w-32 flex-1 items-center gap-2.5 text-left text-sm font-medium disabled:opacity-60"
              style={{ color }}
              title={title}
            >
              {crestImg(28, 'h-7 w-7 shrink-0 rounded-md')}
              {CLASS_NAMES[classId]}
              {loading && <span class="text-xs font-normal text-slate-500">loading…</span>}
            </button>
            {specs.length > 1 && specButtons}
          </li>
        );
      })}
    </ul>
  );
});
