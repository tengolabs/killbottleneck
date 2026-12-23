// Another tab of this browser signed out or signed in as somebody else, so this page has to start again (AuthContext,
// followOtherTab; analysis 6, F4-03). Before it does, nothing the person did here may vanish without a word.
// A lazy chunk: it happens rarely and the light view counts every kilobyte of the main bundle.
import i18next from 'i18next';
import { pb, signInChangedElsewhere } from '@/api/pb';
import { ensureNs } from '@/i18n/lazyNs';
import { askDelete } from '@/lib/appDialogs';
import { AUTH_PAGES } from '@/lib/AuthContext';
import { leavingApp } from '@/lib/backLayers';
import { ulozRozdelane } from '@/lib/desktopApp';

// Text nobody but the person can keep: in an open window, in a side panel, or in the field they were just typing in.
const FIELD = ':is(input, textarea, [contenteditable="true"])';
const NOT_TEXT = /^(checkbox|radio|button|submit|range|color|file|hidden|password)$/;
const hasText = (f) => !!f?.matches(FIELD) && !NOT_TEXT.test(f.type) && !!String(f.value ?? f.textContent ?? '').trim();
const textOpen = () => [document.activeElement, ...document.querySelectorAll(`:is([role="dialog"], aside) ${FIELD}`)].some(hasText);

// Signed out, but the page stays open for the text in it: nothing leaves it any more (until the same person signs in again).
let guarded = false;
const nothingLeavesSignedOut = () => {
  if (guarded) return;
  guarded = true;
  const send = pb.beforeSend;
  pb.beforeSend = (url, options) => {
    if (signInChangedElsewhere() && !pb.authStore.token) throw Object.assign(new Error('signed out in another tab'), { status: 401 });
    return send(url, options);
  };
};

let running = false;
export async function startAgain(endSession) {
  if (running) return;
  running = true;
  try {
    // the map with its waiting save; it goes out as the person of this page (api/pb.js). Twice: a save that met
    // a colleague's change merges the two and waits again
    for (let i = 0; i < 2; i++) { await ulozRozdelane(); await new Promise((r) => { setTimeout(r, 50); }); }
    if (textOpen()) {
      nothingLeavesSignedOut();
      await ensureNs('confirm').catch(() => {}); // not fetched = the question shows keys, still a question
      const again = await askDelete(i18next.t('confirm:ask.signInChanged'), {
        title: i18next.t('confirm:titleSignIn'),
        confirmLabel: i18next.t('confirm:label.loadAgain'),
        cancelLabel: i18next.t('confirm:label.copyFirst'),
      });
      if (!again) return; // the text is being copied; coming back to the tab asks again
    }
  } finally { running = false; }
  if (!signInChangedElsewhere()) return; // the same person signed in again meanwhile
  if (!pb.authStore.isValid) { endSession(); return; }
  leavingApp();
  // the sign-in pages show nobody's data and their address may carry a token from an e-mail
  if (AUTH_PAGES.some((p) => window.location.pathname.startsWith(p))) window.location.reload();
  else window.location.replace('/');
}
