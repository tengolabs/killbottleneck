import { useTranslation } from 'react-i18next';
import { useLayer } from '@/hooks/useLayer';
import { Button } from '@/components/ui/button';
import { loginAddress } from '@/lib/safeNext';
import { Loader2, Archive, ArchiveRestore } from 'lucide-react';

// Dialog konfliktu verzí + informační pruhy nad lištou (veřejná mapa,
// archivovaný projekt, náhled šablony, „mapa se změnila jinde").
// Čistě prezentační: JSX přesunuto 1:1 z GoalMapEditor (F1-07), stav a
// handlery přicházejí propsy.
export default function ConflictBanners({
  conflict, exporting, handleExportJson, saveStatus, handleKeepMine,
  isPublicView, navigate, archived, isMapOwner, handleToggleArchive,
  isTemplatePreview, savingTemplate, handleSaveTemplate, remoteChanged, saveError, retrySave,
}) {
  const { t } = useTranslation('editor');
  // back must not leave the editor in the middle of a version conflict (the unsaved map would be lost): decide first
  useLayer(!!conflict, null, { block: true, level: 5 });
  const names = (list) => list.join(', ');
  return (
    <>
      {conflict && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-xl shadow-lg max-w-md w-full p-5 space-y-3">
            <h3 className="font-heading font-semibold text-lg">{t('conflict.title')}</h3>
            <p className="text-sm text-muted-foreground">
              {t('conflict.body')}
            </p>
            {/* what the other side changed and where it crosses mine — by name (analysis 5, c5-1) */}
            {conflict.changed?.length > 0 && (
              <p className="text-sm" data-testid="conflict-changed">
                {t(conflict.changedMore ? 'conflict.changedMore' : 'conflict.changed', { names: names(conflict.changed), count: conflict.changedMore })}
              </p>
            )}
            {conflict.disputed?.length > 0 && (
              <p className="text-sm font-medium" data-testid="conflict-disputed">
                {t(conflict.disputedMore ? 'conflict.disputedMore' : 'conflict.disputed', { names: names(conflict.disputed), count: conflict.disputedMore })}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {t('conflict.keepMineHint')} {t('conflict.reloadHint')}
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <Button variant="ghost" size="sm" className="mr-auto" disabled={exporting} onClick={() => handleExportJson(true)}>
                {t('conflict.download')}
              </Button>
              <Button variant="outline" disabled={saveStatus === 'saving'} onClick={handleKeepMine}>
                {t('conflict.keepMine')}
              </Button>
              <Button onClick={() => window.location.reload()}>{t('conflict.reload')}</Button>
            </div>
          </div>
        </div>
      )}
      {isPublicView && (
        <div className="h-9 bg-amber-50 border-b border-amber-200 dark:bg-amber-950/40 dark:border-amber-900 flex items-center justify-center gap-3 px-4 text-sm shrink-0">
          <span className="text-amber-800 dark:text-amber-300 font-medium">{t('banner.publicMap')}</span>
          <Button size="sm" variant="outline" className="h-6 text-xs" onClick={() => navigate(loginAddress())}>{t('banner.login')}</Button>
        </div>
      )}
      {archived && (
        <div className="h-9 bg-secondary border-b flex items-center justify-center gap-3 px-4 text-sm shrink-0">
          <span className="text-muted-foreground font-medium flex items-center gap-1.5">
            <Archive className="w-3.5 h-3.5" /> {t('banner.archivedProject')}
          </span>
          {isMapOwner && (
            <Button size="sm" variant="outline" className="h-6 text-xs" onClick={handleToggleArchive}>
              <ArchiveRestore className="w-3 h-3" /> {t('banner.restore')}
            </Button>
          )}
        </div>
      )}
      {isTemplatePreview && (
        <div className="h-9 bg-indigo-50 border-b border-indigo-200 dark:bg-indigo-950/40 dark:border-indigo-900 flex items-center justify-center gap-3 px-4 text-sm shrink-0">
          <span className="text-indigo-800 dark:text-indigo-300 font-medium">{t('banner.templatePreview')}</span>
          <Button size="sm" className="h-6 text-xs" disabled={savingTemplate} onClick={handleSaveTemplate}>
            {savingTemplate ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
            {t('banner.useTemplate')}
          </Button>
        </div>
      )}
      {/* The last change is NOT in the database (F1-03): stays until a save gets through. */}
      {saveError && !conflict && (
        <div
          role="alert"
          data-testid="save-error"
          data-kind={saveError.kind}
          className="min-h-9 py-1 bg-red-50 border-b border-red-200 dark:bg-red-950/40 dark:border-red-900 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 text-sm shrink-0"
        >
          <span className="text-red-800 dark:text-red-300 font-medium">
            {t(`saveState.unsaved.${saveError.manual ? 'manual' : saveError.kind}`, { reason: saveError.message || t(`saveState.reason.${saveError.kind}`) })}
          </span>
          <Button size="sm" variant="outline" className="h-6 text-xs" data-testid="save-retry" disabled={saveStatus === 'saving'} onClick={retrySave}>
            {t('saveState.retry')}
          </Button>
          {saveError.kind === 'rejected' && (
            <Button size="sm" variant="ghost" className="h-6 text-xs" disabled={exporting} onClick={() => handleExportJson(true)}>
              {t('conflict.download')}
            </Button>
          )}
        </div>
      )}
      {remoteChanged && !conflict && (
        <div className="h-9 bg-amber-50 border-b border-amber-200 dark:bg-amber-950/40 dark:border-amber-900 flex items-center justify-center gap-3 px-4 text-sm shrink-0">
          <span className="text-amber-800 dark:text-amber-300 font-medium">{t('banner.mapChanged')}</span>
          <Button size="sm" variant="outline" className="h-6 text-xs" onClick={() => window.location.reload()}>
            {t('conflict.reload')}
          </Button>
        </div>
      )}
    </>
  );
}
