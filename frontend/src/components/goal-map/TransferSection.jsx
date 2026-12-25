import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyRound } from 'lucide-react';
import { transferMap } from '@/api/kb';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import BusyIcon from '@/components/shared/BusyIcon';
import PersonPicker from '@/components/shared/PersonPicker';
import { memberLabel } from '@/lib/memberLabel';
import { askIrreversible, sayDone } from '@/lib/confirmUndo';

// Handing the project over to a colleague, for its owner (analysis 6, S1-02: the guide advised it, the server knew it and
// there was no button). The person stays a co-manager and the server tells the new owner. Only the new owner or an
// administrator can give the project back, so it asks first. A rare thing: the picker opens on a click.
//   form = useDialogForm of the sharing dialog (one busy state); onDone(answer) after the transfer
export default function TransferSection({ mapId, members, me, form, onDone }) {
  const { t } = useTranslation('editor');
  const [picking, setPicking] = useState(false);
  const [heir, setHeir] = useState('');
  const [error, setError] = useState(''); // said here: the window's own line for errors is above the list, out of sight from the bottom
  // the row grows at the very bottom of the window: on a phone the picker (or the error) would open below its edge
  const row = useRef(null);
  useEffect(() => { if (picking) row.current?.scrollIntoView({ block: 'nearest' }); }, [picking, error]);
  if (!members.some((m) => !m.external && m.email && m.email !== me)) return null; // nobody to hand it to

  const transfer = async () => {
    const name = memberLabel(members.find((m) => m.email === heir)) || heir;
    if (!(await askIrreversible('ask.transferMap', { name }, { label: 'label.transferMap' }))) return;
    await form.run(async () => {
      setError('');
      try {
        const res = await transferMap(mapId, heir);
        sayDone('done.mapTransferred', { name });
        onDone(res);
      } catch (e) {
        setError(e?.message || t('shareDialog.transferFailed'));
      }
    });
  };

  return (
    <div ref={row} className="p-3 rounded-lg border space-y-2" data-testid="share-transfer">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <KeyRound className="w-4 h-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0">
            <Label>{t('shareDialog.transferLabel')}</Label>
            <p className="text-xs text-muted-foreground mt-0.5">{t('shareDialog.transferDesc')}</p>
          </div>
        </div>
        {!picking && (
          <Button variant="outline" size="sm" className="kb-tap shrink-0" disabled={form.busy} onClick={() => setPicking(true)} data-testid="share-transfer-open">
            {t('shareDialog.transferOpen')}
          </Button>
        )}
      </div>
      {picking && (
        <div className="flex gap-2">
          <div className="min-w-0 flex-1">
            <PersonPicker testId="share-transfer-select" value={heir} onChange={setHeir} members={members} exclude={[me]}
              placeholder={t('shareDialog.transferPick')} disabled={!!form.busy} />
          </div>
          <Button className="kb-tap shrink-0" disabled={form.busy || !heir} onClick={transfer} data-testid="share-transfer-go">
            <BusyIcon busy={form.busy} icon={KeyRound} />
            {t('shareDialog.transferButton')}
          </Button>
        </div>
      )}
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    </div>
  );
}
