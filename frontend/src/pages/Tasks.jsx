import { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from 'react';
import { askDelete } from '@/lib/appDialogs';
import { sayDone, confirmText } from '@/lib/confirmUndo';
import { notifyUndo } from '@/lib/undoNotice';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/lib/AuthContext';
import { useTasks } from '@/hooks/useTasks';
import TaskTable from '@/components/tasks/TaskTable';
import MyDaySection from '@/components/shared/MyDaySection';
import TimeLogPanel from '@/components/time/TimeLogPanel';
import ReportRailButton from '@/components/shared/ReportRailButton';
import TaskBoard from '@/components/tasks/TaskBoard';
import KalendarSPresunem from '@/components/tasks/kalendar/KalendarSPresunem';
import { useUdalosti } from '@/hooks/useUdalosti';
// události v kalendáři (19. 9. 2026) — líné chunky, otevírají se jen z kalendáře
const DialogUdalost = lazy(() => import('@/components/tasks/kalendar/DialogUdalost'));
const DialogNovaPolozka = lazy(() => import('@/components/tasks/kalendar/DialogNovaPolozka'));
const DialogNovyKalendar = lazy(() => import('@/components/tasks/kalendar/DialogNovyKalendar'));
import TaskTimeline from '@/components/tasks/TaskTimeline';
import TaskDialog from '@/components/tasks/TaskDialog';
import NewNodeDialog from '@/components/tasks/NewNodeDialog';
import BufferPanel, { useBufferNodes, BufferEditDialog } from '@/components/goal-map/BufferPanel';
import NodeEditDialog from '@/components/shared/NodeEditDialog';
import NewMapActions from '@/components/shared/NewMapActions';
import { useMapCreation } from '@/hooks/useMapCreation';
import { stepFromIdea } from '@/lib/mapNodes';
import AppHeader from '@/components/shared/AppHeader';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import SkinPattern from '@/components/shared/SkinPattern';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Plus, Loader2, CheckSquare, Search, X, LayoutList, Columns3, CalendarRange, Download, CircleUser, Send, ArrowLeft, Map as MapIcon } from 'lucide-react';
import { exportTasksCsv, exportMarkdownReport } from '@/lib/taskExport';
import { useToast } from '@/components/ui/use-toast';
import { STATUSES } from '@/lib/statusMeta';
import { nactiKlic, ulozKlic } from '@/lib/storageKeys';
import { useSidePanels } from '@/hooks/useSidePanels';
import { useTaskFilters, ALL, NONE } from '@/hooks/useTaskFilters';
import { useTasksPageData } from '@/hooks/useTasksPageData';
import { useTaskTrees } from '@/hooks/useTaskTrees';
import { useMapNodeActions } from '@/hooks/useMapNodeActions';
import { PAGE_CONTAINER } from '@/lib/layout';
import { chipFilters } from '@/lib/myDayChips';
import { useTodayKey } from '@/hooks/useTodayKey';
import { notifyFailure, notifyFailureRetry } from '@/lib/notifyFailure';
import { useBusy } from '@/hooks/useBusy';
import { projectLevel, stepPermissions, deniedReasonKey } from '@/lib/permissions';
import { accessOfMap } from '@/lib/people';
import PersonPicker from '@/components/shared/PersonPicker';
import { myWorkNodesByMap } from '@/lib/myWorkNodes';
import { useWriteLock } from '@/hooks/useWriteLock';

// kalendar = stránka /kalendar (Richard 14. 10. 2026): stejné jádro (data, dialogy, filtry), jen zamčený pohled
// kalendáře bez lišty pohledů a bez panelu Můj den; staré /tasks?view=calendar sem přesměruje
const POHLEDY_UKOLU = ['table', 'timeline', 'board'];

export default function Tasks({ kalendar = false }) {
  const navigate = useNavigate();
  const { user, isLoadingAuth } = useAuth();
  const { toast } = useToast();
  const writeLock = useWriteLock();
  const { t } = useTranslation('tasks');
  const [searchParams, setSearchParams] = useSearchParams();
  const tasksApi = useTasks(user);
  const { items, loading, byParent } = tasksApi;

  const [view, setView] = useState(() => {
    if (kalendar) return 'calendar';
    const requested = searchParams.get('view');
    if (POHLEDY_UKOLU.includes(requested)) return requested;
    const ulozeny = nactiKlic('kb-tasks-view');
    return POHLEDY_UKOLU.includes(ulozeny) ? ulozeny : 'table'; // uložené 'calendar' z dob záložky → tabulka
  });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [newNodeOpen, setNewNodeOpen] = useState(false);
  const [calendarDeadline, setCalendarDeadline] = useState('');
  // kalendář: volič „úkol / událost“ pro den + dialog události (nová / detail)
  const [novaPolozkaDen, setNovaPolozkaDen] = useState(null);
  const [udalostDialog, setUdalostDialog] = useState(null); // { udalost: DTO|null, den }
  const [novyKalendarOpen, setNovyKalendarOpen] = useState(false); // „+“ → Sdílený kalendář (správce/manažer)
  const [editTask, setEditTask] = useState(null);
  const buffer = useBufferNodes(user);
  const [editBufferItem, setEditBufferItem] = useState(null);
  // nápad čekající na převod na úkol (dialog otevřen, smaže se po založení)
  // Levé plovoucí panely (zásobník + měření času, stejné jako na titulce) —
  // sdílené localStorage klíče; otevřený panel obsah ODSOUVÁ doprava a naráz
  // je otevřený nejvýš jeden (jinak by se překrývaly).
  const { bufferOpen, timeLogOpen, toggleBuffer, toggleTimeLog } = useSidePanels();
  const [editNodeItem, setEditNodeItem] = useState(null);
  // Globální „create mapy" akce v hlavičce sdílené s Home (Nový projekt / Navrhnout s AI / Mapa z textu).
  const { openCreate: openNewProject, dialogs: mapCreationDialogs } = useMapCreation();

  useEffect(() => {
    if (!isLoadingAuth && !user) navigate('/login', { replace: true });
  }, [isLoadingAuth, user, navigate]);

  // data stránky: mapy (loadMaps), organizace, členové, počty komentářů,
  // e-maily pro našeptávače — viz useTasksPageData (F3-10)
  const { maps, setMaps, loadMaps, mapsError, mapsLoaded, org, members, reloadMembers, commentCounts, emailOptions } =
    useTasksPageData({ user, items, dialogOpen });
  // the day changes while the page stays open (midnight) → the deadline filter is recomputed
  const todayKey = useTodayKey();
  const loadError = mapsError || tasksApi.error;

  // pojistka: stránka kalendáře má pohled vždy zamčený (kdyby komponent přežil přechod z /tasks)
  useEffect(() => { if (kalendar && view !== 'calendar') setView('calendar'); }, [kalendar, view]);

  const changeView = (v) => {
    setView(v);
    ulozKlic('kb-tasks-view', v);
  };

  // filtry + URL předfiltry (?assignee/?owner/?deadline/?status) — viz
  // useTaskFilters (F3-10). Deep-linky ?convert= a ?task= otevírají DIALOGY,
  // proto zůstávají tady POD voláním hooku — relativní pořadí efektů nad
  // searchParams se nemění.
  const {
    mapFilter, setMapFilter, nodeFilter, assigneeFilter, setAssigneeFilter,
    ownerFilter, setOwnerFilter, statusFilter, setStatusFilter,
    deadlineFilter, setDeadlineFilter, search, setSearch,
    matchesFilters, bufferVisible, clearNodeFilter, clearFilters, nodeFilterLabel,
  } = useTaskFilters({ user, searchParams, setSearchParams, maps, t });

  // /tasks?view=calendar je jednorázový deep-link: pohled z něj se uloží jako
  // zvolený (reload ho drží) a param se uklidí — jinak by po přepnutí pohledu
  // a reloadu zase vyhrál nad uloženou volbou
  // ⚠️ Běží při KAŽDÉ změně params, ne jen při mountu: klik na událost z Můj den /
  // zvonečku / karty asistenta vede na /tasks?view=calendar&udalost=…, a když už člověk
  // na /tasks stojí (Tabulka), stránka se neremountuje — pohled se musí přepnout tady
  // (panel /checkup 19. 9. 2026).
  useEffect(() => {
    const requested = searchParams.get('view');
    if (!requested) return;
    searchParams.delete('view');
    // kalendář má od 14. 10. 2026 vlastní stránku — starý deep-link (zvoneček, Můj den, karta
    // asistenta, uložené odkazy) vede tam i s ostatními parametry (&udalost=…)
    if (requested === 'calendar' && !kalendar) {
      const q = searchParams.toString();
      navigate(`/kalendar${q ? '?' + q : ''}`, { replace: true });
      return;
    }
    if (kalendar) { setSearchParams(searchParams, { replace: true }); return; }
    const cil = POHLEDY_UKOLU.includes(requested) ? requested : view;
    if (cil !== view) setView(cil);
    ulozKlic('kb-tasks-view', cil);
    setSearchParams(searchParams, { replace: true });
  }, [searchParams]);

  // deep-link z Home: /tasks?convert=<id nápadu> otevře převod nápadu na úkol
  // (Home nemá dialog úkolu — převod se dokončí tady výběrem projektu)
  useEffect(() => {
    const cid = searchParams.get('convert');
    if (!cid || !buffer.loaded) return; // počkat na PRVNÍ načtení (prázdný ≠ nenačtený)
    const item = buffer.items.find((b) => b.id === cid);
    searchParams.delete('convert'); // param uklidit i když nápad mezitím zmizel
    setSearchParams(searchParams, { replace: true });
    if (item) handleConvertBuffer(item);

  }, [searchParams, buffer.items, buffer.loaded]);

  // deep-link z notifikace: /tasks?task=<id> otevře rovnou dialog úkolu.
  // Když úkol v načteném seznamu ještě není (přišel notifikací zvenku),
  // jednou se seznam přenačte a param se drží, dokud se úkol neobjeví.
  const deepLinkRefreshRef = useRef('');
  useEffect(() => {
    const taskId = searchParams.get('task');
    if (!taskId) return;
    const found = items.find((i) => i.id === taskId);
    if (found) {
      setEditTask(found);
      setDialogOpen(true);
      searchParams.delete('task');
      setSearchParams(searchParams, { replace: true });
    } else if (deepLinkRefreshRef.current !== taskId) {
      deepLinkRefreshRef.current = taskId;
      tasksApi.refresh();
    }

  }, [items, searchParams]);

  // odvozené stromy a seznamy (activeMaps, topLevel, nodeTrees, kanban,
  // kalendář, zásobník) — viz useTaskTrees (F3-10)
  const { activeMaps, topLevel, rawTrees, nodeTrees, boardNodeItems, calendarItems, bufferItems } = useTaskTrees({
    items, byParent, maps, user, buffer, matchesFilters, bufferVisible,
    mapFilter, nodeFilter, assigneeFilter, ownerFilter, statusFilter, deadlineFilter, search, t, todayKey,
  });

  const assigneeSpecials = useMemo(() => [{ value: ALL, label: t('tasksPage.filterAnyone') }, { value: NONE, label: t('tasksPage.filterUnassigned') }], [t]);

  // where I have work of my own, project by project — one rule with the map editor and the server
  // (assignee of the step OR of a task hung on it); the table and the step window both ask this
  const myWorkNodes = useMemo(() => myWorkNodesByMap(maps, items, user?.email), [maps, items, user?.email]);
  // a step the new one may go under (the new-step dialog): a collaborator under the goal or under their own work only
  // (Richard 24 Dec 2026, the server's workParentAllowed)
  const canAddUnder = useCallback((map, node) => stepPermissions({ level: projectLevel(map, user), mine: !!myWorkNodes[map.id]?.has(node.id), locked: writeLock }).addChild, [user, myWorkNodes, writeLock]);

  const openNodeInMap = (item) => navigate(`/map/${item.map_id}?node=${item.node_id}`);
  // Projekt, na který je seznam zúžený (?map=<id> z mapy nebo volba v nabídce).
  // Hledá se ve VŠECH mapách, ne jen v aktivních — z archivované mapy sem vede
  // stejná ikona a cesta zpět musí platit i tam.
  const projektFiltru = mapFilter !== ALL && mapFilter !== NONE ? maps.find((m) => m.id === mapFilter) : null;
  const zpetDoMapy = () => navigate(`/map/${projektFiltru.id}`);

  // Three states that used to share the sentence "You have no tasks yet" (F2-01): the projects are
  // still on their way · the filters leave nothing · there is really nothing. The tasks ARE the steps
  // of the projects, so what counts is the full load of the projects, not of the `tasks` collection.
  const mapsPending = !mapsLoaded && !mapsError;
  const nothingShown = view !== 'calendar' && items.length === 0 && Object.keys(nodeTrees).length === 0 && bufferItems.length === 0;
  const firstLoad = loading || (view !== 'calendar' && mapsPending) || (nothingShown && !buffer.loaded);
  const hiddenByFilters = nothingShown && (!!projektFiltru || buffer.items.length > 0 || Object.values(rawTrees).some((roots) => roots.length > 0));

  // události + připomínky k uzlům — jen když je kalendář otevřený
  const { items: udalostiItems, udalosti, pripominkyPodleUzlu, kalendare, nacteno: udalostiNacteny, chyba: udalostiChyba, zkraceno: udalostiZkraceno, reload: udalostiReload } = useUdalosti({ aktivni: view === 'calendar', userEmail: user?.email });
  // deep-link ze zvonečku: /tasks?view=calendar&udalost=<id> otevře detail události
  useEffect(() => {
    const uid = searchParams.get('udalost');
    if (!uid || !udalostiNacteny) return;
    const ev = udalosti.find((u) => u.id === uid);
    searchParams.delete('udalost');
    setSearchParams(searchParams, { replace: true });
    if (ev) setUdalostDialog({ udalost: ev, den: ev.day });
    else toast({ title: t('kalendar:udalost.nenalezena'), variant: 'destructive' });
  }, [udalosti, udalostiNacteny, searchParams]);

  // akce nad uzly map (zápis, mazání, sdílení, stash, ikony) — viz
  // useMapNodeActions (F3-10)
  const {
    updateMapNode, shareMapWith, handleEditAppearance, handleSetNodeIcon,
    handleSetProjectIcon, handleStashNodeItem, handleCycleNodeItem,
    handleAssignNodeItem, handleStashNodeFromTable, handleDeleteNodeFromTable,
    addNodeToMap,
  } = useMapNodeActions({ maps, setMaps, user, buffer, toast, t, editNodeItem, setEditNodeItem, members });

  // Tužka na hlavičce projektu → plná editace hlavního cíle (vrcholového uzlu).
  const handleEditProject = (map) => {
    const nodes = map.nodes || [];
    const apex = nodes.find((n) => n.type === 'apexNode' || n.data?.nodeType === 'apex') || nodes[0];
    if (!apex) {
      toast({ title: t('tasksPage.noApexGoal'), variant: 'destructive' });
      return;
    }
    setEditNodeItem({
      id: `node-item-${map.id}-${apex.id}`,
      isNode: true,
      title: apex.data?.title || apex.data?.apexText || '',
      status: apex.data?.status || 'todo',
      deadline: apex.data?.deadline || '',
      assignee_email: apex.data?.owner || '',
      map_id: map.id,
      node_id: apex.id,
    });
  };

  // adaptér pro sjednocený NodeEditDialog (stejný jako na plátně)
  const handleSaveNodeFull = async (nodeId, newData, nodeType) => {
    try {
      await updateMapNode({ map_id: editNodeItem.map_id, node_id: nodeId }, newData, nodeType);
      setEditNodeItem(null);
    } catch { /* toast řeší updateMapNode */ }
  };

  // A request for another deadline is written by its own route (the dialog calls it): the list
  // must take the result over, or the reopened dialog and the row showed the state from before
  // the request until the page was reloaded (analysis 5, c3-1).
  const handleDeadlineRequestChanged = (nodeId, fields) => {
    const mapId = editNodeItem?.map_id;
    if (!mapId) return;
    setMaps((prev) => prev.map((m) => (m.id !== mapId ? m : {
      ...m, nodes: (m.nodes || []).map((n) => (n.id === nodeId ? { ...n, data: { ...(n.data || {}), ...fields } } : n)),
    })));
  };

  const handleQuickAddNode = async (mapId, title) => {
    try {
      await addNodeToMap(mapId, 'auto', title);
    } catch (e) {
      notifyFailure(t('tasksPage.addGoalFailed'), e);
      throw e;
    }
  };

  // One "+" at a time: a double click used to add two sub-goals (the row has no dialog that would swallow the second click).
  const [, runAddChild] = useBusy();
  const handleAddChildNode = (item) => runAddChild(async () => {
    try {
      const newId = await addNodeToMap(item.map_id, item.node_id, t('tasksPage.newSubgoal'));
      setEditNodeItem({
        id: `node-item-${item.map_id}-${newId}`,
        isNode: true,
        title: t('tasksPage.newSubgoal'),
        status: 'todo',
        deadline: '',
        assignee_email: '',
        map_id: item.map_id,
        node_id: newId,
      });
    } catch (e) {
      notifyFailure(t('tasksPage.addSubgoalFailed'), e);
    }
  });

  // Nápad opouští zásobník JAKO UZEL pod hlavním cílem vybraného projektu —
  // model 27. 7.: „uzel je úkol; když nemáš kam dát, čeká v zásobníku."
  // Dřívější převod na úkolový záznam byl pozůstatek volných úkolů (Richard
  // 7. 8. 2026 v noci: „to bylo v minulosti a pak se řeklo, že uzel je úkol
  // a musí být vždy v projektu").
  const [placeIdea, setPlaceIdea] = useState(null);
  const handleConvertBuffer = (item) => setPlaceIdea(item);
  // one project at a time: a double click in the list used to put the idea into the project twice (x2-1)
  const [placing, runPlace] = useBusy();
  const handlePlaceIntoMap = (mapMeta) => runPlace(async () => {
    const item = placeIdea;
    if (!item) return;
    try {
      await addNodeToMap(mapMeta.id, 'auto', item.title, stepFromIdea(item, user?.email));
      try { await buffer.remove(item.id); } catch { /* nápad zůstane, smaže se ručně */ }
      setPlaceIdea(null);
      toast({ title: t('tasksPage.ideaPlaced'), description: t('tasksPage.ideaPlacedDesc', { title: item.title, project: mapMeta.title || '' }) });
    } catch {
      toast({ title: t('tasksPage.ideaPlaceFailed'), variant: 'destructive' });
    }
  }, { key: mapMeta.id });

  const handleDeleteBuffer = async (item) => {
    if (!(await askDelete(t('tasksPage.confirmDeleteIdea', { title: item.title })))) return;
    if (await buffer.remove(item.id)) sayDone('done.ideaDeleted', { name: item.title });
  };

  // Úkol → zásobník: přesun (úkol vč. podúkolů a komentářů zmizí, vznikne nápad)
  const handleStashTask = async (task) => {
    // stash = smazání úkolu → stejná práva jako koš (zadavatel / vlastník projektu);
    // kontrola PŘED zápisem do zásobníku, jinak by se nápad zduplikoval
    const srcMap = maps.find((m) => m.id === task.map_id);
    if (task.created_by !== user?.email && srcMap?.created_by !== user?.email) {
      toast({ title: t('tasksPage.deleteFailed'), variant: 'destructive' });
      return;
    }
    const subCount = (byParent[task.id] || []).length;
    const warn = subCount > 0
      ? t('tasksPage.confirmStashTaskWithSubs', { title: task.title, subCount })
      : t('tasksPage.confirmStashTask', { title: task.title });
    // not "Undo": the idea keeps only the name, description and due date — sub-tasks and comments are gone
    if (!(await askDelete(warn, { title: await confirmText('title'), confirmLabel: await confirmText('label.stash') }))) return;
    try {
      await buffer.add({ title: task.title, description: task.description || '', deadline: task.deadline || '' });
      await tasksApi.remove(task.id);
      setDialogOpen(false);
      sayDone('done.taskStashed', { name: task.title });
    } catch {
      toast({ title: t('tasksPage.stashFailed'), variant: 'destructive' });
    }
  };

  // „Nový úkol" zakládá UZEL (rozhodnutí Richarda 17. 8. 2026) — pod hlavní
  // cíl, nebo pod vybraný uzel; řešitel/termín hned v dalším kroku (dialog uzlu).
  const openCreate = () => { setCalendarDeadline(''); setNewNodeOpen(true); };
  // „+“ v kalendáři: nejdřív volba úkol (uzel do projektu) / událost (bez projektu)
  const openCalendarCreate = (den) => setNovaPolozkaDen(den || '');
  const openCalendarNode = (deadline) => { setNovaPolozkaDen(null); setCalendarDeadline(deadline); setNewNodeOpen(true); };
  const openCalendarEvent = (den) => { setNovaPolozkaDen(null); setUdalostDialog({ udalost: null, den }); };

  const handleCreateNode = async (mapId, parentId, title, deadline = '') => {
    try {
      const newId = await addNodeToMap(mapId, parentId, title, deadline ? { deadline } : {});
      setEditNodeItem({
        id: `node-item-${mapId}-${newId}`,
        isNode: true,
        title,
        status: 'todo',
        deadline,
        assignee_email: '',
        map_id: mapId,
        node_id: newId,
      });
    } catch (e) {
      notifyFailure(t('newNode.createFailed'), e);
      throw e;
    }
  };

  // editace zbylé položky (detektor chyby) — TaskDialog už jen upravuje, nic nezakládá
  const openEdit = (task) => {
    setEditTask(task);
    setDialogOpen(true);
  };

  const handleSave = async (data, taskId) => {
    try {
      if (!taskId) throw new Error(t('common:misc.saveFailed'));
      await tasksApi.update(taskId, data);
    } catch (e) {
      toast({ title: t('common:misc.saveFailed'), description: e?.message || t('common:misc.tryAgainPlease'), variant: 'destructive' });
      throw e;
    }
  };

  const handleCycle = (task, next) => {
    tasksApi.update(task.id, { status: next }).catch(() => {
      toast({ title: t('common:misc.statusChangeFailed'), variant: 'destructive' });
    });
  };

  const handleDelete = async (task) => {
    const subCount = (byParent[task.id] || []).length;
    const msg = subCount > 0
      ? t('tasksPage.confirmDeleteTaskWithSubs', { title: task.title, subCount })
      : t('tasksPage.confirmDeleteTask', { title: task.title });
    if (!(await askDelete(msg))) return;
    tasksApi.remove(task.id)
      .then(() => sayDone('done.taskDeleted', { name: task.title }))
      .catch(() => toast({ title: t('tasksPage.deleteFailed'), variant: 'destructive' }));
  };

  if (isLoadingAuth || !user) {
    return (
      <div className="h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="min-h-screen kb-page relative">
      <SkinPattern />
      <AppHeader
        active={kalendar ? 'kalendar' : 'tasks'}
        backTo={projektFiltru ? `/map/${projektFiltru.id}` : undefined}
        org={org}
        onInvited={reloadMembers}
        actions={
          <NewMapActions onCreate={openNewProject} />
        }
      />

      <BufferPanel buffer={buffer} canEdit={false} onConvert={handleConvertBuffer} open={bufferOpen} onToggle={toggleBuffer} fixed leftOffset={timeLogOpen ? 320 : 0} />
      <TimeLogPanel fixed open={timeLogOpen} onToggle={toggleTimeLog} leftOffset={bufferOpen ? 288 : 0} />
      <ReportRailButton fixed top="top-40" leftOffset={bufferOpen ? 288 : timeLogOpen ? 320 : 0} />

      {/* odsun o levý panel (zásobník / stopky) nese OBSAH, ne kořen — ukotvená lišta nad panely je přes celou šířku (27. 10. 2026) */}
      <div data-testid="obsah" className={`transition-[padding] ${bufferOpen ? 'sm:pl-72' : timeLogOpen ? 'sm:pl-80' : ''}`}>
      <div className={`${PAGE_CONTAINER} py-6`}>
        {!kalendar && (
        <MyDaySection
          user={user}
          maps={maps}
          ideas={buffer.items}
          onOpenIdea={(item) => setEditBufferItem(item.raw)}
          orgName={org?.name}
          orgLogo={org?.logo_url}
          // Na Úkolech je pod panelem hned tabulka téhož — výchozí je sbalený
          // a pamatuje se ZVLÁŠŤ od Projektů (Richard 11. 8.)
          storageKey="kb-myday-tasks"
          defaultCollapsed
          // Klik vede DO MAPY na uzel, stejně jako u cíle (viz Home.jsx).
          // Editovat jde v mapě tužkou nebo dvojklikem a tady v tabulce.
          onOpenTask={(item) => {
            if (item.mapId && item.nodeId) { openNodeInMap({ map_id: item.mapId, node_id: item.nodeId }); return; }
            const orphan = items.find((x) => x.id === item.id); // osiřelý úkol bez uzlu (stará data)
            if (orphan) openEdit(orphan);
          }}
          onOpenNode={(item) => openNodeInMap({ map_id: item.mapId, node_id: item.id })}
          // řádková akce mohla sáhnout na úkol i na uzel mapy → načíst obojí
          onChanged={() => { tasksApi.refresh(); loadMaps(); }}
          // chip → filters is written once (lib/myDayChips.js), Home builds its link from the same
          onChipClick={(kind) => {
            const f = chipFilters(kind);
            setOwnerFilter(f.owner || ALL);
            if (f.assignee === 'me') { if (user?.email) setAssigneeFilter(user.email); } else setAssigneeFilter(ALL);
            setDeadlineFilter(f.deadline || ALL);
            // plain "Zadal jsem" never touched the status filter — kept; a chip with a count must
            // open exactly the counted rows, so it resets the status
            if (!f.owner || f.deadline) setStatusFilter(f.status || ALL);
          }}
        />
        )}

        {/* Pruh „Úkoly projektu": sem vede ikona Úkoly z levé lišty mapy
            (/tasks?map=<id>). Na telefonu se člověk ze seznamu neuměl vrátit do
            mapy — šipka hlavičky vedla na titulku a seznam pak ukazoval všechny
            projekty (Richard 10. 10. 2026: „neměl bych se ztratit z toho
            projektu"). Zpět do mapy je proto tady (hlavní tlačítko) i jako
            šipka v hlavičce (backTo); × vrátí seznam na všechny projekty. */}
        {projektFiltru && (
          <div data-testid="tasks-projekt-pruh" className="flex flex-wrap items-center gap-2 px-3 py-2 mb-4 rounded-md border border-primary/30 bg-primary/5">
            <MapIcon className="w-4 h-4 text-primary shrink-0" />
            <span className="text-sm min-w-0 truncate">
              <span className="text-muted-foreground">{t('tasksPage.projektPruh')} </span>
              <span className="font-semibold" data-testid="tasks-projekt-nazev">{projektFiltru.title || t('common:misc.untitled')}</span>
            </span>
            <Button size="sm" className="h-8 ml-auto" data-testid="tasks-zpet-do-mapy" onClick={zpetDoMapy}>
              <ArrowLeft className="w-4 h-4" /> {t('tasksPage.zpetDoMapy')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8"
              title={t('tasksPage.vsechnyProjektyTitle')}
              data-testid="tasks-vsechny-projekty"
              onClick={() => { setMapFilter(ALL); clearNodeFilter(); }}
            >
              <X className="w-4 h-4" /> <span className="hidden sm:inline">{t('tasksPage.vsechnyProjekty')}</span>
            </Button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 mb-5">
          {!kalendar && (
          <Tabs value={view} onValueChange={changeView} className="max-w-full">
            {/* na telefonu se čtyři pohledy zalomí — jinak lišta (441 px) roztáhne
                stránku a vše „fixed“ (dialogy, detail dne v kalendáři) se centruje mimo displej */}
            <TabsList className="h-auto flex-wrap">
              <TabsTrigger value="table" className="kb-tap gap-1.5">
                <LayoutList className="w-3.5 h-3.5" /> {t('tasksPage.viewTable')}
              </TabsTrigger>
              {/* Kalendář má od 14. 10. 2026 vlastní stránku /kalendar (položka v hlavní nabídce) */}
              <TabsTrigger value="timeline" className="kb-tap gap-1.5">
                <CalendarRange className="w-3.5 h-3.5" /> {t('tasksPage.viewTimeline')}
              </TabsTrigger>
              <TabsTrigger value="board" className="kb-tap gap-1.5">
                <Columns3 className="w-3.5 h-3.5" /> {t('tasksPage.viewBoard')}
              </TabsTrigger>
            </TabsList>
          </Tabs>
          )}

          <Button
            variant={assigneeFilter === user?.email ? 'default' : 'outline'}
            size="sm"
            className="kb-tap h-9"
            onClick={() => {
              const on = assigneeFilter === user?.email;
              setAssigneeFilter(on ? ALL : user?.email);
              if (!on) setOwnerFilter(ALL);
            }}
            title={t('tasksPage.myTasksTitle')}
          >
            <CircleUser className="w-4 h-4" /> {t('tasksPage.myTasks')}
          </Button>

          <Button
            variant={ownerFilter === 'delegated' ? 'default' : 'outline'}
            size="sm"
            className="kb-tap h-9"
            onClick={() => {
              const on = ownerFilter === 'delegated';
              setOwnerFilter(on ? ALL : 'delegated');
              if (!on) setAssigneeFilter(ALL);
            }}
            title={t('tasksPage.delegatedTitle')}
          >
            <Send className="w-4 h-4" /> {t('tasksPage.delegated')}
          </Button>

          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('tasksPage.searchPlaceholder')}
              className="kb-tap h-9 w-44 pl-8"
            />
          </div>

          <Select value={mapFilter} onValueChange={(v) => { setMapFilter(v); if (v !== mapFilter) clearNodeFilter(); }}>
            <SelectTrigger className="kb-tap h-9 w-[160px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('tasksPage.filterAllMaps')}</SelectItem>
              {activeMaps.map((m) => (
                <SelectItem key={m.id} value={m.id}>{m.title || t('common:misc.untitled')}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* the same list of people as everywhere (names, search); the addresses that only live in the data are offered too */}
          <PersonPicker
            value={assigneeFilter}
            onChange={setAssigneeFilter}
            members={members}
            externals
            extra={emailOptions}
            specials={assigneeSpecials}
            testId="tasks-filter-assignee"
            className="kb-tap h-9 w-[150px]"
          />

          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="kb-tap h-9 w-[130px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('tasksPage.filterAllStatuses')}</SelectItem>
              {STATUSES.map((s) => (
                <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={deadlineFilter} onValueChange={setDeadlineFilter}>
            <SelectTrigger className="kb-tap h-9 w-[130px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('tasksPage.filterDeadlineAll')}</SelectItem>
              <SelectItem value="overdue">{t('tasksPage.filterOverdue')}</SelectItem>
              <SelectItem value="today">{t('tasksPage.filterToday')}</SelectItem>
              <SelectItem value="week">{t('tasksPage.filterWeek')}</SelectItem>
            </SelectContent>
          </Select>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="kb-tap h-9" title={t('tasksPage.exportTitle')} disabled={mapsPending}>
                <Download className="w-4 h-4" /> <span className="hidden lg:inline">{t('tasksPage.exportButton')}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={() => exportTasksCsv({ nodes: boardNodeItems, tasks: topLevel, byParent, maps: activeMaps, members })}>
                {t('tasksPage.exportCsv')}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => exportMarkdownReport({ nodes: boardNodeItems, tasks: topLevel, byParent, maps: activeMaps, nodeTrees, members, orgName: org?.name })}>
                {t('tasksPage.exportMd')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {nodeFilter && (
            <button
              onClick={clearNodeFilter}
              className="inline-flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-full bg-primary/10 text-primary hover:bg-primary/20"
              title={t('tasksPage.clearNodeFilterTitle')}
            >
              {t('tasksPage.nodeFilterChip', { label: nodeFilterLabel })}
              <X className="w-3 h-3" />
            </button>
          )}

          <Button onClick={openCreate} className="kb-tap ml-auto">
            <Plus className="w-4 h-4" /> <span className="hidden sm:inline">{t('tasksPage.newTask')}</span>
          </Button>
        </div>

        {/* Strop 500 úkolů s viditelným dotažením (rozhodnutí vlastníka 1. 9.
            2026): org nad 500 úkolů dřív TIŠE neviděla nejstarší. Decentní pruh
            po vzoru TrialBanneru; po „Načíst vše" se dotáhnou zbylé stránky
            a pruh zmizí. */}
        {tasksApi.castecne && (
          <div
            role="status"
            data-testid="tasks-strop"
            className="flex flex-wrap items-center justify-center gap-2 px-4 py-1.5 mb-4 text-xs rounded-md border bg-muted/40 text-muted-foreground"
          >
            <span>{t('tasksPage.stropZobrazeno', { shown: items.length, total: tasksApi.total })}</span>
            <button
              type="button"
              data-testid="tasks-strop-nacist"
              onClick={() => tasksApi.nacistVse()}
              disabled={loading || tasksApi.refreshing}
              className="underline underline-offset-2 whitespace-nowrap font-medium"
            >
              {t('tasksPage.nacistVse')}
            </button>
          </div>
        )}

        {/* A failed load must not look like "no tasks yet" (code analysis 4, F3-05): the nodes of the
            maps ARE the content of this page. Same strip as My day, with "Try again". */}
        {loadError && (
          <div role="alert" data-testid="tasks-load-error" className="flex items-center gap-2 text-sm rounded-lg bg-destructive/10 text-destructive px-3 py-2 mb-4">
            <span className="flex-1">{t('tasksPage.loadFailed')}</span>
            <Button variant="ghost" size="sm" className="h-7" data-testid="tasks-load-retry" onClick={() => { tasksApi.refresh(); loadMaps(); }}>{t('tasksPage.loadRetry')}</Button>
          </div>
        )}

        {firstLoad ? (
          <div className="flex justify-center py-20">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
          </div>
        ) : loadError && nothingShown ? null
        : hiddenByFilters ? (
          <div className="text-center py-20" data-testid="tasks-empty-filtered">
            <div className="w-16 h-16 rounded-2xl bg-secondary flex items-center justify-center mx-auto mb-4">
              <Search className="w-8 h-8 text-muted-foreground" />
            </div>
            <h3 className="font-heading text-lg font-semibold mb-4">{t('taskTable.emptyFiltered')}</h3>
            {/* a project with nothing of its own to show (an archived one) would only repeat this state */}
            <Button variant="outline" className="kb-tap" data-testid="tasks-clear-filters" onClick={() => clearFilters({ keepMap: !!rawTrees[projektFiltru?.id]?.length })}>
              <X className="w-4 h-4" /> {t('tasksPage.clearFilters')}
            </Button>
          </div>
        ) : nothingShown ? (
          <div className="text-center py-20">
            <div className="w-16 h-16 rounded-2xl bg-secondary flex items-center justify-center mx-auto mb-4">
              <CheckSquare className="w-8 h-8 text-muted-foreground" />
            </div>
            <h3 className="font-heading text-lg font-semibold mb-1">{t('tasksPage.emptyTitle')}</h3>
            <p className="text-muted-foreground text-sm mb-4">
              {t('tasksPage.emptyDesc')}
            </p>
            {/* no project yet: the task dialog could only say "create a project first" — offer the project right away */}
            <Button onClick={activeMaps.length === 0 ? openNewProject : openCreate} data-testid="tasks-empty-create">
              <Plus className="w-4 h-4" /> {t(activeMaps.length === 0 ? 'tasksPage.createFirstProject' : 'tasksPage.createFirstTask')}
            </Button>
          </div>
        ) : view === 'timeline' ? (
          <TaskTimeline
            tasks={topLevel}
            byParent={byParent}
            maps={activeMaps}
            nodeTrees={nodeTrees}
            search={search}
            statusFilter={statusFilter}
            assigneeFilter={assigneeFilter}
            onEdit={openEdit}
            onOpenNode={setEditNodeItem}
          />
        ) : view === 'calendar' ? (
          <>
          {udalostiChyba && (
            <div role="alert" data-testid="calendar-load-error" className="flex items-center gap-2 text-sm rounded-lg bg-destructive/10 text-destructive px-3 py-2 mb-3">
              <span className="flex-1">{t('tasksPage.eventsLoadFailed')}</span>
              <Button variant="ghost" size="sm" className="h-7" data-testid="calendar-load-retry" onClick={() => udalostiReload()}>{t('tasksPage.loadRetry')}</Button>
            </div>
          )}
          {udalostiZkraceno && !udalostiChyba && (
            <p data-testid="calendar-truncated" className="mb-3 text-xs text-muted-foreground">{t('tasksPage.eventsTruncated')}</p>
          )}
          <KalendarSPresunem
            items={udalostiItems.length ? [...calendarItems, ...udalostiItems] : calendarItems}
            maps={activeMaps}
            members={members}
            user={user}
            tasksApi={tasksApi}
            loadMaps={loadMaps}
            setMaps={setMaps}
            pripominky={pripominkyPodleUzlu}
            kalendare={kalendare}
            onCreate={openCalendarCreate}
            onOpen={(it) => (it.kind === 'event' ? setUdalostDialog({ udalost: it.raw, den: it.raw.day })
              : it.kind === 'node' ? setEditNodeItem(it.raw) : openEdit(it.raw))}
          />
          </>
        ) : view === 'board' ? (
          <TaskBoard
            tasks={topLevel}
            byParent={byParent}
            maps={activeMaps}
            nodeItems={boardNodeItems}
            members={members}
            commentCounts={commentCounts}
            onEdit={openEdit}
            onOpenNode={setEditNodeItem}
            onUpdate={(id, patch) => tasksApi.update(id, patch).catch(() => toast({ title: t('tasksPage.moveFailed'), variant: 'destructive' }))}
          />
        ) : (
          <TaskTable
            tasks={topLevel}
            byParent={byParent}
            maps={activeMaps}
            members={members}
            nodeTrees={nodeTrees}
            bufferItems={bufferItems}
            commentCounts={commentCounts}
            meEmail={user?.email}
            onEditAppearance={handleEditAppearance}
            onSetProjectIcon={handleSetProjectIcon}
            onEditProject={handleEditProject}
            onSetNodeIcon={handleSetNodeIcon}
            onEdit={openEdit}
            onCycle={handleCycle}
            onDelete={handleDelete}
            onAssign={(task, email) => tasksApi.update(task.id, { assignee_email: email }).catch(() => toast({ title: t('tasksPage.assignFailed'), variant: 'destructive' }))}
            onOpenNode={openNodeInMap}
            onOpenTaskMap={(task) => navigate(`/map/${task.map_id}${task.node_id ? `?node=${task.node_id}` : ''}`)}
            onEditNodeItem={setEditNodeItem}
            onCycleNodeItem={handleCycleNodeItem}
            onAssignNodeItem={handleAssignNodeItem}
            onShareMap={shareMapWith}
            onContactsChanged={reloadMembers}
            onAddChildNode={handleAddChildNode}
            onQuickAddNode={handleQuickAddNode}
            onEditBuffer={setEditBufferItem}
            onDeleteBuffer={handleDeleteBuffer}
            onConvertBuffer={handleConvertBuffer}
            onStashTask={handleStashTask}
            onStashNodeItem={handleStashNodeItem}
            myWorkNodes={myWorkNodes}
            // řádková akce (odložit / připnout) — chyba přijde jako argument
            onRowAction={(err, note, retry, undo, name) => {
              const again = () => { tasksApi.refresh(); loadMaps(); };
              if (err) { notifyFailureRetry(t('common:rowActions.failed'), err, retry); return; }
              if (note) notifyUndo(note, undo, { description: name, after: again });
              again();
            }}
          />
        )}
      </div>
      </div>

      {novyKalendarOpen && (
        <Suspense fallback={null}>
          <DialogNovyKalendar open members={members} userEmail={user?.email} toast={toast} onClose={() => setNovyKalendarOpen(false)} />
        </Suspense>
      )}
      {(novaPolozkaDen !== null || udalostDialog) && (
        <Suspense fallback={null}>
          {novaPolozkaDen !== null && (
            <DialogNovaPolozka
              open
              den={novaPolozkaDen}
              onClose={() => setNovaPolozkaDen(null)}
              onUkol={() => openCalendarNode(novaPolozkaDen)}
              onUdalost={() => openCalendarEvent(novaPolozkaDen)}
              onKalendar={user?.role === 'admin' || user?.role === 'manager' ? () => { setNovaPolozkaDen(null); setNovyKalendarOpen(true); } : undefined}
            />
          )}
          {udalostDialog && (
            <DialogUdalost
              open
              udalost={udalostDialog.udalost}
              defaultDay={udalostDialog.den}
              members={members}
              kalendare={kalendare}
              pocetVSerii={udalostDialog.udalost?.series ? (udalosti || []).filter((u) => u.series === udalostDialog.udalost.series).length : 0}
              userEmail={user?.email}
              userRole={user?.role}
              toast={toast}
              onClose={() => setUdalostDialog(null)}
            />
          )}
        </Suspense>
      )}
      <NewNodeDialog
        defaultDeadline={calendarDeadline}
        open={newNodeOpen}
        maps={activeMaps}
        defaultMapId={mapFilter !== ALL && mapFilter !== NONE ? mapFilter : ''}
        defaultParentId={nodeFilter || ''}
        canAddUnder={canAddUnder}
        onCreate={handleCreateNode}
        onClose={() => setNewNodeOpen(false)}
      />
      {/* editor ZBYTKOVÝCH položek (detektor): bez komentářů — nové by po
          smazání položky osiřely (migrace 1787240000 vlákna mazala jako
          „bez kontextu") */}
      <TaskDialog
        open={dialogOpen}
        task={editTask}
        maps={activeMaps}
        members={members}
        onShareMap={shareMapWith}
        onContactsChanged={reloadMembers}
        onSave={handleSave}
        onStash={handleStashTask}
        onClose={() => setDialogOpen(false)}
      />
      <BufferEditDialog item={editBufferItem} onSave={buffer.update} onClose={() => setEditBufferItem(null)} />

      {/* Nápad → uzel pod hlavním cílem vybraného projektu (model: žádné volné úkoly) */}
      <Dialog open={!!placeIdea} onOpenChange={(v) => { if (!v) setPlaceIdea(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('tasksPage.ideaPlaceTitle')}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {t('tasksPage.ideaPlaceHint', { title: placeIdea?.title || '' })}
          </p>
          <div className="max-h-72 overflow-y-auto space-y-1">
            {maps.filter((m) => !m.archived).map((m) => (
              <button
                key={m.id}
                onClick={() => handlePlaceIntoMap(m)}
                disabled={!!placing}
                className="w-full text-left px-3 py-2 rounded-lg border hover:bg-secondary text-sm disabled:opacity-50"
                style={m.color ? { borderLeftWidth: 4, borderLeftColor: m.color } : undefined}
              >
                {m.title || '—'}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
      {editNodeItem && (() => {
        const map = maps.find((m) => m.id === editNodeItem.map_id);
        const rawNode = (map?.nodes || []).find((n) => n.id === editNodeItem.node_id);
        if (!rawNode) return null;
        // Who may not save the project gets the SAME simplified window as a collaborator has in the
        // map editor (reads the assignment, changes the status of their own work, asks for another
        // deadline, comments) — the full one offered fields the server refuses (analysis 5, x7-1).
        const perms = stepPermissions({ level: projectLevel(map, user), mine: !!myWorkNodes[map.id]?.has(rawNode.id), locked: writeLock });
        const deniedWhy = perms.reason ? t(`common:${deniedReasonKey(perms, writeLock)}`) : '';
        return (
          <NodeEditDialog
            variant={perms.edit ? undefined : 'work'}
            canRequestDeadline={perms.deadlineRequest}
            statusDenied={perms.status ? '' : deniedWhy}
            limitedNote={deniedWhy}
            onWorkStatusSaved={(nodeId, next) => handleDeadlineRequestChanged(nodeId, { status: next })}
            node={rawNode}
            mapId={editNodeItem.map_id}
            mapAccess={accessOfMap(map)}
            members={members}
            onShareAdd={(email) => shareMapWith(editNodeItem.map_id, email)}
            onContactsChanged={reloadMembers}
            onSave={handleSaveNodeFull}
            onDeadlineRequestChanged={handleDeadlineRequestChanged}
            onStash={handleStashNodeFromTable}
            onDelete={handleDeleteNodeFromTable}
            onOpenMap={() => openNodeInMap(editNodeItem)}
            onClose={() => setEditNodeItem(null)}
            map={map}
            emailOptions={emailOptions}
            onTasksChanged={() => tasksApi.refresh()}
          />
        );
      })()}
      {mapCreationDialogs}
    </div>
  );
}
