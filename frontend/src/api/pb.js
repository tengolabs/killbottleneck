import PocketBase, { getTokenPayload } from 'pocketbase';
import i18next from 'i18next';
import { getServerUrl } from '@/lib/serverUrl';
import { failureReason } from '@/lib/serverReason';
import { todayKey } from '@/lib/day';

// V produkci servíruje frontend přímo PocketBase (pb_public) → stejný origin.
// V dev režimu jde API přes vite proxy (viz vite.config.js), origin sedí taky.
// V nativním obalu (Capacitor) je frontend bundlovaný v APK a server si volí
// uživatel — pak platí uložená adresa (viz lib/serverUrl.js).
export const pb = new PocketBase(getServerUrl() || window.location.origin);

pb.autoCancellation(false);

// All tabs of the browser share one sign-in (localStorage). A sign-out, or a sign-in of somebody else, in another tab
// changed it under this page: it went on showing Anna while its requests left as Petr (analysis 6, F4-03). So the page
// remembers whose it is, and until AuthContext starts it again its requests keep that person. `save` and `clear` are
// called for this tab's own sign-in, renewal and sign-out only — the SDK takes over a change from elsewhere by itself.
let mine = pb.authStore.token;
for (const name of ['save', 'clear']) {
  const own = pb.authStore[name].bind(pb.authStore);
  pb.authStore[name] = (token, record) => { mine = token || ''; own(token, record); };
}
const personOf = (token) => (token && getTokenPayload(token).id) || '';
export const signInChangedElsewhere = () => !!mine && personOf(pb.authStore.token) !== personOf(mine);

// Every failed request leaves here with a sentence for the screen in `message` (analysis 5,
// x1-1): the SDK sends ALL its traffic through `pb.send` — collections, auth, files and our
// own routes — so this is the one place. Until now only `kbSend` did it and a write through
// an entity or `pb.collection` showed PocketBase's English ("The requested resource wasn't
// found."). The error object stays the SDK's own (status, response, isAbort, url), only the
// text changes (the server's original answer stays in `response`).
const sendRaw = pb.send.bind(pb);
pb.send = async (path, options) => {
  try {
    return await sendRaw(path, options);
  } catch (err) {
    if (err && typeof err === 'object') {
      try {
        err.message = failureReason(err, i18next.t.bind(i18next));
      } catch { /* the wrapper must never hide the failure itself */ }
    }
    throw err;
  }
};

// Every request says which day it is ON THIS DEVICE (analysis 5, x10-1). The server answers "today"
// in that day — My day, Organisation, the health of a process and the assistant alike — instead of
// each call adding its own `?today=` and the assistant using the server's day. The server checks
// the value (pb_hooks/helpers.js dayFromRequest) and falls back to its own day.
pb.beforeSend = (url, options) => {
  options.headers = Object.assign({}, options.headers, { 'X-KB-Day': todayKey() }, signInChangedElsewhere() && { Authorization: mine });
  return { url, options };
};

// A request refused as "not signed in" while this tab still believes it is signed in means
// the sign-in stopped being valid under an open tab (the administrator reset the password,
// the token ran out). PocketBase then answers collection reads with an empty 200, so the
// app looked empty instead of asking to sign in (finding F4-04). This only RAISES the
// question — AuthContext asks the server and signs out solely on its explicit refusal,
// never on a network failure.
export const AUTH_CHECK_EVENT = 'kb:auth-check';
pb.afterSend = (response, data) => {
  try {
    const refused = response?.status === 401 && !String(response.url || '').includes('/auth-refresh');
    if (pb.authStore.token && (refused || !pb.authStore.isValid)) {
      window.dispatchEvent(new Event(AUTH_CHECK_EVENT));
    }
  } catch { /* the hook must never break a request */ }
  return data;
};

// Realtime reconnect = reload. While the connection was down the server sent nothing, so the bell, the
// calendar and the chat kept showing the state from before the outage until the next event (finding F5-04).
// Listeners of `kb-native-resume` already know how to re-read; the same event is raised after every
// reconnect. The watcher is attached with the first real subscription, so signed-out pages open no stream.
let reconnectWatch = false;
const subscribeOrig = pb.realtime.subscribe.bind(pb.realtime);
pb.realtime.subscribe = (topic, callback, options) => {
  if (!reconnectWatch && topic !== 'PB_CONNECT') {
    reconnectWatch = true;
    let connectedOnce = pb.realtime.isConnected;
    subscribeOrig('PB_CONNECT', () => {
      if (!connectedOnce) { connectedOnce = true; return; } // the first connect is not a reconnect
      try { window.dispatchEvent(new Event('kb-native-resume')); } catch { /* never break realtime */ }
    }).catch(() => { reconnectWatch = false; });
  }
  return subscribeOrig(topic, callback, options);
};
