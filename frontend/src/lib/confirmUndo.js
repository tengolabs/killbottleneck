// The two shapes of protection in the app (analysis 5, x3-1) — WHAT happens decides, not where:
//   · it cannot be taken back → askIrreversible(): the app's own dialog names the thing and says
//     what goes with it; afterwards sayDone() says what happened;
//   · it can be taken back    → do it at once and sayDone(key, vars, undo): the same notice with "Undo".
// "Undo" is offered only where taking the action back restores the state completely and causes
// nothing new outside (an e-mail, a notification to somebody else, a dead key or link).
// Texts live in the lazy `confirm` namespace: ask.<thing>, done.<what>, label.<verb>.
import i18next from 'i18next';
import { ensureNs } from '@/i18n/lazyNs';
import { askDelete } from '@/lib/appDialogs';
import { notifyUndo } from '@/lib/undoNotice';
import '@/lib/noticePlace'; // every screen of the full app that says something through here gets the placed notice

export async function confirmText(key, vars) {
  try { await ensureNs('confirm'); } catch { /* a failed chunk shows the key — still a question, never a silent yes */ }
  return i18next.t(`confirm:${key}`, vars);
}

// "a, b and c" in the language of the app (what disappears together with the thing)
export function listText(parts) {
  const list = parts.filter(Boolean);
  try { return new Intl.ListFormat(i18next.language, { style: 'long', type: 'conjunction' }).format(list); } catch { return list.join(', '); }
}

// opts.label = key of the confirming verb when it is not "Delete" (label.revoke, label.leave…);
// opts.extra = a ready sentence appended to the question (counts the caller already has);
// opts.keep = the refusing button says "Keep" instead of "Cancel";
// opts.creates = nothing is destroyed (a project is created and people are notified) — the
// confirming button is not red
export async function askIrreversible(key, vars, opts = {}) {
  const message = [await confirmText(key, vars), opts.extra].filter(Boolean).join(' ');
  if (!opts.label) return askDelete(message);
  return askDelete(message, {
    title: await confirmText('title'), confirmLabel: await confirmText(opts.label), danger: !opts.creates,
    // the verb is "Cancel …" (a key, a link): the refusing button must not say "Cancel" too
    ...(opts.keep ? { cancelLabel: await confirmText('label.keep') } : {}),
  });
}

export async function sayDone(key, vars, undo, opts) {
  return notifyUndo(await confirmText(key, vars), undo, opts);
}
