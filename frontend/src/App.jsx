import { Suspense, lazy, useEffect, useRef } from 'react';
import { Toaster } from "@/components/ui/toaster"
import AppDialogs from "@/components/shared/AppDialogsHost"
import { Route, Routes, Navigate } from 'react-router-dom';
// BrowserRouter + the page change inside a View Transition (lib/KbRouter.jsx)
import Router from '@/lib/KbRouter';
import PageNotFound from './lib/PageNotFound';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import PurposeGate from '@/components/shared/PurposeGate';
import AgentSetupGate from '@/components/shared/AgentSetupGate';
import { TimerProvider } from '@/lib/TimerContext';
import { useTranslation } from 'react-i18next';
import ErrorBoundary from '@/components/ErrorBoundary';
import ScrollToTop from './components/ScrollToTop';
import DocumentTitle from '@/components/shared/DocumentTitle';
import ProtectedRoute, { PageSpinner as Spinner } from '@/components/ProtectedRoute';
import { resolveLevel } from '@/lib/liteMode';
// a visit to the full app from Everyday (lib/uiLevel.js BASE_VISIT_KEY) — read here without importing uiLevel: every
// byte of App.jsx is in the lite bundle (tests/lite-bundle.js)
const visitFromBase = () => { try { return !!sessionStorage.getItem('kb-base-visit'); } catch { return false; } };
// Přihlašovací stránky zůstávají v hlavním balíku — jsou to první obrazovky,
// které nový člověk uvidí, a lazy chunk by tam přidal jen prodlevu navíc.
import Login from './pages/Login';
import Register from './pages/Register';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import NativeOnboarding from './components/NativeOnboarding';
import { isNativeShell } from '@/lib/nativeShell';
import { getServerUrl } from '@/lib/serverUrl';
import { AsistentProvider, useAsistent } from '@/lib/AsistentContext';
import { useLocation } from 'react-router-dom';

// Stránky se načítají AŽ KDYŽ jsou potřeba. Bez toho by si telefon
// v zjednodušeném (lite) režimu stáhl i mapový editor s ReactFlow a všechny
// dialogy plné verze — a právě objem prvního načtení je změřená bolest
// (1,6 Mb/s bez cache a bez komprese: lite 4,2 s, plná appka 11,5 s, měřeno
// 4. 10. 2026, viz product/tests/scale-limits.js).
const Home = lazy(() => import('./pages/Home'));
// public demo entry (KB_DEMO=1) — a lazy chunk: only the demo instance ever opens it (lite-bundle.js budget)
const DemoEnter = lazy(() => import('./pages/DemoEnter'));
const OAuthAuthorize = lazy(() => import('./pages/OAuthAuthorize'));
const GoalMapEditor = lazy(() => import('./pages/GoalMapEditor'));
const Tasks = lazy(() => import('./pages/Tasks'));
const Archive = lazy(() => import('./pages/Archive'));
const UserAdmin = lazy(() => import('./pages/UserAdmin'));
const Notifications = lazy(() => import('./pages/Notifications'));
const Organizace = lazy(() => import('./pages/Organizace'));
const LiteApp = lazy(() => import('./lite/LiteApp'));
// the Everyday view ("Základ", Dec 2026) — its own lazy chunk, like lite; the bar back to it from a visit too
const BaseApp = lazy(() => import('./base/BaseApp'));
const BaseVisitBar = lazy(() => import('./base/BaseVisitBar'));
// /map/<id> — a link to a project or a task opens in Everyday for a person there (base/MapLink.jsx)
const MapLink = lazy(() => import('./base/MapLink'));
// AI chat na boku — líně: do hlavního balíku nepatří; v lite se stáhne až po klepnutí
const AsistentPanel = lazy(() => import('./components/asistent/AsistentPanel'));
// stránka asistenta přes celé okno (sandbox iframe) — líně, patří k asistentovi
const Stranka = lazy(() => import('./pages/Stranka'));
// Relax (14. 10. 2026): vrstva s akváriem / úlem — montuje se JEN když pauza běží (AsistentContext.relax),
// jinak nulová zátěž; líný chunk, do lite rozpočtu nejde
const RelaxVrstva = lazy(() => import('./components/relax/RelaxVrstva'));
// Brain training zone (9 Nov 2026): sibling of relax — mounted only while the zone is open (AsistentContext.brain)
const BrainLayer = lazy(() => import('./components/brain/BrainLayer'));
const ObrazekVrstva = lazy(() => import('./components/asistent/ObrazekVrstva'));

// Titulní strana: přihlášenému na úzkém displeji (nebo tomu, kdo si lite zvolil)
// naskočí zjednodušené zobrazení. NEPŘIHLÁŠENÝ vidí vždycky plnou titulku —
// je to zároveň veřejná landing page. Přepnutí zpět je v lite režimu dole
// a volba se pamatuje, takže tohle nikoho neuvězní.
// Three levels (Dec 2026): lib/liteMode.js resolveLevel decides — Focus (this device), Everyday or the
// full app (the account); an account without a choice behaves exactly as before.
const HomeOrLite = () => {
  const { user } = useAuth();
  const level = user ? resolveLevel(user) : 'full';
  if (level === 'focus') return <Navigate to="/lite" replace />;
  if (level === 'base') return <Navigate to="/base" replace />;
  return <Home />;
};

// AI chat na boku (13. 9. 2026): trvalý panel vpravo přes všechny stránky plné
// aplikace; na přihlašovacích stránkách není. Obsah stránek se
// odsune o šířku otevřeného panelu (na telefonu panel překryje celou šířku).
// Zda server chat vůbec nabízí (mód chat_panel) zjišťuje až líný panel — do
// hlavního balíku (ten se veze i do lite) tak nepřibývá nic než tenhle obal.
// Zjednodušené zobrazení (4. 10. 2026, Richard: „asistenta tam potřebujeme"): panel se
// montuje AŽ po klepnutí na tlačítko v hlavičce lite (A.liteOpen) — chunk panelu ani
// jazykový balík asistenta nesmí jet se studeným /lite (tests/lite-bundle.js).
// Since 22 Dec 2026 it then stays mounted until the person leaves lite: closed it draws nothing, but it keeps the
// message being written, the attachment, the voice memo and the reply it waits for (closing used to throw them away).
const AsistentHost = ({ children }) => {
  const { user } = useAuth();
  const A = useAsistent();
  const location = useLocation();
  const lite = location.pathname.startsWith('/lite') || location.pathname.startsWith('/light');
  // okno stránky /stranka/:id („Otevřít“ z panelu Stránek v nové kartě) je jen ke čtení a sdílení: bez asistenta,
  // bez panelu Dokumentů (nová karta nezná otevřenou stránku → ukazoval prázdné Dokumenty) a bez relaxu (klik-test 25. 10. 2026)
  const strankaOkno = location.pathname.startsWith('/stranka/');
  const panelMounted = useRef(false);
  // "/" picks the level first (HomeOrLite): an Everyday or Focus account only passes through it, and the full app's
  // panel mounted for that one render would fetch its code anyway (tests/base-bundle.js, "/" → /base). Only before
  // the panel was first mounted: the level of an account that never chose one follows the width (lib/liteMode.js),
  // and a window narrowed on "/" took the open panel away, with what was written in it (ui-brain, ui-relax).
  const pruchod = location.pathname === '/' && !panelMounted.current && resolveLevel(user) !== 'full';
  const zobrazit = !!user && !lite && !strankaOkno && !pruchod;
  const zaklad = location.pathname.startsWith('/base'); // the Everyday view opens the panel from its own field
  // a visit to the full app from Everyday ("Open the map") → a small bar back (sessionStorage, lib/uiLevel.js)
  const navsteva = !!user && !lite && !zaklad && !strankaOkno && visitFromBase();
  const liteMounted = useRef(false);
  liteMounted.current = lite && !!user && (liteMounted.current || A.liteOpen);
  // Everyday mounts the panel at its first opening and then keeps it, closed it draws nothing (AsistentPanel): closing it to
  // look something up loses nothing — the text being written, an attached file, a reply on its way (F3-01, as Focus does).
  // Before the first opening nothing of it loads (tests/base-bundle.js); outside Everyday the full app's panel is always there.
  panelMounted.current = zobrazit && (panelMounted.current || !zaklad || A.open);
  const odsun = zobrazit ? A.odsun : 0; // šířku a práh 640 px počítá kontext (čtou ho i horní lišty)
  const naLevo = A.side === 'left'; // panel on the left (10 Nov 2026) → content shifts right instead of left
  // odchod z lite (odkaz z karty do mapy, karta „celá aplikace") → příště v lite nenaskočí panel sám
  const { setLiteOpen } = A;
  useEffect(() => { if (!lite && A.liteOpen && setLiteOpen) setLiteOpen(false); }, [lite, A.liteOpen, setLiteOpen]);
  return (
    <>
      <div style={odsun ? (naLevo ? { paddingLeft: odsun } : { paddingRight: odsun }) : undefined} className="transition-[padding]">
        <ErrorBoundary at={location.pathname}>{children}</ErrorBoundary>
      </div>
      <ErrorBoundary side at={location.pathname}>
        {/* Everyday mounts the panel at its first opening and keeps it (panelMounted above) */}
        {panelMounted.current && <Suspense fallback={null}><AsistentPanel zaklad={zaklad} /></Suspense>}
        {navsteva && <Suspense fallback={null}><BaseVisitBar /></Suspense>}
        {liteMounted.current && <Suspense fallback={null}><AsistentPanel lite /></Suspense>}
      </ErrorBoundary>
      {/* zamčený relax po F5: tmavý závoj z hlavního balíku zakryje mapu, než dojede chunk vrstvy */}
      {/* okno stránky /stranka/:id (Otevřít z panelu Stránek v nové kartě) relax nekreslí — stav pauzy je
          v localStorage, takže by akvárium zakrylo i novou kartu (klik-test 25. 10. 2026); zámek s PINem platí dál */}
      {!!user && !!A.relax && (!strankaOkno || A.relax.zamek) && (
        <Suspense fallback={A.relax.zamek ? <div className="fixed inset-0 z-[60] bg-[#06151a]" data-testid="relax-zavoj" /> : null}>
          <RelaxVrstva lite={lite} />
        </Suspense>
      )}
      {/* brain training (9 Nov 2026): same placement as relax; no lock → nothing to draw in the /stranka/ window */}
      {!!user && !!A.brain && !strankaOkno && <Suspense fallback={null}><BrainLayer lite={lite} /></Suspense>}
      {/* prohlížeč obrázku (karta v chatu, Kancelář, záložka Obrázky) — líný chunk, jen když je obrázek otevřený */}
      {!!user && !!A.prohlizec && <Suspense fallback={null}><ObrazekVrstva /></Suspense>}
    </>
  );
};

const AuthenticatedApp = () => {
  const { isLoadingAuth, isLoadingPublicSettings } = useAuth();

  // Show loading spinner while checking app public settings or auth
  if (isLoadingPublicSettings || isLoadingAuth) {
    return <Spinner />;
  }

  return (
    <Suspense fallback={<Spinner />}>
      {/* dotazník účelu — jednou, prvnímu adminovi; líně (viz PurposeGate) */}
      <PurposeGate />
      {/* „Připoj svého AI agenta" — jednou každému po prvním přihlášení, až po účelu; líně */}
      <AgentSetupGate />
      <AsistentHost>
      <Routes>
        <Route path="/login" element={<Login />} />
        {/* public demo (KB_DEMO=1): the website links here; /vstup is the Czech address */}
        <Route path="/enter" element={<DemoEnter />} />
        <Route path="/vstup" element={<DemoEnter />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/oauth/authorize" element={<OAuthAuthorize />} />
        <Route path="/" element={<HomeOrLite />} />
        <Route path="/map/:id" element={<MapLink />} />
        <Route element={<ProtectedRoute />}>
          <Route path="/lite/*" element={<LiteApp />} />
          <Route path="/base/*" element={<BaseApp />} />
          {/* Režim se 27. 7. 2026 přejmenoval z „light" na „lite" („light" v rozhraních
              znamená světlý motiv, a ten killBottleneck má taky). Stará adresa musí dál
              fungovat — lidé si ji mohli uložit na plochu telefonu jako appku. */}
          <Route path="/light/*" element={<Navigate to="/lite" replace />} />
          {/* key: /tasks a /kalendar jsou TÝŽ komponent v téže pozici — bez klíče by React při přechodu
              ze zvonečku na Úkolech jen změnil props a stav pohledu (tabulka) by zůstal */}
          <Route path="/tasks" element={<Tasks key="tasks" />} />
          {/* Kalendář jako vlastní stránka (Richard 14. 10. 2026) — stejné jádro jako Úkoly, jen zamčený pohled;
              staré /tasks?view=calendar sem přesměrovává Tasks sám */}
          <Route path="/kalendar" element={<Tasks key="kalendar" kalendar />} />
          <Route path="/my-map" element={<GoalMapEditor personalMap />} />
          <Route path="/archive" element={<Archive />} />
          <Route path="/notifications" element={<Notifications />} />
          <Route path="/admin/users" element={<UserAdmin />} />
          {/* pohled shora pro admina a manažera (rozhodnutí 25. 8. 2026); role hlídá stránka i server */}
          <Route path="/organizace" element={<Organizace />} />
          {/* HTML stránka asistenta v sandboxu (14. 10. 2026); veřejná podoba bez účtu je /p/<token> na serveru */}
          <Route path="/stranka/:id" element={<Stranka />} />
        </Route>
        <Route path="*" element={<PageNotFound />} />
      </Routes>
      </AsistentHost>
    </Suspense>
  );
};


function App() {
  // key = jazyk: po přepnutí se přemontuje strom pod Routerem, takže se
  // přeformátují i datumy v komponentách, které samy nevolají useTranslation.
  // Providery (auth/timer) zůstávají — jejich stav přepnutí jazyka nesmí shodit.
  const { i18n } = useTranslation();

  // Nativní obal bez zvoleného serveru: nejdřív volba serveru, žádné API
  // volání nemá kam jít (pb ukazuje na https://localhost = WebView sám).
  // AuthProvider je potřeba i tady — LanguageToggle v AuthLayout volá useAuth;
  // jeho API volání jen neškodně selžou. BEZ key={i18n.language}: remount by
  // při přepnutí jazyka zahodil rozepsaný registrační formulář; texty se
  // přerenderují samy přes useTranslation.
  if (isNativeShell() && !getServerUrl()) {
    return (
      <AuthProvider>
        <NativeOnboarding />
        <Toaster />
        <AppDialogs />
      </AuthProvider>
    );
  }

  return (
    <AuthProvider>
      <TimerProvider>
        <AsistentProvider>
          <Router key={i18n.language}>
            <ScrollToTop />
            <DocumentTitle />
            <AuthenticatedApp />
          </Router>
          <Toaster />
          <AppDialogs />
        </AsistentProvider>
      </TimerProvider>
    </AuthProvider>
  )
}

export default App
