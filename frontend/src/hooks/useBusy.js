import { useState, useRef, useCallback } from 'react';
import i18next from 'i18next';
import { notifyFailure } from '@/lib/notifyFailure';

// THE one way an action says "working" and refuses to run twice (analysis 5, x2-1 / x2-5).
//
//   const [busy, run] = useBusy();
//   const save = () => run(async () => { await api.save(); }, { failed: whatFailed }); // a translated title
//   <Button disabled={busy} onClick={save}><BusyIcon busy={busy} icon={Save} /> …</Button>
//
// · the lock is a ref: it holds from the first click, not from the next render — a double click,
//   a second Enter or an impatient tap during the wait does nothing;
// · it is ALWAYS released when the action ends, failed or not (finally);
// · an error the action did not handle itself is said by notifyFailure (`failed` = what failed);
//   an action with its own catch keeps its own message;
// · `key` marks WHICH row is working: `busy` is then that key (spinner on one row, the buttons of
//   the others disabled by `!!busy`).
// A dialog with a form uses hooks/useDialogForm.js, which is built on this.
/** @param {{ onError?: (e: unknown) => void }} [opts] */
export function useBusy({ onError } = {}) {
  const [busy, setBusy] = useState(/** @type {boolean | string | number} */ (false));
  const lock = useRef(false);
  const handler = useRef(onError);
  handler.current = onError;

  const run = useCallback(/** @type {<T>(fn: () => Promise<T> | T, opts?: { failed?: string, key?: string | number }) => Promise<T | undefined>} */ (async (fn, { failed, key } = {}) => {
    if (lock.current) return undefined;
    lock.current = true;
    setBusy(key ?? true);
    try {
      return await fn();
    } catch (e) {
      if (handler.current) handler.current(e);
      else notifyFailure(failed || i18next.t('common:rowActions.failed'), e);
      return undefined;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }), []);

  // a reopened dialog starts clean even when the call of the previous opening is still on its way
  const reset = useCallback(() => { lock.current = false; setBusy(false); }, []);

  return [busy, run, reset];
}
