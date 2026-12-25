// Everyday's delete with "Undo" (Richard 24 Dec 2026, answer 2). The task disappears at once and the notice
// "Deleted · Undo" stays for 7 s; the delete goes to the server only when the notice is gone — it runs out, the next
// notice replaces it, Everyday is left (leaveRemovals: the map, Expert, Focus) or the page is (sent with keepalive, so
// the browser finishes it). "Undo" cancels it before anything was sent, so the comments, reminders, notifications and
// the addedBy stamp stay whole (lib/confirmUndo.js: Undo only where the state comes back completely — the server
// cannot bring a step back under its id and a collaborator cannot save the whole project). A delete the server refuses
// brings the task back with the server's reason. A browser that crashes within those 7 s leaves the task undeleted:
// the safe direction.
// Until then the data of the view leaves the task out (useMap, useBaseData, BaseCalendar ask isPendingRemoval).
import { useEffect, useState } from 'react';
import { pb } from '@/api/pb';
import { UNDO_MS } from '@/lib/undoNotice';

// just after the notice is gone (lib/undoNotice.jsx): its "Undo" is never on the screen for a delete already sent
export const REMOVAL_DELAY_MS = UNDO_MS + 100;

// `${mapId}/${nodeId}` → 'wait' (hidden, nothing sent) | 'sent' (deleted on the server: stays hidden while Everyday is
// open — a view's data may hold it until its next read; leaving Everyday forgets it, everything is read anew there)
const hidden = new Map();
const live = new Set(); // the deletes not sent yet ({ send }), for leaveRemovals
const subs = new Set();
const keyOf = (mapId, nodeId) => `${mapId}/${nodeId}`;
const emit = () => subs.forEach((f) => f());

export const isPendingRemoval = (mapId, nodeId) => hidden.has(keyOf(mapId, nodeId));

// re-renders the caller whenever a task hides or comes back; the number changes with every change
export function usePendingRemovals() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const f = () => setN((x) => x + 1);
    subs.add(f);
    return () => { subs.delete(f); };
  }, []);
  return n;
}

// A project without the tasks waiting for their delete (and without their links).
export function withoutPending(map) {
  if (!map || !hidden.size) return map;
  const gone = new Set((map.nodes || []).filter((n) => n && isPendingRemoval(map.id, n.id)).map((n) => n.id));
  if (!gone.size) return map;
  return {
    ...map,
    nodes: (map.nodes || []).filter((n) => !n || !gone.has(n.id)),
    edges: (map.edges || []).filter((e) => !e || (!gone.has(e.source) && !gone.has(e.target))),
  };
}

// My day's answer without them (every section that is a list of tasks)
export function dayWithoutPending(day) {
  if (!day || !day.sections || !hidden.size) return day;
  let changed = false;
  const sections = {};
  for (const [k, list] of Object.entries(day.sections)) {
    if (!Array.isArray(list)) { sections[k] = list; continue; }
    // a task record ("task") is no step: its nodeId is the step it hangs on, and the server keeps it when that step is
    // deleted (helpers.js, My day: an orphaned node_id does not lose the item)
    const kept = list.filter((it) => !(it && it.mapId && it.kind !== 'task' && isPendingRemoval(it.mapId, it.nodeId || it.id)));
    if (kept.length !== list.length) changed = true;
    sections[k] = kept;
  }
  return changed ? { ...day, sections } : day;
}

// Hides the task now and returns { send, cancel, notice }: send() = the delete goes now (once) and its notice closes,
// cancel() = "Undo", the task is back; `notice` = the notice to close (set by the caller). sent() runs after the server
// deleted it, failed(err) after it refused.
export function deferRemoval(mapId, nodeId, { sent, failed } = {}) {
  const k = keyOf(mapId, nodeId);
  // the account that deleted it: signing out clears the sign-in before the page goes (api/base44Client.js logout) and
  // the delete sent on the way out must still be this account's
  const token = pb.authStore.token;
  const r = { notice: null };
  let settled = false;
  let timer = 0;
  const stop = () => {
    settled = true;
    clearTimeout(timer);
    window.removeEventListener('pagehide', onLeave);
    live.delete(r);
  };
  r.send = (leaving) => {
    if (settled) return;
    stop();
    if (r.notice) r.notice.dismiss(); // nothing is left for its "Undo" to cancel
    hidden.set(k, 'sent');
    const done = () => { if (sent) sent(); };
    pb.send('/api/kb/node-update', {
      method: 'POST',
      body: { mapId, nodeId, remove: true },
      ...(token ? { headers: { Authorization: token } } : {}),
      ...(leaving === true ? { keepalive: true } : {}),
    }).then(done, (e) => {
      // gone already (another tab, a colleague): what this delete wanted
      if (e && e.status === 404) { done(); return; }
      hidden.delete(k);
      emit();
      if (failed) failed(e);
    });
  };
  // after send() its notice is gone (dismissed at once; it runs out before the timer sends): nothing to cancel then
  r.cancel = () => {
    if (settled) return;
    stop();
    hidden.delete(k);
    emit();
  };
  const onLeave = () => r.send(true);
  timer = setTimeout(r.send, REMOVAL_DELAY_MS);
  window.addEventListener('pagehide', onLeave);
  live.add(r);
  hidden.set(k, 'wait');
  emit();
  return r;
}

// Everyday is left (BaseApp unmounts: "Show in map", Expert, Focus, signing out): the deletes waiting go now and their
// notices close — the other views read the server, so the task would stand there for the rest of the 7 s and an edit
// of it would meet the delete as a conflict. What is hidden as deleted is forgotten: back in Everyday everything is
// read anew (and a step that came back under its id, e.g. by a project version restored in Expert, shows again).
export function leaveRemovals() {
  [...live].forEach((r) => r.send(true));
  for (const [k, v] of [...hidden]) if (v === 'sent') hidden.delete(k);
}
