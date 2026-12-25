import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import TrialBanner from '@/components/shared/TrialBanner';
import DemoBanner from '@/components/shared/DemoBanner';
import UserMenu from '@/components/shared/UserMenu';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { base44 } from '@/api/base44Client';
import OrgLogo from '@/components/shared/OrgLogo';
import { useAuth } from '@/lib/AuthContext';
import ThemeToggle from '@/components/ThemeToggle';
import NotificationBell from '@/components/shared/NotificationBell';
import TimerWidget from '@/components/shared/TimerWidget';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Layers, Bot, Files } from 'lucide-react';
// the level switch (Dec 2026): the menu is a lazy chunk of the Everyday view
const LevelSwitch = lazy(() => import('@/base/LevelSwitch'));
import { useAsistent } from '@/lib/AsistentContext';
import { useAiModes, stavAsistenta } from '@/hooks/useAiEnabled';
import { useOhlasSpodekHlavicky } from '@/hooks/useSpodekHlavicky';

// Jednotná hlavička přihlášené aplikace (Home i Úkoly) — stejné logo, navigace
// a uživatelské menu všude, ať přepínání stránek nepůsobí jako „přeneslo mě to jinam".
// Editor mapy má vlastní specializovanou lištu, ten sem nepatří — sdílí ale
// nabídku pod panáčkem (components/shared/UserMenu.jsx), aby uživatel hledal
// účet, vzhled a jazyk všude na stejném místě (reklamace z bety 12. 8. 2026).
// NAV je uvnitř komponenty, aby se štítky vyhodnotily při každém renderu
// (jazyk se přepíná za běhu).

export default function AppHeader({ active, backTo, actions, org: orgProp, onInvited }) {
  const { t, i18n } = useTranslation('nav');
  const { t: tLite } = useTranslation('lite');
  const [levelAnchor, setLevelAnchor] = useState(null);
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const asistent = useAsistent();
  const ai = useAiModes();
  // asistent je vidět i bez fungující AI (historie, Dokumenty, relax) — 19. 10. 2026; ve výpadku tečka + jiný popisek
  const stavAs = stavAsistenta(ai);
  const popisAs = stavAs === 'vypadek' ? t(ai.hosted ? 'nav.aiChatVypadek' : 'nav.aiChatVlastniVypadek') : t('nav.aiChat');
  const NAV = [
    { key: 'projects', label: t('nav.projects'), to: '/' },
    { key: 'tasks', label: t('nav.tasks'), to: '/tasks' },
    // „Kalendář" — týmový kalendář (sdílené kalendáře, zasedačky, nepřítomnosti) jako vlastní
    // stránka pro všechny role. Druhá vědomá výjimka z anti-bloat pravidla „žádná nová trvalá
    // položka v navigaci" rozhodnutím majitele produktu (Richard 14. 10. 2026).
    { key: 'kalendar', label: t('nav.kalendar'), to: '/kalendar' },
    // „Moje mapa“ z lišty pryč (Richard 25. 10. 2026) — stránka /my-map zůstává, vede na ni odkaz z Mého dne
    // „Organizace" — pohled shora, jen admin a manažer. Vědomé prolomení
    // anti-bloat pravidla „žádná nová trvalá položka v navigaci" rozhodnutím
    // majitele produktu (Richard 25. 8. 2026). Člen položku nevidí; v lite není.
    ...((user?.role === 'admin' || user?.role === 'manager')
      ? [{ key: 'organizace', label: t('nav.organizace'), to: '/organizace' }] : []),
    { key: 'templates', label: t('nav.templates'), to: '/?view=templates' },
  ];
  const [orgOwn, setOrgOwn] = useState(null);
  const obal = useRef(null);
  useOhlasSpodekHlavicky(obal);
  const org = orgProp !== undefined ? orgProp : orgOwn;

  useEffect(() => {
    if (orgProp === undefined) base44.org.get().then(setOrgOwn).catch(() => {});
  }, [orgProp]);

  // Ukotvená lišta (Richard 27. 10. 2026: „ať je v celé aplikaci ukotvení horní lišty s panáčkem a zvonečkem,
  // ať pořád máš notifikace a víš, kde jsi“): obal je sticky přes celou šířku okna — odsun obsahu o otevřený
  // panel asistenta (AsistentHost) si bere záporným okrajem zpět, panel začíná POD lištou (useSpodekHlavicky).
  // The wrapper must paint a background (`kb-bar`, styles/components.css — glass over the page, the solid card
  // colour where the browser has no blur or the person asked for less transparency): the trial strip
  // is translucent and the page would show through it while scrolling. The <header> inside paints none of its own.
  return (
    <div ref={obal} className="sticky top-0 z-30 kb-bar transition-[margin]" style={asistent.odsun ? (asistent.side === 'left' ? { marginLeft: -asistent.odsun } : { marginRight: -asistent.odsun }) : undefined} data-app-header-obal>
    {/* Pruh o zkušební době patří NAD hlavičku, ať ho vidí každá stránka
        s AppHeaderem — jinak by se musel opakovat na pěti místech. */}
    <TrialBanner />
    <DemoBanner />
    <header className="border-b" data-app-header>
      {/* Lišta využívá CELOU šířku okna, stejně jako lišta editoru mapy (px-3 sm:px-4, bez max-w):
          Richard 27. 10. 2026 „líbí se mi víc využití plného prostoru, panáček vpravo jako v mapě“.
          Obsah stránek pod ní má dál PAGE_CONTAINER — jen lišta jede od kraje ke kraji. */}
      <div className="min-h-14 sm:h-14 flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-2 gap-y-1.5 px-3 sm:px-4 py-1.5 sm:py-0">
        <div className="flex items-center gap-2 min-w-0 w-full sm:w-auto">
          {backTo && (
            <Button variant="ghost" size="icon" onClick={() => navigate(backTo)} className="shrink-0" aria-label={t('editor:toolbar.back')}>
              <ArrowLeft className="w-4 h-4" />
            </Button>
          )}
          {/* Logo je zkratka na úvod — klik odkudkoli (mapa, šablony, nastavení…)
              vede na Home (Richard 7. 8. 2026). Přístupné: button s aria-label,
              samotné obrázky zůstávají dekorativní. */}
          <button
            type="button"
            onClick={() => navigate('/')}
            title={t('header.homeLink')}
            aria-label={t('header.homeLink')}
            className="flex items-center shrink-0 rounded-md outline-none hover:opacity-80 transition-opacity focus-visible:ring-2 focus-visible:ring-ring"
          >
            <OrgLogo org={org} />
          </button>
          {/* The name gives way first (shrink): it can be shortened, a link cannot. Before 25 Dec 2026 both shrank
              alike — a long name cost two of the five links at 1280 px and one even at 1536 px. */}
          <h1 className="font-heading text-lg font-bold tracking-tight truncate hidden sm:block shrink-[9999]" title={org?.name || undefined}>
            {/* Dokud si organizace nenastaví vlastní název, stojí tu značka
                produktu — ne popis „Mapa cílů" (Richard 6. 8. 2026). */}
            {org?.name || t('header.defaultTitle')}
          </h1>
          {/* Na úzkém displeji se lišta POSOUVÁ UVNITŘ (swipe), nikdy neroztáhne
              stránku: pátá položka „Organizace" (admin/manažer) se na 390 px
              nevejde a bez toho měla celá aplikace vodorovný posun (nález
              panelu 25. 8. 2026). Posuvník je schovaný, položky se nezalamují. */}
          <nav className="flex items-center gap-1 ml-2 sm:ml-4 self-stretch min-w-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {NAV.map((item) => (
              <button
                key={item.key}
                data-nav={item.key}
                onClick={() => navigate(item.to)}
                className={`px-2 sm:px-2.5 xl:px-3 h-full text-sm font-medium whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                  active === item.key
                    ? 'border-primary text-primary'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </div>
        {/* phone: 4 px gaps and square icons (Assistant, Documents, New project) — with the Documents button the row did not
            fit and squeezed every icon (390 px: 36 → 32 px); Richard 23 Nov 2026: "the assistant can be narrower".
            Below 1320 px Assistant and Documents are icons on a computer too: with the level switch (v1.19.0) the words no
            longer fitted beside the five links and "Templates" was cut in the middle at 1280 px (25 Dec 2026). */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0 w-full sm:w-auto justify-end">
          {actions}
          <TimerWidget />
          {/* AI chat na boku — přepínač; panel sám žije v App.jsx přes všechny stránky */}
          {user && stavAs !== 'skryto' && (
            <Button
              variant={asistent.open ? 'default' : 'outline'}
              // telefon: zvýrazněné jako „+ Nový" (Richard 29. 9. 2026: „nechal bych i toho agenta");
              // stav „otevřeno" tam barva hlásit nemusí, panel překryje celou obrazovku
              className="relative max-[1319px]:w-9 max-[1319px]:px-0 max-sm:bg-primary max-sm:text-primary-foreground max-sm:border-primary max-sm:hover:bg-primary/90 max-sm:hover:text-primary-foreground"
              onClick={() => asistent.setOpen((v) => !v)}
              title={popisAs}
              aria-label={popisAs}
              data-testid="chat-toggle"
              data-stav={stavAs}
            >
              {stavAs === 'vypadek' && <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-500 border-2 border-background" data-testid="chat-toggle-vypadek" aria-hidden="true" />}
              {/* Stejné tlačítko jako v liště editoru (ikona + „Asistent“) — Richard 28. 9. 2026:
                  „v mapě je tlačítko větší a lepší než na home“; na úzkém displeji jen ikona. */}
              <Bot className="w-4 h-4" />
              <span className="hidden min-[1320px]:inline">{t('nav.aiChat')}</span>
            </Button>
          )}
          {/* Documents beside the Assistant (Richard 23 Nov 2026: "one more way in — a button at the top"; before, only a small
              icon in the assistant's header opened them, and with the assistant closed not at all). Same visibility as the
              Assistant — the panel lives beside it. Phone: icon only. */}
          {user && stavAs !== 'skryto' && (
            <Button
              variant={asistent.open && asistent.dokOpen ? 'default' : 'outline'}
              // a square icon like the bell (36 px, not 50) — on a phone the row must fit 320 px
              className="max-[1319px]:w-9 max-[1319px]:px-0"
              onClick={asistent.toggleDocuments}
              title={t('nav.documentsHint')}
              aria-label={t('nav.documents')}
              aria-pressed={!!(asistent.open && asistent.dokOpen)}
              data-testid="lista-dokumenty"
            >
              <Files className="w-4 h-4" />
              <span className="hidden min-[1320px]:inline">{t('nav.documents')}</span>
            </Button>
          )}
          <NotificationBell />
          <ThemeToggle />
          {/* The level switch (Dec 2026) in place of the old button to the simplified view: Focus · Everyday · Full app.
              Visible without opening a menu on every width — nobody is locked in a level (Richard 16 Dec 2026). The
              old reason still holds: on a phone the avatar menu is not where people look for the way out. */}
          {user && (
            <Button
              variant="outline"
              size="icon"
              onClick={(e) => setLevelAnchor(e.currentTarget)}
              title={`${tLite('levels.label')}: ${tLite('levels.full')}`}
              aria-label={`${tLite('levels.label')}: ${tLite('levels.full')}`}
              aria-haspopup="menu"
              data-testid="level-switch"
            >
              <Layers className="w-4 h-4" />
            </Button>
          )}
          {levelAnchor && <Suspense fallback={null}><LevelSwitch anchor={levelAnchor} current="full" onClose={() => setLevelAnchor(null)} /></Suspense>}
          <UserMenu onInvited={onInvited} />
        </div>
      </div>
    </header>
    {/* bar edge glow (16 Nov 2026) — the same accent line + glow as under the map editor's bar; the sticky wrapper positions it */}
    <div aria-hidden="true" data-testid="lista-hrana" className="kb-lista-hrana" />
    </div>
  );
}
