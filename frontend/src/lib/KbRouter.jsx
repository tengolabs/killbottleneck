// react-router's <BrowserRouter> with one difference: a change of page runs inside the browser's View
// Transition, so the old screen fades into the new one instead of being cut (styles/tokens.css names the
// animation).
//
// Only the OLD page is a picture. A view transition takes the pointer away from everything it captured, for
// its whole length: with both pages captured the app ignored clicks for 290–470 ms after every change of page
// (measured 2 Dec 2026; the desktop suite clicked "Sign in" into that gap). So once the new page is rendered,
// LIVE_CLASS takes the document out of the transition: the old picture fades above the live new page, and
// the new page takes clicks at once. The picture is cut off under the top bar (--kb-vt-top), so the bar of
// the new page stands still and is never covered.
//
// Why a copy and not the `viewTransition` option: react-router 6 offers it only with the data router
// (<RouterProvider>), which would add its whole machinery to the shared entry — the lite app has ~1 kB of
// room there (tests/lite-bundle.js). This is BrowserRouter's body plus one branch.
//
// A transition is started only for a real change of page made by the person (PUSH / REPLACE to another
// path). Back and forward stay instant: lib/backLayers.js listens to popstate before the router and closes
// layers with it. Where the browser has no View Transitions, or motion is off, nothing changes.
//
// The browser calls the transition's callback LATER (it takes the picture first: 50–150 ms). What may come
// in between (review panel, 2 Dec 2026):
//   • Back — it is written at once; the callback therefore writes the NEWEST state, not the one its change
//     started with (it used to put the old page back under the new address);
//   • another change of page — it skips this transition; the skipped callback writes nothing, so the newer
//     one still takes its picture of the page the person is looking at;
//   • the skip itself rejects `ready` — handled, it is not an error.
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Router } from 'react-router-dom';
import { createBrowserHistory } from '@remix-run/router';
import { motionOff } from '@/lib/theme';

// A lazy page shows the full-page spinner first (App.jsx). Hold the old picture until the page itself is
// there — but never longer than this, a slow chunk must not freeze the screen.
const WAIT_FOR_PAGE_MS = 400;
const LIVE_CLASS = 'kb-vt-live';
// "There" = the spinner is gone AND the page has drawn its frame: a page may render nothing for a moment
// while its texts load (pages/Organizace.jsx), and the cut under the top bar would then be measured without a bar.
const PAGE_FRAME = '.kb-page,[data-app-header]';
const pageArrived = () => new Promise((resolve) => {
  const since = performance.now();
  const check = () => {
    if ((!document.querySelector('[data-page-spinner]') && document.querySelector(PAGE_FRAME)) || performance.now() - since > WAIT_FOR_PAGE_MS) resolve();
    else setTimeout(check, 16);
  };
  check();
});

export default function KbRouter({ basename, children }) {
  const historyRef = useRef(null);
  if (historyRef.current == null) historyRef.current = createBrowserHistory({ window, v5Compat: true });
  const history = historyRef.current;
  const [state, setStateImpl] = useState({ action: history.action, location: history.location });
  const shownPath = useRef(history.location.pathname);
  const running = useRef(null);
  const latest = useRef(null);

  const setState = useCallback((next) => {
    latest.current = next;
    const from = shownPath.current;
    shownPath.current = next.location.pathname;
    const animate = next.action !== 'POP'
      && from !== next.location.pathname
      && typeof document.startViewTransition === 'function'
      && !motionOff();
    if (!animate) {
      if (next.action === 'POP') running.current?.skipTransition();   // Back is instant, also in the middle of a fade
      setStateImpl(next);
      return;
    }
    const root = document.documentElement;
    root.classList.remove(LIVE_CLASS);   // the old page must be captured, also when the previous change is still fading
    let transition;
    try {
      transition = document.startViewTransition(() => {
        if (running.current !== transition) return undefined;
        flushSync(() => setStateImpl(latest.current));
        root.classList.add(LIVE_CLASS);
        return pageArrived().then(() => root.style.setProperty('--kb-vt-top', `${document.querySelector('.kb-bar')?.getBoundingClientRect().bottom || 0}px`));
      });
    } catch {
      setStateImpl(next);
      return;
    }
    running.current = transition;
    const done = () => { if (running.current === transition) root.classList.remove(LIVE_CLASS); };
    transition.finished.then(done, done);
    transition.ready.catch(() => {});
  }, []);

  useLayoutEffect(() => history.listen(setState), [history, setState]);

  return (
    <Router basename={basename} location={state.location} navigationType={state.action} navigator={history}>
      {children}
    </Router>
  );
}
