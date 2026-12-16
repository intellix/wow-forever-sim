import { $, component$, useOnDocument, type QRL } from '@qwik.dev/core';
import type { BuildConfig } from '~/lib/types';
import { ClassPicker } from './ClassPicker';

interface StartBlankDialogProps {
  onClose$: QRL<() => void>;
  /** A blank build of the picked spec: its preset gear, talents and defaults. */
  onPick$: QRL<(config: BuildConfig) => void>;
}

// Rendered only while open. A class, or one of its specs, before the tab
// opens, so a blank build starts as what you want to plan.
export const StartBlankDialog = component$<StartBlankDialogProps>(({ onClose$, onPick$ }) => {
  useOnDocument(
    'keydown',
    $((e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose$();
    }),
  );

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
        <div class="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          <ClassPicker layout="list" onPick$={onPick$} />
        </div>
        <div class="flex justify-end border-t border-slate-800 px-6 py-3">
          <button onClick$={onClose$} class="rounded-lg px-4 py-2 text-sm text-slate-300 hover:bg-slate-800">
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
});
