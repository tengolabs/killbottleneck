import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { shareMap } from '@/api/kb';
import { memberLabel } from '@/lib/memberLabel';
import { copyToClipboard } from '@/lib/clipboard';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Loader2, UserPlus, Trash2, Mail, Users, Eye, Pencil, UserCheck, Globe, Copy, Check, Building2, MailCheck, MailWarning } from 'lucide-react';
import BusyIcon from '@/components/shared/BusyIcon';
import { useDialogForm } from '@/hooks/useDialogForm';
import { askIrreversible, sayDone } from '@/lib/confirmUndo';
import { serverOrigin } from '@/lib/serverUrl';
import { useAuth } from '@/lib/AuthContext';
import InviteDialog from '@/components/tasks/InviteDialog';
import PersonPicker from '@/components/shared/PersonPicker';
import TransferSection from '@/components/goal-map/TransferSection';

// isOwner: spolusprávce (jmenované „Upravovat") spravuje jen jmenovitý seznam —
// týmový přístup a zveřejnění vidí a mění jen vlastník (server je stejně odmítne).
// orgMembers: adresář instance (members + externí kontakty) z editoru — dialog
// z něj nabízí VIDITELNÝ výběr kolegů (Richard 3. 10. 2026: „nemohu vybírat lidi
// v organizaci" — dřív tu bylo jen holé pole na e-mail a adresu bylo nutné znát
// zpaměti). Výběr jen předvyplní e-mail; sdílení jde dál stejnou cestou (Pozvat).
const PRAZDNE = []; // stabilní default, ať se useMemo kandidátů nepřepočítává při každém renderu bez prop
// onAccessChanged({ sharedWith, sharedWithWork, sharedWithEdit, teamAccess }): the list as it is NOW — the editor's
// person picker must know it at once, or it asks to share with somebody who was just added (analysis 5, c5-2).
// onTransferred(ownerEmail): the project belongs to somebody else now; the dialog itself stops offering what only an owner may.
export default function ShareDialog({ open, mapId, isOwner: opensAsOwner, onClose, onMapBumped, onAccessChanged, onTransferred, orgMembers = PRAZDNE }) {
  const { t } = useTranslation('editor');
  const [handedOver, setHandedOver] = useState(false);
  const isOwner = opensAsOwner && !handedOver;
  // Every change of the sharing moves `updated` of the map — tell the editor, so that it looks at the map again.
  // The new version itself is NOT handed over: taking it as known without the content behind it let the next
  // save overwrite what a colleague had changed meanwhile (analysis 6, F1-01).
  const bump = (res) => { if (res?.updated) onMapBumped?.(); };
  const [email, setEmail] = useState('');
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [newPermission, setNewPermission] = useState('read');
  const [isPublic, setIsPublic] = useState(false);
  const [teamAccess, setTeamAccess] = useState('');
  // lidé s prací na mapě, kteří v jmenovitém seznamu nejsou (mají ji přes
  // týmový přístup) — bez nich seznam u týmové mapy říkal míň, než je pravda
  const [teamWorkers, setTeamWorkers] = useState([]);
  const [copied, setCopied] = useState(false);
  // Výsledek sdílení s adresou BEZ ÚČTU (server: invite / registration_open /
  // can_invite_to_org). Dřív tu byla jen šedá věta v popisku a sdílející
  // nepoznal, že se adresát nic nedozví (nález z bety 16. 9. 2026).
  const [pozvanka, setPozvanka] = useState(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [potvrzeni, setPotvrzeni] = useState(null); // adresa bez účtu na zavřené instanci čeká na volbu
  const [linkCopied, setLinkCopied] = useState(false);
  const { user } = useAuth();
  // jeden `busy` pro všech pět mutací (jako dřív jeden `submitting`); texty chyb
  // se liší akci od akce, proto je hlásí každá sama přes f.setError
  const f = useDialogForm({ open, onClose, submit: () => handleShare() });
  const { setError } = f;

  // Kandidáti do výběru: členové týmu (ne externí kontakty — nemají účet, nemají
  // co vidět), bez mě a bez těch, kdo už v jmenovitém seznamu jsou.
  const uzSdileno = useMemo(() => [user?.email, ...members.map((m) => m.email)].filter(Boolean), [members, user?.email]);
  const kandidati = useMemo(() => {
    const skip = new Set(uzSdileno.map((e) => String(e).toLowerCase()));
    return orgMembers.filter((m) => !m.external && m.email && !skip.has(String(m.email).toLowerCase()));
  }, [orgMembers, uzSdileno]);
  const loaded = useRef(false);
  useEffect(() => { if (!open) loaded.current = false; }, [open]);
  useEffect(() => {
    if (!open || !loaded.current) return;
    onAccessChanged?.({
      sharedWith: members.map((m) => m.email),
      sharedWithWork: members.filter((m) => m.permission === 'work').map((m) => m.email),
      sharedWithEdit: members.filter((m) => m.permission === 'edit').map((m) => m.email),
      teamAccess,
    });
  }, [members, teamAccess]);
  const vybranyClen = kandidati.find((m) => m.email.toLowerCase() === email.trim().toLowerCase())?.email || '';

  const loadMembers = useCallback(async () => {
    if (!mapId) return;
    setLoading(true);
    setError('');
    try {
      const res = await shareMap({ action: 'list', mapId });
      setMembers(res.members || []);
      setTeamWorkers(res.team_workers || []);
      setIsPublic(res.is_public || false);
      setTeamAccess(res.team_access || '');
      loaded.current = true;
    } catch {
      setError(t('shareDialog.loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [mapId, t, setError]);

  useEffect(() => {
    if (open && mapId) {
      loadMembers();
      setEmail('');
      setError('');
      setNewPermission('read');
      setCopied(false);
      setPozvanka(null);
      setPotvrzeni(null);
      setLinkCopied(false);
      setHandedOver(false);
    }
  }, [open, mapId, loadMembers]);

  // Sdílení s adresou bez účtu na zavřené instanci se NEJDŘÍV zeptá (akce
  // `check`): pozvat do organizace (vidí pak týmové projekty, seznam lidí,
  // zabírá křeslo), nebo dát veřejný odkaz k nahlédnutí. „Jen sdílet" tu
  // schválně NENÍ: adresát se sám zaregistrovat nemůže a sdílející je ten,
  // kdo ho pozvat umí — byl by to jen odložený krok (Richard 14. 10. 2026).
  // Účet vznikne jen s příznakem invite_to_org po té volbě.
  const sdilejTelo = async (adresa, inviteToOrg) => {
    try {
      setPozvanka(null);
      setLinkCopied(false);
      const res = await shareMap({ action: 'share', mapId, email: adresa, permission: newPermission, ...(inviteToOrg ? { invite_to_org: true } : {}) });
      if (res?.error) {
        setError(res.error);
      } else {
        bump(res);
        // povýšení existujícího člena (server vrací `upgraded`) mění ŘÁDEK,
        // nepřidává nový — jinak byl e-mail v seznamu dvakrát, se dvěma
        // úrovněmi a duplicitním React key (nález panelu 20. 8. 2026)
        // …and confirming a pending share for an account that now exists replaces its
        // row too (the address is already listed as pending)
        setMembers(prev => ((res.upgraded || prev.some((m) => m.email === res.member.email))
          ? prev.map((m) => (m.email === res.member.email
            ? { ...m, permission: res.member.permission, registered: res.member.registered, pending: !!res.member.pending }
            : m))
          : [...prev, res.member]));
        // `org_invited`: sdílení na potvrzení založilo účet — člen už JE
        // registrovaný, ale oznámení (příp. dočasné heslo bez brány) musí zůstat vidět
        if (res.invite && res.invite !== 'external' && (res.member?.registered === false || res.invite === 'org_invited')) {
          setPozvanka({
            email: res.member.email,
            invite: res.invite === 'org_invited' && res.temp_password ? 'org_invited_password' : res.invite,
            tempPassword: res.temp_password || '',
            adminAsked: !!res.admin_asked,
            registrationOpen: !!res.registration_open,
            canInviteToOrg: !!res.can_invite_to_org,
            // one-time invitation link, present only when the e-mail did not go out
            invitePath: res.invite_path || '',
          });
        }
        setEmail('');
      }
    } catch (e) {
      setError(e?.message || t('shareDialog.addFailed'));
    }
  };

  const handleShare = () => {
    const adresa = email.trim();
    if (!adresa) return;
    return f.run(async () => {
      setPotvrzeni(null);
      try {
        const c = await shareMap({ action: 'check', mapId, email: adresa });
        if (c?.needs_confirm) { setPotvrzeni({ email: adresa }); return; }
      } catch { /* kontrola je bonus — sdílení poběží jako dřív */ }
      await sdilejTelo(adresa, false);
    });
  };

  const potvrdit = (inviteToOrg) => {
    const adresa = potvrzeni?.email;
    setPotvrzeni(null);
    if (!adresa) return;
    return f.run(() => sdilejTelo(adresa, inviteToOrg));
  };

  // "Undo" of a sharing change: the same request with the previous value, said as a failure by the
  // notice itself when it does not go through (the dialog may be closed by then).
  const sendShare = async (body, apply) => {
    const res = await shareMap({ mapId, ...body });
    if (res?.error) throw new Error(res.error);
    bump(res);
    apply(res);
  };

  // A change of level is done at once and said in the notice. "Undo" is offered for a LOWERED
  // level (and for a pending invitation): raising it back is silent on the server and takes the
  // unread "access changed" notice away again. A RAISED level has no "Undo" — lowering it back
  // would send the person a notification about reduced access (server: update_permission).
  const RANK = { read: 0, work: 1, edit: 2 };
  const handlePermissionChange = (memberEmail, permission) => f.run(async () => {
    const m = members.find((x) => x.email === memberEmail);
    if (!m || m.permission === permission) return;
    const before = m.permission;
    const apply = (res) => setMembers(prev => prev.map(x => (x.email === memberEmail ? { ...x, permission: res.permission } : x)));
    try {
      await sendShare({ action: 'update_permission', memberEmail, permission }, (res) => {
        apply(res);
        const level = t(`shareDialog.perm${res.permission === 'edit' ? 'Edit' : res.permission === 'work' ? 'Work' : 'Read'}`);
        const canUndo = m.pending || RANK[res.permission] < RANK[before];
        sayDone('done.levelChanged', { name: memberLabel(m) || m.email, level },
          canUndo ? () => sendShare({ action: 'update_permission', memberEmail, permission: before }, apply) : null);
      });
    } catch (e) {
      setError(e?.message || t('shareDialog.permissionFailed'));
    }
  });

  // Pending share: send the invitation again. The server issues a new one-time link
  // (the previous one stops working); when no e-mail can go out, the link comes back
  // and the person managing the sharing hands it over.
  const handleReinvite = (m) => f.run(async () => {
    try {
      setPozvanka(null);
      setLinkCopied(false);
      const res = await shareMap({ action: 'reinvite', mapId, memberEmail: m.email });
      if (res?.error) { setError(res.error); return; }
      setPozvanka({
        email: m.email,
        invite: res.invite,
        resent: true,
        registered: !!m.registered,
        adminAsked: !!res.admin_asked,
        registrationOpen: !!res.registration_open,
        canInviteToOrg: !!res.can_invite_to_org,
        invitePath: res.invite_path || '',
      });
      setMembers(prev => prev.map((x) => (x.email === m.email ? { ...x, invite_valid: true } : x)));
    } catch (e) {
      setError(e?.message || t('shareDialog.addFailed'));
    }
  });

  // Pending share of an address that HAS an account by now (the person signed up
  // without the invitation link): whoever manages the sharing confirms it for that account.
  const handleConfirmAccount = (m) => f.run(async () => {
    try {
      const res = await shareMap({ action: 'share', mapId, email: m.email, permission: m.permission });
      if (res?.error) { setError(res.error); return; }
      bump(res);
      setMembers(prev => prev.map((x) => (x.email === m.email ? { ...x, ...res.member, pending: false } : x)));
    } catch (e) {
      setError(e?.message || t('shareDialog.addFailed'));
    }
  });

  // Removing somebody cannot be taken back cleanly: the person is told at once that the access
  // ended, sharing again sends a new notification, and a pending invitation loses its one-time
  // link (server: unshare). So it asks first, by name.
  const handleUnshare = async (m) => {
    const name = memberLabel(m) || m.email;
    if (!(await askIrreversible(m.pending ? 'ask.unsharePending' : 'ask.unshare', { name }, { label: 'label.removeAccess' }))) return;
    return f.run(async () => {
      try {
        const res = await shareMap({ action: 'unshare', mapId, memberEmail: m.email });
        if (res?.error) {
          setError(res.error);
        } else {
          bump(res);
          setMembers(prev => prev.filter(x => x.email !== m.email));
          sayDone('done.unshared', { name });
        }
      } catch {
        setError(t('shareDialog.removeFailed'));
      }
    });
  };

  // Team access and the public link notify nobody and come back exactly as they were (the public
  // address is the same) → at once, with "Undo".
  const handleTeamAccess = (access) => f.run(async () => {
    const before = teamAccess;
    if (before === access) return;
    const apply = (res) => setTeamAccess(res.team_access);
    try {
      await sendShare({ action: 'set_team_access', access }, (res) => {
        apply(res);
        sayDone(res.team_access ? (res.team_access === 'edit' ? 'done.teamEdit' : 'done.teamRead') : 'done.teamOff', {},
          () => sendShare({ action: 'set_team_access', access: before }, apply));
      });
    } catch (e) {
      setError(e?.message || t('shareDialog.teamFailed'));
    }
  });

  const handleTogglePublic = () => f.run(async () => {
    const apply = (res) => setIsPublic(res.is_public);
    try {
      await sendShare({ action: 'toggle_public' }, (res) => {
        apply(res);
        sayDone(res.is_public ? 'done.publicOn' : 'done.publicOff', {}, () => sendShare({ action: 'toggle_public' }, apply));
      });
    } catch (e) {
      setError(e?.message || t('shareDialog.publicFailed'));
    }
  });

  const afterTransfer = (res) => {
    setHandedOver(true);
    bump(res);
    onTransferred?.(res.owner_email);
    return loadMembers(); // the new owner left the list, I am on it as a co-manager
  };

  const handleCopyCredentials = async () => {
    if (!pozvanka?.tempPassword) return;
    if (await copyToClipboard(t('tasks:inviteDialog.credentialsCopy', { origin: serverOrigin(), email: pozvanka.email, password: pozvanka.tempPassword }))) {
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    }
  };
  const handleCopyRegisterLink = async () => {
    if (!pozvanka) return;
    // the link carries the one-time token — without it signing up gives no access
    const url = `${serverOrigin()}${pozvanka.invitePath || `/register?email=${encodeURIComponent(pozvanka.email)}`}`;
    if (await copyToClipboard(url)) {
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    }
  };

  const handleCopyLink = async () => {
    const url = `${serverOrigin()}/map/${mapId}`;
    if (await copyToClipboard(url)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <Dialog open={open} onOpenChange={f.onOpenChange}>
      {/* a small phone: the window is never taller than the screen (the body scrolls, the cross and Close stay) and
          nothing in it is wider than the screen (the three permission buttons wrap) */}
      <DialogContent className="sm:max-w-md flex flex-col max-h-[92dvh]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="w-5 h-5 text-primary" />
            {t('shareDialog.title')}
          </DialogTitle>
          <DialogDescription>
            {t('shareDialog.description')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2 min-w-0 min-h-0 flex-1 overflow-y-auto overflow-x-hidden -mx-1 px-1">
          <div className="space-y-2">
            {kandidati.length > 0 && (
              <PersonPicker testId="share-member-select" value={vybranyClen} onChange={setEmail} members={orgMembers} exclude={uzSdileno}
                placeholder={t('shareDialog.pickMember')} disabled={!!f.busy} />
            )}
            <div className="flex gap-2">
              <Input
                type="email"
                placeholder={kandidati.length > 0 ? t('shareDialog.emailPlaceholderOr') : t('shareDialog.emailPlaceholder')}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={f.onEnter}
                disabled={f.busy}
              />
              <Button onClick={handleShare} disabled={f.busy || !email.trim()} size="default">
                <BusyIcon busy={f.busy} icon={UserPlus} />
                {t('tasks:inviteDialog.invite')}
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setNewPermission('read')}
                title={t('shareDialog.permReadTitle')}
                className={`flex-1 flex items-center gap-2 px-3 py-2 rounded-lg border-2 text-sm font-medium transition-all ${
                  newPermission === 'read' ? 'border-primary bg-primary/5' : 'border-border hover:bg-accent'
                }`}
              >
                <Eye className="w-4 h-4" />
                {t('shareDialog.permRead')}
              </button>
              <button
                type="button"
                onClick={() => setNewPermission('work')}
                title={t('shareDialog.permWorkTitle')}
                className={`flex-1 flex items-center gap-2 px-3 py-2 rounded-lg border-2 text-sm font-medium transition-all ${
                  newPermission === 'work' ? 'border-primary bg-primary/5' : 'border-border hover:bg-accent'
                }`}
              >
                <UserCheck className="w-4 h-4" />
                {t('shareDialog.permWork')}
              </button>
              <button
                type="button"
                onClick={() => setNewPermission('edit')}
                title={t('shareDialog.permEditTitle')}
                className={`flex-1 flex items-center gap-2 px-3 py-2 rounded-lg border-2 text-sm font-medium transition-all ${
                  newPermission === 'edit' ? 'border-primary bg-primary/5' : 'border-border hover:bg-accent'
                }`}
              >
                <Pencil className="w-4 h-4" />
                {t('shareDialog.permEdit')}
              </button>
            </div>
          </div>

          {f.error && (
            <p className="text-sm text-destructive">{f.error}</p>
          )}

          {potvrzeni && (
            <div data-testid="share-confirm-org" className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm space-y-2">
              <div className="flex gap-2">
                <MailWarning className="w-4 h-4 mt-0.5 shrink-0 text-amber-600 dark:text-amber-500" />
                <div className="space-y-1">
                  <p className="font-medium">{t('shareDialog.confirm.title', { email: potvrzeni.email })}</p>
                  <p className="text-muted-foreground">{t('shareDialog.confirm.orgInfo')}</p>
                </div>
              </div>
              <Button size="sm" className="w-full" disabled={f.busy} onClick={() => potvrdit(true)} data-testid="share-confirm-invite">
                <UserPlus className="w-4 h-4" />
                {t('shareDialog.confirm.invite')}
              </Button>
              {!isPublic && (
                <Button size="sm" variant="outline" className="w-full" disabled={f.busy} onClick={() => { setPotvrzeni(null); setEmail(''); handleTogglePublic(); }} data-testid="share-confirm-public">
                  <Globe className="w-4 h-4" />
                  {t('shareDialog.confirm.publicLink')}
                </Button>
              )}
              <Button size="sm" variant="ghost" className="w-full" onClick={() => setPotvrzeni(null)}>
                {t('shareDialog.confirm.cancel')}
              </Button>
            </div>
          )}

          {pozvanka && (
            <div
              data-testid="share-invite-notice"
              data-invite={pozvanka.invite}
              className={`rounded-lg border p-3 text-sm space-y-2 ${
                ['sent', 'already_sent', 'org_invited', 'org_invited_password'].includes(pozvanka.invite)
                  ? 'border-primary/30 bg-primary/5'
                  : 'border-amber-500/40 bg-amber-500/10'
              }`}
            >
              <div className="flex gap-2">
                {['sent', 'already_sent', 'org_invited', 'org_invited_password'].includes(pozvanka.invite)
                  ? <MailCheck className="w-4 h-4 mt-0.5 shrink-0 text-primary" />
                  : <MailWarning className="w-4 h-4 mt-0.5 shrink-0 text-amber-600 dark:text-amber-500" />}
                <div className="space-y-1">
                  <p>{pozvanka.resent
                    ? t(pozvanka.invite === 'sent' ? 'shareDialog.reinvite.sent' : 'shareDialog.reinvite.link', { email: pozvanka.email })
                    : t(`shareDialog.invite.${pozvanka.invite}`, { email: pozvanka.email })}</p>
                  {!pozvanka.registrationOpen && !['org_invited', 'org_invited_password'].includes(pozvanka.invite) && (
                    <p className="text-muted-foreground">
                      {pozvanka.canInviteToOrg
                        ? t('shareDialog.inviteClosedCanInvite')
                        : (pozvanka.adminAsked ? t('shareDialog.inviteClosedAdminAsked') : t('shareDialog.inviteClosedAskAdmin'))}
                    </p>
                  )}
                </div>
              </div>
              {pozvanka.invite === 'org_invited_password' && (
                <div className="space-y-2" data-testid="share-temp-password">
                  <div className="rounded-lg border bg-secondary/30 p-2 text-sm space-y-1">
                    <p><span className="text-muted-foreground">{t('tasks:inviteDialog.emailColon')}</span> {pozvanka.email}</p>
                    <p><span className="text-muted-foreground">{t('tasks:inviteDialog.tempPasswordColon')}</span> <code className="font-mono">{pozvanka.tempPassword}</code></p>
                  </div>
                  <Button size="sm" variant="outline" className="w-full" onClick={handleCopyCredentials}>
                    {linkCopied ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
                    {linkCopied ? t('tasks:inviteDialog.copied') : t('tasks:inviteDialog.copyButton')}
                  </Button>
                  <p className="text-xs text-muted-foreground">{t('tasks:inviteDialog.passwordOnce')}</p>
                </div>
              )}
              {!pozvanka.registrationOpen && pozvanka.canInviteToOrg && !['org_invited', 'org_invited_password'].includes(pozvanka.invite) && (
                <Button size="sm" variant="outline" className="w-full" onClick={() => setInviteOpen(true)}>
                  <UserPlus className="w-4 h-4" />
                  {t('shareDialog.inviteToOrg')}
                </Button>
              )}
              {pozvanka.invitePath && (pozvanka.registrationOpen || pozvanka.registered) && (
                <div className="space-y-1.5" data-testid="share-invite-link">
                  <code className="block rounded border bg-background px-2 py-1 text-xs break-all" data-testid="share-invite-link-url">
                    {`${serverOrigin()}${pozvanka.invitePath}`}
                  </code>
                  <Button size="sm" variant="outline" className="w-full" onClick={handleCopyRegisterLink} data-testid="share-invite-link-copy">
                    {linkCopied ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
                    {linkCopied ? t('tasks:inviteDialog.copied') : t('shareDialog.copyRegisterLink')}
                  </Button>
                  <p className="text-xs text-muted-foreground">{t('shareDialog.inviteLinkNote')}</p>
                </div>
              )}
            </div>
          )}

          <div className="space-y-2">
            <p className="text-sm font-medium text-muted-foreground">
              {t('shareDialog.sharedWithCount', { count: members.length })}
            </p>
            {loading ? (
              <div className="flex justify-center py-4">
                <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
              </div>
            ) : members.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">
                {t('shareDialog.nobodyYet')}
              </p>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {members.map((m) => (
                  <div
                    key={m.email}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border bg-card"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                        <Mail className="w-4 h-4 text-primary" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">
                          {memberLabel(m) || m.email}
                        </p>
                        {memberLabel(m) !== m.email && (
                          <p className="text-xs text-muted-foreground truncate">{m.email}</p>
                        )}
                        {m.registered === false && (
                          <p
                            className="text-xs text-amber-600 dark:text-amber-500 truncate"
                            data-testid="share-no-account"
                            title={t('shareDialog.noAccountBadgeTitle')}
                          >
                            {t('shareDialog.noAccountBadge')}
                          </p>
                        )}
                        {m.pending && m.registered !== false && (
                          <p
                            className="text-xs text-amber-600 dark:text-amber-500 truncate"
                            data-testid="share-pending-account"
                            title={t('shareDialog.pendingAccountBadgeTitle')}
                          >
                            {t('shareDialog.pendingAccountBadge')}
                          </p>
                        )}
                        {m.permission === 'read' && m.has_work && (
                          <p
                            className="text-xs text-amber-600 dark:text-amber-500 truncate"
                            data-testid="share-has-work"
                            title={t('shareDialog.hasWorkNoteTitle')}
                          >
                            {t('shareDialog.hasWorkNote')}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {m.pending && m.registered !== false && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleConfirmAccount(m)}
                          disabled={f.busy}
                          className="h-8 px-2 text-xs"
                          title={t('shareDialog.confirmAccountTitle')}
                          data-testid="share-confirm-account"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          {t('shareDialog.confirmAccount')}
                        </Button>
                      )}
                      {m.pending && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleReinvite(m)}
                          disabled={f.busy}
                          className="shrink-0 h-8 w-8 text-muted-foreground"
                          title={t('shareDialog.reinviteTitle')}
                          aria-label={t('shareDialog.reinviteTitle')}
                          data-testid="share-reinvite"
                        >
                          <MailCheck className="w-4 h-4" />
                        </Button>
                      )}
                      <div className="flex items-center rounded-md border overflow-hidden">
                        <button
                          onClick={() => handlePermissionChange(m.email, 'read')}
                          disabled={f.busy}
                          className={`flex items-center gap-1 px-2 py-1 text-xs font-medium transition-colors ${
                            m.permission === 'read' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent'
                          }`}
                          title={t('shareDialog.permReadTitle')}
                        >
                          <Eye className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() => handlePermissionChange(m.email, 'work')}
                          disabled={f.busy}
                          className={`flex items-center gap-1 px-2 py-1 text-xs font-medium transition-colors ${
                            m.permission === 'work' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent'
                          }`}
                          title={t('shareDialog.permWorkTitle')}
                        >
                          <UserCheck className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() => handlePermissionChange(m.email, 'edit')}
                          disabled={f.busy}
                          className={`flex items-center gap-1 px-2 py-1 text-xs font-medium transition-colors ${
                            m.permission === 'edit' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent'
                          }`}
                          title={t('shareDialog.permEditTitle')}
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleUnshare(m)}
                        disabled={f.busy}
                        className="shrink-0 h-8 w-8 text-muted-foreground hover:text-destructive"
                        title={t('shareDialog.removeTitle')}
                        aria-label={t('shareDialog.removeTitle')}
                        data-testid="share-remove"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {teamWorkers.length > 0 && (
              <div className="pt-2" data-testid="share-team-workers">
                <p className="text-sm font-medium text-muted-foreground">
                  {t('shareDialog.teamWorkersHeader')}
                </p>
                <p className="text-xs text-muted-foreground mb-1.5">{t('shareDialog.teamWorkersDesc')}</p>
                <div className="space-y-1.5 max-h-32 overflow-y-auto">
                  {teamWorkers.map((m) => (
                    <div key={m.email} className="flex items-center gap-2 px-3 py-2 rounded-lg border bg-card">
                      <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                        <UserCheck className="w-4 h-4 text-primary" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{memberLabel(m) || m.email}</p>
                        {memberLabel(m) !== m.email && (
                          <p className="text-xs text-muted-foreground truncate">{m.email}</p>
                        )}
                        <p className="text-xs text-amber-600 dark:text-amber-500 truncate">{t('shareDialog.hasWorkNote')}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {isOwner && (
          <div className="space-y-2 pt-2 border-t">
            <div className="p-3 rounded-lg border space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 shrink-0 text-muted-foreground" />
                  <div>
                    <Label className="cursor-pointer">{t('shareDialog.teamLabel')}</Label>
                    <p className="text-xs text-muted-foreground mt-0.5">{t('shareDialog.teamDesc')}</p>
                  </div>
                </div>
                <Switch
                  checked={!!teamAccess}
                  onCheckedChange={(v) => handleTeamAccess(v ? 'read' : '')}
                  disabled={f.busy}
                />
              </div>
              {teamAccess && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleTeamAccess('read')}
                    className={`flex-1 flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg border-2 text-xs font-medium transition-all ${
                      teamAccess === 'read' ? 'border-primary bg-primary/5' : 'border-border hover:bg-accent'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" /> {t('shareDialog.permRead')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTeamAccess('edit')}
                    className={`flex-1 flex items-center justify-center gap-2 px-3 py-1.5 rounded-lg border-2 text-xs font-medium transition-all ${
                      teamAccess === 'edit' ? 'border-primary bg-primary/5' : 'border-border hover:bg-accent'
                    }`}
                  >
                    <Pencil className="w-3.5 h-3.5" /> {t('shareDialog.permEdit')}
                  </button>
                </div>
              )}
            </div>
            <div className="flex items-center justify-between p-3 rounded-lg border">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 shrink-0 text-muted-foreground" />
                <div>
                  <Label className="cursor-pointer">{t('shareDialog.publicLabel')}</Label>
                  <p className="text-xs text-muted-foreground mt-0.5">{t('shareDialog.publicDesc')}</p>
                </div>
              </div>
              <Switch checked={isPublic} onCheckedChange={handleTogglePublic} disabled={f.busy} />
            </div>
            {isPublic && (
              <div className="flex gap-2">
                <Input
                  readOnly
                  value={`${serverOrigin()}/map/${mapId}`}
                  className="text-xs"
                  onClick={(e) => e.target.select()}
                />
                <Button variant="outline" size="icon" onClick={handleCopyLink} title={t('shareDialog.copyLink')}>
                  {copied ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
                </Button>
              </div>
            )}
            <TransferSection mapId={mapId} members={orgMembers} me={user?.email} form={f} onDone={afterTransfer} />
          </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('common:actions.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
      <InviteDialog
        open={inviteOpen}
        currentRole={user?.role}
        initialEmail={pozvanka?.email}
        onClose={() => setInviteOpen(false)}
      />
    </Dialog>
  );
}