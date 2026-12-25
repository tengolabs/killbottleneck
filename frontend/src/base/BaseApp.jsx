// The Everyday view ("Základ", Dec 2026) — the middle level between Focus (lite) and the full app, built after
// the mock-up Richard approved (8099/kb-tri-urovne): on the left My day, the calendar, the assistant with its
// conversations and the projects like conversations; in the middle the chosen project as an indented list with
// its Activity, and one field at the bottom. The same data and the same server rules as the full app — this
// is another face of it, not another product. A lazy chunk of its own (/base); nothing here is in the lite bundle.
//
// Phone (< 900 px): the left list is the home screen; My day, the calendar and a project are screens of their own
// with a back arrow; the task details and the assistant take the whole screen.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams, Routes, Route } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import i18next from 'i18next';
import './base.css';
import csBase from '@/i18n/cs/base.json';
import enBase from '@/i18n/en/base.json';
import { useAuth } from '@/lib/AuthContext';
import { useAsistent } from '@/lib/AsistentContext';
import { useAiModes, stavAsistenta } from '@/hooks/useAiEnabled';
import { useMedia } from '@/lib/useMedia';
import { usePeople } from '@/lib/people';
import { labelForEmail } from '@/lib/memberLabel';
import { switchLevel, markBaseVisit } from '@/lib/uiLevel';
import { base44 } from '@/api/base44Client';
import { ulozUdalost } from '@/api/udalosti';
import { notifyUndo } from '@/lib/undoNotice';
import { notifyFailure } from '@/lib/notifyFailure';
import { toast } from '@/components/ui/use-toast';
import { todayKey, shiftDay } from '@/lib/day';
import SkinPattern from '@/components/shared/SkinPattern';
import BaseSidebar from './BaseSidebar';
import BaseMyDay from './BaseMyDay';
import BaseProject, { useFeed } from './BaseProject';
import BaseComposer from './BaseComposer';
import BaseTaskPanel from './BaseTaskPanel';
import BaseCalendar from './BaseCalendar';
import { useBaseData } from './useBaseData';
import { useTaskOps, useMap } from './useTaskOps';
import { leaveRemovals } from './pendingRemoval';
import { buildTree, nodeTitle, DAY_IDEAS } from './util';

// Everyday's texts come with its chunk (fetched beside it) instead of one round trip later through useLazyNs — on a
// phone on mobile data every round trip before the first screen counts (the plan's target: Everyday's first visit
// at most 20 % slower than Focus). Both languages, as lazyNs loads them, so a language switch needs nothing.
i18next.addResourceBundle('cs', 'base', csBase, true, true);
i18next.addResourceBundle('en', 'base', enBase, true, true);

// Menus and dialogs open on a click: they are fetched once the projects are on screen, not before them.
const loadDialogs = () => import('./BaseDialogs');
const dialogPart = (name) => lazy(() => loadDialogs().then((m) => ({ default: m[name] })));
const LevelMenu = dialogPart('LevelMenu');
const MeMenu = dialogPart('MeMenu');
const PlanMenu = dialogPart('PlanMenu');
const DeadlineMenu = dialogPart('DeadlineMenu');
const AssignMenu = dialogPart('AssignMenu');
const ProjectMenu = dialogPart('ProjectMenu');
const DayProjectMenu = dialogPart('DayProjectMenu');
const NewProjectDialog = dialogPart('NewProjectDialog');
const QuickAddDialog = dialogPart('QuickAddDialog');
const EventDialog = dialogPart('EventDialog');
const OpenMapDialog = dialogPart('OpenMapDialog');
const PeopleDialog = dialogPart('PeopleDialog');

const ShareDialog = lazy(() => import('@/components/goal-map/ShareDialog'));
const SkinDialog = lazy(() => import('@/components/shared/SkinDialog'));
const AccountDialog = lazy(() => import('@/components/shared/AccountDialog'));
const DemoBanner = lazy(() => import('@/components/shared/DemoBanner'));

const DAY_PROJECT_KEY = 'kb-base-day-project';
const readDayProject = () => { try { return localStorage.getItem(DAY_PROJECT_KEY) || ''; } catch { return ''; } };

export default function BaseApp() {
  const { user, isLoadingAuth } = useAuth();
  if (!isLoadingAuth && !user) return <Navigate to="/login" replace />;
  if (!user) return <div className="min-h-dvh kb-page" />;
  return (
    <Routes>
      <Route index element={<BaseShell screen="home" />} />
      <Route path="den" element={<BaseShell screen="day" />} />
      <Route path="kalendar" element={<BaseShell screen="cal" />} />
      <Route path="p/:id" element={<BaseShell screen="proj" />} />
      <Route path="*" element={<Navigate to="/base" replace />} />
    </Routes>
  );
}

function BaseShell({ screen }) {
  const { t, i18n } = useTranslation(['base', 'lite', 'common']);
  const { user, patchUser, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { id: projectId = '' } = useParams();
  const phone = useMedia('(max-width: 899px)');
  const A = useAsistent();
  const data = useBaseData(user);
  // the projects are on screen (or failed to load): now the menus and dialogs, so the first click does not wait,
  // and the placing of the action notice (lib/noticePlace.js: "Added … Undo" finds a spot where it covers no
  // button). Without it the notice keeps its fixed place over the field at the bottom, on "Message" and the input;
  // it used to come along with the comments of a task, which are lazy now.
  const settled = data.projects !== null || data.failed;
  useEffect(() => {
    if (!settled) return;
    loadDialogs().catch(() => { /* fetched again on the click */ });
    import('@/lib/noticePlace').catch(() => { /* the notice keeps its fixed place */ });
  }, [settled]);
  const [members] = usePeople();
  const me = user.email || '';
  const meName = user.full_name || me;
  const nameOf = useCallback((email) => (email === me ? meName : labelForEmail(members, email)), [members, me, meName]);
  // "/base" is My day on a wide window and the list on a phone
  const view = screen === 'home' ? (phone ? 'home' : 'day') : screen;

  // ---- the open project (its steps for the list, its activity) ----
  const mapState = useMap(view === 'proj' ? projectId : '');
  const apexId = useMemo(() => {
    const tr = mapState.map ? buildTree(mapState.map) : null;
    return tr && tr.apex ? tr.apex.id : '';
  }, [mapState.map]);
  const feedState = useFeed(view === 'proj' ? mapState.map : null, apexId);
  const [freshIds, setFreshIds] = useState(() => new Set());
  const markFresh = (id) => { setFreshIds((s) => new Set(s).add(id)); setTimeout(() => setFreshIds((s) => { const n = new Set(s); n.delete(id); return n; }), 2500); };
  const [hideDone, setHideDone] = useState(false);
  const [target, setTarget] = useState(null);

  // unread notifications of a project: the pill "N new messages" shows the messages and comments unread when it
  // opened (the approved mock-up counts the unread entries of Activity, where the pill leads); read after a moment
  // A project opened cold (a link from an e-mail, F5) renders before the unread notifications are loaded: the pill and
  // the reading wait for them, and the reading runs with the newest list (a ref), not with the one of the first render
  const [unreadAtOpen, setUnreadAtOpen] = useState(0);
  const unreadRef = useRef(data.unreadMsgs);
  unreadRef.current = data.unreadMsgs;
  const markReadRef = useRef(data.markProjectRead);
  markReadRef.current = data.markProjectRead;
  useEffect(() => { setTarget(null); }, [view, projectId]);
  useEffect(() => {
    if (view !== 'proj' || !projectId) { setUnreadAtOpen(0); return undefined; }
    if (!data.unreadLoaded) return undefined;
    setUnreadAtOpen(unreadRef.current[projectId] || 0);
    const timer = setTimeout(() => markReadRef.current(projectId), 1500);
    return () => clearTimeout(timer);
  }, [view, projectId, data.unreadLoaded]);

  const refresh = useCallback(() => { data.reload(); mapState.reload(); feedState.reload(); }, [data, mapState, feedState]);
  const ops = useTaskOps({ user, locked: data.locked, refresh });

  // ---- the assistant: the full app's panel in the Everyday mode (beside the list; the whole screen on a phone) ----
  // The panel is mounted only while open (App.jsx AsistentHost), as in Focus: its code is a third of Everyday's first
  // load (tests/base-bundle.js). So the entry asks the AI state itself — the same rule the panel uses.
  const aiModes = useAiModes();
  const aiState = stavAsistenta(aiModes);
  const assistant = {
    shown: aiState !== 'skryto',
    works: aiState === 'funkcni',
    // a self-hosted instance without an AI is not "down": it has none yet (the panel then offers "Connect AI")
    none: aiState === 'nepripojeno',
    why: aiState === 'nepripojeno' ? t('base:comp.aiNone') : t('base:comp.aiDown'),
    open: !!A.open,
    toggle: () => A.setOpen(!A.open),
    openChat: (id) => A.spust('otevrit', { id }),
    allChats: () => A.spust('rozhovory'),
    documents: () => { A.setDokOpen(true); A.setOpen(true); },
    say: (text) => toast({ title: text }),
  };
  // a phone arriving here with the panel left open in the full app gets the list, not a chat over it
  useEffect(() => { if (phone && A.open) A.setOpen(false); }, []);
  // leaving Everyday (the map, Expert, Focus, signing out): a delete waiting for its notice goes now (pendingRemoval.js)
  useEffect(() => leaveRemovals, []);
  useEffect(() => { if (A.open) data.loadChats(); }, [A.open]);

  // ---- layers: details, a menu, a window ----
  const [detail, setDetail] = useState(null); // { mapId, nodeId }
  const [menu, setMenu] = useState(null);     // { kind, anchor, ...args }
  const [dlg, setDlg] = useState(null);       // { kind, ...args }
  useEffect(() => { setDetail(null); setMenu(null); }, [view, projectId]);
  const detailMap = useMap(detail && (!mapState.map || detail.mapId !== mapState.map.id) ? detail.mapId : '');
  const mapForDetail = detail ? (mapState.map && detail.mapId === mapState.map.id ? mapState.map : detailMap.map) : null;
  const closeMenu = useCallback(() => setMenu(null), []);
  const closeDlg = useCallback(() => setDlg(null), []);

  // ---- a link from an e-mail or the bell (base/MapLink.jsx brings /map/<id>?node=…&open=1 / ?asistent=… here): the
  // task opens in its details, an assistant offer starts the assistant — as the map does it (GoalMapEditor). Once per
  // address; the parameters then leave it, so a reload or a step back does not start the assistant again. ----
  const linkDone = useRef('');
  useEffect(() => {
    if (view !== 'proj' || !location.search) return;
    const q = new URLSearchParams(location.search);
    const nodeId = q.get('node') || '';
    const mode = q.get('asistent') || '';
    if (!nodeId && !mode) return;
    if (!mapState.map && !mapState.failed) return; // the project first
    const key = location.pathname + location.search;
    if (linkDone.current === key) return;
    linkDone.current = key;
    if (mode) A.spust(mode, nodeId ? { map: projectId, node: nodeId } : { map: projectId });
    else if (mapState.map && (mapState.map.nodes || []).some((n) => n.id === nodeId)) setDetail({ mapId: projectId, nodeId });
    navigate(location.pathname, { replace: true });
  }, [view, location.pathname, location.search, mapState.map, mapState.failed, projectId]);

  const go = useCallback((v) => {
    setDetail(null);
    if (v === 'day') navigate('/base/den');
    else if (v === 'cal') navigate('/base/kalendar');
    else navigate('/base');
  }, [navigate]);
  const openProject = useCallback((id) => { setDetail(null); navigate(`/base/p/${id}`); }, [navigate]);
  const back = useCallback(() => navigate('/base'), [navigate]);
  const openTask = useCallback((mapId, nodeId) => { if (mapId && nodeId) setDetail({ mapId, nodeId }); }, []);

  const toLevel = useCallback((level) => {
    setMenu(null);
    if (level === 'base') return;
    navigate(switchLevel(level, user, patchUser));
  }, [navigate, user, patchUser]);

  const openMap = useCallback((map, nodeId) => setDlg({ kind: 'map', map, nodeId }), []);
  const goMap = useCallback(() => {
    if (!dlg || dlg.kind !== 'map') return;
    markBaseVisit(location.pathname, dlg.map.title);
    navigate(`/map/${dlg.map.id}${dlg.nodeId ? `?node=${encodeURIComponent(dlg.nodeId)}` : ''}`);
  }, [dlg, location.pathname, navigate]);

  // ---- My day's target project (remembered on this device) ----
  const writable = useMemo(() => (data.projects || []).filter((p) => p.kind !== 'process' && ops.access(p, null).perms.addChild), [data.projects, ops]);
  const [dayProjectId, setDayProjectId] = useState(readDayProject);
  const dayProject = dayProjectId === DAY_IDEAS ? null : writable.find((p) => p.id === dayProjectId) || (dayProjectId === '' ? writable[0] : null) || null;
  const pickDayProject = (id) => { setDayProjectId(id); try { localStorage.setItem(DAY_PROJECT_KEY, id); } catch { /* private window */ } setMenu(null); };

  // ---- the field at the bottom ----
  const addTask = useCallback(async (mapId, parentId, title, extra, where) => {
    try {
      const nodeId = await ops.add(mapId, parentId, title, extra);
      // undo = removing the task again: for somebody who may remove it — a collaborator too, the new task is theirs and
      // they added it (Richard 23 Dec 2026)
      const proj = (data.projects || []).find((p) => p.id === mapId);
      const undo = !proj || ops.access(proj, { owner: ops.me, addedBy: ops.me }).perms.delete ? () => ops.undoAdd(mapId, nodeId) : null;
      notifyUndo(t('base:toast.added', { where }), undo, { description: title });
      if (nodeId) markFresh(nodeId);
      refresh();
      return true;
    } catch (e) {
      notifyFailure(t('lite:add.failed'), e);
      return false;
    }
  }, [data.projects, ops, refresh, t]);
  const addIdea = useCallback(async (title, planned) => {
    try {
      await base44.entities.BufferNode.create({ title, ...(planned ? { planned_on: planned } : {}) });
      toast({ title: t('base:toast.ideaAdded'), description: title });
      data.reload();
      return true;
    } catch (e) { notifyFailure(t('lite:add.failed'), e); return false; }
  }, [data, t]);

  const onTask = async (text) => {
    if (view === 'proj') {
      const map = mapState.map;
      if (!map) return false;
      return addTask(map.id, target ? target.parentId : '', text, null, target ? target.title : map.title);
    }
    if (dayProject) return addTask(dayProject.id, '', text, { plannedOn: todayKey() }, dayProject.title);
    return addIdea(text, todayKey());
  };
  const onMessage = async (text) => {
    const map = mapState.map;
    if (!map || !apexId) return false;
    try {
      const c = await ops.message(map.id, apexId, text);
      if (c && c.id) markFresh(`c:${c.id}`);
      feedState.reload();
      return true;
    } catch (e) { notifyFailure(t('base:comp.msgFailed'), e); return false; }
  };
  const onAsk = async (text) => {
    if (!assistant.works) { assistant.say(assistant.why); return false; }
    A.spust(A.open ? 'zprava' : 'zprava_novy', { text });
    return true;
  };

  // ---- menus opened from rows and details ----
  const planMenu = (el, item, acc) => setMenu({ kind: 'plan', anchor: el, item, acc });
  const assignMenu = (el, item, project, acc) => setMenu({ kind: 'assign', anchor: el, item, project, acc });
  const deadlineMenu = (el, item, acc) => setMenu({ kind: 'deadline', anchor: el, item, acc });

  const createProject = async ({ name, goal, emoji, withAi }) => {
    if (withAi) {
      A.spust('novy_projekt', { cil: goal ? `${name} — ${goal}` : name, meta: { emoji } });
      return true;
    }
    try {
      const { buildApexNode, createProjectRecord } = await import('@/lib/createProject');
      const apex = buildApexNode(name, Date.now(), emoji);
      if (goal) apex.data.apexText = goal;
      const rec = await createProjectRecord({ title: name, nodes: [apex], edges: [] });
      toast({ title: t('base:np.created'), description: name });
      await data.loadProjects();
      if (rec && rec.id) openProject(rec.id);
      return true;
    } catch (e) { notifyFailure(t('base:np.failed'), e); return false; }
  };
  const saveEvent = async (body) => {
    try {
      await ulozUdalost(body);
      toast({ title: t('base:ev.saved'), description: body.title });
      setCalKey((k) => k + 1);
      data.reload();
      return true;
    } catch (e) { notifyFailure(t('base:ev.failed'), e); return false; }
  };
  const [calKey, setCalKey] = useState(0);
  const quickAdd = async (text, projId, plan) => {
    const planned = plan === 'today' ? todayKey() : plan === 'tomorrow' ? shiftDay(todayKey(), 1) : '';
    const p = writable.find((x) => x.id === projId);
    if (p) return addTask(p.id, '', text, planned ? { plannedOn: planned } : null, p.title);
    return addIdea(text, planned);
  };

  // ---- layout: the content is pushed aside by the app (App.jsx AsistentHost pads every page); only what is fixed
  // to the window (the task panel, the round add button) has to move off the assistant's panel itself ----
  const push = A.odsun && A.side !== 'left' ? { '--zb-push': `${A.odsun}px` } : undefined;
  const summary = (data.projects || []).find((p) => p.id === projectId) || null;
  const docsUrl = i18n.language === 'en' ? 'https://killbottleneck.com/documentation' : 'https://killbottleneck.cz/dokumentace';
  const composerKey = `${view}:${projectId}`;
  const projAcc = mapState.map ? ops.access(mapState.map, null) : null;
  const members2 = mapState.map ? [mapState.map.created_by, ...(mapState.map.shared_with || [])].filter((v, i, a) => v && a.indexOf(v) === i) : [];

  const composer = (view === 'day' || view === 'proj') && (
    <BaseComposer key={composerKey} view={view}
      canTask={view === 'day' ? true : !!(projAcc && projAcc.perms.addChild)}
      ownOnly={view === 'proj' && !!(projAcc && projAcc.perms.addChild && !projAcc.perms.edit)}
      members={members2} me={me} nameOf={nameOf} assistant={assistant}
      dayProject={dayProject} onPickDayProject={(el) => setMenu({ kind: 'dayproj', anchor: el })}
      target={target} onClearTarget={() => setTarget(null)}
      onTask={onTask} onMessage={onMessage} onAsk={onAsk} dictate={aiModes.has('transcribe')} />
  );

  let main = null;
  if (view === 'day') {
    main = <BaseMyDay data={data} me={me} meName={meName} nameOf={nameOf} ops={ops} onOpenTask={openTask} onProject={openProject}
      onPlanMenu={planMenu} onAssignMenu={assignMenu} onBack={back} composer={composer} />;
  } else if (view === 'cal') {
    main = <BaseCalendar data={data} me={me} nameOf={nameOf} assistantWorks={assistant.works} onBack={back} reloadKey={calKey}
      onNewEvent={(day) => setDlg({ kind: 'event', day })} onOpenTask={openTask} />;
  } else if (view === 'proj') {
    main = <BaseProject mapState={mapState} summary={summary} user={user} me={me} meName={meName} nameOf={nameOf} ops={ops}
      unreadAtOpen={unreadAtOpen} onOpenTask={openTask} onPlanMenu={planMenu} onAssignMenu={assignMenu}
      onTarget={setTarget} target={target} onPeople={() => setDlg({ kind: 'people', map: mapState.map })} onOpenMap={openMap}
      onProjectMenu={(el, map, rights) => setMenu({ kind: 'proj', anchor: el, map, rights: { ...rights, owner: ops.access(map, null).level === 'owner' } })}
      hideDone={hideDone} onBack={back} composer={composer} feedState={feedState} freshIds={freshIds} />;
  }

  const m = menu;
  return (
    // the height of the visible window (dvh), not 100vh: on a phone 100vh counts the address bar too, the page was
    // taller than the window and a swipe pushed the header off the top and left an empty strip at the bottom
    <div className="kb-page min-h-dvh text-foreground" style={push} data-testid="zb-root">
      <SkinPattern />
      {data.demo && <Suspense fallback={null}><DemoBanner /></Suspense>}
      {data.locked && <div role="status" className="px-4 py-2 text-sm font-medium border-b bg-red-50 border-red-200 text-red-900 dark:bg-red-950/40 dark:border-red-900 dark:text-red-200" data-testid="zb-locked">{t(`common:${data.locked}`)}</div>}
      <div className="zb" data-screen={view === 'home' ? 'home' : 'screen'}>
        <BaseSidebar data={data} view={view} projectId={projectId} me={me} meName={meName} nameOf={nameOf} assistant={assistant}
          onGo={go} onProject={openProject} onNewProject={() => setDlg({ kind: 'newproj' })}
          onLevelMenu={(el) => setMenu({ kind: 'level', anchor: el })} onLevel={toLevel} onMeMenu={(el) => setMenu({ kind: 'me', anchor: el })}
          onQuickAdd={view === 'home' ? () => setDlg({ kind: 'quick' }) : undefined} />
        <main className="zb-main">
          {data.failed && !data.projects && (
            <div className="zb-wrap"><div className="kb-card p-4 text-sm flex items-center gap-3">{t('lite:loadFailed')}
              <button type="button" className="kb-btn kb-btn-outline kb-btn-sm" onClick={data.reload}>{t('lite:retry')}</button></div></div>
          )}
          {main}
        </main>
      </div>

      {detail && (
        <BaseTaskPanel map={mapForDetail} nodeId={detail.nodeId} me={me} meName={meName} nameOf={nameOf} ops={ops}
          onClose={() => setDetail(null)} onOpenTask={openTask} onPlanMenu={planMenu} onAssignMenu={assignMenu} onDeadlineMenu={deadlineMenu} onOpenMap={openMap} />
      )}

      <Suspense fallback={null}>
      {m && m.kind === 'level' && <LevelMenu anchor={m.anchor} onClose={closeMenu} onPick={toLevel} current="base" />}
      {m && m.kind === 'me' && (
        <MeMenu anchor={m.anchor} onClose={closeMenu} docsUrl={docsUrl} onSkin={() => { setMenu(null); setDlg({ kind: 'skin' }); }}
          onAccount={() => { setMenu(null); setDlg({ kind: 'account' }); }} onLogout={() => { setMenu(null); logout(); }} />
      )}
      {m && m.kind === 'plan' && <PlanMenu anchor={m.anchor} onClose={closeMenu} current={m.item.planned} onPick={(day) => { setMenu(null); ops.planTo(m.item, day, m.acc); }} />}
      {m && m.kind === 'deadline' && <DeadlineMenu anchor={m.anchor} onClose={closeMenu} current={m.item.deadline} onPick={(day) => { setMenu(null); ops.deadlineTo(m.item, day, m.acc); }} />}
      {m && m.kind === 'assign' && (
        <AssignMenu anchor={m.anchor} onClose={closeMenu} map={m.project || { created_by: me }} members={members} me={me} current={m.item.owner}
          canShare={!!(m.acc && m.acc.perms.share)}
          onInvite={() => { setMenu(null); setDlg({ kind: 'people', map: m.project }); }}
          onPick={(email) => { setMenu(null); ops.assign(m.item, email, m.project, nameOf, m.acc); }} />
      )}
      {m && m.kind === 'proj' && (
        <ProjectMenu anchor={m.anchor} onClose={closeMenu} rights={m.rights} hideDone={hideDone}
          onPeople={() => { setMenu(null); setDlg({ kind: 'people', map: m.map }); }}
          onOpenMap={() => { setMenu(null); openMap(m.map, null); }}
          onToggleDone={() => { setMenu(null); setHideDone((v) => !v); }}
          onArchive={() => { setMenu(null); toast({ title: t('base:menu.archiveNote') }); }} />
      )}
      {m && m.kind === 'dayproj' && <DayProjectMenu anchor={m.anchor} onClose={closeMenu} projects={writable} current={dayProject ? dayProject.id : DAY_IDEAS} onPick={pickDayProject} />}

      {dlg && dlg.kind === 'newproj' && <NewProjectDialog onClose={closeDlg} onCreate={createProject} aiWorks={assistant.works} aiWhy={assistant.why} />}
      {dlg && dlg.kind === 'event' && <EventDialog day={dlg.day} onClose={closeDlg} onSave={saveEvent} />}
      {dlg && dlg.kind === 'quick' && (
        <QuickAddDialog onClose={closeDlg} projects={writable} dayProjectId={dayProject ? dayProject.id : DAY_IDEAS} onAdd={quickAdd} aiWorks={assistant.works}
          onNewProject={() => setDlg({ kind: 'newproj' })} onAsk={() => { setDlg(null); A.spust('novy'); }} />
      )}
      {dlg && dlg.kind === 'map' && <OpenMapDialog map={dlg.map} nodeTitle={dlg.nodeId ? nodeTitle((dlg.map.nodes || []).find((n) => n.id === dlg.nodeId)) : ''} onClose={closeDlg} onGo={goMap} />}
      {dlg && dlg.kind === 'people' && dlg.map && (ops.access(dlg.map, null).perms.share ? (
        <Suspense fallback={null}>
          <ShareDialog open mapId={dlg.map.id} isOwner={ops.access(dlg.map, null).level === 'owner'} orgMembers={members}
            onClose={() => { setDlg(null); refresh(); }} onAccessChanged={refresh} />
        </Suspense>
      ) : <PeopleDialog map={dlg.map} me={me} nameOf={nameOf} onClose={closeDlg} />)}
      {dlg && dlg.kind === 'skin' && <Suspense fallback={null}><SkinDialog open onClose={closeDlg} /></Suspense>}
      {dlg && dlg.kind === 'account' && <Suspense fallback={null}><AccountDialog open onClose={closeDlg} /></Suspense>}
      </Suspense>
    </div>
  );
}
