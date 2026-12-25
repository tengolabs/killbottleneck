import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { base44 } from '@/api/base44Client';
import { pb } from '@/api/pb';
import { useAuth } from '@/lib/AuthContext';
import { copyToClipboard } from '@/lib/clipboard';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/use-toast';
import { Cable, Copy, Check } from 'lucide-react';
import { useLazyNs } from '@/i18n/lazyNs';
import { serverOrigin } from '@/lib/serverUrl';

// „Připoj svého AI agenta" (vzor onboardingu Runpod, Richard 10. 10. 2026): JEDEN řádek
// ke zkopírování do Claude Code / Cursoru / Codexu. Agent si z adresy instance stáhne
// /agent-setup.md (server/pb_hooks/agent-setup-lib.js) a zaregistruje MCP server sám;
// přihlášení je OAuth v prohlížeči — v řádku ani v agentovi není žádné tajemství.
// Řádek je ANGLICKY záměrně (rozhodnutí: API/MCP vrstva EN), popisky kolem CZ/EN.
//
// Ukazuje se každému JEDNOU po prvním přihlášení (AgentSetupGate) — jakékoli zavření
// (Přeskočit, Hotovo, Escape, klik mimo) zapíše users.agent_setup_seen; dialog zůstává
// trvale v menu pod jménem (UserMenu, fromMenu=true → příznak se neřeší).
// Načítá se LÍNĚ (viz PurposeGate) kvůli stropu balíčku /lite (lite-bundle.js).
// Owner 16 Nov 2026: for most people the dialog was scary ("what is this?") → after the first login it says up front
// that closing is fine without an agent, and the big coloured button is Close; Copy is the secondary one. Opened
// from the menu (the person came for it) it keeps Copy as the main action.
// 23 Dec 2026: a second tab for assistants on the web (ChatGPT and the like). They take no line, only the
// address of this instance's MCP server; signing in and the choice of what the assistant may do then happen on
// the consent page. The desktop tab stays the default and is unchanged. An assistant on the web reaches only an
// HTTPS address, so an instance without HTTPS says so right under the address. That tab is taller, so the window
// never grows past the screen: it scrolls, and its buttons stay reachable on a short phone.
// Opened from the menu the focus goes to Copy (autoFocus) so that the window does not open with a ring around the
// first tab. Not asserted in the suite: from the second opening on, the menu takes the focus back to its own
// button after the window is up (true of every window opened from that menu), so the check would follow timing.
export default function AgentSetupDialog({ open = true, onClose, fromMenu = false }) {
  const nsReady = useLazyNs('agent');
  const { t, i18n } = useTranslation('agent');
  const { toast } = useToast();
  const { user, patchUser } = useAuth();
  const [copied, setCopied] = useState(false);
  const [tab, setTab] = useState('desktop');
  const personal = tab === 'personal';
  // zavření drží dialog sám — i kdyby zápis příznaku selhal nebo user.id chybělo,
  // Escape/Přeskočit/Hotovo dialog opravdu zavřou (audit 13. 10. 2026)
  const [zavreno, setZavreno] = useState(false);
  // the administrator has turned agents off for members: say so before the person copies the
  // line and fails at the sign-in (the server's own sentence; "" when connecting is allowed)
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    pb.send('/api/kb/agents-access', { method: 'GET' }).then((r) => { if (alive) setNotice(r?.notice || ''); }).catch(() => {});
    return () => { alive = false; };
  }, [open]);

  const origin = serverOrigin(); // in the Android app the page itself is served from the phone (F4-09)
  // Řádek je v jazyce uživatele (Richard 13. 10.: anglický řádek v české appce = agent
  // odpovídá anglicky). Návod sám je anglicky, pravidlo „mluv jazykem zadání“ má v sobě.
  const line = t('line', { url: origin });
  const cs = i18n.language === 'cs';
  const docsUrl = `https://killbottleneck.${cs ? 'cz' : 'com'}/reference/mcp`;
  const address = `${origin}/mcp`;
  const secure = typeof window !== 'undefined' && window.location.protocol === 'https:';
  const guideUrl = cs ? 'https://killbottleneck.cz/jak-na-to/chatgpt-dot' : 'https://killbottleneck.com/tutorials/chatgpt-dot';
  const httpsUrl = cs ? 'https://killbottleneck.cz/navod/https' : 'https://killbottleneck.com/guide/https';

  const close = () => {
    setZavreno(true);
    if (!fromMenu && user?.id && !user.agent_setup_seen) {
      // selhání se tiše polyká — příště se dialog ukáže znovu, nic horšího
      base44.entities.User.update(user.id, { agent_setup_seen: true }).catch(() => {});
      patchUser({ agent_setup_seen: true });
    }
    if (onClose) onClose();
  };

  const copy = async () => {
    const ok = await copyToClipboard(personal ? address : line);
    if (ok) setCopied(true);
    toast(ok ? { title: personal ? t('personal.copied') : t('copied') } : { title: t('copyManual'), variant: 'destructive' });
  };
  // "Done" belongs to the thing that was copied: the other tab starts with Copy again
  const switchTab = (v) => { setTab(v); setCopied(false); };

  if (!open || zavreno || !nsReady) return null;
  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) close(); }}>
      <DialogContent className="sm:max-w-lg max-h-[100dvh] overflow-y-auto" data-testid="agent-setup-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Cable className="w-5 h-5" /> {t('title')}
          </DialogTitle>
          <DialogDescription>{personal ? t('personal.description') : t('description')}</DialogDescription>
        </DialogHeader>

        {notice && <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-sm" data-testid="agents-off-notice">{notice}</p>}

        {!fromMenu && (
          <p className="rounded-lg border border-primary/50 bg-primary/10 px-3 py-2.5 text-sm font-medium" data-testid="agent-setup-not-sure">
            {t('notSure')}
          </p>
        )}

        <Tabs value={tab} onValueChange={switchTab}>
          <TabsList className="grid h-auto w-full grid-cols-2">
            <TabsTrigger value="desktop" className="whitespace-normal" data-testid="agent-setup-tab-desktop">{t('tabs.desktop')}</TabsTrigger>
            <TabsTrigger value="personal" className="whitespace-normal" data-testid="agent-setup-tab-personal">{t('tabs.personal')}</TabsTrigger>
          </TabsList>
          <TabsContent value="desktop">
            <div className="rounded-lg border bg-secondary/40 p-3 space-y-2">
              <p className="text-xs text-muted-foreground">{t('copyLabel')}</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 text-xs break-all bg-background rounded px-2 py-1.5 border" data-testid="agent-setup-line">{line}</code>
                <Button size="icon" variant="outline" className="shrink-0" onClick={copy} title={t('copy')} data-testid="agent-setup-copy-icon">
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                </Button>
              </div>
              <p className="text-2xs text-muted-foreground">
                {t('afterCopy')}{' '}
                <a href={docsUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">{t('docs')}</a>
              </p>
            </div>
          </TabsContent>
          <TabsContent value="personal">
            <div className="rounded-lg border bg-secondary/40 p-3 space-y-2" data-testid="agent-setup-personal">
              <p className="text-xs text-muted-foreground">{t('personal.copyLabel')}</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 text-xs break-all bg-background rounded px-2 py-1.5 border" data-testid="agent-setup-address">{address}</code>
                <Button size="icon" variant="outline" className="shrink-0" onClick={copy} title={t('copy')} data-testid="agent-setup-copy-address-icon">
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                </Button>
              </div>
              {!secure && (
                <p className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-xs" data-testid="agent-setup-needs-https">
                  {t('personal.needsHttps')}{' '}
                  <a href={httpsUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">{t('personal.httpsDocs')}</a>
                </p>
              )}
              <ol className="list-decimal space-y-1 pl-5 text-sm" data-testid="agent-setup-steps">
                <li>{t('personal.step1')}</li>
                <li>{t('personal.step2')}</li>
                <li>{t('personal.step3')}</li>
              </ol>
              <p className="text-2xs text-muted-foreground">
                {t('personal.note')}{' '}
                <a href={guideUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2" data-testid="agent-setup-guide">{t('personal.docs')}</a>
              </p>
            </div>
          </TabsContent>
        </Tabs>

        {fromMenu ? (
          <div className="flex items-center justify-end pt-1 gap-3">
            {copied ? (
              <Button onClick={close} data-testid="agent-setup-done"><Check className="w-4 h-4 mr-1" /> {t('done')}</Button>
            ) : (
              <Button onClick={copy} data-testid="agent-setup-copy" autoFocus><Copy className="w-4 h-4 mr-1" /> {t('copy')}</Button>
            )}
          </div>
        ) : (
          <div className="flex items-stretch gap-3 pt-1">
            {copied ? (
              <Button variant="outline" className="h-12" onClick={close} data-testid="agent-setup-done"><Check className="w-4 h-4 mr-1" /> {t('done')}</Button>
            ) : (
              <Button variant="outline" className="h-12" onClick={copy} data-testid="agent-setup-copy"><Copy className="w-4 h-4 mr-1" /> {t('copy')}</Button>
            )}
            <Button className="h-12 flex-1 text-base font-semibold" onClick={close} data-testid="agent-setup-skip" autoFocus>{t('close')}</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
