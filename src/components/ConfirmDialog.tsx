import {
  $,
  component$,
  createContextId,
  noSerialize,
  useContext,
  useContextProvider,
  useOnDocument,
  useSignal,
  useStore,
  useVisibleTask$,
  type NoSerialize,
} from '@qwik.dev/core';

// The app's own "Are you sure?": a dialog in the site's style instead of the
// browser's confirm(). Anything under the provider asks with useConfirm():
//
//   const confirm = useConfirm();
//   if (!(await confirm({ title: 'Close Rek?', confirmLabel: 'Close tab', danger: true }))) return;

export interface ConfirmOptions {
  title: string;
  /** What happens, in a sentence or two. */
  message?: string;
  /** The button that goes ahead: "Close tab", "Replace rules"… */
  confirmLabel: string;
  /** Going ahead loses something: the button is red. */
  danger?: boolean;
  /**
   * Where it was asked from (viewport px: the middle and bottom of the button
   * clicked): it opens just under there, its buttons near the pointer, rather
   * than in the middle of the page.
   */
  anchor?: { x: number; y: number };
}

// An anchored dialog's width, and the most of it right of the anchor (so its
// buttons, at the bottom right, sit just under the pointer).
const ANCHORED_WIDTH = 320;
const RIGHT_OF_ANCHOR = 40;

interface ConfirmState {
  open: ConfirmOptions | null;
  resolve?: NoSerialize<(ok: boolean) => void>;
}

const ConfirmContext = createContextId<ConfirmState>('guild-forge.confirm');

/** Provides the dialog's state; render <ConfirmDialog /> once, below. */
export const useConfirmProvider = () => useContextProvider(ConfirmContext, useStore<ConfirmState>({ open: null }));

/** Asks a question in the dialog; resolves true when the person goes ahead. */
export const useConfirm = () => {
  const state = useContext(ConfirmContext);
  return $(
    (options: ConfirmOptions) =>
      new Promise<boolean>(resolve => {
        // A question still open is answered "no" first.
        state.resolve?.(false);
        state.open = options;
        state.resolve = noSerialize(resolve);
      }),
  );
};

export const ConfirmDialog = component$(() => {
  const state = useContext(ConfirmContext);
  const confirmRef = useSignal<HTMLButtonElement>();

  const answer = $((ok: boolean) => {
    const resolve = state.resolve;
    state.open = null;
    state.resolve = undefined;
    resolve?.(ok);
  });

  // Esc says no. (Enter presses whichever button has the focus: at first, go ahead.)
  useOnDocument(
    'keydown',
    $((e: KeyboardEvent) => {
      if (state.open && e.key === 'Escape') answer(false);
    }),
  );

  // The go-ahead button has the focus, so Enter and Space work on it at once.
  // eslint-disable-next-line qwik/no-use-visible-task -- moves focus in the browser
  useVisibleTask$(({ track }) => {
    if (track(() => state.open)) confirmRef.value?.focus();
  });

  if (!state.open) return null;
  const { title, message, confirmLabel, danger, anchor } = state.open;
  // Anchored: under the anchor, kept on screen, its arrow pointing at it.
  const left = anchor ? Math.min(Math.max(8, anchor.x + RIGHT_OF_ANCHOR - ANCHORED_WIDTH), window.innerWidth - ANCHORED_WIDTH - 8) : 0;
  return (
    <div
      class={`fixed inset-0 z-60 ${anchor ? 'bg-black/20' : 'flex items-center justify-center bg-black/60 p-4'}`}
      onClick$={() => answer(false)}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        class={`rounded-xl border border-slate-700 bg-slate-900 p-5 shadow-2xl ${anchor ? 'fixed max-w-[calc(100vw-16px)]' : 'w-full max-w-sm'}`}
        style={anchor ? { top: `${anchor.y + 10}px`, left: `${left}px`, width: `${ANCHORED_WIDTH}px` } : undefined}
        stoppropagation:click
      >
        {anchor && (
          <span
            class="absolute -top-[7px] h-3 w-3 rotate-45 border-l border-t border-slate-700 bg-slate-900"
            style={{ left: `${Math.min(Math.max(anchor.x - left - 6, 12), ANCHORED_WIDTH - 24)}px` }}
            aria-hidden="true"
          />
        )}
        <h2 class="text-base font-semibold text-slate-100">{title}</h2>
        {message && <p class="mt-2 text-sm leading-relaxed text-slate-400">{message}</p>}
        <div class="mt-5 flex justify-end gap-2">
          <button onClick$={() => answer(false)} class="rounded-lg px-4 py-2 text-sm text-slate-300 hover:bg-slate-800">
            Cancel
          </button>
          <button
            ref={confirmRef}
            onClick$={() => answer(true)}
            class={`rounded-lg px-4 py-2 text-sm font-medium text-white ${danger ? 'bg-rose-600 hover:bg-rose-500' : 'bg-sky-600 hover:bg-sky-500'}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
});
