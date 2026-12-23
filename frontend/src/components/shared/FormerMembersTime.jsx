// Time entries left by deleted members (whole-app analysis 5, c12-2): the delete dialog says they stay, and this is
// where the administrator finds them. Shown only when there are some — one line with a download.
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Clock, Download } from 'lucide-react';
import { formerMembersTime, formerMembersTimeCount } from '@/api/kb';
import { csvEscape, dateStamp, downloadText } from '@/lib/saveFile';
import { notifyFailure } from '@/lib/notifyFailure';
import { useBusy } from '@/hooks/useBusy';
import { useLazyNs } from '@/i18n/lazyNs';

export default function FormerMembersTime() {
  const ready = useLazyNs('admin'); // the texts travel with the administration, not with every page (the phone bundle)
  const { t } = useTranslation('admin');
  const [count, setCount] = useState(0);
  const [busy, run] = useBusy();
  useEffect(() => { let live = true; formerMembersTimeCount().then((n) => { if (live) setCount(n); }).catch(() => {}); return () => { live = false; }; }, []);
  if (!count || !ready) return null;
  const download = () => run(async () => {
    try {
      const rows = await formerMembersTime();
      const head = ['colWho', 'colProject', 'colWhat', 'colFrom', 'colTo', 'colMinutes', 'colNote'].map((k) => t(`formerTime.${k}`));
      const local = (iso) => { const d = new Date(String(iso || '').replace(' ', 'T')); return Number.isNaN(d.getTime()) ? '' : `${dateStamp(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
      const lines = [head].concat(rows.map((r) => [r.owner_email, r.project, r.label, local(r.started), local(r.ended), r.duration_min, r.note]));
      await downloadText(`time-former-members-${dateStamp()}.csv`, lines.map((l) => l.map(csvEscape).join(';')).join('\r\n'), 'text/csv;charset=utf-8', { bom: true });
    } catch (e) {
      notifyFailure(t('formerTime.failed'), e);
    }
  });
  return (
    <p className="mt-3 text-xs text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1" data-testid="former-time">
      <Clock className="w-3.5 h-3.5 shrink-0" />
      <span>{t('formerTime.line', { count })}</span>
      <button type="button" onClick={download} disabled={busy} className="inline-flex items-center gap-1 font-medium text-primary hover:underline disabled:opacity-60" data-testid="former-time-download">
        <Download className="w-3.5 h-3.5" /> {t('formerTime.download')}
      </button>
    </p>
  );
}
