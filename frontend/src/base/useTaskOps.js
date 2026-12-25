// What a task row and the task details do in the Everyday view — the same writes as the full app and Focus
// (lib/taskActions.js, /api/kb/node-update, /api/kb/node-add, /api/kb/share), each one with its undo and,
// when it fails, the reason + "Try again" (never a silent no). Who may do what: lib/permissions.js.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { base44 } from '@/api/base44Client';
import { pb } from '@/api/pb';
import { shareMap } from '@/api/kb';
import { nodeRemove } from '@/api/kbSend';
import { setStatus, setPlan, patchNodeData } from '@/lib/taskActions';
import { addNodeToMap } from '@/lib/mapNodes';
import { notifyUndo } from '@/lib/undoNotice';
import { notifyFailureRetry, notifyFailure } from '@/lib/notifyFailure';
import { toast } from '@/components/ui/use-toast';
import { reloadAfterOwnChange, useLiveReload } from '@/hooks/useLiveReload';
import { projectLevel, stepPermissions, deniedReasonKey } from '@/lib/permissions';
import { confirmAssign, accessOfMap } from '@/lib/people';
import { relDay, nodeTitle } from './util';
import { deferRemoval, usePendingRemovals, withoutPending } from './pendingRemoval';

// One project, read whole (its steps and links) — for the indented list and the task details.
export function useMap(mapId) {
  const [map, setMap] = useState(null);
  const [failed, setFailed] = useState(false);
  // the project shown now: a reload of the one shown before (a late refresh — a delete is sent up to 7 s after its
  // click, base/pendingRemoval.js) must not put that project on this one's screen
  const current = useRef(mapId);
  current.current = mapId;
  const reload = useCallback(() => {
    if (!mapId) return Promise.resolve();
    return base44.entities.GoalMap.filter({ id: mapId })
      .then((list) => { if (current.current !== mapId) return; const m = (list || [])[0] || null; setMap(m); setFailed(!m); })
      .catch(() => { if (current.current === mapId) setFailed(true); });
  }, [mapId]);
  useEffect(() => { setMap(null); setFailed(false); reload(); }, [reload]);
  // a colleague's change, the assistant's confirmed card (kb-map-changed), coming back to the tab
  useLiveReload(reload, 'goalmaps', !!mapId);
  // a task deleted here waits for the end of its "Undo" notice — the project is shown without it (base/pendingRemoval.js)
  const removals = usePendingRemovals();
  const shown = useMemo(() => withoutPending(map), [map, removals]);
  return { map: shown, failed, reload, setMap };
}

const targetOf = (item) => (item.kind === 'task'
  ? { kind: 'task', id: item.id, mapId: item.mapId, nodeId: '' }
  : { kind: 'node', id: item.nodeId, mapId: item.mapId, nodeId: item.nodeId });

export function useTaskOps({ user, locked, refresh }) {
  const { t, i18n } = useTranslation(['base', 'common']);
  const me = (user && user.email) || '';

  // what I may do with this task: the level in its project + whether it is my work + whether I added it (a
  // collaborator renames and removes a task they added themselves — Richard 23 Dec 2026)
  const access = useCallback((project, item) => {
    const level = project ? projectLevel(project, user) : 'owner';
    const perms = stepPermissions({ level, mine: !!item && item.owner === me, locked, added: !!item && !!me && item.addedBy === me, apex: !item });
    const reasonKey = deniedReasonKey(perms, locked);
    return { level, perms, reason: perms.reason ? t(`common:${reasonKey}`) : '' };
  }, [user, me, locked, t]);

  const say = useCallback((text) => toast({ title: text }), []);

  const toggle = useCallback(async (item, acc) => {
    if (acc && !acc.perms.status) { say(acc.reason); return; }
    const prev = item.status || 'todo';
    const next = prev === 'done' ? 'todo' : 'done';
    const target = targetOf(item);
    try {
      await setStatus(target, next);
      notifyUndo(next === 'done' ? t('base:toast.done', { title: item.title }) : t('base:toast.reopened', { title: item.title }),
        () => setStatus(target, prev).then(() => { reloadAfterOwnChange(); refresh(); }), { after: refresh });
    } catch (e) {
      notifyFailureRetry(t('common:rowActions.failed'), e, () => toggle(item, acc));
    }
    refresh();
  }, [refresh, say, t]);

  const status = useCallback(async (item, value, acc) => {
    if (acc && !acc.perms.status) { say(acc.reason); return; }
    const prev = item.status || 'todo';
    if (prev === value) return;
    const target = targetOf(item);
    try {
      await setStatus(target, value);
      notifyUndo(t(`base:toast.status_${value}`, { title: item.title }), () => setStatus(target, prev).then(refresh), { after: refresh });
    } catch (e) {
      notifyFailureRetry(t('common:rowActions.failed'), e, () => status(item, value, acc));
    }
    refresh();
  }, [refresh, say, t]);

  const planTo = useCallback(async (item, day, acc) => {
    if (acc && !acc.perms.plan) { say(acc.reason); return; }
    const prev = item.planned || '';
    const target = targetOf(item);
    try {
      await setPlan(target, day);
      notifyUndo(day ? t('base:toast.planned', { when: relDay(day, t) }) : t('base:toast.unplanned'),
        () => setPlan(target, prev).then(refresh), { description: item.title, after: refresh });
    } catch (e) {
      notifyFailureRetry(t('common:rowActions.failed'), e, () => planTo(item, day, acc));
    }
    refresh();
  }, [refresh, say, t, i18n.language]);

  // the deadline is an agreement with somebody — it changes only here, on purpose (never from a row)
  const deadlineTo = useCallback(async (item, day, acc) => {
    if (acc && !acc.perms.edit) { say(acc.reason); return; }
    const prev = item.deadline || '';
    try {
      await patchNodeData(item.mapId, item.nodeId, { deadline: day || '' });
      notifyUndo(day ? t('base:toast.deadline', { when: relDay(day, t) }) : t('base:toast.deadlineCleared'),
        () => patchNodeData(item.mapId, item.nodeId, { deadline: prev }).then(refresh), { description: item.title, after: refresh });
    } catch (e) {
      notifyFailureRetry(t('common:rowActions.failed'), e, () => deadlineTo(item, day, acc));
    }
    refresh();
  }, [refresh, say, t, i18n.language]);

  // assign — the one question before work goes to somebody who cannot do it in this project (lib/people.js)
  const assign = useCallback(async (item, email, project, nameOf, acc) => {
    if (acc && !acc.perms.assign) { say(acc.reason); return; }
    const prev = item.owner || '';
    if (prev === email) return;
    if (email) {
      const ok = await confirmAssign({
        email, name: nameOf ? nameOf(email) : email, access: accessOfMap(project),
        share: async (who) => {
          try {
            const res = await shareMap({ action: 'share', mapId: item.mapId, email: who, permission: 'work', quiet: true });
            if (res && res.error) { notifyFailure(t('base:toast.shareFailed'), new Error(res.error)); return false; }
            return true;
          } catch (e) { notifyFailure(t('base:toast.shareFailed'), e); return false; }
        },
      });
      if (!ok) return;
    }
    try {
      await patchNodeData(item.mapId, item.nodeId, { owner: email || '' });
      notifyUndo(email ? t('base:toast.assigned', { name: email === me ? t('base:det.you') : (nameOf ? nameOf(email) : email) }) : t('base:toast.unassigned'),
        () => patchNodeData(item.mapId, item.nodeId, { owner: prev }).then(refresh), { description: item.title, after: refresh });
    } catch (e) {
      notifyFailureRetry(t('common:rowActions.failed'), e, () => assign(item, email, project, nameOf, acc));
    }
    refresh();
  }, [refresh, say, t, me]);

  const describe = useCallback(async (item, text) => {
    try { await patchNodeData(item.mapId, item.nodeId, { description: text }); refresh(); return true; } catch (e) { notifyFailure(t('base:det.saveFailed'), e); return false; }
  }, [refresh, t]);

  const rename = useCallback(async (item, title) => {
    const clean = String(title || '').trim();
    if (!clean || clean === item.title) return true;
    try { await patchNodeData(item.mapId, item.nodeId, { title: clean }); refresh(); return true; } catch (e) { notifyFailure(t('base:det.saveFailed'), e); return false; }
  }, [refresh, t]);

  // a new task: under the goal (or the group it was asked for), on me; from My day planned for today
  const add = useCallback(async (mapId, parentId, title, extra) => {
    const { nodeId } = await addNodeToMap(mapId, parentId || 'auto', title, { owner: me, status: 'todo', ...(extra || {}) });
    reloadAfterOwnChange();
    return nodeId;
  }, [me]);

  // delete with "Undo" (Richard 24 Dec 2026): the task disappears at once and goes from the server only when the notice
  // is gone; "Undo" brings it back before anything was sent; a refused delete brings it back with the reason
  const remove = useCallback(async (item) => {
    const r = deferRemoval(item.mapId, item.nodeId, {
      sent: () => { reloadAfterOwnChange(); refresh(); },
      failed: (e) => notifyFailure(t('base:det.deleteFailed'), e),
    });
    r.notice = notifyUndo(t('base:det.deleted'), r.cancel, { description: item.title, gone: r.send });
    return true;
  }, [refresh, t]);

  const undoAdd = useCallback((mapId, nodeId) => nodeRemove(mapId, nodeId).then(() => { reloadAfterOwnChange(); refresh(); }), [refresh]);

  // a message to the project = a comment at its goal (everybody who sees the project may write one)
  const message = useCallback(async (mapId, apexId, text) => {
    const created = await base44.entities.Comment.create({ goalmap_id: mapId, node_id: apexId, text });
    return created;
  }, []);

  return { access, toggle, status, planTo, deadlineTo, assign, describe, rename, add, remove, undoAdd, message, say, me };
}

// the activity of a project: changes (who ticked off, added, assigned…) + messages and comments, oldest first
export async function loadFeed(mapId, apexId, titleOf) {
  const [changes, comments] = await Promise.all([
    pb.send(`/api/kb/map-changes?map=${encodeURIComponent(mapId)}&range=30`, { method: 'GET' }).catch(() => null),
    base44.entities.Comment.filter({ goalmap_id: mapId }, '-created_date', 80).catch(() => null),
  ]);
  if (!changes && !comments) throw new Error('feed');
  const items = [];
  const g = (changes && changes.groups) || {};
  const push = (list, type) => { for (const c of list || []) items.push({ key: `${type}:${c.id}:${c.when}`, type, title: c.title, to: c.to, from: c.from, who: c.actor, when: c.when, nodeId: c.id }); };
  push(g.done, 'done');
  for (const c of g.started || []) items.push({ key: `st:${c.id}:${c.when}`, type: c.to === 'in_progress' ? 'started' : 'reopened', title: c.title, to: c.to, who: c.actor, when: c.when, nodeId: c.id });
  push(g.added, 'added');
  push(g.owner, 'owner');
  push(g.deadline, 'deadline');
  push(g.removed, 'removed');
  for (const c of comments || []) {
    items.push({ key: `c:${c.id}`, type: 'comment', text: c.text, who: c.author_email, when: c.created_date, nodeId: c.node_id,
      onTask: c.node_id && c.node_id !== apexId ? (titleOf(c.node_id) || '') : '' });
  }
  items.sort((a, b) => String(a.when).localeCompare(String(b.when)));
  return items.slice(-80);
}

export { nodeTitle };
