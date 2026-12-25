// ZJEDNODUŠENÝ (light) REŽIM — „co mám dělat" a „co jsem zadal", nic víc.
//
// Není to responzivní varianta plné appky, je to JINÝ PRODUKT nad stejnými daty.
// Kdo práci řídí, vidí mapu; kdo ji vykonává, vidí seznam. Proto se lite režim
// od plného liší tím, co v něm CHYBÍ: žádný editor mapy, sdílení, nastavení AI,
// API klíče, registr agentů, správa uživatelů, šablony, klienti, měření času,
// archiv ani export. Nic z toho tu není nedodělek — je to záměr.
//
// ⚠️ TVRDÁ PODMÍNKA: tenhle strom NESMÍ importovat ReactFlow ani @radix-ui/*.
// Celý smysl lite režimu je malý balík pro telefon (změřeno 4. 10. 2026 bez SW
// cache, 1,6 Mb/s, bez komprese: první načtení lite 4,2 s, plné appky 11,5 s —
// viz product/tests/scale-limits.js; za komprimující proxy zhruba třetina).
// Hlídá to product/tests/lite-bundle.js; když sáhnete po hotové komponentě
// z components/ui/, ověřte si, co za sebou táhne.
import { notifyFailureRetry } from '@/lib/notifyFailure';
import { notifyUndo } from '@/lib/undoNotice';
import { useState, useEffect, useCallback, lazy, Suspense } from 'react';
import { Routes, Route, NavLink, Navigate, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Sun, Moon, Send, Bell, Plus, ExternalLink, Palette, ArrowDown, X, Bot, CalendarDays } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { fetchMyDay } from '@/api/myDay';
import { useTodayKey } from '@/hooks/useTodayKey';
import { BUILTIN_SKINS, DEFAULT_SKIN_ID, getBuiltinSkin, skinDne, ROTACE_ID } from '@/lib/skins';
import { validateSkin } from '@/lib/skinValidator';
import { setSkin, setTheme, effectiveTheme, hlidejRotaci } from '@/lib/theme';
import { useAsistent } from '@/lib/AsistentContext';
import { useAiModes, stavAsistenta } from '@/hooks/useAiEnabled';
import { useKbConfig } from '@/hooks/useKbConfig';
import { lockOf } from '@/hooks/useWriteLock';
import LiteList from './LiteList';
import SkinPattern from '@/components/shared/SkinPattern';
import LiteNotifications from './LiteNotifications';
import LiteQuickAdd from './LiteQuickAdd';
import LiteKalendar from './LiteKalendar';
import { saveAccountPref, revertSkin } from '@/lib/accountPref';
import { base44 } from '@/api/base44Client';
import { listAllPages } from '@/lib/listAll';
import { projectLevel } from '@/lib/permissions';
import { useLiveReload } from '@/hooks/useLiveReload';
// public demo bar: a lazy chunk, fetched only on the demo instance (lite-bundle.js budget)
const DemoBanner = lazy(() => import('@/components/shared/DemoBanner'));

const NAV = [
  { to: '/lite', end: true, key: 'today', icon: Sun },
  { to: '/lite/delegated', key: 'delegated', icon: Send },
  // týmový kalendář (14. 10. 2026): agenda 7 dní jen ke čtení — firemní akce, rezervace, kdo je pryč
  { to: '/lite/kalendar', key: 'calendar', icon: CalendarDays },
  { to: '/lite/inbox', key: 'notifications', icon: Bell },
];

// the two buttons of the bar at the bottom (Expert | Everyday) — one look
const BAR_BTN = 'px-4 py-3 text-sm font-medium text-foreground hover:bg-secondary';

export default function LiteApp() {
  const [napovedaSkryta, setNapovedaSkryta] = useState(() => {
    try { return localStorage.getItem('kb-lite-skin-hint') === '1'; } catch (e) { return false; }
  });
  const { t } = useTranslation('lite');
  const { t: tCommon } = useTranslation('common');
  const { t: tNav } = useTranslation('nav'); // „Asistent" = tentýž nápis jako v hlavičce plné appky (nav je v hlavním balíku)
  const { user, patchUser } = useAuth();
  // Asistent i v lite (Richard 4. 10. 2026). Tlačítko podle stavAsistenta — i při výpadku AI / bez AI (19. 10. 2026);
  // /api/kb/config se na /lite volá už kvůli skinu, takže žádný požadavek navíc. Panel sám je
  // líný chunk a stáhne se až po klepnutí — proto se tu nic z components/asistent NEimportuje.
  const asistent = useAsistent();
  const ai = useAiModes();
  const stavAs = stavAsistenta(ai);
  const popisAs = stavAs === 'vypadek' ? tNav(ai.hosted ? 'nav.aiChatVypadek' : 'nav.aiChatVlastniVypadek') : tNav('nav.aiChat');
  const navigate = useNavigate();
  const [day, setDay] = useState(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);

  // A locked instance (trial or subscription over) refuses every write. The full app explains it with a red
  // strip in its header; lite had none, so a member working only here saw actions fail without a reason
  // (code analysis 4, F4-08). Only the "it is over" state — the countdown stays in the full app. Plain markup:
  // the full TrialBanner pulls in the data export, which does not belong in the lite bundle.
  const { config } = useKbConfig(); // no config → no strip
  const zamceno = lockOf(config);
  const demo = !!config?.demo;

  // My access level in every project — ONE request for the whole screen, not one per row. The
  // rows grey what the level does not allow and say why after a tap (lib/permissions.js; x7-1).
  // Until it arrives (or when it fails) nothing is greyed, as before.
  const [levels, setLevels] = useState({});
  const userId = user?.id || '';
  const userEmail = user?.email || '';
  useEffect(() => {
    if (!userEmail) return undefined;
    let alive = true;
    listAllPages(base44.entities.GoalMap, '-updated_date,id', 200, {
      rawFilter: 'archived != true',
      fields: 'id,owner,owner_email,shared_with,shared_with_edit,shared_with_work,team_access',
    })
      .then((list) => { if (alive) setLevels(Object.fromEntries((list || []).map((m) => [m.id, projectLevel(m, { id: userId, email: userEmail })]))); })
      .catch(() => { /* without the levels the rows behave as before */ });
    return () => { alive = false; };
  }, [userId, userEmail]);
  // every row of "today" is my own work (the server builds the list that way)
  const accessOf = useCallback((item) => ({ level: levels[item.mapId] || 'owner', mine: true, locked: zamceno }), [levels, zamceno]);

  const reload = useCallback(() => {
    if (!user?.email) return;
    fetchMyDay()
      .then((d) => { setDay(d); setFailed(false); })
      .catch(() => setFailed(true));
  }, [user]);
  // re-read when the DAY changes under an open page — the phone left on overnight showed yesterday (x10-2)
  const dayKey = useTodayKey();
  useEffect(() => { reload(); }, [reload, dayKey]);
  // a changed map, the return to the tab, the phone waking up → a fresh "My day"
  useLiveReload(reload);

  // Na dotyku se akce provede a řádek jen zmizí — bez potvrzení člověk neví,
  // CO se stalo (Richard 27. 7. 2026: „připnutí na mobilu nic nepíše").
  const changed = useCallback((res, note, undo, name) => {
    if (note) notifyUndo(note, undo, { description: name, after: reload });
    reload();
  }, [reload]);

  // Neúspěch se nesmí spolknout. Řádek by se po reloadu vrátil do původního
  // stavu a vypadalo by to, že akce prostě „nezabrala" — přesně ten tichý
  // neúspěch, kvůli kterému lidi nástroji přestanou věřit.
  const failedAction = useCallback((err, retry) => {
    // the same conversion as everywhere (api/pb.js): what happened + "Try again" where it can help
    notifyFailureRetry(tCommon('rowActions.failed'), err, retry);
    reload();
  }, [reload, tCommon]);

  // Three levels (Dec 2026): leaving Focus returns to the level of the account — Everyday for an account that
  // chose it, otherwise the full app exactly as before (the choice is remembered — nobody is locked in here).
  // "Open the full app" keeps its old meaning (this device) for an account that never chose a level — other
  // devices of existing accounts behave as before; from Everyday it is a choice of the account.
  // lib/uiLevel.js comes with the press (a chunk of its own — the lite bundle has no room for it).
  const inBase = user?.ui_level === 'base';
  const level = (pick) => import('@/lib/uiLevel').then((m) => navigate(pick(m)));
  const toFull = () => level((m) => m.leaveFocus(user, patchUser));
  const toFullApp = () => level((m) => (inBase ? m.switchLevel('full', user, patchUser) : m.leaveFocus(user, patchUser)));
  // the full app's side panel (saved open) does not come along to Everyday (Richard 24 Dec 2026)
  const toBase = () => { asistent.setOpen(false); level((m) => m.switchLevel('base', user, patchUser)); };

  // Tmavý/světlý režim i v lite — na mobilu jinak nešel přepnout vůbec
  // (ThemeToggle je jen v hlavičce plné verze; Richardův nález 30. 7.).
  const [themeNow, setThemeNow] = useState(effectiveTheme());
  const toggleTheme = () => {
    const next = themeNow === 'dark' ? 'light' : 'dark';
    setTheme(next);
    setThemeNow(next);
  };

  // Skin: nativní <select>, NE shadcn Select — Radix by rozbil lite-bundle.js.
  // Import/export vlastního skinu je práce pro plnou verzi; tady se dá vybrat
  // vestavěný (a „Vlastní", pokud už ho účet má z plné verze).
  const hasCustomSkin = validateSkin(user?.skin_custom).ok;
  // „rotace“ = každý den jiný vestavěný skin (29. 10. 2026, stejné pole účtu jako dialog plné verze)
  const changeSkin = (ev) => {
    const id = ev.target.value;
    const rotace = id === ROTACE_ID;
    const skin = rotace ? skinDne() : id === 'custom' ? validateSkin(user?.skin_custom).clean : getBuiltinSkin(id);
    if (!skin) return;
    setSkin(skin);
    hlidejRotaci(rotace ? { skin_rotace: true } : null);
    if (user?.id) {
      const pole = rotace ? { skin_rotace: true } : { skin_id: id, skin_rotace: false };
      const prev = user;
      saveAccountPref(user.id, pole, () => revertSkin(prev, patchUser));
      patchUser(pole);
    }
  };

  return (
    // ⚠️ pb-32, ne pb-20. Spodní lišta je pevná a od 6. 8. 2026 pod ní přibyl
    // obsah (úvodní mapa prodloužila stránku, nápověda se šipkou k tomu),
    // takže se přepínač režimu a vzhledu dostal ZA okraj obrazovky — na
    // telefonu na něj v základní poloze nešlo kliknout. Naměřeno: tlačítko
    // y=840..868 při výšce okna 844. (Nález kontrolního panelu 6. 8. 2026.)
    <div className="min-h-screen kb-page text-foreground pb-32">
      <SkinPattern position="fixed inset-x-0 bottom-14" />
      {/* JEDNA hlavička pro všechny tři obrazovky (4. 10. 2026). Logo = zkratka domů
          (Richard 6.–7. 8. 2026: „v lite není logo vůbec a to je taky škoda"; světlá a tmavá
          verze, kolečko s hadem má natvrdo tmavé pozadí). Vpravo cesta do celé aplikace —
          dole za seznamem ji na telefonu nikdo nenašel a nápis „plná verze" si jeden uživatel
          vyložil jako nákup placené verze (ceník má tarif „Cloud Start"), proto „Celá aplikace".
          Prosté <button>, ne shadcn — Radix by rozbil lite-bundle.js. */}
      {/* public demo: the same bar as in the full app (plain markup, no Radix) */}
      {demo && <Suspense fallback={null}><DemoBanner /></Suspense>}
      <header className="max-w-xl mx-auto px-4 pt-4 pb-1 flex items-center gap-2" data-testid="lite-hlavicka">
        <button
          type="button"
          onClick={() => navigate('/lite')}
          title={t('homeLink')}
          aria-label={t('homeLink')}
          className="kb-tap-area mr-auto flex items-center rounded-md outline-none hover:opacity-80 transition-opacity focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex items-center" aria-hidden="true">
            <img src="/znak-tmavy.webp" alt="" width="525" height="320"
                 className="hidden dark:block h-6 w-auto" />
            <img src="/znak-svetly.webp" alt="" width="493" height="320"
                 className="dark:hidden h-6 w-auto" />
          </span>
        </button>
        {stavAs !== 'skryto' && (
          <button
            type="button"
            onClick={() => asistent.setLiteOpen(true)}
            title={popisAs}
            aria-label={popisAs}
            data-testid="lite-asistent"
            data-stav={stavAs}
            className="kb-tap-area relative inline-flex items-center gap-1.5 rounded-md border border-primary bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground shadow-sm hover:bg-primary/90"
          >
            {stavAs === 'vypadek' && <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-500 border-2 border-background" data-testid="lite-asistent-vypadek" aria-hidden="true" />}
            <Bot className="w-4 h-4" /> {tNav('nav.aiChat')}
          </button>
        )}
        <button
          type="button"
          onClick={toFull}
          title={t('switch.hint')}
          data-testid="lite-to-full-top"
          className="kb-tap-area inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground shadow-sm hover:bg-secondary"
        >
          <ExternalLink className="w-4 h-4" /> {inBase ? t('levels.backToBase') : t('switch.toFullShort')}
        </button>
      </header>
      {zamceno && (
        <div role="status" data-testid="lite-zamceno" className="max-w-xl mx-auto mx-4 px-4 py-2 text-sm font-medium border-y bg-red-50 border-red-200 text-red-900 dark:bg-red-950/40 dark:border-red-900 dark:text-red-200">
          {tCommon(zamceno)}
        </div>
      )}
      <Routes>
        <Route index element={
          <LiteList kind="today" day={day} failed={failed} onReload={reload} onChanged={changed} onFailed={failedAction} accessOf={accessOf} />
        } />
        <Route path="delegated" element={
          <LiteList kind="delegated" day={day} failed={failed} onReload={reload} onChanged={changed} onFailed={failedAction} />
        } />
        <Route path="kalendar" element={<LiteKalendar />} />
        <Route path="inbox" element={<LiteNotifications />} />
        <Route path="*" element={<Navigate to="/lite" replace />} />
      </Routes>

      <div className="max-w-xl mx-auto px-4">
        {/* Přepnutí do celé aplikace musí být VIDĚT jako tlačítko, ne šedý text —
            pro spoustu lidí je tohle první obrazovka a mysleli by si, že
            zjednodušený seznam je celá aplikace (Richard 6. 8. 2026 večer).
            Zůstává i po přidání tlačítka do hlavičky: pod dlouhým seznamem je
            po ruce, hlavička už odrolovala. */}
        {/* Three levels (Dec 2026): Everyday sits IN the same bar, joined without a gap — a second button under it
            took the empty place below, and a finger closing a menu there opened Everyday (ui-layers-close.js) */}
        <div className="mt-6 flex rounded-lg border border-border bg-card shadow-sm overflow-hidden">
          <button onClick={toFullApp} className={`flex-1 inline-flex items-center justify-center gap-2 ${BAR_BTN}`}>
            <ExternalLink className="w-4 h-4 shrink-0" /> {t('switch.toFull')}
          </button>
          <button onClick={toBase} data-testid="lite-to-base" className={`border-l border-border ${BAR_BTN}`}>
            {t('levels.base')}
          </button>
        </div>
        <p className="text-center text-xs text-muted-foreground pt-2 pb-4">{t('switch.hint')}</p>
        {/* Ukazatel na přepínač vzhledu. Po prvním přihlášení je obrazovka
            prázdná a není čím začít — Richard 6. 8. 2026: „bylo by fajn dát
            šipku, která jde zavřít: zde si změníš svůj vzhled… tím by se mělo
            začít." Zavření si pamatujeme, podruhé už neotravuje. */}
        {!napovedaSkryta && (
          <div className="flex items-start justify-center gap-2 text-xs text-muted-foreground pb-1">
            <span className="text-center">{t('skins.hint')}</span>
            <button
              type="button"
              onClick={() => { try { localStorage.setItem('kb-lite-skin-hint', '1'); } catch (e) { /* soukromý režim */ } setNapovedaSkryta(true); }}
              title={t('skins.hintClose')}
              aria-label={t('skins.hintClose')}
              className="kb-tap-area shrink-0 -mt-0.5 p-1 rounded hover:text-foreground"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {!napovedaSkryta && (
          <div className="flex justify-center text-muted-foreground pb-0.5" aria-hidden="true">
            <ArrowDown className="w-4 h-4 animate-bounce" />
          </div>
        )}
        {/* Přepínač režimu VLEVO vedle palety — vpravo je plovoucí „+" a hrozil
            klik omylem (Richard 30. 7.). */}
        <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground pb-6">
          <button
            type="button"
            data-theme-toggle-lite
            onClick={toggleTheme}
            title={themeNow === 'dark' ? t('skins.toLight') : t('skins.toDark')}
            aria-label={themeNow === 'dark' ? t('skins.toLight') : t('skins.toDark')}
            className="kb-tap border rounded-md bg-card text-foreground px-2 py-1.5"
          >
            {themeNow === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
          {/* min-w-0: a long name of the look ("A different one every day") made the page wider than a 320 px phone */}
          <label className="flex min-w-0 items-center gap-2">
            <Palette className="w-3.5 h-3.5" /> {t('skins.label')}
            <select
              data-skin-select
              value={user?.skin_rotace ? ROTACE_ID : (user?.skin_id || DEFAULT_SKIN_ID)}
              onChange={changeSkin}
              className="kb-tap min-w-0 border rounded-md bg-card text-foreground text-xs px-2 py-1.5"
            >
              <option value={ROTACE_ID}>{t('skins.rotace')}</option>
              {BUILTIN_SKINS.map((s) => (
                <option key={s.id} value={s.id}>{tCommon(`skins.${s.id}`)}</option>
              ))}
              {hasCustomSkin && <option value="custom">{t('skins.custom')}</option>}
            </select>
          </label>
        </div>
      </div>

      <button
        onClick={() => setAdding(true)}
        aria-label={t('add.title')}
        data-testid="lite-pridat"
        className="fixed right-4 bottom-20 z-30 w-14 h-14 rounded-full bg-primary text-primary-foreground shadow-lg flex items-center justify-center active:scale-95 transition-transform"
      >
        <Plus className="w-6 h-6" />
      </button>
      {adding && <LiteQuickAdd onClose={() => setAdding(false)} onAdded={() => { setAdding(false); reload(); }} />}

      <nav className="fixed bottom-0 inset-x-0 z-20 border-t bg-card">
        <div className="max-w-xl mx-auto grid grid-cols-4">
          {NAV.map((n) => (
            <NavLink
              key={n.key}
              to={n.to}
              end={n.end}
              className={({ isActive }) =>
                `flex flex-col items-center gap-1 py-2.5 text-2xs font-medium ${isActive ? 'text-primary' : 'text-muted-foreground'}`}
            >
              <n.icon className="w-5 h-5" />
              {t(`nav.${n.key}`)}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
