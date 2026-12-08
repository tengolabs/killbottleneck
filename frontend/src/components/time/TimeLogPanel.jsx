import { sayDone } from '@/lib/confirmUndo';
import { useState, useEffect, useMemo } from 'react';
import { askDelete } from '@/lib/appDialogs';
import { useSpodekHlavicky } from '@/hooks/useSpodekHlavicky';
import { useAsistent } from '@/lib/AsistentContext';
import { base44 } from '@/api/base44Client';
import { listAllPages } from '@/lib/listAll';
import { useTimer, formatElapsed, formatTimeRange } from '@/lib/TimerContext';
import { formatMinutes } from '@/components/time/TimeSummary';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import { intlLocale } from '@/lib/locale';
import { useTranslation } from 'react-i18next';
import { Timer, Square, Play, X as XIcon, Trash2 } from 'lucide-react';
import FixEndDialog from '@/components/time/FixEndDialog';
import { isAutoStopped, noteForDisplay } from '@/lib/timeFix';
import { notifyFailure } from '@/lib/notifyFailure';
import { useBusy } from '@/hooks/useBusy';
import ListState from '@/components/shared/ListState';
import BusyIcon from '@/components/shared/BusyIcon';

const NONE = '__none__';
const parseDate = (s) => (s ? new Date(String(s).replace(' ', 'T')) : null);

// Levý panel „Měření času" (pod zásobníkem nápadů — vzor BufferPanel, včetně
// `fixed` varianty pro rolující stránky): běžící měření + moje poslední záznamy
// NAPŘÍČ vším (inbox chování). Nepřiřazené záznamy jsou zvýrazněné a jdou
// zpětně přiřadit k uzlu TÉTO mapy (jen v editoru) nebo k projektu.
// Měření nikdy nemění stav uzlů. Stav open/onToggle vlastní STRÁNKA — kvůli
// odsouvání obsahu (sm:pl-80) a vzájemné výlučnosti se zásobníkem.
// leftOffset: posun zavřeného ouška doprava (px), když je otevřený zásobník.
export default function TimeLogPanel({ mapId = '', nodes = [], fixed = false, open, onToggle, leftOffset = 0 }) {
  const { t } = useTranslation('tasks');
  const { toast } = useToast();
  const { running, elapsed, start, stop } = useTimer();
  const pos = fixed ? 'fixed' : 'absolute';
  const spodek = useSpodekHlavicky(fixed); // fixed ouško: pod skutečnou hlavičkou (viz hook)
  const asistent = useAsistent();
  const { setLeftPanelWidth } = asistent;
  useEffect(() => { if (!open) return undefined; setLeftPanelWidth('timelog', 320); return () => setLeftPanelWidth('timelog', 0); }, [open, setLeftPanelWidth]); // sm:w-80
  const levo = fixed ? asistent.leftInset || 0 : 0; // assistant docked on the left (10 Nov 2026)
  const [entries, setEntries] = useState([]);
  const [maps, setMaps] = useState([]);
  const [note, setNote] = useState('');
  const [busy, run] = useBusy();
  const [removing, runRemove] = useBusy();
  const [loadError, setLoadError] = useState(null);
  const [fixEntry, setFixEntry] = useState(null); // entry closed by the 12 h auto-stop whose end is being corrected

  const load = () => {
    base44.entities.TimeEntry.list('-started', 20)
      .then((list) => { setEntries((list || []).filter((e) => e.ended)); setLoadError(null); })
      .catch((e) => setLoadError(e || true)); // entries that did not load are not "nothing tracked yet" (x2-3)
    listAllPages(base44.entities.GoalMap, '-updated_date,id', 200, { rawFilter: 'archived != true', fields: 'id,title,archived' })
      .then((list) => setMaps((list || []).filter((m) => !m.archived)))
      .catch(() => {});
  };
  // načíst při otevření a po startu/zastavení stopek (running mění identitu jen tehdy)
  useEffect(() => { if (open) load(); }, [open, running]);  

  const nodeOptions = useMemo(
    () => nodes
      .filter((n) => n.type !== 'note')
      .map((n) => ({ id: n.id, title: n.data?.title || n.data?.apexText || t('common:misc.untitled') })),
    [nodes]
  );
  const nodeTitle = (id) => nodeOptions.find((n) => n.id === id)?.title || '';

  // Start i z panelu — uživatel z bety ho tu hledal (24. 8. 2026): panel při
  // běžícím měření nabízí Stop, tak musí umět i protějšek. Volné měření bez
  // cíle (vzor hodin v hlavičce); k uzlu/projektu se přiřadí zpětně u záznamu.
  const handleStart = () => run(() => start(), { failed: t('timeLog.startFailed') });

  const handleStop = () => run(async () => {
    try {
      const rec = await stop({ note: note.trim() });
      setNote('');
      // closed elsewhere in the meantime (another tab, the phone): TimerContext said so; no "recorded" toast
      if (rec?.alreadyEnded) return;
      const unassigned = rec && !rec.map_id && !rec.task_id && !rec.node_id;
      toast({
        title: t('timeLog.timeRecorded'),
        description: t(unassigned && rec?.note ? 'timeLog.recordedDescInbox' : 'timeLog.recordedDesc', { minutes: rec?.duration_min ?? 0 }),
      });
    } catch (e) {
      notifyFailure(t('timeLog.stopFailed'), e);
    }
  });

  const patchEntry = async (id, patch) => {
    try {
      const rec = await base44.entities.TimeEntry.update(id, patch);
      setEntries((prev) => prev.map((e) => (e.id === id ? rec : e)));
    } catch (e) {
      notifyFailure(t('common:misc.saveFailed'), e);
    }
  };

  const removeEntry = async (entry) => {
    const noteText = noteForDisplay(entry.note, t) || entry.label;
    if (!(await askDelete(noteText
      ? t('timeLog.confirmDeleteEntryNote', { time: formatMinutes(entry.duration_min), note: noteText })
      : t('timeLog.confirmDeleteEntry', { time: formatMinutes(entry.duration_min) })))) return;
    await runRemove(async () => {
      await base44.entities.TimeEntry.delete(entry.id);
      setEntries((prev) => prev.filter((e) => e.id !== entry.id));
      sayDone('done.timeEntryDeleted', { time: formatMinutes(entry.duration_min) });
    }, { failed: t('tasksPage.deleteFailed'), key: entry.id });
  };

  if (!open) {
    return (
      <button
        onClick={onToggle}
        style={{ left: leftOffset + levo, marginTop: asistent.railOffset || 0, ...(fixed ? { top: spodek + 56 } : {}) }}
        className={`${pos} ${fixed ? '' : 'top-28'} z-30 kb-tap flex items-center justify-center gap-1.5 rounded-r-lg border bg-card px-2 py-2 text-xs font-medium text-muted-foreground hover:text-primary shadow-md transition-all ${leftOffset || levo ? '' : 'border-l-0'}`}
        title={t('timeLog.openTitle')}
        aria-label={t('timeLog.openTitle')}
      >
        <Timer className={`w-4 h-4 ${running ? 'text-red-500 animate-spin' : ''}`} />
        {running && <span className="font-mono tabular-nums text-red-500">{formatElapsed(elapsed)}</span>}
      </button>
    );
  }

  return (
    <div data-testid="timelog-panel" style={fixed ? { top: spodek, left: levo } : undefined} className={`${pos} left-0 ${fixed ? '' : 'top-0'} bottom-0 z-20 w-full sm:w-80 bg-card border-r shadow-xl flex flex-col`}>
      <div className="h-12 px-3 flex items-center gap-2 border-b shrink-0">
        {/* klik na ikonku/název zavírá stejně jako křížek — jedním klikem tam i zpět */}
        <button onClick={onToggle} title={t('timeLog.closeTitle')} className="flex items-center gap-2 hover:opacity-70 transition-opacity">
          <Timer className={`w-4 h-4 ${running ? 'text-red-500 animate-spin' : 'text-primary'}`} />
          <span className="text-sm font-heading font-semibold">{t('timeLog.heading')}</span>
        </button>
        <Button variant="ghost" size="icon" className="h-7 w-7 ml-auto" onClick={onToggle} title={t('common:actions.close')}>
          <XIcon className="w-4 h-4" />
        </Button>
      </div>

      {!running && (
        <div className="p-3 border-b shrink-0">
          <Button size="sm" className="w-full h-8" onClick={handleStart} disabled={busy} data-timelog-start>
            <Play className="w-3.5 h-3.5" /> {t('timeLog.startButton')}
          </Button>
        </div>
      )}

      {running && (
        <div className="p-3 border-b space-y-2 shrink-0 bg-primary/5">
          <div className="flex items-center gap-2">
            <Timer className="w-4 h-4 text-primary animate-pulse shrink-0" />
            <span className="font-mono text-sm tabular-nums text-primary">{formatElapsed(elapsed)}</span>
            <span className="text-xs text-muted-foreground truncate">{running.label}</span>
          </div>
          <div className="flex items-center gap-2">
            <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('timeLog.notePlaceholder')}
              className="h-8 text-sm" onKeyDown={(e) => e.key === 'Enter' && handleStop()} />
            <Button size="sm" className="h-8 shrink-0" onClick={handleStop} disabled={busy}>
              <Square className="w-3.5 h-3.5" /> {t('timeLog.stopButton')}
            </Button>
          </div>
          <p className="text-2xs text-muted-foreground">
            {t('timeLog.unassignedHint')}
          </p>
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        <ListState compact testid="timelog" error={loadError} onRetry={load} empty={entries.length === 0}
          emptyState={<p className="text-xs text-muted-foreground text-center py-6">{t('timeLog.empty')}</p>}>
          {entries.map((e) => {
            const unassigned = !e.map_id && !e.task_id && !e.node_id;
            return (
              // karta MUSÍ mít vlastní pozadí — bez něj splývá s panelem a název
              // úkolu + lišta výběrů vypadají jako prosvítající cizí okno
              // (hlášení z bety 21. 8. 2026)
              <div key={e.id} className={`rounded-lg border px-2.5 py-2 space-y-1.5 ${unassigned ? 'border-amber-300 dark:border-amber-700 bg-amber-50/40 dark:bg-amber-950/20' : 'bg-background/50'}`}>
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-muted-foreground tabular-nums shrink-0">
                    {parseDate(e.started)?.toLocaleDateString(intlLocale(), { day: 'numeric', month: 'numeric' })}
                  </span>
                  <span className="text-muted-foreground tabular-nums shrink-0">{formatTimeRange(e.started, e.ended)}</span>
                  <span className="font-semibold tabular-nums shrink-0">{formatMinutes(e.duration_min)}</span>
                  {unassigned && (
                    <span className="text-3xs font-semibold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 shrink-0">
                      {t('timeLog.unassignedBadge')}
                    </span>
                  )}
                  <Button variant="ghost" size="icon" className="h-6 w-6 ml-auto shrink-0 hover:text-destructive" title={t('timeLog.deleteEntryTitle')} onClick={() => removeEntry(e)} disabled={!!removing}>
                    <BusyIcon busy={removing === e.id} icon={Trash2} className="w-3 h-3" />
                  </Button>
                </div>
                {(e.note || e.label) && <p className="text-xs truncate" data-testid="time-entry-note">{noteForDisplay(e.note, t) || e.label}</p>}
                {isAutoStopped(e) && (
                  <Button variant="outline" size="sm" className="h-7 w-full text-xs border-amber-400 text-amber-700 dark:text-amber-300" data-testid="opravit-konec" onClick={() => setFixEntry(e)}>
                    <Timer className="w-3.5 h-3.5" /> {t('timeFix.button')}
                  </Button>
                )}
                <div className="flex items-center gap-1.5">
                  {mapId && nodeOptions.length > 0 && (
                    <Select
                      value={e.map_id === mapId && e.node_id && nodeOptions.some((n) => n.id === e.node_id) ? e.node_id : NONE}
                      onValueChange={(v) => patchEntry(e.id, v === NONE
                        ? { node_id: '' }
                        : { node_id: v, map_id: mapId })}
                    >
                      <SelectTrigger className="h-7 flex-1 text-xs"><SelectValue placeholder={t('timeLog.nodePlaceholder')} /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>{t('timeLog.thisMapNodeItem')}</SelectItem>
                        {nodeOptions.map((n) => (
                          <SelectItem key={n.id} value={n.id}>{n.title}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  <Select value={e.map_id || NONE} onValueChange={(v) => patchEntry(e.id, v === NONE
                    ? { map_id: '', node_id: '' }
                    : { map_id: v, ...(v !== e.map_id ? { node_id: '' } : {}) })}
                  >
                    <SelectTrigger className="h-7 flex-1 text-xs"><SelectValue placeholder={t('common:labels.project')} /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>{t('common:misc.noProject')}</SelectItem>
                      {maps.map((m) => (
                        <SelectItem key={m.id} value={m.id}>{m.title || t('common:misc.untitled')}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {e.map_id === mapId && e.node_id && nodeTitle(e.node_id) && (
                  <p className="text-2xs text-muted-foreground truncate">→ {nodeTitle(e.node_id)}</p>
                )}
              </div>
            );
          })}
        </ListState>
      </div>
      <FixEndDialog entry={fixEntry} onClose={() => setFixEntry(null)}
        onSaved={(rec) => setEntries((prev) => prev.map((x) => (x.id === rec.id ? rec : x)))} />
    </div>
  );
}
