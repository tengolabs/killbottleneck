// Switching between the three levels (Dec 2026): Focus (the simplified view), Everyday ("Základ", /base)
// and the full app. Which one a person lands in is decided in ONE place — lib/liteMode.js resolveLevel();
// this file only writes the choice and answers where to go.
//
//   Focus      a choice of the DEVICE (kb-mode = lite) — "nothing disturbs me" on this phone, the account
//              keeps its level and leaving Focus returns there.
//   Everyday   a choice of the ACCOUNT (users.ui_level = base) — the same on every device.
//   Full app   a choice of the ACCOUNT (users.ui_level = full).
// Nobody is locked in: every level shows the switch without opening a menu.
import { saveMode, MODE_AUTO, MODE_LITE, MODE_FULL } from '@/lib/liteMode';
import { saveAccountPref } from '@/lib/accountPref';

export const LEVEL_PATH = { focus: '/lite', base: '/base', full: '/' };

// A visit to the full app from Everyday ("Open the map", "Show in the map"): the account stays in
// Everyday; the full app shows a small bar back (base/BaseVisitBar.jsx) until the person goes back or
// closes it. Kept for the browser tab only.
export const BASE_VISIT_KEY = 'kb-base-visit';
export const markBaseVisit = (back, title) => {
  try { sessionStorage.setItem(BASE_VISIT_KEY, JSON.stringify({ back: back || '/base', title: title || '' })); } catch { /* private window */ }
};
export const clearBaseVisit = () => { try { sessionStorage.removeItem(BASE_VISIT_KEY); } catch { /* private window */ } };
const readVisit = () => { try { return JSON.parse(sessionStorage.getItem(BASE_VISIT_KEY) || 'null'); } catch { return null; } };
export const baseVisitBack = () => { const v = readVisit(); return (v && v.back) || ''; };
export const baseVisitTitle = () => { const v = readVisit(); return (v && v.title) || ''; };

// Writes the choice and returns the address of the level.
export function switchLevel(level, user, patchUser) {
  clearBaseVisit();
  if (level === 'focus') {
    saveMode(MODE_LITE);
    return LEVEL_PATH.focus;
  }
  saveMode(MODE_AUTO); // the account decides from now on (resolveLevel)
  if (user && user.id && user.ui_level !== level) {
    const prev = user.ui_level || '';
    saveAccountPref(user.id, { ui_level: level }, () => { if (patchUser) patchUser({ ui_level: prev }); });
    if (patchUser) patchUser({ ui_level: level });
  }
  return LEVEL_PATH[level] || '/';
}

// Leaving Focus: back to the level of the account. An account that never chose one goes to the full app
// exactly as the old "Full app" button did (the device remembers it).
export function leaveFocus(user, patchUser) {
  const level = user && user.ui_level;
  if (level === 'base' || level === 'full') return switchLevel(level, user, patchUser);
  saveMode(MODE_FULL);
  return LEVEL_PATH.full;
}
