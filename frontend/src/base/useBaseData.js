// The data of the Everyday view, read once for the whole screen:
//   projects  GET /api/kb/base-projects — every project I see with its counts and the last change (one request)
//   day       GET /api/kb/my-day        — the same sections as My day in the full app and in Focus
//   unread    unread notifications grouped by project (the number next to a project on the left)
//   unreadMsgs  how many of them are messages and comments (the pill "N new messages" leads to them in Activity)
//   chats     the assistant's recent conversations (the list under "Assistant")
//   lock      a locked instance (trial or subscription over) — every write is refused, the strip says why
// A changed project, the return to the tab or a phone waking up re-reads it (hooks/useLiveReload).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { pb } from '@/api/pb';
import { fetchMyDay } from '@/api/myDay';
import { base44 } from '@/api/base44Client';
import { chatSeznam } from '@/api/asistentApi';
import { sledujKolekci } from '@/api/udalosti';
import { loadKbConfig } from '@/hooks/useKbConfig';
import { useLiveReload } from '@/hooks/useLiveReload';
import { useTodayKey } from '@/hooks/useTodayKey';
import { dayWithoutPending, usePendingRemovals } from './pendingRemoval';

export function useBaseData(user) {
  const [projects, setProjects] = useState(null);
  const [truncated, setTruncated] = useState(false);
  const [failed, setFailed] = useState(false);
  const [day, setDay] = useState(null);
  const [unread, setUnread] = useState({});
  const [unreadMsgs, setUnreadMsgs] = useState({});
  const [unreadLoaded, setUnreadLoaded] = useState(false); // a project opened cold waits for it (BaseApp)
  const [chats, setChats] = useState([]);
  const [locked, setLocked] = useState('');
  const [demo, setDemo] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const email = (user && user.email) || '';

  const loadProjects = useCallback(() => pb.send('/api/kb/base-projects', { method: 'GET' })
    .then((r) => { if (!alive.current) return; setProjects(r.projects || []); setTruncated(!!r.truncated); setFailed(false); })
    .catch(() => { if (alive.current) setFailed(true); }), []);
  const loadDay = useCallback(() => fetchMyDay()
    .then((d) => { if (alive.current) setDay(d); })
    .catch(() => { /* My day keeps the last answer; the projects decide the error strip */ }), []);
  const loadUnread = useCallback(() => base44.entities.Notification
    .listPage('-created', 1, 200, { rawFilter: 'read = false && map != ""', fields: 'id,map,read,type' })
    .then((res) => {
      if (!alive.current) return;
      const by = {};
      const msgs = {};
      for (const n of res.items || []) {
        if (!n.map_id) continue;
        (by[n.map_id] = by[n.map_id] || []).push(n.id);
        // "shared with you" or "a task is yours" are news, but not messages: Activity has nothing of them to show
        if (n.type === 'node_comment') msgs[n.map_id] = (msgs[n.map_id] || 0) + 1;
      }
      setUnread(by);
      setUnreadMsgs(msgs);
      setUnreadLoaded(true);
    })
    .catch(() => { /* no numbers rather than wrong ones */ }), []);
  const loadChats = useCallback(() => chatSeznam()
    .then((r) => { if (alive.current) setChats(r.chats || []); })
    .catch(() => { /* the assistant may be switched off — the list stays empty */ }), []);

  const reload = useCallback(() => {
    if (!email) return;
    loadProjects();
    loadDay();
    loadUnread();
  }, [email, loadProjects, loadDay, loadUnread]);

  const dayKey = useTodayKey(); // a page left open overnight shows the new day
  useEffect(() => { reload(); }, [reload, dayKey]);
  useEffect(() => { if (email) loadChats(); }, [email, loadChats]);
  useLiveReload(reload);

  // a new notification (a message in a project, an assigned task) → the numbers on the left at once
  useEffect(() => {
    if (!email) return undefined;
    let timer = null;
    const later = () => { clearTimeout(timer); timer = setTimeout(loadUnread, 250); };
    const stop = sledujKolekci('notifications', later);
    return () => { clearTimeout(timer); stop(); };
  }, [email, loadUnread]);

  useEffect(() => {
    let on = true;
    loadKbConfig()
      .then((cfg) => {
        if (!on) return;
        setDemo(!!(cfg && cfg.demo));
        setLocked(cfg && cfg.subscription_ended ? 'subscription.ended' : (cfg && cfg.trial_until && cfg.trial_expired ? 'trial.expired' : ''));
      })
      .catch(() => { /* no config → no strip */ });
    return () => { on = false; };
  }, []);

  // opening a project reads its notifications: the number on the left goes away, the bell too
  const markProjectRead = useCallback((mapId) => {
    const ids = unread[mapId] || [];
    if (!ids.length) return;
    setUnread((prev) => { const next = { ...prev }; delete next[mapId]; return next; });
    setUnreadMsgs((prev) => { const next = { ...prev }; delete next[mapId]; return next; });
    for (const id of ids.slice(0, 50)) base44.entities.Notification.update(id, { read: true }).catch(() => {});
  }, [unread]);

  // a task deleted in Everyday waits for the end of its "Undo" notice — My day goes without it (base/pendingRemoval.js)
  const removals = usePendingRemovals();
  const dayShown = useMemo(() => dayWithoutPending(day), [day, removals]);

  return { projects, truncated, failed, day: dayShown, unread, unreadMsgs, unreadLoaded, chats, locked, demo, reload, loadProjects, loadDay, loadChats, markProjectRead, setProjects };
}
