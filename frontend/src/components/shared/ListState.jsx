import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { failureText } from '@/lib/notifyFailure';

// The three states of every list besides its rows (analysis 5, x2-3): loading · it did not load
// ("Try again") · empty. A failed load must never look like "you have nothing here".
//
//   <ListState loading={rows === null} error={error} onRetry={load} empty={!rows?.length}
//     emptyState={<p>…the list's own empty text…</p>}>
//     {rows.map(…)}
//   </ListState>
//
// `error` = the caught error (its sentence is shown, as notifyFailure shows it) or `true`.
// The strip stays above rows that are already on the screen (a failed reload in the background
// keeps the list); the empty state is never shown together with it.
// `compact` = inside a window or a panel (small spinner, small strip), `compact="sm"` = inside a
// section of a window (the smallest spinner); otherwise a whole page.
export default function ListState({ loading, error, onRetry, empty, emptyState = null, compact = false, testid = 'list', children }) {
  const { t } = useTranslation();
  const strip = error ? (
    <div role="alert" data-testid={`${testid}-load-error`} className={`flex items-center gap-2 rounded-lg bg-destructive/10 text-destructive px-3 py-2 ${compact ? 'text-xs' : 'text-sm mb-4'}`}>
      <span className="flex-1">{t('common:misc.loadFailed')}{error === true ? '' : ` ${failureText(error)}`}</span>
      {onRetry && <Button variant="ghost" size="sm" className="h-7" data-testid={`${testid}-load-retry`} onClick={onRetry}>{t('editor:saveState.retry')}</Button>}
    </div>
  ) : null;
  if (loading && empty) {
    return (
      <div className={`flex justify-center ${compact === 'sm' ? 'py-3' : compact ? 'py-6' : 'py-20'}`}>
        <Loader2 className={`animate-spin ${compact === 'sm' ? 'w-4 h-4 text-muted-foreground' : compact ? 'w-5 h-5 text-muted-foreground' : 'w-8 h-8 text-primary'}`} />
      </div>
    );
  }
  return <>{strip}{empty ? (error ? null : emptyState) : children}</>;
}
