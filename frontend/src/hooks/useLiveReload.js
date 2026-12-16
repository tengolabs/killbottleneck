import { useEffect, useRef } from 'react';
import { sledujKolekci } from '@/api/udalosti';

// The signal "the map changed" — ONE hook for every screen computed from maps (Home and My day,
// Tasks, Organisation, My map, Archive, lite). Before, each of them loaded once on opening and
// showed a colleague's change, an action of the assistant or an archived project only after F5
// (analysis of the whole 5, finding x6-2).
//
// What wakes it:
//   - the live channel of the collection (PocketBase realtime). The server sends an event only to
//     a client whose list rule lets it read the record, so a private map of somebody else sends
//     nothing here (tests/ui-map-changed-signal.js);
//   - `kb-map-changed` — a confirmed action of the assistant in this window;
//   - coming back to the tab, and `kb-native-resume` (the phone woke up, the live channel reconnected).
//
// Damping: a burst of changes is ONE reload — it runs SETTLE_MS after the first event and then at
// most once per GAP_MS. A hidden tab loads nothing; it catches up when the person comes back.
// GAP_MS was 3 s; measured before v1.9.0 with 25 projects of 60 steps and a colleague saving for a
// minute, ONE open Home re-read everything 21 times (25 MB, 21 requests of My day — three windows
// ran over its limit of 60 a minute). The first change still shows at once; while changes keep
// coming the screen follows every 15 s. The person's OWN signals (the assistant's action in this
// window, coming back to the tab) keep the short gap.
const SETTLE_MS = 400;
const GAP_MS = 15000;
const OWN_GAP_MS = 3000;
// `visibilitychange` bubbles from the document to the window, so one target is enough
const WAKE = ['kb-map-changed', 'kb-native-resume', 'visibilitychange'];

// ONE subscription per collection, re-sent as a window event, however many screens listen.
// Not only thrift: two listeners of the same topic that subscribe while the live connection is
// being opened (My day inside Home) — the PocketBase SDK attaches only the first one and the
// second stays deaf for good. Only the id travels: a map is tens of kB and the screens re-read
// what they need anyway.
// The last listener leaves → the subscription is dropped only after RELEASE_MS: a screen remounting (the page loading,
// a route change) takes the same one over instead of an unsubscribe and a subscribe racing on the server.
const RELEASE_MS = 5000;
const live = {}; // collection → [listeners, stop, release timer]
function watch(name) {
  const w = live[name] || (live[name] = [0, sledujKolekci(name, () => window.dispatchEvent(new Event(`kb-live-${name}`)), '*', { fields: 'id' }), 0]);
  clearTimeout(w[2]);
  w[0]++;
  return () => {
    if (--w[0]) return;
    w[2] = setTimeout(() => { if (!w[0] && live[name] === w) { w[1](); delete live[name]; } }, RELEASE_MS);
  };
}

// `collection` may be a list (My day: maps AND ideas): ONE timer for all of them, so the shared
// signals (the assistant's action, coming back to the tab) still mean one reload, not one per collection.
export function useLiveReload(reload, collection = 'goalmaps', enabled = true) {
  const fn = useRef(reload);
  fn.current = reload;
  const key = [].concat(collection).join(',');
  useEffect(() => {
    if (!enabled) return undefined;
    let timer = 0;
    let due = 0;
    let last = 0;
    const poke = (ev) => {
      if (document.hidden) return;
      const gap = ev && String(ev.type).startsWith('kb-live-') ? GAP_MS : OWN_GAP_MS;
      const at = Math.max(Date.now() + SETTLE_MS, last + gap);
      if (timer && at >= due) return; // a reload is already planned and not later than this one
      clearTimeout(timer);
      due = at;
      timer = setTimeout(() => {
        timer = 0;
        if (document.hidden) return; // hidden in the meantime → the return to the tab reloads
        last = Date.now();
        fn.current();
      }, at - Date.now());
    };
    const names = key.split(',');
    const stops = names.map(watch);
    const wake = WAKE.concat(names.map((n) => `kb-live-${n}`));
    for (const w of wake) window.addEventListener(w, poke);
    return () => {
      clearTimeout(timer);
      stops.forEach((s) => s());
      for (const w of wake) window.removeEventListener(w, poke);
    };
  }, [key, enabled]);
}

// A row action of THIS window changed one step and put only that step into the list it shows
// (lib/taskActions.js mergeSavedNode). The rest of the list may be older than the server — a
// colleague's change the live channel did not bring (asleep, reconnecting): ask the screen for a
// quiet re-read. It is the person's own signal (the short gap) and the live event of the same save
// falls into the same planned reload, so it is one download, not two.
export const reloadAfterOwnChange = () => window.dispatchEvent(new Event('kb-map-changed'));
