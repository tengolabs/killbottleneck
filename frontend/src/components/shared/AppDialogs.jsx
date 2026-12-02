import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { answerAppDialog } from '@/lib/appDialogs';

// The one confirmation / notice dialog of the app (lib/appDialogs.js). Rendered by AppDialogsHost
// (mounted once at the root, outside the "under the top bar" wrapper), so it is always modal and
// always on top of the dialog that asked. Escape, a click outside and the cross all mean "no".
// Loaded lazily by the host: the dialog library must not ride in the main bundle (light mode budget).
export default function AppDialogs({ queue }) {
  const { t } = useTranslation('common');
  const okRef = useRef(null);
  const noRef = useRef(null);
  const item = queue[0] || null;
  // the last item stays painted while the dialog fades out
  const shown = useRef(null);
  const since = useRef({ item: null, at: 0 }); // when the question on the screen appeared
  if (item && since.current.item !== item) since.current = { item, at: Date.now() };
  if (item) shown.current = item;
  // The button that has the focus when the question opens: the REFUSING one in a red question (something is
  // destroyed — Enter and Esc both leave things as they are, doing it takes a click or Tab + Enter; Richard
  // 2 Dec 2026), the confirming one in a neutral question and in a notice.
  const focusDefault = () => { const q = item || shown.current; const b = (q && q.danger && q.kind !== 'notice' ? noRef : okRef).current; if (b) b.focus(); };
  // A click that lands beside the question while it is appearing (the second click of a double click) takes
  // the focus away, back into the window underneath — put it where it belongs once things have settled.
  useEffect(() => {
    if (!item) return undefined;
    const timer = setTimeout(() => { const b = okRef.current; const box = b && b.closest('[role="dialog"]'); if (box && !box.contains(document.activeElement)) focusDefault(); }, 350);
    return () => clearTimeout(timer);
  }, [item]);
  const it = item || shown.current;
  if (!it) return null;
  const notice = it.kind === 'notice';
  const answer = (v) => { if (item) answerAppDialog(item, v); };
  // A press beside the dialog means "no" — but not in the first moment: the second click of a double click on
  // the trigger arrives when the question is already open, lands beside it and used to answer it at once (the
  // question flashed and was gone). Esc, Cancel and the cross answer from the first moment.

  return (
    <Dialog open={!!item} onOpenChange={(v) => { if (!v) answer(false); }}>
      <DialogContent
        className="sm:max-w-md"
        data-testid={notice ? 'oznameni-dialog' : 'potvrzeni-dialog'}
        onOpenAutoFocus={(e) => { e.preventDefault(); focusDefault(); }}
        onPointerDownOutside={(e) => { if (Date.now() - since.current.at < 600) { e.preventDefault(); setTimeout(focusDefault, 0); } }}
      >
        <DialogHeader>
          <DialogTitle>{it.title || t(notice ? 'appDialog.noticeTitle' : (it.danger ? 'appDialog.deleteTitle' : 'appDialog.confirmTitle'))}</DialogTitle>
        </DialogHeader>
        <p className="text-sm whitespace-pre-line break-words" data-testid="potvrzeni-text">{it.message}</p>
        <DialogFooter>
          {!notice && (
            <Button ref={noRef} variant="outline" onClick={() => answer(false)} data-testid="potvrzeni-ne">{it.cancelLabel || t('actions.cancel')}</Button>
          )}
          {notice ? (
            <Button ref={okRef} onClick={() => answer(true)} data-testid="oznameni-ok">{it.okLabel || t('appDialog.ok')}</Button>
          ) : (
            <Button ref={okRef} variant={it.danger ? 'destructive' : 'default'} onClick={() => answer(true)} data-testid="potvrzeni-ano">
              {it.confirmLabel || t(it.danger ? 'actions.delete' : 'appDialog.confirm')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
