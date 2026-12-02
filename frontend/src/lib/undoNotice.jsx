// The ONE notice of an action just done (analysis 5, x3-1 / x3-4): what happened — with the name
// of the thing — and, where the action can be taken back, the "Undo" button.
//   notifyUndo(title, undo, { description, after })
// `undo` is an async function that puts the state back; without it the notice only says what
// happened. Only one such notice is on the screen: the next action replaces the previous one
// (and with it the previous "Undo" — never two at once). "Undo" works once; a failure is said by
// notifyFailure. `after` runs when the undo has finished either way (reload the list).
// Plain <button>, no shadcn ToastAction: the lite bundle uses this too and must not pull in Radix.
import i18next from 'i18next';
import { toast } from '@/components/ui/use-toast';
import { notifyFailure } from '@/lib/notifyFailure';

let shown = null;
// the full app hangs lib/noticePlace.js here: it finds the notice a place where it covers no button
export const placer = {};

export function dismissUndo() {
  if (shown) shown.dismiss();
  shown = null;
}

export function notifyUndo(title, undo, opts = {}) {
  dismissUndo();
  let used = false;
  const mine = toast({
    title,
    description: opts.description,
    slot: true,
    duration: 7000,
    action: undo ? (
      <button
        type="button"
        data-testid="undo-action"
        className="shrink-0 rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-secondary"
        onClick={async () => {
          if (used) return;
          used = true;
          mine.dismiss();
          try { await undo(); } catch (e) { notifyFailure(i18next.t('common:rowActions.undoFailed'), e); } finally { if (opts.after) opts.after(); }
        }}
      >
        {i18next.t('common:rowActions.undo')}
      </button>
    ) : undefined,
  });
  shown = mine;
  if (placer.run) placer.run();
  return mine;
}
