import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Switch } from '@/components/ui/switch';
import { Mail, Info } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { useToast } from '@/components/ui/use-toast';
import { NOTIFY_TYPES, NOTIFY_EMAIL_DEFAULT_ON, notifyMeta } from '@/lib/notifyMeta';
import { useBusy } from '@/hooks/useBusy';

// Nastavení notifikací per uživatel: typ × kanál (v aplikaci / e-mailem).
// Chybějící záznam = in-app zapnuto, e-mail vypnuto (viz helpers.notifyChannels).
// Server preference VYNUCUJE uvnitř notify() a sanitizuje je v users update hooku —
// tenhle panel je jen ovládání, ne bezpečnostní hranice.
export default function NotificationPrefs({ emailEnabled = false }) {
  const { t } = useTranslation('notify');
  const { user, patchUser } = useAuth();
  const { toast } = useToast();
  const [prefs, setPrefs] = useState({});
  const [emailMode, setEmailMode] = useState('');
  // návratové e-maily (žebřík 3/7/14/30 dní bez přihlášení) — stav drží server
  // v users.navrat, klient smí měnit JEN `odhlaseno` (users update hook)
  const [navratOn, setNavratOn] = useState(true);
  // ranní sumář e-mailem (29. 10. 2026): opt-in, mění ho jen vlastník účtu (users update hook)
  const [sumarOn, setSumarOn] = useState(false);
  // weekly overview on Monday morning (9 Dec 2026): on for everybody, the account stores only "turned off"
  const [weeklyOn, setWeeklyOn] = useState(true);
  const [saving, run] = useBusy();

  useEffect(() => {
    setPrefs(user?.notify_prefs || {});
    setEmailMode(user?.notify_email_mode || '');
    setNavratOn(!(user?.navrat && user.navrat.odhlaseno === true));
    setSumarOn(!!user?.sumar_email);
    setWeeklyOn(!user?.weekly_email_off);
  }, [user]);

  const changeWeekly = (on) => run(async () => {
    const prev = weeklyOn;
    setWeeklyOn(on); // optimistic, the same pattern as changeSumar
    try {
      const saved = await base44.entities.User.update(user.id, { weekly_email_off: !on });
      setWeeklyOn(!saved.weekly_email_off);
      patchUser?.({ weekly_email_off: !!saved.weekly_email_off });
      toast({ title: t('prefs.saved') });
    } catch (err) {
      console.error(err);
      setWeeklyOn(prev);
      toast({ title: t('prefs.saveFailed'), variant: 'destructive' });
    }
  });

  const changeSumar = (on) => run(async () => {
    const prev = sumarOn;
    setSumarOn(on); // optimisticky, stejný vzor jako changeNavrat
    try {
      const saved = await base44.entities.User.update(user.id, { sumar_email: on });
      setSumarOn(!!saved.sumar_email);
      patchUser?.({ sumar_email: !!saved.sumar_email });
      toast({ title: t('prefs.saved') });
    } catch (err) {
      console.error(err);
      setSumarOn(prev);
      toast({ title: t('prefs.saveFailed'), variant: 'destructive' });
    }
  });

  const changeNavrat = (on) => run(async () => {
    const prev = navratOn;
    setNavratOn(on); // optimisticky, stejný vzor jako changeMode
    try {
      const saved = await base44.entities.User.update(user.id, { navrat: { odhlaseno: !on } });
      setNavratOn(!(saved.navrat && saved.navrat.odhlaseno === true));
      patchUser?.({ navrat: saved.navrat || null });
      toast({ title: t('prefs.saved') });
    } catch (err) {
      console.error(err);
      setNavratOn(prev);
      toast({ title: t('prefs.saveFailed'), variant: 'destructive' });
    }
  });

  // '' (starý účet bez volby) se chová jako 'instant' — dnešní stav beze změny
  const modeInstant = emailMode === '' || emailMode === 'instant';

  const changeMode = (mode) => run(async () => {
    const prev = emailMode;
    setEmailMode(mode); // optimisticky, stejný vzor jako toggle níže
    try {
      const saved = await base44.entities.User.update(user.id, { notify_email_mode: mode });
      setEmailMode(saved.notify_email_mode || '');
      patchUser?.({ notify_email_mode: saved.notify_email_mode || '' });
      toast({ title: t('prefs.saved') });
    } catch (err) {
      console.error(err);
      setEmailMode(prev);
      toast({ title: t('prefs.saveFailed'), variant: 'destructive' });
    }
  });

  const channelOn = (type, channel) => {
    const p = prefs[type] || {};
    // e-mail: bez uložené volby platí výchozí (u připomínek zapnuto — server stejně)
    return channel === 'in_app' ? p.in_app !== false : (p.email === undefined ? NOTIFY_EMAIL_DEFAULT_ON.includes(type) : p.email === true);
  };

  const toggle = (type, channel, value) => run(async () => {
    const cur = prefs[type] || {};
    const next = {
      ...prefs,
      [type]: {
        in_app: channel === 'in_app' ? value : cur.in_app !== false,
        // druhý kanál zapsat tak, jak ho člověk VIDÍ — přepnutí zvonečku by jinak
        // připomínce tiše vyplo výchozí e-mail (server ukládá email === true)
        email: channel === 'email' ? value : channelOn(type, 'email'),
      },
    };
    setPrefs(next); // optimisticky, ať přepínač nepodskakuje
    try {
      const saved = await base44.entities.User.update(user.id, { notify_prefs: next });
      // hodnota ze serveru PO sanitizaci (users update hook) je zdroj pravdy
      setPrefs(saved.notify_prefs || {});
      patchUser?.({ notify_prefs: saved.notify_prefs || {} });
      // Přepnutí je tichá změna — bez potvrzení člověk neví, jestli se uložila,
      // a přestane nastavení věřit. Klik-test 27. 7. 2026: klíč `prefs.saved`
      // existoval v cs i en, ale nikdo ho nevolal.
      toast({ title: t('prefs.saved') });
    } catch (err) {
      console.error(err);
      setPrefs(prefs); // vrátit zpět, server hodnotu nepřijal
      toast({ title: t('prefs.saveFailed'), variant: 'destructive' });
    }
  });

  return (
    <div className="rounded-xl border bg-card">
      <div className="px-4 py-3 border-b">
        <h2 className="font-heading text-sm font-semibold">{t('prefs.title')}</h2>
        <p className="text-xs text-muted-foreground mt-0.5">{t('prefs.description')}</p>
      </div>

      {!emailEnabled && (
        <p className="flex items-start gap-2 px-4 py-2.5 text-xs text-muted-foreground bg-secondary/40 border-b">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          {t('prefs.emailDisabled')}
        </p>
      )}

      {emailEnabled && (
        <fieldset className="px-4 py-3 border-b" data-email-mode>
          <legend className="sr-only">{t('prefs.emailModeTitle')}</legend>
          <p className="text-sm font-medium">{t('prefs.emailModeTitle')}</p>
          <p className="text-xs text-muted-foreground mt-0.5 mb-2">{t('prefs.emailModeDesc')}</p>
          <div className="space-y-1.5">
            {[
              { value: '', label: t('prefs.emailModeInstant'), desc: t('prefs.emailModeInstantDesc'), checked: modeInstant },
              { value: 'digest', label: t('prefs.emailModeDigest'), desc: t('prefs.emailModeDigestDesc'), checked: emailMode === 'digest' },
              { value: 'none', label: t('prefs.emailModeNone'), desc: t('prefs.emailModeNoneDesc'), checked: emailMode === 'none' },
            ].map((o) => (
              <label key={o.value || 'instant'} className="flex items-start gap-2.5 cursor-pointer rounded-md px-2 py-1.5 hover:bg-secondary/40">
                <input
                  type="radio"
                  name="notify-email-mode"
                  value={o.value}
                  checked={o.checked}
                  disabled={saving}
                  onChange={() => changeMode(o.value)}
                  className="mt-0.5 accent-primary"
                />
                <span className="min-w-0">
                  <span className="block text-sm leading-tight">{o.label}</span>
                  <span className="block text-xs text-muted-foreground">{o.desc}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {emailEnabled && emailMode !== 'none' && (
        <div className="flex items-start justify-between gap-4 px-4 py-3 border-b" data-navrat-maily>
          <span className="min-w-0">
            <span className="block text-sm font-medium">{t('prefs.navratTitle')}</span>
            <span className="block text-xs text-muted-foreground mt-0.5">{t('prefs.navratDesc')}</span>
          </span>
          <Switch
            checked={navratOn}
            disabled={saving}
            onCheckedChange={changeNavrat}
            aria-label={t('prefs.navratTitle')}
            data-testid="navrat-maily-switch"
          />
        </div>
      )}

      {emailEnabled && emailMode !== 'none' && (
        <div className="flex items-start justify-between gap-4 px-4 py-3 border-b" data-sumar-email>
          <span className="min-w-0">
            <span className="block text-sm font-medium">{t('prefs.sumarTitle')}</span>
            <span className="block text-xs text-muted-foreground mt-0.5">{t('prefs.sumarDesc')}</span>
          </span>
          <Switch
            checked={sumarOn}
            disabled={saving}
            onCheckedChange={changeSumar}
            aria-label={t('prefs.sumarTitle')}
            data-testid="sumar-email-switch"
          />
        </div>
      )}

      {emailEnabled && emailMode !== 'none' && (
        <div className="flex items-start justify-between gap-4 px-4 py-3 border-b" data-weekly-email>
          <span className="min-w-0">
            <span className="block text-sm font-medium">{t('prefs.weeklyTitle')}</span>
            <span className="block text-xs text-muted-foreground mt-0.5">{t('prefs.weeklyDesc')}</span>
          </span>
          <Switch
            checked={weeklyOn}
            disabled={saving}
            onCheckedChange={changeWeekly}
            aria-label={t('prefs.weeklyTitle')}
            data-testid="weekly-email-switch"
          />
        </div>
      )}

      <div className="hidden sm:grid grid-cols-[1fr_auto_auto] gap-4 px-4 py-2 border-b text-2xs uppercase tracking-wide text-muted-foreground font-medium">
        <span>{t('prefs.colType')}</span>
        <span className="w-20 text-center">{t('prefs.colInApp')}</span>
        <span className="w-20 text-center">{t('prefs.colEmail')}</span>
      </div>

      <div className="divide-y">
        {NOTIFY_TYPES.map((type) => {
          const { icon: Icon, className } = notifyMeta(type);
          return (
            <div key={type} className="grid grid-cols-[1fr_auto_auto] gap-4 items-center px-4 py-2.5">
              <span className="flex items-center gap-2 text-sm min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${className}`} />
                <span className="truncate">{t(`type.${type}`)}</span>
              </span>
              <span className="w-20 flex justify-center">
                <Switch
                  checked={channelOn(type, 'in_app')}
                  disabled={saving}
                  onCheckedChange={(v) => toggle(type, 'in_app', v)}
                  aria-label={`${t(`type.${type}`)} — ${t('prefs.colInApp')}`}
                />
              </span>
              <span className="w-20 flex justify-center">
                {emailEnabled && modeInstant ? (
                  <Switch
                    checked={channelOn(type, 'email')}
                    disabled={saving}
                    onCheckedChange={(v) => toggle(type, 'email', v)}
                    aria-label={`${t(`type.${type}`)} — ${t('prefs.colEmail')}`}
                  />
                ) : (
                  // per-typ zaškrtnutí platí jen v režimu Hned — v souhrnu/nic
                  // by přepínač lhal (server ho stejně přebije, notifyChannels)
                  <Mail className="w-4 h-4 text-muted-foreground/40" title={t(emailEnabled ? 'prefs.emailModeOverridden' : 'prefs.emailDisabled')} />
                )}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
