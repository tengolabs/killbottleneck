// A preference kept on the account (language, look, alignment lock) is applied on the screen at
// once and saved in the background. When the save failed, the app used to keep showing the new
// choice and say nothing — after a reload the old one was back (analysis 5, x1-2). Now the
// choice is put back and the person is told.
import i18next from 'i18next';
import { base44 } from '@/api/base44Client';
import { notifyFailure } from '@/lib/notifyFailure';
import { failureReason } from '@/lib/serverReason';
import { setSkin, resolveSkin, hlidejRotaci } from '@/lib/theme';

// Which failed save may put the screen back (analysis 5, wave 1: two quick changes raced).
// Every save of one preference joins its queue; the returned function is called once with the
// outcome and gives back the `revert` to run, or null:
//   - a save that failed while a NEWER one is on its way puts nothing back (the screen already
//     shows the newer choice) — the newer one inherits its way back, so that a failure of both
//     ends at the last value the server confirmed, not at the choice that was refused;
//   - a save that succeeded makes the older ones in the queue irrelevant.
// No imports are used here on purpose: tests/failure-reason.js takes the function out of the source.
export function trackSave(queues, key, revert) {
  const q = queues[key] || (queues[key] = []);
  const me = [revert]; // a box: the way back may be replaced by an inherited one
  q.push(me);
  return (ok) => {
    const i = q.indexOf(me);
    if (i < 0) return null;
    if (ok) q.splice(0, i + 1);
    else if (q.splice(i, 1), q[i]) q[i][0] = me[0];
    else return me[0];
    return null;
  };
}

const queues = {};

// `revert` puts the screen back (it may be async — the language has to load first). It runs only
// when the failed save is the last one sent for that preference (see trackSave); the preference
// is the first word of the first field: language · skin_* · align_*.
export function saveAccountPref(userId, fields, revert) {
  if (!userId) return Promise.resolve(true);
  const settle = trackSave(queues, Object.keys(fields)[0].split('_')[0], revert);
  return base44.entities.User.update(userId, fields).then(() => { settle(true); return true; }, async (e) => {
    const back = settle(false);
    try { if (back) await back(); } catch { /* the message below still tells what happened */ }
    // the reason was put into words when the request failed — for a language switch that was the
    // language just refused; say it again in the language the screen is back in
    if (typeof e?.status === 'number') e.message = failureReason(e, i18next.t.bind(i18next));
    notifyFailure(i18next.t('notify:prefs.saveFailed'), e);
    return false;
  });
}

// Puts the look back to what the account had before a refused change (`prev` = the user object
// from before it): the account fields in memory, the skin on the screen and the daily rotation.
export function revertSkin(prev, patchUser) {
  // `prev` is always a signed-in account here — every caller saves only for one
  patchUser({ skin_id: prev.skin_id || '', skin_rotace: !!prev.skin_rotace, skin_custom: prev.skin_custom ?? null });
  setSkin(resolveSkin({ user: prev }));
  hlidejRotaci(prev.skin_rotace ? prev : null);
}
