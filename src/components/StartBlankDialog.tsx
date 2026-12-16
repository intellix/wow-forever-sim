import { $, component$, useOnDocument, useSignal, type QRL } from '@qwik.dev/core';
import { CLASS_COLORS, CLASS_NAMES, type BuildConfig } from '~/lib/types';
import { classCrest, specIcon, specsOfClass } from '~/lib/specs';
import { spellIconUrl } from '~/lib/wowDb';
import { blankConfigFor } from '~/lib/workspace';

// The classes in the game's order.
const CLASS_IDS = [1, 2, 3, 4, 5, 7, 8, 9, 11];

interface StartBlankDialogProps {
  onClose$: QRL<() => void>;
  /** A blank build of the picked spec: its preset gear, talents and defaults. */
  onPick$: QRL<(config: BuildConfig) => void>;
}

// Rendered only while open. A class, or one of its specs, before the tab
// opens, so a blank build starts as what you want to plan.
export const StartBlankDialog = component$<StartBlankDialogProps>(({ onClose$, onPick$ }) => {
  const busy = useSignal<string | null>(null);

  useOnDocument(
    'keydown',
    $((e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose$();
    }),
  );

  const pick = $(async (specKey: string) => {
    if (busy.value) return;
    busy.value = specKey;
    try {
      await onPick$(await blankConfigFor(specKey));
    } finally {
      busy.value = null;
    }
  });

  return (
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick$={onClose$}>
      <div
        role="dialog"
        aria-label="Start a blank build"
        class="flex max-h-full w-full max-w-lg flex-col rounded-xl border border-slate-700 bg-slate-900 shadow-2xl"
        stoppropagation:click
      >
        <div class="px-6 pb-3 pt-6">
          <h2 class="mb-1 text-lg font-semibold text-slate-100">Start a blank build</h2>
          <p class="text-xs text-slate-400">Pick a class, or one of its specs: the build starts with its preset gear, talents and rotation.</p>
        </div>
        <ul class="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          {CLASS_IDS.map(classId => {
            const specs = specsOfClass(classId).filter(s => s.supported);
            const crest = classCrest(classId);
            return (
              <li key={classId} class="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg px-3 py-2 hover:bg-slate-800/60">
                {/* The class itself: its first spec. */}
                <button
                  onClick$={() => pick(specs[0].key)}
                  disabled={!!busy.value}
                  class="flex min-w-32 flex-1 items-center gap-2.5 text-left text-sm font-medium disabled:opacity-60"
                  style={{ color: CLASS_COLORS[classId] }}
                >
                  {crest && <img src={spellIconUrl(crest)} alt="" width={28} height={28} class="h-7 w-7 shrink-0 rounded-md" />}
                  {CLASS_NAMES[classId]}
                  {busy.value && specs.some(s => s.key === busy.value) && <span class="text-xs font-normal text-slate-500">loading…</span>}
                </button>
                {specs.length > 1 && (
                  <div class="flex flex-wrap gap-1.5">
                    {specs.map(s => (
                      <button
                        key={s.key}
                        onClick$={() => pick(s.key)}
                        disabled={!!busy.value}
                        class="flex items-center gap-1.5 rounded-full border border-slate-700 py-0.5 pl-0.5 pr-2.5 text-xs text-slate-300 hover:border-slate-500 hover:text-slate-100 disabled:opacity-60"
                        title={`A blank ${s.name} ${CLASS_NAMES[classId]}`}
                      >
                        {specIcon(s.key) && <img src={spellIconUrl(specIcon(s.key)!)} alt="" width={20} height={20} class="h-5 w-5 rounded-full" />}
                        {s.name}
                      </button>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <div class="flex justify-end border-t border-slate-800 px-6 py-3">
          <button onClick$={onClose$} class="rounded-lg px-4 py-2 text-sm text-slate-300 hover:bg-slate-800">
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
});
