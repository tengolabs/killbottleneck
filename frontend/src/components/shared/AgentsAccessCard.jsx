import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { pb } from '@/api/pb';
import { Switch } from '@/components/ui/switch';
import { Cable } from 'lucide-react';
import { useBusy } from '@/hooks/useBusy';

// The administrator's switch (23 Dec 2026): may people without the administrator role connect an
// AI agent (ChatGPT, Claude…) and use API keys? Off = no new connection or key for members and
// their existing ones answer 403; nothing is deleted, so turning it on restores them. The rule
// lives on the server (helpers.js agentsForMembers, enforced in apiKeyAuth) — this card only
// shows and stores the value. The switch acts at once: it is reversible, so it asks nothing.
export default function AgentsAccessCard() {
  const { t } = useTranslation('admin', { keyPrefix: 'agentsAccess' });
  const [members, setMembers] = useState(true);
  const [state, setState] = useState('loading'); // loading | ok | failed
  const [saving, runSave] = useBusy();

  useEffect(() => {
    let alive = true;
    pb.send('/api/kb/agents-access', { method: 'GET' })
      .then((r) => { if (alive) { setMembers(r?.members !== false); setState('ok'); } })
      .catch(() => { if (alive) setState('failed'); });
    return () => { alive = false; };
  }, []);

  const flip = (on) => runSave(async () => {
    const r = await pb.send('/api/kb/agents-access', { method: 'POST', body: { members: !!on } });
    setMembers(r?.members !== false);
  }, { failed: t('saveFailed') });

  return (
    <div className="rounded-xl border bg-card p-4" data-testid="agents-access">
      <h2 className="font-heading text-sm font-semibold flex items-center gap-2 mb-1">
        <Cable className="w-4 h-4 text-primary" /> {t('heading')}
      </h2>
      <p className="text-xs text-muted-foreground mb-3">{t('description')}</p>
      {/* a setting that did not load is not "on": the switch stays locked instead of showing a guess */}
      {state === 'failed' && <p className="text-xs text-destructive mb-3" data-testid="agents-access-failed">{t('loadFailed')}</p>}
      <label className="flex items-center gap-3 text-sm mb-2">
        <Switch checked={members} onCheckedChange={flip} disabled={state !== 'ok' || !!saving} data-testid="agents-access-switch" />
        <span data-testid="agents-access-state">{members ? t('switchOn') : t('switchOff')}</span>
      </label>
      {state === 'ok' && (
        <p className={`text-xs ${members ? 'text-muted-foreground' : 'text-amber-700 dark:text-amber-400'}`} data-testid="agents-access-hint">
          {members ? t('onHint') : t('offHint')}
        </p>
      )}
    </div>
  );
}
