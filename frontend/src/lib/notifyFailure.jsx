// The two ways the app says "it did not work" (analysis 5, x1-3 — there used to be eight helpers
// and five copied idioms, each with a different text for the same failure):
//   notifyFailure(title, err)             — what failed + why
//   notifyFailureRetry(title, err, retry) — the same with a "Try again" button
// The title says WHAT failed (the caller knows it); the reason comes from the error. A failed
// request already carries its sentence in `err.message` (api/pb.js turns every one into the
// server's own sentence or a translated one), a local Error carries the caller's own text.
// "Try again" closes its own message at once (dismiss removes it — the answer of the repeated
// action must not sit under a stale red one).
// Plain <button>, no shadcn ToastAction: the lite bundle uses this too and must not pull in Radix.
import i18next from 'i18next';
import { toast } from '@/components/ui/use-toast';
import { failureKind } from '@/lib/serverReason';

export function failureText(err) {
  const text = typeof err === 'string' ? err : err?.message;
  // 'mapNotFound' = the marker lib/mapNodes.js throws when the project is gone or out of reach
  if (text === 'mapNotFound') return i18next.t('tasks:tasksPage.mapNotFound');
  return text || i18next.t('common:misc.requestFailed');
}

// "Try again" is offered only where trying again can help: the request got no answer or the
// server failed. After a refusal (4xx) or a local error the plain message is shown.
export function notifyFailureRetry(title, err, retry) {
  const canRetry = !!retry && typeof err?.status === 'number' && failureKind(err) !== 'refused';
  const shown = toast({
    // a title is a heading: no full stop, whatever the catalogue key carries
    title: typeof title === 'string' ? title.replace(/\.$/, '') : title,
    description: failureText(err),
    variant: 'destructive',
    action: canRetry ? (
      <button
        type="button"
        data-testid="failure-retry"
        onClick={() => { shown.dismiss(); retry(); }}
        className="shrink-0 rounded-md border px-2.5 py-1 text-xs font-medium"
      >
        {i18next.t('editor:saveState.retry')}
      </button>
    ) : undefined,
  });
  return shown;
}

export const notifyFailure = (title, err) => notifyFailureRetry(title, err);
