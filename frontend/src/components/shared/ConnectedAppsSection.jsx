import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { base44 } from '@/api/base44Client';
import { pb } from '@/api/pb';
import { askIrreversible, sayDone } from '@/lib/confirmUndo';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Cable, ChevronDown, ChevronRight, Unplug } from 'lucide-react';
import BusyIcon from '@/components/shared/BusyIcon';
import ListState from '@/components/shared/ListState';
import { useBusy } from '@/hooks/useBusy';

// Connected apps (23 Dec 2026): the AI agents a person connected by signing in (ChatGPT, Claude…)
// — which app, what it may do, when it was last here, and Disconnect. On the server they are
// api_keys records like the hand-made keys, but a person who connected ChatGPT does not look for
// it under "API keys", and a key's "rotate" makes no sense for a connection the app renews itself.
// The server names the app (`client`); a record without it is a hand-made key and stays in the
// API keys window.
// Each row opens "Recent actions": the last 20 things the app did through the MCP server — when and
// which tool, with a mark on changes, deletions and failures. The server sends the tool's title in
// the account's language (`recent[].title`); nothing from the data itself is recorded.
export default function ConnectedAppsSection({ open }) {
  // the section's own texts sit with My account in the lazily loaded 'billing' namespace — the main
  // language pack travels into /lite too and is at its budget (tests/lite-bundle.js)
  const { t, i18n } = useTranslation('billing');
  // the row whose recent actions are open (one at a time keeps the narrow dialog short)
  const [openRecent, setOpenRecent] = useState(null);
  const when = (iso) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(i18n.language, { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
  };
  const [apps, setApps] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [shown, setShown] = useState(false);
  // the administrator has turned agents off for members: the server's own sentence (already in the
  // account's language), shown above the list — the rows stay, a member can still disconnect
  const [notice, setNotice] = useState('');
  // one disconnect at a time, the row's button shows it (hooks/useBusy.js)
  const [rowBusy, runRow] = useBusy();

  const load = () => {
    setLoading(true);
    // a list that did not load is not "nothing connected" (x2-3)
    pb.send('/api/kb/api-keys', { method: 'GET' }).then((res) => { setApps((res?.keys || []).filter((k) => k.client)); setNotice(res?.notice || ''); setLoadError(null); })
      .catch((e) => setLoadError(e || true)).finally(() => setLoading(false));
  };
  useEffect(() => { if (open) { setShown(false); load(); } }, [open]);

  const disconnect = async (k) => {
    if (!(await askIrreversible('ask.appDisconnect', { name: k.client }, { label: 'label.disconnect', keep: true }))) return;
    await runRow(async () => {
      await base44.apiKeys.revoke(k.id);
      sayDone('done.appDisconnected', { name: k.client });
      load();
    }, { key: `disconnect-${k.id}`, failed: t('account.apps.disconnectFailed') });
  };

  return (
    <div className="border-t pt-3 space-y-2" data-testid="account-apps">
      <button type="button" className="w-full flex items-center gap-2 text-left" onClick={() => setShown((v) => !v)} data-testid="account-apps-toggle" aria-expanded={shown}>
        {shown ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
        <Cable className="h-4 w-4 text-primary" />
        <span className="text-sm font-medium">{t('account.apps.heading')}</span>
        {apps.length > 0 && <Badge variant="secondary" className="text-3xs px-1.5" data-testid="account-apps-count">{apps.length}</Badge>}
      </button>
      {shown && (<>
        <p className="text-xs text-muted-foreground">{t('account.apps.hint')}</p>
        {notice && <p className="text-xs rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2" data-testid="agents-off-notice">{notice}</p>}
        <ListState compact="sm" testid="connected-apps" loading={loading} error={loadError} onRetry={load} empty={loading || apps.length === 0}
          emptyState={<p className="text-xs text-muted-foreground" data-testid="connected-apps-empty">{t('account.apps.empty')}</p>}>
          <div className="space-y-2">
            {apps.map((k) => (
              <div key={k.id} className="rounded-lg border border-border px-3 py-2 space-y-2" data-testid="connected-app">
               <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <span className="text-sm font-medium truncate" data-testid="connected-app-name">{k.client}</span>
                    <Badge variant={k.scope === 'read_write' ? 'default' : 'secondary'} className="shrink-0 text-3xs px-1.5">
                      {k.scope === 'read_write' ? t('auth:apiKeys.scopeReadWriteBadge') : t('auth:apiKeys.scopeReadBadge')}
                    </Badge>
                    {/* an agent that signed in from the web: the narrower set of tools (the server decides) */}
                    {k.profile === 'personal' && (
                      <Badge variant="outline" className="shrink-0 text-3xs px-1.5" data-testid="api-key-personal"
                        title={t('account.apps.personalBadgeHint')}>{t('account.apps.personalBadge')}</Badge>
                    )}
                  </div>
                  {/* two dates do not fit the narrow dialog on one line: break between them, never inside a date
                      (live on the test instance, 23 Dec 2026: "2026-12-" / "23"). No "·" between them —
                      in the usual two-line case it would start the second line. */}
                  <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3" data-testid="connected-app-dates">
                    <span className="whitespace-nowrap">{t('account.apps.connectedOn', { date: (k.created || '').slice(0, 10) })}</span>
                    <span className="whitespace-nowrap">{k.last_used ? t('auth:apiKeys.lastUsed', { date: k.last_used.slice(0, 10) }) : t('auth:apiKeys.neverUsed')}</span>
                  </div>
                  <button type="button" className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:underline"
                    onClick={() => setOpenRecent((v) => (v === k.id ? null : k.id))} aria-expanded={openRecent === k.id} data-testid="connected-app-recent-toggle">
                    {openRecent === k.id ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                    {t('account.apps.recentToggle')}
                  </button>
                </div>
                <Button size="sm" variant="outline" className="shrink-0 text-destructive" onClick={() => disconnect(k)} disabled={!!rowBusy} data-testid="connected-app-disconnect">
                  <BusyIcon busy={rowBusy === `disconnect-${k.id}`} icon={Unplug} className="w-4 h-4 mr-1.5" /> {t('account.apps.disconnect')}
                </Button>
               </div>
               {openRecent === k.id && (
                <div className="border-t pt-2 space-y-1" data-testid="connected-app-recent">
                  {(k.recent || []).length === 0
                    ? <p className="text-xs text-muted-foreground" data-testid="connected-app-recent-empty">{t('account.apps.recentEmpty')}</p>
                    : (<>
                      <ul className="space-y-0.5">
                        {(k.recent || []).map((r, i) => (
                          <li key={`${r.at}-${i}`} className="flex flex-wrap items-baseline gap-x-2 text-xs" data-testid="connected-app-recent-line">
                            <span className="whitespace-nowrap tabular-nums text-muted-foreground">{when(r.at)}</span>
                            <span>{r.title}</span>
                            {r.kind === 'write' && <Badge variant="secondary" className="text-3xs px-1.5">{t('account.apps.recentWrite')}</Badge>}
                            {r.kind === 'delete' && <Badge variant="secondary" className="text-3xs px-1.5">{t('account.apps.recentDelete')}</Badge>}
                            {r.failed && <Badge variant="outline" className="text-3xs px-1.5 text-destructive">{t('account.apps.recentFailed')}</Badge>}
                          </li>
                        ))}
                      </ul>
                      <p className="text-2xs text-muted-foreground">{t('account.apps.recentHint')}</p>
                    </>)}
                </div>
               )}
              </div>
            ))}
          </div>
        </ListState>
      </>)}
    </div>
  );
}
