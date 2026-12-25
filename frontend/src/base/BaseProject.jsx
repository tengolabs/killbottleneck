// A project in the Everyday view (the approved mock-up): the goal on top, the tasks as an indented list —
// groups (a task with subtasks) as cards that fold, single tasks under "Other tasks" — then the Activity
// ("Dění": who ticked off, added or assigned what + the messages and comments, oldest first, like a
// conversation) and the field at the bottom. The map itself stays in the full app ("Open the map").
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ArrowDown, ChevronDown, Ellipsis, Eye, Lock, Map as MapIcon, Plus, Target, Users, Check, UserPlus, Flag, CircleDot, Trash2, CornerDownRight, RotateCcw } from 'lucide-react';
import { TaskRow, Avatar } from './BaseParts';
import { buildTree, leavesUnder, nodeTitle, statusOf, isEmoji, stampOf, relDay } from './util';
import { loadFeed } from './useTaskOps';
import { useLiveReload } from '@/hooks/useLiveReload';
import { projectLevel } from '@/lib/permissions';

const FEED_ICON = { done: Check, started: CircleDot, reopened: RotateCcw, added: Plus, owner: UserPlus, deadline: Flag, removed: Trash2 };

export function useFeed(map, apexId) {
  const [feed, setFeed] = useState(null);
  const [failed, setFailed] = useState(false);
  const mapId = map ? map.id : '';
  const titles = useRef({});
  titles.current = Object.fromEntries(((map && map.nodes) || []).map((n) => [n.id, nodeTitle(n)]));
  // the project shown now: a late reload of the one shown before must not fill this one's Activity (see useMap)
  const current = useRef(mapId);
  current.current = mapId;
  const reload = useCallback(() => {
    if (!mapId) return;
    loadFeed(mapId, apexId, (id) => titles.current[id] || '')
      .then((items) => { if (current.current !== mapId) return; setFeed(items); setFailed(false); })
      .catch(() => { if (current.current === mapId) setFailed(true); });
  }, [mapId, apexId]);
  useEffect(() => { setFeed(null); reload(); }, [reload]);
  // a colleague's tick changes the map, not the comments: Activity follows both, or the list and Activity disagreed
  useLiveReload(reload, ['comments', 'goalmaps']);
  return { feed, failed, reload };
}

export default function BaseProject({ mapState, summary, user, me, meName, nameOf, ops, unreadAtOpen, onOpenTask, onPlanMenu, onAssignMenu,
  onTarget, target, onPeople, onOpenMap, onProjectMenu, hideDone, onBack, composer, feedState, freshIds }) {
  const { t } = useTranslation(['base', 'common']);
  const { map, failed } = mapState;
  const tree = useMemo(() => (map ? buildTree(map) : null), [map]);
  const [shut, setShut] = useState(() => new Set());
  const feedRef = useRef(null);
  const scrollRef = useRef(null);

  if (failed && !map) {
    return (
      <>
        <header className="zb-head">
          <button type="button" className="kb-btn kb-btn-ghost kb-btn-icon zb-back h-9 w-9" onClick={onBack} aria-label={t('base:nav.back')}><ArrowLeft className="w-5 h-5" /></button>
          <h1 className="flex-1">{summary ? summary.title : ''}</h1>
        </header>
        <div className="zb-scroll"><div className="zb-wrap"><div className="kb-card p-5 text-sm" data-testid="zb-proj-missing">{t('base:proj.notFound')}</div></div></div>
      </>
    );
  }
  if (!map || !tree) {
    return (
      <>
        <header className="zb-head"><div className="kb-skeleton h-7 w-56 rounded-md" /></header>
        <div className="zb-scroll"><div className="zb-wrap"><div className="kb-skeleton h-48 rounded-xl" /></div></div>
      </>
    );
  }

  const level = projectLevel(map, user);
  const projAcc = ops.access(map, null);
  const save = projAcc.perms.edit;
  const share = projAcc.perms.share;
  const apex = tree.apex;
  const icon = apex && isEmoji(apex.data && apex.data.icon) ? apex.data.icon : '';
  const goal = (apex && apex.data && (apex.data.apexText || apex.data.title)) || map.title;
  const leaves = apex ? leavesUnder(tree, apex.id) : [];
  const doneN = leaves.filter((n) => statusOf(n) === 'done').length;
  const priv = !(map.shared_with || []).length && !map.team_access;
  const members = [map.created_by, ...(map.shared_with || [])].filter((v, i, a) => v && a.indexOf(v) === i);
  const editors = [map.created_by, ...(map.shared_with_edit || [])].filter((v, i, a) => v && a.indexOf(v) === i);
  const commentsOf = {};
  for (const ev of (feedState.feed || [])) if (ev.type === 'comment' && ev.nodeId && apex && ev.nodeId !== apex.id) commentsOf[ev.nodeId] = (commentsOf[ev.nodeId] || 0) + 1;

  const itemOf = (n) => ({
    key: n.id, kind: 'node', id: n.id, mapId: map.id, nodeId: n.id, title: nodeTitle(n) || t('common:misc.untitled'),
    status: statusOf(n), deadline: (n.data && n.data.deadline) || '', planned: (n.data && (n.data.plannedOn || n.data.pinnedOn)) || '',
    owner: (n.data && n.data.owner) || '', addedBy: (n.data && n.data.addedBy) || '', comments: commentsOf[n.id] || 0,
  });
  const visible = (n) => !(hideDone && statusOf(n) === 'done');
  const rowFor = (n, depth) => {
    const item = itemOf(n);
    const acc = ops.access(map, item);
    return (
      <TaskRow key={n.id} item={item} opts={{
        owner: true, me, meLabel: meName, nameOf, depth, fresh: freshIds.has(n.id),
        canStatus: acc.perms.status, deniedStatus: acc.reason, canPlan: acc.perms.plan, canAssign: acc.perms.assign,
        onToggle: () => ops.toggle(item, acc), onOpen: () => onOpenTask(map.id, n.id),
        onPlan: (el) => onPlanMenu(el, item, acc), onAssign: (el) => onAssignMenu(el, item, map, acc),
      }} />
    );
  };
  const rowsOf = (list, depth) => list.filter(visible).flatMap((n) => [rowFor(n, depth), ...(tree.kids(n.id).length ? rowsOf(tree.kids(n.id), depth + 1) : [])]);

  const top = apex ? tree.kids(apex.id) : [];
  const groups = top.filter((n) => tree.kids(n.id).length);
  const singles = top.filter((n) => !tree.kids(n.id).length);
  const toggleShut = (id) => setShut((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  const lvlNote = !save && (level === 'read' || level === 'work') ? (
    <div className="zb-note kb-card" data-testid="zb-ro-note">
      <Eye className="w-4 h-4 shrink-0 mt-0.5" />
      <span>
        {t(level === 'work' ? 'base:proj.workNote' : 'base:proj.readOnly')}{' '}
        {map.team_access === 'edit' ? t('base:people.teamEdit') : t('base:proj.changedBy', { names: editors.map((e) => (e === me ? t('base:det.you') : nameOf(e))).join(', ') })}
      </span>
    </div>
  ) : null;

  const feed = feedState.feed;
  return (
    <>
      <header className="zb-head">
        <button type="button" className="kb-btn kb-btn-ghost kb-btn-icon zb-back h-9 w-9" onClick={onBack} aria-label={t('base:nav.back')} title={t('base:nav.back')}>
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex-1 min-w-0">
          <h1 data-testid="zb-proj-title">{icon ? <span aria-hidden="true">{icon}</span> : null}<span className="zb-tt">{map.title}</span></h1>
          <div className="zb-head-sub">
            {goal && goal !== map.title && <span className="inline-flex items-center gap-1 min-w-0"><Target className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{goal}</span></span>}
            {leaves.length > 0 && (
              <>
                <span className="zb-progress" title={t('base:proj.progress', { done: doneN, total: leaves.length })}><i style={{ width: `${Math.round((doneN / leaves.length) * 100)}%` }} /></span>
                <span>{doneN}/{leaves.length}</span>
              </>
            )}
            {priv && <span className="zb-chip"><Lock /><span>{t('base:proj.private')}</span></span>}
          </div>
        </div>
        <span className="zb-avs zb-hide-ph" title={members.map((m) => (m === me ? t('base:det.you') : nameOf(m))).join(', ')}>
          {members.slice(0, 4).map((m) => <Avatar key={m} email={m} label={m === me ? meName : nameOf(m)} />)}
        </span>
        <button type="button" className="kb-btn kb-btn-outline kb-btn-sm zb-hide-ph" onClick={onPeople} data-testid="zb-people">
          <Users className="w-4 h-4" /> {share ? t('base:proj.share') : t('base:proj.people')}
        </button>
        <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm zb-hide-ph" onClick={() => onOpenMap(map, null)} title={t('base:proj.openMapHint')} data-testid="zb-open-map">
          <MapIcon className="w-4 h-4" /> {t('base:proj.openMap')}
        </button>
        <button type="button" className="kb-btn kb-btn-ghost kb-btn-icon h-9 w-9" title={t('base:proj.more')} aria-label={t('base:proj.more')} onClick={(e) => onProjectMenu(e.currentTarget, map, { save, share })} data-testid="zb-proj-menu">
          <Ellipsis className="w-4 h-4" />
        </button>
      </header>
      <div className="zb-scroll" ref={scrollRef} data-testid="zb-proj">
        <div className="zb-wrap">
          {unreadAtOpen > 0 && (
            <div className="flex justify-center mb-2">
              <button type="button" className="kb-btn kb-btn-primary kb-btn-sm" onClick={() => feedRef.current && feedRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })} data-testid="zb-unread-pill">
                <ArrowDown className="w-3.5 h-3.5" /> {t('base:proj.unread', { count: unreadAtOpen })}
              </button>
            </div>
          )}
          {map.kind === 'process' && <div className="zb-note kb-card"><CircleDot className="w-4 h-4 shrink-0 mt-0.5" /><span>{t('base:proj.processNote')}</span></div>}
          {lvlNote}
          {groups.map((g) => {
            const ls = leavesUnder(tree, g.id);
            const dn = ls.filter((n) => statusOf(n) === 'done').length;
            const isShut = shut.has(g.id);
            return (
              <section key={g.id} className="zb-group kb-card" data-shut={isShut ? '1' : undefined} data-testid="zb-group">
                <div className="zb-group-head">
                  <button type="button" className="kb-btn kb-btn-ghost kb-btn-icon h-8 w-8" aria-expanded={!isShut} title={t('base:proj.toggleGroup')} aria-label={t('base:proj.toggleGroup')} onClick={() => toggleShut(g.id)}>
                    <ChevronDown className="w-4 h-4 zb-chev" />
                  </button>
                  <h3><button type="button" className="text-left w-full" onClick={() => toggleShut(g.id)}>{nodeTitle(g) || t('common:misc.untitled')}</button></h3>
                  <span className="zb-cnt">{dn}/{ls.length}</span>
                  <button type="button" className="kb-btn kb-btn-ghost kb-btn-icon h-8 w-8" title={t('base:det.label')} aria-label={t('base:det.label')} onClick={() => onOpenTask(map.id, g.id)}>
                    <Ellipsis className="w-4 h-4" />
                  </button>
                </div>
                {!isShut && (
                  <div className="zb-rows">
                    {rowsOf(tree.kids(g.id), 1)}
                    {save && (
                      <button type="button" className="zb-add-sub" onClick={() => onTarget({ parentId: g.id, title: nodeTitle(g) })} data-testid="zb-add-here"
                        aria-pressed={target && target.parentId === g.id}>
                        <Plus className="w-3.5 h-3.5" /> {t('base:proj.addHere')}
                      </button>
                    )}
                  </div>
                )}
              </section>
            );
          })}
          {(singles.length > 0 || !groups.length) && (
            <section className="zb-group kb-card" data-testid="zb-singles">
              {groups.length > 0 && (
                <div className="zb-group-head pl-3"><h3>{t('base:proj.otherTasks')}</h3><span className="zb-cnt">{singles.filter((n) => statusOf(n) === 'done').length}/{singles.length}</span></div>
              )}
              <div className={groups.length ? 'zb-rows' : ''}>
                {singles.filter(visible).map((n) => rowFor(n, 0))}
                {!singles.length && <p className="text-sm text-muted-foreground p-3" data-testid="zb-proj-empty">{t('base:proj.noTasks')}</p>}
              </div>
            </section>
          )}
          <div ref={feedRef} className="zb-feed-head" data-testid="zb-feed-head">
            <h2>{t('base:feed.title')}</h2><span className="zb-line" /><span className="text-2xs text-muted-foreground">{t('base:feed.who')}</span>
          </div>
          {feedState.failed && !feed && <p className="text-xs text-muted-foreground">{t('base:feed.loadFailed')}</p>}
          {feed && !feed.length && <p className="text-xs text-muted-foreground" data-testid="zb-feed-empty">{t('base:feed.empty')}</p>}
          {feed && feed.length > 0 && (
            <div className="zb-feed" data-testid="zb-feed">
              {feed.map((ev) => <FeedItem key={ev.key} ev={ev} me={me} nameOf={nameOf} fresh={freshIds.has(ev.key)} />)}
            </div>
          )}
        </div>
      </div>
      {composer}
    </>
  );
}

function FeedItem({ ev, me, nameOf, fresh }) {
  const { t } = useTranslation('base');
  const who = !ev.who ? t('last.someone') : ev.who === me ? t('last.you') : nameOf(ev.who);
  const when = stampOf(ev.when);
  if (ev.type === 'comment') {
    const mine = ev.who === me;
    return (
      <div className={`zb-ev ${mine ? 'zb-ev-mine' : ''}`} data-fresh={fresh ? '1' : undefined} data-testid="zb-feed-msg">
        {!mine && <Avatar email={ev.who} label={who} />}
        <div className="zb-bubble kb-card">
          <div className="zb-bubble-who">{mine ? t('last.you') : who}<span className="text-muted-foreground font-normal">{when}</span></div>
          {ev.onTask && <div className="text-2xs text-muted-foreground flex items-center gap-1"><CornerDownRight className="w-3 h-3" />{t('feed.toTask', { title: ev.onTask })}</div>}
          {ev.text}
        </div>
      </div>
    );
  }
  const Icon = FEED_ICON[ev.type] || CircleDot;
  let text;
  if (ev.type === 'owner') text = ev.to ? t('feed.assigned', { who, title: ev.title, to: ev.to === me ? t('det.you') : nameOf(ev.to) }) : t('feed.unassigned', { who, title: ev.title });
  else if (ev.type === 'deadline') text = ev.to ? t('feed.deadline', { who, title: ev.title, to: relDay(ev.to, t) }) : t('feed.deadlineCleared', { who, title: ev.title });
  else text = t(`last.${ev.type === 'added' ? 'created' : ev.type === 'removed' ? 'deleted' : ev.type}`, { who, title: ev.title });
  return (
    <div className="zb-ev zb-ev-change" data-testid="zb-feed-change">
      <span className="zb-ev-ico"><Icon className="w-3.5 h-3.5" /></span>
      <span className="min-w-0">{text}</span>
      <span className="zb-ev-time">{when}</span>
    </div>
  );
}
