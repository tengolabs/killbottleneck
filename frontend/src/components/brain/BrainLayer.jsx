import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLayer } from '@/hooks/useLayer';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Columns2, Expand, Maximize2, MessageSquare, Minimize2, X } from 'lucide-react';
import { useAsistent } from '@/lib/AsistentContext';
import { useAuth } from '@/lib/AuthContext';
import { KEY_BRAIN_TEST } from '@/lib/storageKeys';
import { useLazyNs } from '@/i18n/lazyNs';
import { effectiveTheme } from '@/lib/theme';
import { useZoneLayout } from '@/components/zones/useZoneLayout';
import BrainHub from './BrainHub';
import { GAMES_VERSION, gameMeta, formatScore, unitLabel, startRound, finishRound, loadSummary, maxLevels,
  TESTS_VERSION, testMeta, startTest, finishTest, loadTestHistory, shareWork, loadTeam } from './brainApi';
import { todayKey } from '@/lib/day';

// the tests tab and its result screen (18 Nov 2026) come in their own chunk — most visits only play
const BrainTests = lazy(() => import('./BrainTests'));

// Brain training zone 🧠 (9 Nov 2026): sibling of the relax zone — same placement (full / side / above the
// chat on a phone, see useZoneLayout), no countdown and no PIN lock. The hub (React) lists the daily set;
// a game is one static file public/brain/<id>.html in an iframe (contract: README.md). Every round is
// opened on the server (/start) before the game begins and closed (/finish) when the game posts `result`;
// after a result the next round of the same game is opened right away, because the game's own
// "Play again" starts without asking the hub. Rounds left open are simply abandoned.
// Theme for the game file: the app may be dark through a dark SKIN while the light/dark switch says light (skin "Půlnoc"),
// so read the real page background and fall back to the switch.
// A transparent background (no skin paints the body) must NOT count as black → fall through to the switch.
function pickTheme() {
  try {
    for (const el of [document.body, document.documentElement]) {
      const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(getComputedStyle(el).backgroundColor || '');
      if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) continue;
      const lum = (0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3])) / 255;
      return lum < 0.5 ? 'dark' : 'light';
    }
  } catch { /* no DOM */ }
  return effectiveTheme();
}

const Tool = ({ onClick, title, testid, active, children }) => (
  <button type="button" onClick={onClick} title={title} aria-label={title} aria-pressed={active === undefined ? undefined : !!active}
    className={`inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors hover:bg-secondary ${active ? 'bg-secondary' : ''}`}
    data-testid={testid}>
    {children}
  </button>
);

export default function BrainLayer({ lite = false }) {
  const ready = useLazyNs('brain');
  const { t, i18n } = useTranslation('brain');
  const A = useAsistent();
  const { user } = useAuth();
  // the test page keeps an unfinished test per account (key `brain-test-<test>:<uid>`)
  const uid = user && /^[a-z0-9]{1,32}$/i.test(user.id || '') ? user.id : 'anon';
  const b = A.brain;
  const { updateBrain, stopBrain } = A;
  const L = useZoneLayout({ lite, layout: b && b.layout === 'vedle' ? 'side' : 'full', underPanelHeader: true });
  const lang = /^en/.test(i18n.language || '') ? 'en' : 'cs';

  // summary from the server (game of the day, bonus, week, streak, bests)
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(() => {
    setLoading(true);
    loadSummary().then((s) => { setSummary(s); setLoading(false); }, () => setLoading(false));
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  // a hub left open across midnight: the game of the day changes with the local day → reload the summary
  const summaryDay = summary && summary.today ? summary.today.day : '';
  useEffect(() => {
    if (!summaryDay) return undefined;
    const id = setInterval(() => { if (todayKey() !== summaryDay) refresh(); }, 60000);
    return () => clearInterval(id);
  }, [summaryDay, refresh]);

  // the open round: { id, game, level } — the iframe is keyed by game+level so a level change reloads it
  const game = b && gameMeta(b.game) ? b.game : '';
  // tests (18 Nov 2026): `test` = the test page open in the iframe, `result` = its result screen, `tab` = games / tests
  const test = !game && b && testMeta(b.test) ? b.test : '';
  const result = !game && !test && b && testMeta(b.result) ? b.result : '';
  const tab = b && b.tab === 'tests' ? 'tests' : 'games';
  const level = game ? Math.min(maxLevels(game, L.narrow), Math.max(1, Math.round(Number((b.levels || {})[game]) || 1))) : 1;
  // "Assistant" / "next to the chat": opens the (collapsed) assistant panel and seats the zone beside or under its header
  const chatOpen = lite ? A.liteOpen : A.open;
  const showChat = useCallback(() => {
    if (!chatOpen) (lite ? A.setLiteOpen : A.setOpen)(true);
    updateBrain({ layout: 'vedle', zpet: '' });
  }, [chatOpen, lite, A, updateBrain]);
  const leaveGame = useCallback(() => updateBrain({ game: '', test: '', result: '' }), [updateBrain]);
  const round = useRef(null);
  const [loaded, setLoaded] = useState(false);
  const [last, setLast] = useState(null); // last finished result (shown as a bar under the game)
  const iframe = useRef(null);
  // the keyboard belongs to the game (maze arrows, sudoku digits…) — otherwise keys stay in the app behind the
  // iframe until the player clicks into the game; given on load and after our own toolbar buttons (full screen)
  const focusGame = useCallback(() => {
    // …but never from someone typing in the app meanwhile (the chat next to the zone: a field must not swallow typing)
    const a = document.activeElement;
    if (a && a !== iframe.current && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
    try { if (iframe.current) { iframe.current.focus({ preventScroll: true }); iframe.current.contentWindow.focus(); } } catch { /* gone */ }
  }, []);
  // sequence number: a late answer of an OLDER /start (level changed meanwhile) must not become the open round
  const roundSeq = useRef(0);
  const saveSeq = useRef(0); // the same for a test result on its way (see saveTest)
  const openRound = useCallback((g, lvl) => {
    round.current = null;
    const seq = ++roundSeq.current;
    startRound(g, lvl).then((r) => { if (seq === roundSeq.current && r && r.id) round.current = { id: r.id, game: g, level: lvl }; }, () => { if (seq === roundSeq.current) round.current = null; });
  }, []);
  useEffect(() => {
    setLoaded(false); setLast(null); setPending(null);
    saveSeq.current++; // leaving a test: a save still on its way must not move the person anywhere
    if (game) openRound(game, level);
    return () => { round.current = null; };
  }, [game, level, test, openRound]);

  // ---- tests: history (private results), the team's shared work styles, the open attempt ----
  const [history, setHistory] = useState(null);
  const [team, setTeam] = useState(null);
  // public demo (one shared account): the server stores nothing and says `demo` — the results of this visit live here only
  const demoRows = useRef({});
  const withDemo = useCallback((h) => {
    if (!h || !h.demo) return h;
    const tests = { ...(h.tests || {}) };
    for (const k of Object.keys(demoRows.current)) tests[k] = demoRows.current[k];
    return { ...h, tests };
  }, []);
  const refreshTests = useCallback(() => loadTestHistory().then((h) => setHistory(withDemo(h)), () => {}), [withDemo]);
  useEffect(() => { if (tab === 'tests' || result) refreshTests(); }, [tab, result, refreshTests]);
  const refreshTeam = useCallback(() => loadTeam().then((x) => setTeam(x), () => setTeam(null)), []);
  useEffect(() => { if (result === 'work') refreshTeam(); }, [result, refreshTeam]);
  // a finished test whose result is on its way to the server: { test, payload, id, failed }. The attempt is opened only
  // here, when there is a result to store (opening it with the page left a row for every look at an intro).
  const [pending, setPending] = useState(null);
  const saveTest = useCallback((tst, payload, knownId) => {
    const seq = ++saveSeq.current;
    let id = knownId || '';
    setPending({ test: tst, payload, id, failed: false });
    (id ? Promise.resolve(id) : startTest(tst).then((r) => r.id))
      .then((x) => { id = x; return finishTest(x, payload); })
      .then((out) => {
        // stored: the page's progress is no longer needed (kept until now so a failed save loses nothing)
        try { localStorage.removeItem(`${KEY_BRAIN_TEST}${tst}:${uid}`); } catch { /* storage off */ }
        if (out && out.result) {
          if (out.demo) demoRows.current[tst] = [out.result].concat(demoRows.current[tst] || []);
          setHistory((h) => {
            const base = h && h.tests ? h : { tests: {}, sharing: false };
            return { ...base, demo: !!out.demo || !!base.demo, tests: { ...base.tests, [tst]: [out.result].concat((base.tests[tst] || []).filter((r) => r.id !== out.result.id)) }, sharing: tst === 'work' ? !!out.result.shared : base.sharing };
          });
        }
        if (seq !== saveSeq.current) return; // the person left the test meanwhile — the result is kept, nobody is moved
        setPending(null);
        updateBrain({ test: '', result: tst, tab: 'tests' }); // the result screen reloads the history itself
      }, () => { if (seq === saveSeq.current) setPending({ test: tst, payload, id, failed: true }); });
  }, [updateBrain, uid]);
  const share = useCallback((on) => {
    shareWork(on).then(() => { refreshTests(); refreshTeam(); }, () => refreshTests());
  }, [refreshTests, refreshTeam]);

  // Theme of the game file: read once per game+level+language into the URL; a later change of the app theme or skin
  // is SENT to the running game as a message, so it recolours without restarting (Richard's klik-test 14. 11.).
  const [theme, setThemeState] = useState(pickTheme);
  useEffect(() => {
    const check = () => { const th = pickTheme(); setThemeState((prev) => (prev === th ? prev : th)); };
    const mo = new MutationObserver(check);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-skin'] });
    if (document.body) mo.observe(document.body, { attributes: true, attributeFilter: ['class', 'style', 'data-skin'] });
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', check);
    return () => { mo.disconnect(); mq.removeEventListener('change', check); };
  }, []);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const src = useMemo(() => (game ? `/brain/${game}.html?embed=1&lang=${lang}&level=${level}&theme=${themeRef.current}&v=${GAMES_VERSION}`
    : test ? `/brain/tests.html?embed=1&test=${test}&lang=${lang}&theme=${themeRef.current}&u=${uid}&v=${TESTS_VERSION}` : ''), [game, level, lang, test, uid]);
  useEffect(() => {
    if (!loaded || !iframe.current || !iframe.current.contentWindow) return;
    try { iframe.current.contentWindow.postMessage({ type: 'kb-brain', action: 'theme', theme }, window.location.origin); } catch { /* gone */ }
  }, [theme, loaded]);

  // messages from the game (same origin, and only from OUR iframe)
  useEffect(() => {
    const f = (e) => {
      if (e.origin !== window.location.origin || !e.data || e.data.type !== 'kb-brain') return;
      if (!iframe.current || e.source !== iframe.current.contentWindow) return;
      const d = e.data;
      if (d.event === 'ready') { setLoaded(true); focusGame(); return; }
      if (d.event === 'close') { leaveGame(); return; }
      if (d.event === 'test-result') {
        if (test && d.test === test) saveTest(test, { answers: d.answers, scores: d.scores || undefined, durationMs: Number(d.durationMs) || 0 });
        return;
      }
      // the player picked a level inside the game: the hub takes it over and reloads the game at that level
      if (d.event === 'level') {
        const n = Number(d.level);
        if (n >= 1 && n <= maxLevels(game, L.narrow) && n !== level) updateBrain({ levels: { ...(b.levels || {}), [game]: n } });
        return;
      }
      if (d.event !== 'result' || !game) return;
      const r = round.current;
      round.current = null;
      const res = { game, level, won: !!d.won, score: Number(d.score) || 0, durationMs: Number(d.durationMs) || 0, hints: Number(d.hints) || 0 };
      // the round is opened when the game opens and the server takes its result for two hours: a game left open over
      // lunch and finished afterwards showed "Done!" and stored nothing (n2-1). A refused result is written into
      // a fresh round once (its time is then the short one the server measured; score and win are the player's).
      const again = () => startRound(game, level).then((n) => (n && n.id ? finishRound(n.id, res) : Promise.reject(new Error('no round'))));
      const done = r && r.game === game && r.level === level ? finishRound(r.id, res).catch(again) : Promise.reject(new Error('no open round'));
      // a round the server did not record is SAID in the result bar — it used to look saved (c14-5)
      done.then((out) => { if (out && out.summary) setSummary(out.summary); }, () => { setLast((l) => (l === res ? { ...l, unsaved: true } : l)); refresh(); });
      setLast(res);
      openRound(game, level); // the game's own "Play again" will start without asking us
    };
    window.addEventListener('message', f);
    return () => window.removeEventListener('message', f);
  }, [game, level, test, b, openRound, refresh, updateBrain, leaveGame, focusGame, saveTest]);

  // browser full screen (from the layer, not the iframe); Esc leaves it, the zone stays
  const [fsBrowser, setFsBrowser] = useState(() => typeof document !== 'undefined' && !!document.fullscreenElement);
  const backToSide = !!(b && b.zpet === 'vedle');
  useEffect(() => {
    const f = () => {
      const fs = !!document.fullscreenElement;
      setFsBrowser(fs);
      if (!fs && backToSide) updateBrain({ layout: 'vedle', zpet: '' });
      setTimeout(focusGame, 0);
    };
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, [backToSide, updateBrain, focusGame]);
  const toggleFsBrowser = useCallback(() => {
    try {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
    } catch { /* no support */ }
  }, []);
  const close = useCallback(() => {
    try { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); } catch { /* fine */ }
    stopBrain();
  }, [stopBrain]);

  // browser back (mouse button, Alt+←, phone): first back to the list of games, then the zone closes — never out of
  // the app (Richard 17 Nov 2026: back in sudoku jumped to the sign-in page). The hub registers first = lies under the game.
  // Esc does the same step (with the focus inside a game the key belongs to the game)
  useLayer(!!b, close, { level: 1 });
  useLayer(!!game || !!test || !!result, leaveGame, { level: 2 });

  if (!b) return null;
  const side = L.side;
  const barClass = L.strip
    ? 'kb-lista-3 flex h-11 shrink-0 items-center gap-1 overflow-x-auto border-b px-1'
    : 'kb-lista-3 flex h-11 shrink-0 items-center gap-1 border-b px-2';
  const best = summary && summary.bests && summary.bests[game] ? summary.bests[game][level] : undefined;
  // Games | Tests (18 Nov 2026): the switch on top of both lists; the choice is remembered per account
  const tabsEl = (
    <div className="inline-flex self-start rounded-xl border p-0.5" role="tablist" aria-label={t('title')} data-testid="brain-zalozky">
      {['games', 'tests'].map((x) => (
        <button key={x} type="button" role="tab" aria-selected={tab === x} onClick={() => updateBrain({ tab: x, result: '' })}
          className={`rounded-lg px-4 py-1 text-sm font-medium ${tab === x ? 'bg-primary text-primary-foreground' : 'hover:bg-secondary'}`} data-testid={`brain-zalozka-${x === 'games' ? 'hry' : 'testy'}`}>
          {t(x === 'games' ? 'tests.tabGames' : 'tests.tabTests')}
        </button>
      ))}
    </div>
  );

  return (
    <div className={`${L.classes} flex flex-col overflow-hidden bg-background text-foreground`} style={L.style}
      data-testid="brain-vrstva" data-rozlozeni={L.mode} data-nad-listou={L.aboveBar ? '1' : '0'} data-hra={game || (test ? 'test' : 'hub')} data-test={test} data-vysledek-testu={result} data-zalozka={tab} data-uroven={level} data-nacteno={!(game || test) || loaded ? '1' : '0'}>
      {ready && (
        <div className={barClass} data-testid="brain-lista">
          {game || test || result
            ? <Tool onClick={leaveGame} title={t('back')} testid="brain-zpet"><ArrowLeft className="h-4 w-4" /><span className="hidden sm:inline">{t('back')}</span></Tool>
            : <span className="inline-flex items-center gap-1 px-2 text-sm font-semibold">🧠 {t('title')}</span>}
          {game && <span className="truncate px-1 text-sm font-medium" data-testid="brain-nazev">{t(`game.${game}`)}{gameMeta(game).levels > 1 ? ` · ${t('level')} ${level}` : ''}</span>}
          {(test || result) && <span className="truncate px-1 text-sm font-medium" data-testid="brain-nazev">{t(`tests.name.${test || result}`)}</span>}
          <span className="flex-1" />
          {A.dostupny && (side
            // on a phone the zone already fills the screen under the assistant's header bar, and that bar must stay visible → no full-screen toggle there
            ? (L.above ? null : <Tool onClick={() => { updateBrain({ layout: 'cela', zpet: 'vedle' }); setTimeout(focusGame, 0); }} title={t('layoutFull')} testid="brain-rozlozeni" active><Maximize2 className="h-4 w-4" /></Tool>)
            : chatOpen
              ? <Tool onClick={showChat} title={t(L.narrow || lite ? 'layoutAbove' : 'layoutSide')} testid="brain-rozlozeni"><Columns2 className="h-4 w-4" /></Tool>
              // the assistant panel is closed (collapsed on a phone / lite, closed on a computer): the zone fills the window and
              // the only way out used to be ✕ (Richard 15 Nov 2026) — a labelled button brings the assistant back with the zone beside/above it
              : <Tool onClick={showChat} title={t('showChat')} testid="brain-rozlozeni"><MessageSquare className="h-4 w-4" /><span>{t('showChat')}</span></Tool>)}
          <Tool onClick={() => { if (side && !L.above) updateBrain({ layout: 'cela', zpet: 'vedle' }); toggleFsBrowser(); }} title={fsBrowser ? t('browserBack') : t('browserFull')} testid="brain-cela-obrazovka" active={fsBrowser}>
            {fsBrowser ? <Minimize2 className="h-4 w-4" /> : <Expand className="h-4 w-4" />}
          </Tool>
          {backToSide
            ? <Tool onClick={() => { try { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); } catch { /* fine */ } updateBrain({ layout: 'vedle', zpet: '' }); }} title={t(L.narrow || lite ? 'backAbove' : 'backSide')} testid="brain-zpet-vedle"><Minimize2 className="h-4 w-4" /></Tool>
            // ✕ inside a game, a test or a result goes back to the list the person came from (Richard 10 Dec 2026: "after
            // closing I want to be back in the brain, in the games or tests where I was"); on the list it closes the zone
            : <Tool onClick={game || test || result ? leaveGame : close} title={t(game || test || result ? 'backToList' : 'close')} testid="brain-konec"><X className="h-4 w-4" /></Tool>}
        </div>
      )}
      <div className="relative min-h-0 flex-1">
        {ready && !game && !test && tab === 'games' && !result && (
          <BrainHub summary={summary} loading={loading} levels={b.levels || {}} narrow={L.narrow} tabs={tabsEl}
            onLevel={(g, n) => updateBrain({ levels: { ...(b.levels || {}), [g]: n } })}
            onPlay={(g, n) => updateBrain({ game: g, levels: { ...(b.levels || {}), [g]: n } })} />
        )}
        {ready && !game && !test && (tab === 'tests' || result) && (
          <div className="h-full overflow-y-auto px-3 py-3 sm:px-5" data-testid="brain-testy-hub">
            <div className="mx-auto flex max-w-3xl flex-col gap-4">
              {!result && tabsEl}
              <Suspense fallback={<p className="text-sm text-muted-foreground">{t('loading')}</p>}>
                <BrainTests history={history} team={team} result={result}
                  onStart={(x) => updateBrain({ test: x, result: '', tab: 'tests' })}
                  onResult={(x) => updateBrain({ result: x })}
                  onShare={share}
                  onBack={() => updateBrain({ result: '', tab: 'tests' })} />
              </Suspense>
            </div>
          </div>
        )}
        {(game || test) && (
          <>
            <iframe ref={iframe} key={game ? `${game}-${level}-${lang}` : `test-${test}-${lang}`}
              src={src}
              title={game ? t(`game.${game}`) : t(`tests.name.${test}`)}
              className={`absolute inset-0 h-full w-full border-0 bg-background transition-opacity duration-300 ${loaded ? 'opacity-100' : 'opacity-0'}`}
              data-testid="brain-iframe" />
            {!loaded && <p className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-sm text-muted-foreground" data-testid="brain-nacitam-hru">{ready ? t('loading') : ''}</p>}
            {pending && test && ready && (
              <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center px-2">
                <div className="pointer-events-auto flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border bg-card/95 px-3 py-1.5 text-xs shadow-lg backdrop-blur" data-testid="brain-test-ukladam" data-chyba={pending.failed ? '1' : '0'}>
                  <span>{pending.failed ? t('tests.saveFailed') : t('tests.saving')}</span>
                  {pending.failed && <button type="button" onClick={() => saveTest(pending.test, pending.payload, pending.id)} className="rounded-md border px-2 py-0.5 hover:bg-secondary" data-testid="brain-test-znovu-ulozit">{t('tests.retry')}</button>}
                </div>
              </div>
            )}
            {last && ready && (
              <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center px-2">
                <div className="pointer-events-auto flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border bg-card/95 px-3 py-1.5 text-xs shadow-lg backdrop-blur" data-testid="brain-vysledek" data-won={last.won ? '1' : '0'}>
                  <span className="font-medium">{last.won ? t('resultWon') : t('resultLost')}</span>
                  <span>{t('score')}: <b className="tabular-nums">{formatScore(game, last.score)}{unitLabel(t, game, last.score)}</b></span>
                  {last.unsaved && <span className="font-medium text-destructive" data-testid="brain-vysledek-neulozeno">{t('resultNotSaved')}</span>}
                  {best !== undefined && <span className="text-muted-foreground">{t('best')}: {formatScore(game, best)}{unitLabel(t, game, best)}</span>}
                  {summary && summary.today && <span className="text-muted-foreground" data-testid="brain-vysledek-dnes" data-splneno={summary.today.dailyDone ? '1' : '0'}>{summary.today.dailyDone ? t('todayShort') : t('todayShortOpen', { game: t(`game.${summary.today.game}`) })}{summary.today.bonus > 0 ? ` · ${t('bonusLabel', { count: summary.today.bonus })}` : ''}{summary.week ? ` · ${t('weekShort', { done: summary.week.count, total: summary.week.total })}` : ''}</span>}
                  <button type="button" onClick={leaveGame} className="rounded-md border px-2 py-0.5 hover:bg-secondary" data-testid="brain-vysledek-zpet">{t('backToList')}</button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
