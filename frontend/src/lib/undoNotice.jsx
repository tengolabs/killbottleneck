// The ONE notice of an action just done (analysis 5, x3-1 / x3-4): what happened — with the name
// of the thing — and, where the action can be taken back, the "Undo" button.
//   notifyUndo(title, undo, { description, after, gone })
// `undo` is an async function that puts the state back; without it the notice only says what
// happened. Only one such notice is on the screen: the next action replaces the previous one
// (and with it the previous "Undo" — never two at once). "Undo" works once; a failure is said by
// notifyFailure. `after` runs when the undo has finished either way (reload the list). `gone` runs
// when the next notice replaces this one (Everyday's delete is sent then — base/pendingRemoval.js); it may come late
// (the next notice may follow long after this one ran out, or after its Undo) and must do nothing the second time.
// Plain <button>, no shadcn ToastAction: the lite bundle uses this too and must not pull in Radix.
import i18next from 'i18next';
import { toast } from '@/components/ui/use-toast';
import { notifyFailure } from '@/lib/notifyFailure';
import { formatDay } from '@/lib/rhythm';

// how long the notice stays (base/pendingRemoval.js sends a delete just after it)
export const UNDO_MS = 7000;
let shown = null;
// the full app hangs lib/noticePlace.js here: it finds the notice a place where it covers no button
export const placer = {};

export function dismissUndo() {
  if (shown) { shown.dismiss(); if (shown.gone) shown.gone(); }
  shown = null;
}

// a recurring task marked done: when it is due next, instead of an "Undo" that would put back only half of it
// (lib/taskActions.js nextDueAfter); the date wraps as a whole
export const doneNextText = (day) => i18next.t('common:rowActions.doneNext', { date: formatDay(day, i18next.language).replace(/\s/g, '\u00a0') });

export function notifyUndo(title, undo, opts = {}) {
  dismissUndo();
  let used = false;
  const mine = toast({
    title,
    description: opts.description,
    slot: true,
    duration: UNDO_MS,
    action: undo ? (
      <button
        type="button"
        data-testid="undo-action"
        className="kb-tap-area shrink-0 rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-secondary"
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
  mine.gone = opts.gone;
  if (placer.run) placer.run();
  return mine;
}
