import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CalendarClock, User } from 'lucide-react';
import DatePicker, { formatDay } from '@/components/DatePicker';
import CommentThread from '@/components/shared/CommentThread';
import NodeTaskComments from '@/components/shared/NodeTaskComments';
import { STATUSES as statuses } from '@/lib/statusMeta';
import { nodeStatus } from '@/api/kb';
import { useAuth } from '@/lib/AuthContext';
import { useToast } from '@/components/ui/use-toast';
import { useNodeEditState } from './useNodeEditState';
import FilesSection from './sections/FilesSection';
import FormatovanyPopis from '@/components/shared/FormatovanyPopis';
import OdkazyVPopisu from '@/components/shared/OdkazyVPopisu';
import { notifyFailure } from '@/lib/notifyFailure';
import { labelForEmail } from '@/lib/memberLabel';
import { DENIED_CLASS, deniedTitle } from '@/lib/permissions';

// ZJEDNODUŠENÉ okno uzlu pro SPOLUPRACOVNÍKA (sdílení „work") a ČTENÁŘE
// s vlastní prací — Richard 14. 8. 2026: běžný uživatel nemá dostat přeplněný
// editor. Zadání jen ČTE (název, popis, termín, garant), DĚLÁ v něm svoje:
// přepne stav (routa /node-status — kdo smí, rozhoduje server: garant nebo
// řešitel úkolu na uzlu), požádá o změnu termínu a komentuje. Přílohy jen
// VIDÍ (FilesSection readOnly — nahrání by u automatizovaného kroku krok
// spustilo, Richard 20. 8.). Mapu tenhle dialog NEUKLÁDÁ — žádné onSave.
// statusDenied = why I may not change the status of THIS step (somebody else's work, locked
// instance): the buttons stay, greyed, with the reason. limitedNote = one line under the title
// saying why the window is the short one (used when it is opened from Tasks).
// members = the directory (GET /members) — the assignee is shown by NAME, like in the full window.
export default function NodeEditDialogSimple({ node, mapId, onClose, mapAccess, onWorkStatusSaved, canRequestDeadline, onDeadlineRequestChanged, statusDenied = '', limitedNote = '', members = [] }) {
  const { t } = useTranslation('editor');
  const { toast } = useToast();
  const { user } = useAuth();
  // onSave se nepředává — hook ho pro čtecí/žádací akce nepotřebuje
  const s = useNodeEditState({ node, mapId, onSave: () => {}, mapAccess, onDeadlineRequestChanged });
  const [savingStatus, setSavingStatus] = useState(false);
  const d = node?.data || {};
  // the day as the full window's date field shows it (the same function), never the stored YYYY-MM-DD
  const dayLabel = formatDay;

  const changeStatus = async (next) => {
    if (savingStatus || next === s.status) return;
    setSavingStatus(true);
    try {
      const res = await nodeStatus(mapId, node.id, next);
      s.setStatus(next);
      onWorkStatusSaved?.(node.id, next, res?.updated);
    } catch (err) {
      // kdo smí co, rozhoduje server (garant NEBO řešitel úkolu na uzlu)
      if (err?.status === 403) {
        toast({ title: t('common:permissions.othersWork'), variant: 'destructive' });
      } else {
        notifyFailure(t('common:misc.statusChangeFailed'), err);
      }
    }
    setSavingStatus(false);
  };

  return (
    <Dialog open={!!node} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="kb-touch-form sm:max-w-md flex flex-col max-h-[90dvh]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {s.icon && <span className="leading-none">{s.icon}</span>}
            <span className="truncate">{s.title || t('nodeDialog.title')}</span>
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2 flex-1 min-h-0 overflow-y-auto pr-1">
          {limitedNote && <p className="text-xs text-muted-foreground" data-testid="node-limited-note">{limitedNote}</p>}
          {s.description && (
            <FormatovanyPopis text={s.description} className="text-sm text-muted-foreground" />
          )}
          {/* Holé adresy napsané v textu; pojmenované odkazy jsou už klikací
              přímo v textu, takže se pod ním neopakují (nález panelu 19. 8. 2026). */}
          <OdkazyVPopisu text={s.description} jenHole />
          <div className="space-y-2">
            <Label>{t('tasks:taskDialog.labelStatus')}</Label>
            <div className="flex gap-2">
              {statuses.map((st) => (
                <button
                  key={st.value}
                  disabled={savingStatus}
                  aria-disabled={statusDenied ? 'true' : undefined}
                  data-denied={statusDenied ? 'status' : undefined}
                  title={statusDenied ? deniedTitle(t('tasks:taskDialog.labelStatus'), statusDenied) : undefined}
                  onClick={() => (statusDenied ? toast({ title: statusDenied }) : changeStatus(st.value))}
                  className={`flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border-2 text-sm font-medium transition-all ${statusDenied ? `${DENIED_CLASS} ` : ''}${
                    s.status === st.value
                      ? st.activeClass
                      : 'border-border hover:border-muted-foreground/30'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${st.dot}`} />
                  {st.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
            {d.deadline && (
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <CalendarClock className="w-3.5 h-3.5" /> <span data-testid="node-simple-deadline">{dayLabel(d.deadline)}</span>
              </span>
            )}
            {d.owner && (
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <User className="w-3.5 h-3.5" /> <span data-testid="node-simple-owner">{labelForEmail(members, d.owner)}</span>
              </span>
            )}
          </div>
          {/* Žádost o změnu termínu — jediná „zadávací" věc, kterou řešitel smí.
              Od 21. 8. 2026 ji server pouští i ČTENÁŘI, ale jen u kroku s jeho
              prací (právo z práce) — dialog se mu jinde neotevře, takže
              canRequestDeadline={canWork || ctenarSPraci} tu sedí se serverem. */}
          {canRequestDeadline && s.origDeadline && !s.dlWanted && !s.dlReqOpen && (
            <Button variant="outline" size="sm" className="gap-1.5" onClick={() => { s.setDlReqDate(''); s.setDlReqNote(''); s.setDlReqOpen(true); }}>
              <CalendarClock className="w-3.5 h-3.5" /> {t('nodeDialog.dlRequestButton')}
            </Button>
          )}
          {canRequestDeadline && s.dlReqOpen && (
            <div className="space-y-2 rounded-lg border p-2">
              <DatePicker id="dl-request-date" value={s.dlReqDate} onChange={s.setDlReqDate} className="h-8" />
              <Input value={s.dlReqNote} onChange={(e) => s.setDlReqNote(e.target.value)} placeholder={t('nodeDialog.dlRequestNotePh')} maxLength={500} />
              <div className="flex gap-2 justify-end">
                <Button variant="ghost" size="sm" onClick={() => s.setDlReqOpen(false)}>{t('common:actions.cancel')}</Button>
                <Button size="sm" disabled={!s.dlReqDate || s.dlReqBusy}
                  onClick={() => s.dlAction({ action: 'request', date: s.dlReqDate, note: s.dlReqNote },
                    { wanted: s.dlReqDate, note: s.dlReqNote, by: user?.email }, 'nodeDialog.dlRequestSent')}>
                  {t('nodeDialog.dlRequestSend')}
                </Button>
              </div>
            </div>
          )}
          {canRequestDeadline && s.dlWanted && s.dlBy === user?.email && (
            <p className="text-xs text-muted-foreground flex items-center gap-2">
              <CalendarClock className="w-3.5 h-3.5 shrink-0" />
              {t('nodeDialog.dlRequestMine', { date: dayLabel(s.dlWanted) })}
              <button type="button" className="underline hover:text-foreground" disabled={s.dlReqBusy}
                onClick={() => s.dlAction({ action: 'cancel' }, { wanted: '', note: '', by: '' }, 'nodeDialog.dlRequestCanceled')}>
                {t('nodeDialog.dlRequestCancel')}
              </button>
            </p>
          )}
          {/* přílohy i odkazy chtějí EDIT práva → tady jen SEZNAM, bez tlačítek */}
          <FilesSection s={s} mapId={mapId} readOnly />
          <CommentThread entity="Comment" filter={{ goalmap_id: mapId, node_id: node?.id }} />
          <NodeTaskComments mapId={mapId} nodeId={node?.id} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('common:actions.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
