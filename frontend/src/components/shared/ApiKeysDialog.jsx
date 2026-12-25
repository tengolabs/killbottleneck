import { askIrreversible, sayDone } from '@/lib/confirmUndo';
import { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { base44 } from '@/api/base44Client';
import { pb } from '@/api/pb';
import { copyToClipboard } from '@/lib/clipboard';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import {
  Select, SelectTrigger, SelectContent, SelectItem, SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import { KeyRound, Trash2, Copy, Plus, RefreshCw } from 'lucide-react';
import BusyIcon from '@/components/shared/BusyIcon';
import { useDialogForm } from '@/hooks/useDialogForm';
import { useBusy } from '@/hooks/useBusy';
import { notifyFailure } from '@/lib/notifyFailure';
import ListState from '@/components/shared/ListState';
import { todayKey } from '@/lib/day';
import { serverOrigin } from '@/lib/serverUrl';

// B2: správa per-user API klíčů. Token se ukáže JEN jednou po vytvoření/rotaci.
// scope read = AI/integrace jen čte mapy; read_write = smí i zapisovat (MCP).
export default function ApiKeysDialog({ open, onClose }) {
  const { t } = useTranslation('auth');
  const { toast } = useToast();
  const [keys, setKeys] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [appsElsewhere, setAppsElsewhere] = useState(false);
  // the administrator has turned agents and keys off for members: the server's own sentence
  // (already in the account's language) above the list, and no new key
  const [notice, setNotice] = useState('');
  // rotating or revoking a key: one at a time, the key's button shows it (hooks/useBusy.js)
  const [rowBusy, runRow] = useBusy();
  const [label, setLabel] = useState('');
  const [scope, setScope] = useState('read');
  const [expiresAt, setExpiresAt] = useState('');
  const [freshToken, setFreshTokenText] = useState('');
  // the box "copy the new key now" belongs to ONE key: it goes away when that key is revoked
  // (it kept showing the token of a key that no longer worked)
  const freshId = useRef('');
  const setFreshToken = (token, id) => { freshId.current = token ? (id || '') : ''; setFreshTokenText(token); };

  const load = () => {
    setLoading(true);
    // keys that did not load are not "no keys yet" (x2-3)
    // connections made by sign-in (the server names their app in `client`) live in My account →
    // Connected apps; here are the hand-made keys only
    pb.send('/api/kb/api-keys', { method: 'GET' }).then((res) => { const list = res?.keys || []; setKeys(list.filter((k) => !k.client)); setAppsElsewhere(list.some((k) => k.client)); setNotice(res?.notice || ''); setLoadError(null); }).catch((e) => setLoadError(e || true)).finally(() => setLoading(false));
  };
  useEffect(() => {
    if (open) { setFreshToken(''); setLabel(''); setScope('read'); setExpiresAt(''); load(); }
  }, [open]);

  const create = () => f.run(async () => {
    const res = await base44.apiKeys.create(label.trim(), scope, expiresAt);
    setFreshToken(res.token, res.id);
    setLabel('');
    load();
  });
  const f = useDialogForm({ open, onClose, submit: () => create(), onError: (e) => notifyFailure(t('apiKeys.createFailed'), e) });

  // Both end the old key for good — whatever runs on it stops. Asked by the key's name first.
  const nameOf = (k) => k.label || t('apiKeys.noLabel');
  const rotate = async (k) => {
    if (!(await askIrreversible('ask.keyRotate', { name: nameOf(k) }, { label: 'label.rotate' }))) return;
    await runRow(async () => {
      const res = await base44.apiKeys.rotate(k.id);
      setFreshToken(res.token, k.id);
      sayDone('done.keyRotated', { name: nameOf(k) });
      load();
    }, { key: `rotate-${k.id}`, failed: t('apiKeys.rotateFailed') });
  };

  const revoke = async (k) => {
    if (!(await askIrreversible('ask.keyRevoke', { name: nameOf(k) }, { label: 'label.revoke', keep: true }))) return;
    await runRow(async () => {
      await base44.apiKeys.revoke(k.id);
      if (!freshId.current || freshId.current === k.id) setFreshToken('');
      sayDone('done.keyRevoked', { name: nameOf(k) });
      load();
    }, { key: `revoke-${k.id}`, failed: t('apiKeys.revokeFailed') });
  };

  const copy = async (text) => {
    const ok = await copyToClipboard(text);
    toast(ok ? { title: t('apiKeys.copied') } : { title: t('apiKeys.copyManual'), variant: 'destructive' });
  };

  const isExpired = (k) => k.expires_at && Date.parse(k.expires_at) <= Date.now();

  // Klient potřebuje DVA údaje — klíč A adresu instance (nález z provozní mapy
  // 16. 8. 2026 + P6-04). Adresa je v prohlížeči zadarmo; příkaz je 1:1 z README.
  const instanceUrl = serverOrigin(); // in the Android app the page itself is served from the phone (F4-09)
  const mcpCommand = `claude mcp add killbottleneck -e KB_URL=${instanceUrl} -e KB_API_KEY=${freshToken || 'kb_user_…'} -- npx -y killbottleneck-mcp`;

  return (
    <Dialog open={open} onOpenChange={f.onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="w-5 h-5" /> {t('apiKeys.title')}
          </DialogTitle>
          <DialogDescription>
            {t('apiKeys.description')}
          </DialogDescription>
        </DialogHeader>

        {freshToken && (
          <div className="rounded-lg border border-primary/40 bg-primary/5 p-3 space-y-2">
            <p className="text-sm font-medium">{t('apiKeys.freshTokenNotice')}</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs break-all bg-background rounded px-2 py-1.5 border">{freshToken}</code>
              <Button size="icon" variant="outline" className="shrink-0" onClick={() => copy(freshToken)}>
                <Copy className="w-4 h-4" />
              </Button>
            </div>
          </div>
        )}

        {notice && <p className="text-sm rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2" data-testid="agents-off-notice">{notice}</p>}

        <div className="rounded-lg border bg-secondary/40 p-3 space-y-2" data-testid="api-keys-connect">
          <p className="text-sm font-medium">{t('apiKeys.connectTitle')}</p>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">{t('apiKeys.instanceUrl')}</Label>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs break-all bg-background rounded px-2 py-1.5 border" data-testid="api-keys-url">{instanceUrl}</code>
              <Button size="icon" variant="outline" className="shrink-0" onClick={() => copy(instanceUrl)} title={t('apiKeys.copyUrl')}>
                <Copy className="w-4 h-4" />
              </Button>
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">{t('apiKeys.mcpCommand')}</Label>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs break-all bg-background rounded px-2 py-1.5 border" data-testid="api-keys-mcp-cmd">{mcpCommand}</code>
              <Button size="icon" variant="outline" className="shrink-0" onClick={() => copy(mcpCommand)} title={t('apiKeys.copyCommand')}>
                <Copy className="w-4 h-4" />
              </Button>
            </div>
            <p className="text-2xs text-muted-foreground">{freshToken ? t('apiKeys.mcpCommandHintFresh') : t('apiKeys.mcpCommandHint')}</p>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-end gap-2">
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="key-label">{t('apiKeys.newKeyLabel')}</Label>
              <Input id="key-label" value={label} onChange={(e) => setLabel(e.target.value)}
                placeholder={t('apiKeys.newKeyPlaceholder')} onKeyDown={f.onEnter} />
            </div>
            <Button onClick={create} disabled={f.busy || !!notice} data-testid="api-key-create">
              <BusyIcon busy={f.busy} icon={Plus} />
              {t('common:actions.create')}
            </Button>
          </div>
          <div className="flex items-end gap-2">
            <div className="flex-1 space-y-1.5">
              <Label>{t('apiKeys.scopeLabel')}</Label>
              <Select value={scope} onValueChange={setScope}>
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="read">{t('apiKeys.scopeRead')}</SelectItem>
                  <SelectItem value="read_write">{t('apiKeys.scopeReadWrite')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="key-expiry">{t('apiKeys.expiresLabel')}</Label>
              <Input id="key-expiry" type="date" className="h-9" value={expiresAt}
                min={todayKey()}
                onChange={(e) => setExpiresAt(e.target.value)} />
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <ListState compact testid="api-keys" loading={loading} error={loadError} onRetry={load} empty={loading || keys.length === 0}
            emptyState={<p className="text-sm text-muted-foreground text-center py-4">{t('apiKeys.empty')}</p>}>
            {keys.map((k) => (
              <div key={k.id} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-sm font-medium truncate">{k.label || t('apiKeys.noLabel')}</span>
                    <Badge variant={k.scope === 'read_write' ? 'default' : 'secondary'} className="shrink-0 text-3xs px-1.5">
                      {k.scope === 'read_write' ? t('apiKeys.scopeReadWriteBadge') : t('apiKeys.scopeReadBadge')}
                    </Badge>
                    {isExpired(k) && (
                      <Badge variant="destructive" className="shrink-0 text-3xs px-1.5">{t('apiKeys.expiredBadge')}</Badge>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {k.last_used ? t('apiKeys.lastUsed', { date: k.last_used.slice(0, 10) }) : t('apiKeys.neverUsed')}
                    {k.expires_at ? ` · ${t('apiKeys.expires', { date: k.expires_at.slice(0, 10) })}` : ''}
                  </div>
                </div>
                <div className="flex shrink-0">
                  <Button size="icon" variant="ghost" onClick={() => rotate(k)} disabled={!!rowBusy} data-testid="api-key-rotate" title={t('apiKeys.rotateTitle')}>
                    <BusyIcon busy={rowBusy === `rotate-${k.id}`} icon={RefreshCw} />
                  </Button>
                  <Button size="icon" variant="ghost" className="text-destructive" onClick={() => revoke(k)} disabled={!!rowBusy} data-testid="api-key-revoke" title={t('apiKeys.revokeTitle')}>
                    <BusyIcon busy={rowBusy === `revoke-${k.id}`} icon={Trash2} />
                  </Button>
                </div>
              </div>
            ))}
          </ListState>
          {appsElsewhere && (
            <p className="text-xs text-muted-foreground" data-testid="api-keys-apps-elsewhere">{t('apiKeys.appsElsewhere')}</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
