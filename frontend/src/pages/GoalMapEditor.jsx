import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { askConfirm } from '@/lib/appDialogs';
import { sayDone, askIrreversible } from '@/lib/confirmUndo';
import { notifyUndo, dismissUndo } from '@/lib/undoNotice';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  ControlButton,
  MiniMap,
  useNodesState,
  useEdgesState,
  addEdge,
  SelectionMode,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { base44 } from '@/api/base44Client';
import { pb } from '@/api/pb';
import { useAuth } from '@/lib/AuthContext';
import { useAsistent } from '@/lib/AsistentContext';
import { nactiRizika, zrusRizika, barvaRizika, PORADI_DRUHU, BARVY } from '@/lib/rizika';
import { Button } from '@/components/ui/button';
import { ArrowLeft, Plus, Loader2, Target, Trash2, Lock, Unlock, Sun, Moon, ChevronDown, Map as MapIcon, Palette, SlidersHorizontal } from 'lucide-react';
import { detectBottlenecks } from '@/lib/bottlenecks';
import GoalNode from '@/components/goal-map/GoalNode';
import { MembersContext, labelForEmail } from '@/lib/memberLabel';
import { accessOfMap } from '@/lib/people';
import { useMembersWithContacts } from '@/lib/externalContacts';
import SkinPattern from '@/components/shared/SkinPattern';
import ApexGoalNode from '@/components/goal-map/ApexGoalNode';
import StickyNoteNode from '@/components/goal-map/StickyNoteNode';
import PersonalRootNode from '@/components/goal-map/PersonalRootNode';
import DeletableEdge from '@/components/goal-map/DeletableEdge';
import { useBufferNodes } from '@/components/goal-map/BufferPanel';
import ProgressDashboard from '@/components/goal-map/ProgressDashboard';
import { shareMap, getPublicMap, nodeStatus } from '@/api/kb';
import { layoutTree, findFreeChildSpot } from '@/lib/treeLayout';
import { isApexNode as isApexNodeShared } from '@/lib/mapNodes';
import { todayKey } from '@/lib/day';
import { spojeniPovoleno, poskozeneHrany } from '@/lib/mapStructure';
import { cleanMapData as cleanMap } from '@/lib/cleanMap';
import GoalMapContext from '@/components/goal-map/GoalMapContext';
import { useToast } from '@/components/ui/use-toast';
import i18next from 'i18next';
import { ensureNs } from '@/i18n/lazyNs';
import { ToastAction } from '@/components/ui/toast';
import { useAiModes } from '@/hooks/useAiEnabled';
import { effectiveTheme, setTheme } from '@/lib/theme';
import { statusConfig, cycleStatus } from '@/lib/statusMeta';
import { getDeadlineStatus } from '@/lib/nodeMeta';
import { isOverdue } from '@/lib/placement';
import BulkEditDialog from '@/components/goal-map/BulkEditDialog';
import { templateToMap, templateForLang } from '@/lib/templateConvert';
import { ALIGN_OPTS, stylNoveMapy } from '@/lib/alignStyles';
import { createRulesFromTemplate, ownersFromNodes, createProjectRecord, seedRecurringNodes } from '@/lib/createProject';
import { computeWaitingSet } from '@/lib/waitStatus';
import { nactiKlic, ulozKlic } from '@/lib/storageKeys';
import { useSidePanels } from '@/hooks/useSidePanels';
import { useMapCounts } from '@/hooks/useMapCounts';
import { useMapHistory } from '@/hooks/useMapHistory';
import { useMapExport } from '@/hooks/useMapExport';
import { useMapRules } from '@/hooks/useMapRules';
import { useProcessHealth } from '@/hooks/useProcessHealth';
import ProcessStyleDialog from '@/components/goal-map/proces/ProcessStyleDialog';
import AddStepDialog from '@/components/goal-map/proces/AddStepDialog';
import { recurrenceOf, buildRecurrenceRule } from '@/lib/recurrenceRule';
import { rulesApi } from '@/components/rules/rulesApi';
import { nextDue, formatDay } from '@/lib/rhythm';
import { useAiActions } from '@/hooks/useAiActions';
import { useMapLayoutRefs } from '@/hooks/useMapLayoutRefs';
import { useMapLayout } from '@/hooks/useMapLayout';
import { useBufferInsert } from '@/hooks/useBufferInsert';
import { usePersonalMapView } from '@/hooks/usePersonalMapView';
import { useMapAutosave } from '@/hooks/useMapAutosave';
import { buildChildrenMap, descendantCounts, hiddenByCollapse, computeProgressMap } from '@/lib/mapProgress';
import { jeZadavatelNeboVlastnik, mojePracovniUzlyZ } from '@/lib/nodePermissions';
// prezentační sekce JSX editoru (F1-07) — jen renderují, stav zůstává tady
import ConflictBanners from '@/components/goal-map/editor/ConflictBanners';
import EditorToolbar from '@/components/goal-map/editor/EditorToolbar';
import { DelegatedGroupingBar } from '@/components/goal-map/editor/PersonalTabs';
import TitleStrip from '@/components/goal-map/editor/TitleStrip';
import LeftRail from '@/components/goal-map/editor/LeftRail';
import EditorDialogs from '@/components/goal-map/editor/EditorDialogs';
import { notifyFailure } from '@/lib/notifyFailure';
import { loginAddress } from '@/lib/safeNext';
import { useBusy } from '@/hooks/useBusy';
import TrialBanner from '@/components/shared/TrialBanner';
import { useWriteLock } from '@/hooks/useWriteLock';

const nodeTypes = { goalNode: GoalNode, apexNode: ApexGoalNode, note: StickyNoteNode, personalRoot: PersonalRootNode };
const edgeTypes = { deletable: DeletableEdge };

// What the edges to OVERDUE tasks do while nobody touches them (whole-app analysis 5, wave 5 "speed"). The look
// is the owner's call, so it is one constant: the class `kb-late-edges-<value>` on the canvas, the rules in index.css.
//   'burst' — they run for 6 s after they appear (the map opens, a task becomes overdue), then rest
//   'run'   — they run all the time (v1.12.0; measured: one running edge keeps the browser painting 60 frames
//             a second, 8 overdue edges of 60 cost the same ~20 % of the main thread as all 26 unfinished ones)
//   'rest'  — they never run on their own
// An edge that is selected or under the pointer runs in every variant.
const LATE_EDGES = 'burst';

const defaultEdgeOptions = {
  type: 'deletable',
  animated: true,
  style: { stroke: 'hsl(var(--canvas-edge))', strokeWidth: 2 },
};

function EditorContent({ mapId, personalMap = false }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();
  const writeLock = useWriteLock();
  const { user, patchUser } = useAuth();
  const { t } = useTranslation('editor');
  // the library's own buttons (zoom, fit) speak the app's language
  const flowLabels = useMemo(() => ({ 'controls.zoomIn.ariaLabel': t('controls.zoomIn'), 'controls.zoomOut.ariaLabel': t('controls.zoomOut'), 'controls.fitView.ariaLabel': t('toolbar.fitViewTitle') }), [t]);
  const [title, setTitle] = useState('');
  const [color, setColor] = useState('');
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  // motiv (světlý/tmavý) — přesunut z lišty dolů k ovládání mapy
  const [theme, setThemeState] = useState(effectiveTheme);
  const toggleTheme = () => { const next = theme === 'dark' ? 'light' : 'dark'; setTheme(next); setThemeState(next); };
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  // the map failed to load for a reason other than "it does not exist" (network, 5xx) — offer a retry
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [editNodeId, setEditNodeId] = useState(null);
  // minimapa jde schovat — překrývá malůvku skinu a na malých mapách zavazí
  const [miniMapOpen, setMiniMapOpen] = useState(() => nactiKlic('kb-minimap-open') !== '0');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [skinOpen, setSkinOpen] = useState(false);   // dialog Vzhled i z editoru
  const [saveTplOpen, setSaveTplOpen] = useState(false);
  const [nazevEditace, setNazevEditace] = useState(false);
  const ai = useAiModes();
  const [shareOpen, setShareOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false); // lupa v levé liště
  const [rfInstance, setRfInstance] = useState(null);
  const [canEdit, setCanEdit] = useState(true);
  // Sdílení spravuje vlastník + JMENOVANÝ spolusprávce (shared_with_edit), NE
  // plošný team_access=edit (Richard 20. 8. 2026). Zrcadlo je tu jen UI
  // nápověda — autorizaci drží server (map_shares v routě /share).
  const [canShare, setCanShare] = useState(false);
  const [sharedCount, setSharedCount] = useState(0);
  const [isPublicView, setIsPublicView] = useState(false);  // veřejně sdílená mapa ≠ demo
  // Logo organizace i v liště mapy (Richard 18. 8. 2026: „v organizaci DUVE jsem
  // změnil logo, ale v mapě se nezměnilo"). Vlastní logo má přednost, značka
  // killBottlenecku zůstává instancím, které si žádné nenahrály.
  //
  // ⚠️ JEN PŘIHLÁŠENÉMU ČLENOVI. Dřív tu stálo, že „na veřejné mapě vrátí
  // org.get() prázdno" — NENÍ TO PRAVDA: `org_settings` má listRule "" (vědomě,
  // od 15. 7. 2026: jedna firma = jedna instance), takže je čte i nepřihlášený
  // a /map/:id není za ProtectedRoute. Anonymní návštěvník sdílené mapy by tedy
  // viděl logo zákazníka — a veřejná mapa je jediná akviziční plocha produktu.
  // Stejné pravidlo drží i DocumentTitle. (Nález panelu /checkup 18. 8. 2026.)
  const [org, setOrg] = useState(null);
  useEffect(() => {
    if (!user || isPublicView) { setOrg(null); return; }
    base44.org.get().then(setOrg).catch(() => {});
  }, [user, isPublicView]);
  const [activeMapId, setActiveMapId] = useState(null);
  const [isTemplatePreview, setIsTemplatePreview] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [myTasksOnly, setMyTasksOnly] = useState(false);
  const [ownerEmails, setOwnerEmails] = useState([]);
  // Deep-link /map/:id?view=dashboard — druhá cesta k dashboardu z dlaždice
  // projektu na titulce („šéf se ptá, v jaké fázi to je" → jeden klik).
  // Tlačítko v liště je pod 1850 px schované v ⋮ menu, takže tohle není zdvojení,
  // ale jediná rychlá cesta na běžném notebooku.
  const [projectNumber, setProjectNumber] = useState(0); // číslo projektu (#12) — jen do dashboardu a nápovědy názvu (Richard 3. 10. 2026: není dominanta)
  const [dashboardOpen, setDashboardOpen] = useState(
    () => new URLSearchParams(location.search).get('view') === 'dashboard');
  // odznaky uzlů (komentáře, přílohy, úkoly, běžící agenti) — hooks/useMapCounts.js (F1-07)
  const {
    commentCounts, fileCounts, taskStats, mapTasks, mapTaskCount, setTaskStatsVersion, runningAgentNodes,
  } = useMapCounts({ activeMapId, isPublicView, user, editNodeId });
  const [taskNodeId, setTaskNodeId] = useState(null);
  // ?hrdla=1 — the demo's link from the website opens a project with the bottleneck badges on (DemoEnter.jsx)
  const [showBottlenecks, setShowBottlenecks] = useState(() => new URLSearchParams(location.search).get('hrdla') === '1');
  // členové + externí kontakty v jednom (kontakty s external:true); reloadMembers
  // po změně adresáře kontaktů (onContactsChanged z OwnerSelect)
  const [members, reloadMembers] = useMembersWithContacts(user);
  const [mapShare, setMapShare] = useState(null); // {ownerEmail, sharedWith, teamAccess}
  const [mapKind, setMapKind] = useState(''); // '' projekt | 'process' proces (nepřetržitý běh) | 'org' organizační struktura
  const [styleDialogOpen, setStyleDialogOpen] = useState(false); // přepnutí Projekt ↔ Proces (jen vlastník)
  const [styleBusy, setStyleBusy] = useState(false);
  const [archived, setArchived] = useState(false);
  const [isMapOwner, setIsMapOwner] = useState(false);
  // spolupracovník (work): mapa read-only, ale smí cyklovat stav SVÝCH uzlů routou /node-status
  const [canWork, setCanWork] = useState(false);
  const archiveOfferShown = useRef(false); // auto-nabídka archivace max 1× za otevření mapy
  const highlightDone = useRef(''); // id uzlu, na který se už najelo — nový ?node= (z chatu při otevřené mapě) najede znovu
  const asistentDone = useRef(''); // ?asistent=<režim> (pobídka z pravidla) — spustit jednou, pak parametr z adresy odebrat
  // Rizika z asistenta (karta map_risks): dočasné zvýraznění uzlů — outline přes data-id, nic v datech mapy (žádný autosave)
  const [rizika, setRizika] = useState(() => (mapId ? nactiRizika(mapId) : null));
  useEffect(() => {
    if (!mapId) return undefined;
    const f = (e) => { if (!e.detail || e.detail.mapId === mapId) setRizika(nactiRizika(mapId)); };
    window.addEventListener('kb-rizika', f);
    setRizika(nactiRizika(mapId));
    return () => window.removeEventListener('kb-rizika', f);
  }, [mapId]);

  const skipNextSave = useRef(true);
  // „latest ref" aktuálních uzlů/hran: callbacky s dlouhým životem (letící
  // autosave) potřebují vidět SOUČASNÝ stav, ne uzávěr z doby naplánování
  const nodesNow = useRef([]);
  const edgesNow = useRef([]);
  const mapRulesNow = useRef([]);
  // Rozložení mapy — raná část (směr, zámek posunu, refy směru/pozic, závora
  // deep-linku, centerOnNode, cleanMapData) — hooks/useMapLayoutRefs.js (F1-07).
  // Refy čtou už loadPersonalMap, load mapy a autosave níž, proto vzniká tady.
  const {
    setDirMode, direction, narrow, updateNodeInternals, locked, setLocked, recenterMap, citelnostRef,
    directionRef, appliedDirRef, canonicalPosRef, alignMapKeyRef, pendingDeepLink, centerOnNode, cleanMapData,
  } = useMapLayoutRefs({ nodes, rfInstance, nodesNow, edgesNow, location });
  const templateSeriesRef = useRef(null); // id číslované šablony z náhledu (state maže replaceState)
  // VZOROVÁ (needitovaná) podoba šablony — projekt vzniká z ní, ne z rozklikaného náhledu
  const sablonaCistaRef = useRef(null);
  const templateSeedsRef = useRef(null); // {idMap, rules} z náhledu šablony — pravidla se založí až s mapou
  // Zpět — hooks/useMapHistory.js (F1-07)
  const {
    canUndo, pushHistory, beginMove, pushMove, handleUndo, undoEnv, noteForeign,
  } = useMapHistory({ nodesNow, edgesNow, setNodes, setEdges });

  // What the editor says after an action that Undo takes back (analysis 5, x3-1): the shared
  // notice with "Undo" = the editor's own Undo, nothing else (decision 17). The notice ends with
  // the next step (undoEnv.onStep), so its button always means the step it speaks about.
  const sayStep = useCallback((key, vars, alsoUndo) => {
    sayDone(key, vars, async () => { if ((await handleUndo()) && alsoUndo) await alsoUndo(); });
  }, [handleUndo]);
  // removed from the canvas: one step by name, more by count; a note and a connection by their own name
  const sayRemoved = useCallback((gone, edgeCount) => {
    const list = (gone || []).filter(Boolean);
    const steps = list.filter((n) => n.type !== 'note');
    if (steps.length === 1 && list.length === 1) sayStep(mapKind === 'org' ? 'done.positionRemoved' : 'done.stepDeleted', { name: steps[0].data?.title || '' });
    else if (steps.length > 0) sayStep(mapKind === 'org' ? 'done.positionsRemoved' : 'done.stepsDeleted', { count: steps.length });
    else if (list.length > 0) sayStep('done.noteDeleted', { count: list.length });
    else if (edgeCount > 0) sayStep('done.edgeDeleted', { count: edgeCount });
  }, [sayStep, mapKind]);
  useEffect(() => dismissUndo, []); // leaving the editor: its "Undo" has nothing to act on any more
  const buffer = useBufferNodes(user);
  // KB-02: the map load and the autosave finish ideas moved from the buffer (a ref: the load effect
  // and the leave flush must reach the current function without depending on it)
  const bufferSettle = useRef(buffer.settle);
  const kanonNaPohledRef = useRef(null); // set from useMapLayout below (KB-11)
  bufferSettle.current = buffer.settle;
  const { bufferOpen, timeLogOpen, toggleBuffer, toggleTimeLog } = useSidePanels();

  // Posun levé lišty ikon i proužku s názvem, když je vysunutý zásobník (288 px)
  // nebo časovač (320 px). Oba naráz otevřené BÝT NEMOHOU — přepínače se navzájem
  // zavírají (toggleBuffer/toggleTimeLog výš) a i úvodní stav z prohlížeče dává
  // přednost zásobníku, takže se šířky nikdy nesčítají. Dřív ten výraz stál
  // v souboru třikrát a rozejít se mohl kdykoliv.
  const railLeft = bufferOpen ? 288 : timeLogOpen ? 320 : 0;

  // Mapy poškozené DŘÍV, než začala platit kontrola spojení (lib/mapStructure.js).
  // Server je schválně dál ukládá — jinak by se z nich uživatel nedostal ven a
  // shodil by mu i posun uzlu. Nabídneme mu tedy cestu ven: odpojíme hrany navíc
  // (uzly zůstanou) a jde to vzít Zpět. NIC neděláme potichu.
  const [poskozenaMapa, setPoskozenaMapa] = useState(null);
  const opravitStrom = useCallback(() => {
    const vadne = poskozenaMapa?.edgeIds || [];
    if (!vadne.length) return;
    pushHistory();
    setEdges((prev) => prev.filter((e) => vadne.indexOf(e.id) === -1));
    setPoskozenaMapa(null);
  }, [poskozenaMapa, pushHistory, setEdges]);

  useEffect(() => {
    if (!poskozenaMapa) return;
    toast({
      title: t('node.mapBroken'),
      description: t('node.mapBrokenHint', { count: poskozenaMapa.edgeIds.length }),
      duration: 30000,
      // data-repair-map kvůli e2e: ToastAction je v tomhle repu <div>, ne <button>,
      // takže hledání „podle tlačítka s textem" ho nenajde
      action: (
        <ToastAction data-repair-map="" altText={t('node.repairAction')} onClick={opravitStrom}>
          {t('node.repairAction')}
        </ToastAction>
      ),
    });
    // opravitStrom schválně mimo deps — jinak by se hláška vyrobila znovu při
    // každé změně mapy a přebila by všechno ostatní
     
  }, [poskozenaMapa]);

  const editNodeRaw = editNodeId ? nodes.find((n) => n.id === editNodeId) : null;
  // Dialog VRCHOLU ukazuje barvu PROJEKTU (vrchol JE projekt) — i když byla
  // nastavená paletou v tabulce úkolů a data.color vrcholu je prázdné.
  // Uložení jde zpátky přes handleSaveNode, který ji do projektu propíše.
  // Memoised: a NEW object on every render of the editor made the dialog reload its form each
  // time the toolbar repainted (saved → idle) and wiped what was being typed (F1-04).
  const editNode = useMemo(() => (editNodeRaw && editNodeRaw.type === 'apexNode' && !editNodeRaw.data?.color && color
    ? { ...editNodeRaw, data: { ...editNodeRaw.data, color } }
    : editNodeRaw), [editNodeRaw, color]);
  // zodpovědné osoby: sdílení mapy + všichni členové týmu (BEZ externích kontaktů —
  // jejich pseudo-e-maily do našeptávačů sdílení/e-mailů nepatří)
  const ownerOptions = useMemo(
    () => [...new Set([...ownerEmails, ...members.filter((m) => !m.external).map((m) => m.email)])].sort(),
    [ownerEmails, members]
  );
  // rozpracovaná/demo mapa nemá záznam — přístup má jen autor
  // the title follows what is typed in the bar (the question before sharing names the project)
  const effectiveMapAccess = useMemo(() => (mapShare ? { ...mapShare, title } : { ownerEmail: user?.email || '', sharedWith: [], teamAccess: '', title }), [mapShare, title, user?.email]);

  // přisdílení mapy při výběru zodpovědné osoby bez přístupu (smí jen vlastník)
  const handleShareAdd = useCallback(async (email) => {
    if (!activeMapId) {
      toast({ title: t('toasts.mapNotSaved'), description: t('toasts.mapNotSavedDesc'), variant: 'destructive' });
      return false;
    }
    try {
      // quiet: přisdílení je součást ZADÁNÍ PRÁCE — adresát dostane souhrnnou
      // notifikaci o přidělené práci, druhá o sdílení by byla duplikát
      const res = await shareMap({ action: 'share', mapId: activeMapId, email, permission: 'work', quiet: true });
      if (res?.error) {
        toast({ title: t('tasks:tasksPage.shareFailed'), description: res.error, variant: 'destructive' });
        return false;
      }
      // sharing moved `updated` of the map: look at the map again, never just take the version as known (F1-01)
      if (res?.updated) takeOverOwnWrite({ duvera: false });
      // povýšení (už nasdílený čtenář) NEPŘIDÁVÁ řádek — jen mu zvedne úroveň;
      // bez téhle větve se člověk v seznamu i v počtu objevil dvakrát
      setMapShare((s) => ({
        ...s,
        sharedWith: (s?.sharedWith || []).includes(email) ? s.sharedWith : [...(s?.sharedWith || []), email],
        sharedWithWork: (s?.sharedWithWork || []).includes(email) ? s.sharedWithWork : [...(s?.sharedWithWork || []), email],
      }));
      if (!res?.upgraded) setSharedCount((c) => c + 1);
      toast({ title: t('tasks:tasksPage.mapShared'), description: t('tasks:tasksPage.mapSharedDesc', { name: labelForEmail(members, email) }) });
      return true;
    } catch (e) {
      const msg = e.response?.error || t('tasks:tasksPage.shareOwnerOnly');
      toast({ title: t('tasks:tasksPage.shareFailed'), description: msg, variant: 'destructive' });
      return false;
    }
  }, [activeMapId, toast, members]);
  // the share window changed who has access → the person picker and the counter in the bar follow at once (c5-2)
  const handleAccessChanged = useCallback((list) => {
    setMapShare((s) => (s ? { ...s, ...list } : s));
    setSharedCount(new Set([...(list.sharedWith || []), ...(list.sharedWithEdit || [])]).size);
  }, []);
  // vybraný uzel → AI asistent („tenhle krok“ = vybraný uzel; Richard 14. 9. 2026).
  // Jen id + název (ne poloha), ať se kontext nemění při tažení uzlu.
  const { setUzel: hlasUzelAsistentovi, spust: spustAsistenta } = useAsistent();
  const vybranyUzelId = useMemo(() => { const n = nodes.find((x) => x.selected); return n ? n.id : ''; }, [nodes]);
  const vybranyUzelNazev = useMemo(() => { const n = vybranyUzelId ? nodes.find((x) => x.id === vybranyUzelId) : null; return n ? String((n.data && (n.data.title || n.data.apexText)) || '') : ''; }, [nodes, vybranyUzelId]);
  useEffect(() => {
    hlasUzelAsistentovi(vybranyUzelId && activeMapId ? { map_id: activeMapId, node_id: vybranyUzelId, title: vybranyUzelNazev } : null);
  }, [hlasUzelAsistentovi, vybranyUzelId, vybranyUzelNazev, activeMapId]);
  useEffect(() => () => hlasUzelAsistentovi(null), [hlasUzelAsistentovi]);

  const isDraft = mapId === 'new' && !activeMapId;
  // Build children map from edges
  const childrenMap = useMemo(() => buildChildrenMap(edges), [edges]);

  // Stagnace uzlů ze serveru (jediný předpis „nehýbe se" — mapStagnantNodes);
  // načítá se při otevření mapy. Dokud nedorazí, hrdla se hodnotí jen podle
  // termínů a větvení — stagnace se NIKDY nepočítá z ničeho lokálního.
  const [stagnantNodes, setStagnantNodes] = useState({});
  useEffect(() => {
    setStagnantNodes({});
    // org mapa hrdla nehodnotí (org větev GoalNode odznaky nekreslí, tlačítko
    // je schované) — fetch by byl jen zbytečný dotaz navíc. Veřejný náhled:
    // stagnace jde ze záznamníku, který anonymům nepatří; po-termínová hrdla
    // se ve veřejném náhledu UKAZUJÍ ZÁMĚRNĚ (rozhodnutí vlastníka 2. 9. 2026:
    // plynou z termínů a struktury, které vývěska stejně ukazuje).
    if (!activeMapId || isPublicView || mapKind === 'org') return;
    let zivy = true;
    // today jako u Můj den/Organizace: server běží v UTC a po půlnoci SELČ by
    // se editor rozešel s Organizací o den (nález panelu 2. 9. 2026)
    pb.send(`/api/kb/map-activity?map=${encodeURIComponent(activeMapId)}`, { method: 'GET' })
      .then((r) => { if (zivy) setStagnantNodes(r?.stagnant || {}); })
      .catch(() => {}); // bez dat prostě nehlásíme stagnaci
    return () => { zivy = false; };
  }, [activeMapId, isPublicView, mapKind]);

  const bottleneckAnalysis = useMemo(
    () => detectBottlenecks(nodes, edges, childrenMap, stagnantNodes),
    [nodes, edges, childrenMap, stagnantNodes]
  );

  // Compute visible nodes/edges based on collapsed state
  const { visibleNodes, visibleEdges, hiddenCounts } = useMemo(() => {
    const hidden = hiddenByCollapse(nodes, childrenMap);
    const counts = descendantCounts(nodes, childrenMap);

    const vNodes = nodes
      .filter((n) => !hidden.has(n.id))
      // deletable:false na vrcholu — xyflow pak z Delete/Backspace vynechá uzel
      // I JEHO HRANY (samotný filtr remove změn hrany neochránil: deleteElements
      // je posílá zvlášť a děti by tiše osiřely — nález checkupu 2. 8.)
      .map((n) => ({ ...n, zIndex: n.type === 'note' ? 0 : (n.zIndex ?? 10), ...(isApexNodeShared(n) ? { deletable: false } : {}) }));
    const visibleIds = new Set(vNodes.map((n) => n.id));
    // Stav hrany se ODVOZUJE za běhu z CÍLOVÉHO uzlu — hrana vede *do* něj a nic
    // jiného o ní nevypovídá. Ukládat se nesmí: cleanMap zapisuje u hrany jen
    // id/source/target, takže uložený stav by se rozešel s realitou hned, jak
    // někdo přepne stav uzlu jinde (mobil, pravidlo, API).
    const dataById = {};
    for (const n of vNodes) dataById[n.id] = n.data || {};
    const vEdges = edges
      .filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target))
      .map((e) => {
        const d = dataById[e.target] || {};
        // getDeadlineStatus vrací u hotového vždy 'normal', takže přednost
        // „zelená před červenou" vyjde bez dalšího větvení
        const stav = d.status === 'done'
          ? 'done'
          : (getDeadlineStatus(d.deadline, d.status) === 'overdue' ? 'late' : 'normal');
        // kritická cesta se kreslí jen k REÁLNÝM hrdlům — oranžová (potenciální)
        // jsou hypotéza a červené trasování by z ní dělalo jistotu
        const isBottleneckEdge = showBottlenecks
          && (bottleneckAnalysis?.nodeAnalysisMap?.[e.source]?.isCritical
            || bottleneckAnalysis?.nodeAnalysisMap?.[e.target]?.isCritical);
        const barva = stav === 'done' ? 'var(--canvas-edge-done)'
          : stav === 'late' ? 'var(--canvas-edge-late)'
          : 'var(--canvas-edge)';
        return {
          ...e,
          // hotové se přestane hýbat (práce doběhla), propadlé zrychlí (index.css)
          animated: isBottleneckEdge || stav !== 'done',
          // both classes when both hold: an overdue edge runs also when it is drawn as part of the critical path
          // (with only the bottleneck class the calm canvas stopped it — index.css)
          className: [isBottleneckEdge && 'kb-hrana-bottleneck', stav === 'late' && 'kb-hrana-late'].filter(Boolean).join(' ') || undefined,
          // ⚠️ xyflow slučuje s defaultEdgeOptions MĚLCE — vlastní style nahradí
          // celý výchozí objekt, takže strokeWidth tu musí být taky
          style: {
            stroke: isBottleneckEdge ? '#f43f5e' : `hsl(${barva})`,
            strokeWidth: isBottleneckEdge ? 3.5 : 2,
            strokeDasharray: isBottleneckEdge ? '6,4' : undefined,
          },
          domAttributes: { 'data-stav-hrany': isBottleneckEdge ? 'bottleneck' : stav },
        };
      });

    return { visibleNodes: vNodes, visibleEdges: vEdges, hiddenCounts: counts };
  }, [nodes, edges, childrenMap, showBottlenecks, bottleneckAnalysis]);

  // „Moje mapa": záložka, seskupení, cíle uzlů a (pře)načtení agregace —
  // hooks/usePersonalMapView.js (F1-07). Volá se tady, protože loadPersonalMap
  // čte load-efekt níž; efekty přenačtení zůstávají pod ním (pořadí spouštění).
  const {
    personalView, setPersonalView, delegatedGrouping, setDelegatedGrouping, loadPersonalMap, onNodeClick,
  } = usePersonalMapView({
    personalMap, user, t, members, setNodes, setEdges, skipNextSave, location, navigate,
    directionRef, canonicalPosRef, appliedDirRef, citelnostRef,
  });

  // Load map
  useEffect(() => {
    // ⚠️ Úklid stavu PŘEDCHOZÍ mapy. Route `/map/:id` nemá `key`, takže přechod
    // z náhledu šablony (nebo z veřejné mapy) na skutečnou mapu komponentu
    // NEPŘEMOUNTUJE — příznaky by přežily. A `isTemplatePreview`/`isPublicView`
    // vypínají autosave, takže by se nad reálnou mapou tiše ztrácely úpravy.
    // Příznaky si zapíná až ta větev, které patří.
    setLoadError(false);
    setIsTemplatePreview(false);
    setIsPublicView(false);
    setMapKind(''); // styl si nastaví až větev, které patří (jinak by přežil z minulé mapy)
    sablonaCistaRef.current = null;
    templateSeedsRef.current = null;
    templateSeriesRef.current = null;
    (async () => {
      // „Moje mapa" — read-only agregace mých uzlů napříč projekty (žádné ukládání)
      if (personalMap) {
        setCanEdit(false);
        setCanShare(false);
        skipNextSave.current = true;
        setTitle(t('myday:myMap.title'));
        await loadPersonalMap();
        setLoading(false);
        return;
      }

      // Bez mapId není co ukazovat. Do 6. 8. 2026 tu byl sandbox „demo režim"
      // s ukázkovou mapou; demo bylo ZRUŠENO (Richard: „demo zruš") — zájemce
      // jde rovnou do registrace, kde dostane vlastní instanci a vlastní data.
      if (!mapId) {
        setNotFound(true);
        setLoading(false);
        return;
      }

      // New map — draft mode, or template preview
      if (mapId === 'new') {
        setCanEdit(true);
        setCanShare(true);
        skipNextSave.current = true;

        // Template preview — load template structure without saving
        if (location.state?.template) {
          const tpl = location.state.template;
          setIsTemplatePreview(true);
          setTitle(tpl.title || t('defaults.newMapTitle'));
          // číslovaná série: zapamatovat PŘED replaceState (ten location.state maže)
          templateSeriesRef.current = tpl.number_format && tpl.id ? tpl.id : null;
          setMapKind(tpl.map_kind === 'process' ? 'process' : ''); // šablona procesu → náhled i projekt jako proces
          window.history.replaceState({}, document.title);

          // konverze sjednocena v lib/templateConvert (vč. procesních metadat)
          const { nodes: tplNodes, edges: tplEdges, idMap: tplIdMap } = templateToMap(tpl, { startDate: new Date() });
          // vestavěná pravidla šablony se založí až při skutečném uložení
          // mapy — název pravidla dle jazyka UI (task_seeds zrušeny 17. 8.)
          const tplRules = templateForLang(tpl).rules;
          templateSeedsRef.current =
            (Array.isArray(tplRules) && tplRules.length > 0)
              ? { idMap: tplIdMap, rules: tplRules }
              : null;
          // ⚠️ ČISTÁ podoba šablony se odkládá stranou. Náhled je DEMO, ve kterém
          // se dá klidně klikat (Richard 17. 8.: „funguje to jako takové demo,
          // kde nejde nic pokazit a nic se neuloží") — a „Použít šablonu" proto
          // zakládá projekt VŽDY z téhle vzorové podoby, ne z toho, co si v
          // náhledu kdo rozklikal. Bez toho se stalo tohle: uživatel si v
          // náhledu přepnul kartu na Hotovo, aby vyzkoušel kanban, a projekt pak
          // vznikl s kartou, která se narodila hotová — pravidla ještě
          // neexistovala, takže ji nikdy nic neposunulo.
          // structuredClone = pojistka: bez ní by odložená šablona sdílela objekty
          // s plátnem a jediná in-place mutace uzlu v editoru by „čistou" podobu
          // tiše ušpinila. Dnes editor nemutuje, ale nic to nehlídá.
          sablonaCistaRef.current = structuredClone({ nodes: tplNodes, edges: tplEdges, title: tpl.title || '' });
          setNodes(tplNodes);
          setEdges(tplEdges);
          // Mapa vzniká ve stylu podle zámku (jinak kompaktně) — ať to ví
          // i tlačítko. Bez toho měla čerstvá mapa prázdný popisek, první
          // stisk ji „přepnul" do stylu, ve kterém už byla, a vypadalo to,
          // že tlačítko nefunguje (Richard 12. 8.: „2× zmáčknu, než se to
          // změní"). Klíč se přenese na id mapy, jakmile ji uloží autosave.
          setAlignStyle(stylNoveMapy());
        } else {
          setTitle('');
          setNodes([]);
          setEdges([]);
        }
        setLoading(false);
        return;
      }

      // A publicly shared map: to LOOK at only (Richard 2 Dec 2026). It used to be "editable on screen, never
      // saved" — a visitor could delete, add and drag steps and the app spoke as if it had happened. Now the
      // public copy is opened like a reader's map: nothing that changes the content or the layout is offered or
      // possible; moving and zooming the canvas and folding branches stay. Used for a visitor without an account
      // and for a signed-in colleague the map is not shared with — the server hands the public copy to both
      // (code analysis 4, F1-05). The template preview is a different thing and stays editable.
      const openPublic = async () => {
        const result = await getPublicMap({ mapId });
        const map = result?.map;
        if (!map) return false;
        setCanEdit(false);
        setCanWork(false);
        setCanShare(false);
        // Veřejně sdílená mapa NENÍ demo — nápis „Demo režim" u cizí mapy
        // mate (Richardův nález 6. 8.).
        setIsPublicView(true);
        setMapKind(map.kind === 'process' ? 'process' : '');
        skipNextSave.current = true;
        setTitle(map.title || '');
        setColor(map.color || '');
        // sdílení se z veřejného DTO záměrně NEPOSÍLÁ (osobní údaje)
        setOwnerEmails([user?.email].filter(Boolean));
        setNodes((map.nodes || []).map((n) => ({
          ...n,
          type: n.type === 'note' ? 'note' : (isApexNodeShared(n) ? 'apexNode' : 'goalNode'),
          data: { ...n.data, collapsed: n.data?.collapsed || false },
        })));
        setEdges((map.edges || []).map((e) => ({ ...e, type: 'deletable' })));
        const vadaVer = poskozeneHrany(map.nodes || [], map.edges || []);
        setPoskozenaMapa(vadaVer.edgeIds.length ? vadaVer : null);
        return true;
      };

      try {
        if (user) {
          // Authenticated — load via SDK
          const result = await base44.entities.GoalMap.filter({ id: mapId });
          if (result && result.length > 0) {
            const m = result[0];
            const isOwner = m.created_by_id === user?.id;
            const namedEdit = (m.shared_with_edit || []).includes(user?.email);
            const hasEdit = namedEdit || m.team_access === 'edit';
            setCanEdit(isOwner || hasEdit);
            setCanShare(isOwner || namedEdit);
            setCanWork(!isOwner && !hasEdit && (m.shared_with_work || []).includes(user?.email));
            setIsMapOwner(isOwner);
            setArchived(!!m.archived);
            setProjectNumber(m.project_number || 0);
            setMapKind(m.kind || '');
            archiveOfferShown.current = false;
            setActiveMapId(mapId);
            // B3 výchozí verze + základna merge. Otisk stavu v databázi se bere
            // hned po načtení — bez něj by prázdné uložení proklouzlo aspoň
            // jednou (hned při prvním přepnutí čitelnosti).
            zapamatujServer(m);
            bufferSettle.current(mapId, m.nodes || []); // moves into this map left unfinished last time (KB-02)
            setSharedCount(((m.shared_with || []).concat(m.shared_with_edit || [])).filter((v, i, a) => a.indexOf(v) === i).length);
            setOwnerEmails([user?.email, ...(m.shared_with_edit || [])].filter((v, i, a) => v && a.indexOf(v) === i));
            setMapShare(accessOfMap(m));
            skipNextSave.current = true;
            setTitle(m.title || '');
            setColor(m.color || '');
            setNodes((m.nodes || []).map((n) => ({
              ...n,
              type: n.type === 'note' ? 'note' : (isApexNodeShared(n) ? 'apexNode' : 'goalNode'),
              data: { ...n.data, collapsed: n.data?.collapsed || false },
            })));
            setEdges((m.edges || []).map((e) => ({ ...e, type: 'deletable' })));
            const vada = poskozeneHrany(m.nodes || [], m.edges || []);
            setPoskozenaMapa(vada.edgeIds.length ? vada : null);
          } else {
            // not mine and not shared with me — it may still be public (the route answers 403/404 otherwise)
            let opened = false;
            try { opened = await openPublic(); } catch (e) { if (!(e?.status >= 400 && e?.status < 500)) throw e; }
            if (!opened) setNotFound(true);
          }
        } else {
          if (!(await openPublic())) setNotFound(true);
        }
      } catch (e) {
        console.error(e);
        // "Map not found" only when the server said so; a dropped connection or a 5xx is not a missing map
        if (e?.status >= 400 && e?.status < 500) setNotFound(true); else setLoadError(true);
      } finally {
        setLoading(false);
      }
    })();
    // loadPersonalMap záměrně mimo deps — jinak by změna identity user/t
    // reloadla i BĚŽNOU mapu a zahodila rozpracované změny; „Moje mapa" má
    // na přepnutí záložky/seskupení vlastní efekt níže

    // Odchod z mapy (šipka Zpět, logo, i JINÁ mapa odkazem uvnitř editoru —
    // route /map/:id nemá key, komponenta se nepřemontuje) dřív než za 1,2 s po
    // úpravě: cleanup autosave efektu jen zrušil časovač a úprava se tiše
    // ztratila (nález F1-04). Tady se rozpracované uložení pošle hned, ještě
    // s uzávěrem a uzly STARÉ mapy (cleanup běží před načtením nové; panel 27. 8.).
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      const fn = pendingSave.current;
      pendingSave.current = null;
      // `true` = flush: když PATCH právě letí, odesli NESMÍ jen přeplánovat
      // saveTimer (cleanup autosave efektu ho při unmountu vždy smaže a úprava
      // by se tiše ztratila) — počká na letící zápis a pošle stav hned
      // (kontrolní panel 31. 8. 2026; detaily v hooks/useMapAutosave.js).
      if (fn) fn(true);
    };
  }, [mapId, personalMap, loadAttempt]);

  // „Moje mapa": přepnutí záložky (Mám udělat/Zadal jsem) nebo seskupení.
  // Dofit až PO dokončení přestavby — load je async; dřívější recenter v onClick
  // napasoval STARÝ obsah a nové uzly (hlavně 1–2) končily maličké mimo výřez.
  useEffect(() => {
    if (!personalMap || loading) return;
    loadPersonalMap().then(() => {
      setTimeout(() => { try { rfInstance?.fitView({ padding: 0.2, maxZoom: 1, duration: 300 }); } catch { /* ignore */ } }, 80);
    });
     
  }, [personalView, delegatedGrouping]);

  // „Moje mapa": adresář (členové + externí kontakty) dobíhá async — první
  // sestavení mohlo proběhnout s members=[] a jména externích ve skupinách
  // „podle lidí" jsou ZAPEČENÁ do dat uzlů (zůstala by „Externí kontakt").
  // Po dojetí/změně adresáře proto přestavět. (Nález kontrolního panelu 11. 8.)
  useEffect(() => {
    if (!personalMap || loading || !members.length) return;
    loadPersonalMap();
     
  }, [members]);

  // „Moje mapa": při změně zásobníku (nápad→volný úkol) přenačíst, ať se úkol
  // objeví bez ruční aktualizace mapy
  useEffect(() => {
    if (!personalMap || loading) return;
    loadPersonalMap();
     
  }, [buffer.items]);

  // Jen na stránce editoru vypnout zoom prohlížeče, ať dvouprstové gesto patří plátnu
  // mapy (React Flow pinch). Mimo editor (Home/Úkoly/dialogy) zůstává zoom stránky funkční.
  useEffect(() => {
    const meta = document.querySelector('meta[name="viewport"]');
    if (!meta) return undefined;
    const prev = meta.getAttribute('content');
    meta.setAttribute('content', 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no');
    return () => { meta.setAttribute('content', prev || 'width=device-width, initial-scale=1.0'); };
  }, []);

  // Deep-link /map/:id?node=<id> — najet na uzel a zvýraznit ho (výběr = ring)
  useEffect(() => {
    if (loading || !rfInstance) return;
    const highlightId = new URLSearchParams(location.search).get('node');
    if (!highlightId || highlightDone.current === highlightId) return;
    const node = nodes.find((n) => n.id === highlightId);
    if (!node) {
      // uzel v mapě (zatím) není — závoru zvednout, ať se ukáže celá mapa místo
      // zamrzlého výřezu; ale NEoznačit za hotové: uzel právě přidaný z AI chatu
      // dorazí tichým slitím o chvíli později a pak se na něj najede
      if (nodes.length > 0) pendingDeepLink.current = false;
      return;
    }
    highlightDone.current = highlightId;
    // vycentrovat cíl a nechat vidět SOUSEDY (ne maximální přiblížení na jeden uzel)
    centerOnNode(highlightId);
    // závoru držet, dokud animace nedoběhne (delay 60 + duration 500)
    setTimeout(() => { pendingDeepLink.current = false; }, 800);
    skipNextSave.current = true;
    setNodes((prev) => prev.map((n) => ({ ...n, selected: n.id === highlightId })));
  }, [loading, rfInstance, nodes, location.search, setNodes, narrow, centerOnNode]);

  // Deep-link /map/:id?asistent=<režim>[&node=<id>] — pobídka z pravidla (notifikace akce offer_assistant):
  // otevře asistenta rovnou v balíčku pro tuhle mapu/uzel. Jednou na adresu; parametr pak z adresy zmizí,
  // ať reload ani krok zpět balíček nespustí znovu (= nový rozhovor, tah modelu).
  useEffect(() => {
    if (loading) return;
    const q = new URLSearchParams(location.search);
    const mode = q.get('asistent');
    if (!mode || asistentDone.current === `${mode}:${location.search}`) return;
    asistentDone.current = `${mode}:${location.search}`;
    const nodeId = q.get('node') || '';
    spustAsistenta(mode, nodeId ? { map: mapId, node: nodeId } : { map: mapId });
    q.delete('asistent');
    navigate({ pathname: location.pathname, search: q.toString() ? `?${q.toString()}` : '' }, { replace: true });
  }, [loading, location.search, location.pathname, mapId, navigate, spustAsistenta]);

  // Ukládání mapy (konflikt/pruh cizí změny, základna merge + zapamatujServer,
  // saveStatus, debounced autosave vč. návrhu, nasadNaPlatno, tiché slití,
  // Ponechat moje změny, hlídač na pozadí) — hooks/useMapAutosave.js (F1-07).
  // Volá se TADY, na místě původního efektu autosave: deep-link nad tím,
  // efekt směru (useMapLayout) pod tím — pořadí efektů beze změny. Load-efekt
  // výš volá zapamatujServer a v cleanupu čte saveTimer/pendingSave (flush
  // při odchodu) — obojí hook vrací.
  const {
    conflict, remoteChanged, saveStatus, saveError, retrySave, baseUpdated, zapamatujServer, zrcadliStavDoZakladny,
    saveTimer, pendingSave, nasadNaPlatno, handleKeepMine, mirrorNodeDataToBase, takeOverOwnWrite,
  } = useMapAutosave({
    mapId, activeMapId, setActiveMapId, isDraft, canEdit, isPublicView, isTemplatePreview,
    nodes, edges, title, color, setNodes, setEdges, setTitle, setColor,
    nodesNow, edgesNow, mapRulesNow, skipNextSave, cleanMapData, toast, t, noteForeign, setIsMapOwner,
    onSaved: (savedMapId, savedNodes) => bufferSettle.current(savedMapId, savedNodes),
    // useMapLayout comes below (its effect order is kept) — its function is reached through a ref (KB-11)
    kanonNaPohled: (n, e) => (kanonNaPohledRef.current ? kanonNaPohledRef.current(n, e) : n),
  });

  // Rozložení mapy (efekt směru, layoutAllForView, Zarovnat + zámek stylu,
  // Čitelnost) — hooks/useMapLayout.js (F1-07). Volá se TADY, na místě
  // původního efektu směru: hlídač na pozadí nad tím zůstává první, nabídka
  // archivace pod tím; vstupy už všechny existují a layoutAllForView musí
  // vzniknout dřív, než ho převezme useAiActions.
  const {
    kanonNaPohled,
    layoutAllForView, alignStyle, setAlignStyle, alignStyleRef, alignLock,
    handleAlign, handleAlignLock, handleSrovnatVse, citelnost, handleCitelnost,
    usporadani, handleUsporadat,
  } = useMapLayout({
    nodes, edges, setNodes, loading, personalMap, activeMapId, isPublicView, canEdit, isMapOwner,
    user, patchUser, toast, t, pushHistory, rfInstance, skipNextSave,
    direction, updateNodeInternals, recenterMap, directionRef, appliedDirRef, canonicalPosRef,
    alignMapKeyRef, citelnostRef, pendingDeepLink, members,
  });
  kanonNaPohledRef.current = kanonNaPohled;

  const handleSaveTemplate = useCallback(async () => {
    if (!user) {
      // nepřihlášený návštěvník v náhledu šablony → k uložení je potřeba účet
      navigate('/register');
      return;
    }
    // Steps of the template that belong to other people are handed out at once: the project is
    // shared with them and they get a notification — deleting the project does not take that
    // back (analysis 5, c13-2). Asked first, with the numbers; a template without other people's
    // steps is used straight away.
    {
      const src = (sablonaCistaRef.current ? sablonaCistaRef.current.nodes : nodes) || [];
      const people = ownersFromNodes(src);
      const steps = src.filter((n) => people.includes(n.data?.owner)).length;
      if (people.length > 0 && !(await askIrreversible('ask.useTemplate', { name: title.trim() || sablonaCistaRef.current?.title || '', count: people.length, steps }, { label: 'label.useTemplate', creates: true }))) return;
    }
    setSavingTemplate(true);
    try {
      // Projekt vzniká z VZOROVÉ šablony, ne z rozklikaného náhledu (viz komentář
      // u načtení náhledu). Kdo si v demu něco naklikal, o to přijde — záměr.
      const vzor = sablonaCistaRef.current;
      const { cleanNodes, cleanEdges } = vzor
        ? cleanMap(vzor.nodes, vzor.edges)
        : cleanMapData();
      // NÁZEV je výjimka: přejmenování z náhledu si uživatel ponechá (Richard
      // 17. 8.: „všiml jsem si, že když nechám název šablony, měl jsem 2 stejné
      // se stejným názvem, to je docela na nic"). Obsah čistý, jméno vlastní.
      const nazev = title.trim() || (vzor ? vzor.title : '').trim() || t('defaults.newMapTitle');
      // Přiřazení lidé se projektu nasdílí stejně jako u cesty „Nový projekt →
      // Ze šablony" (Richard 17. 8.: cesty sjednotit) — server pak rozešle
      // notifikace node_assigned. Vlastníci se berou z ČISTÉ šablony, ne
      // z plátna: co si kdo naklikal v náhledu, se nepřenáší ani tady.
      const seeds = templateSeedsRef.current;
      const nodesProjektu = seeds ? seedRecurringNodes(cleanNodes, seeds.rules, seeds.idMap, mapKind) : cleanNodes;
      const newMap = await createProjectRecord({
        title: nazev,
        nodes: nodesProjektu,
        edges: cleanEdges,
        owners: ownersFromNodes(nodesProjektu), // řešitel ze šablony = spolupracovník (Richard 7. 8. 2026; nález S5-03)
        series: templateSeriesRef.current || '',
        kind: mapKind === 'process' ? 'process' : '',
      });
      setIsTemplatePreview(false);
      setActiveMapId(newMap.id);
      setIsMapOwner(true);
      setCanShare(true);
      // ⚠️ Plátno přepnout na vzorovou podobu. Bez toho by na obrazovce zůstaly
      // rozklikané změny z náhledu a nejbližší autosave by je poslal do právě
      // založeného projektu — tedy přesně to, čemu se tahle změna vyhýbá.
      // SLÉVAT, ne vyměnit vše — velkoplošná výměna objektů bere uzlům measured
      // a plátno umí přestat kreslit hrany (viz komentář u nasadNaPlatno).
      if (vzor) {
        // with the first deadlines and assignees of the repeating steps, as in the stored project: a canvas without
        // them deleted them from the database by its first save (analysis 6, F1-07)
        let vzorNodes = seeds ? seedRecurringNodes(vzor.nodes, seeds.rules, seeds.idMap, mapKind) : vzor.nodes;
        // Na úzkém displeji je plátno překlopené doprava, ale efekt směru se po
        // výměně obsahu znovu nespustí (deps [direction, loading]) — vzor nese
        // kanonické SVISLÉ pozice, takže si je sem překlopíme sami.
        // POCTIVĚ: měřeno na 700 px se rozhození projektu NEPODAŘILO vyvolat ani
        // na obrazu PŘED opravou (náhled i projekt vyšly stejně) — tohle je tedy
        // pojistka konzistence s appliedDirRef, ne oprava pozorované vady.
        if (directionRef.current === 'horizontal') {
          canonicalPosRef.current = new Map(vzorNodes.filter((n) => n.type !== 'note').map((n) => [n.id, { ...n.position }]));
          const hpos = layoutTree(vzorNodes, vzor.edges, 'horizontal', ALIGN_OPTS[alignStyleRef.current] || {});
          vzorNodes = vzorNodes.map((n) => (hpos[n.id] ? { ...n, position: hpos[n.id] } : n));
        }
        nasadNaPlatno(vzorNodes, vzor.edges);   // název zůstává uživatelův
      }
      sablonaCistaRef.current = null;
      // u číslované série server přepsal název a záznam je novější — srovnat,
      // jinak by první autosave poslal starý title (a starou verzi → 409)
      skipNextSave.current = true;
      setTitle(newMap.title || '');
      // Barva zvolená v náhledu se do projektu nesmí propašovat: create() ji
      // neposílá, ale stav `color` by ji poslal prvním autosavem — a hláška
      // přitom slibuje, že se z náhledu nepřenáší nic než název.
      setColor('');
      zapamatujServer(newMap);
      templateSeriesRef.current = null;
      // pravidla ze šablony — až teď, když mapa existuje; ref se nuluje
      // PŘED zakládáním (ochrana proti dvojímu založení)
      let pravidlaChybi = 0;
      if (templateSeedsRef.current) {
        const { idMap, rules } = templateSeedsRef.current;
        templateSeedsRef.current = null;
        try {
          const { zalozeno, celkem } = await createRulesFromTemplate(rules, idMap, newMap.id);
          pravidlaChybi = celkem - zalozeno;
        } catch (e2) {
          console.error('pravidla ze šablony', e2);
          pravidlaChybi = rules.length;
        }
        // the editor read them as soon as the project got its id, in the middle of their creation: only the first one
        // was there and the other steps said "one-off"
        rulesApi.list(newMap.id).then(setMapRules).catch(() => { /* read again with the map */ });
      }
      window.history.replaceState(null, '', `/map/${newMap.id}`);
      // Přiznat, že se rozklikaný náhled nepřenáší — jinak by to bylo tiché
      // zahození lidské práce, i když jen z dema.
      // A hlavně: projekt bez pravidel = mrtvý kanban. Mlčet o tom nejde,
      // i když samotné založení projektu proběhlo.
      if (pravidlaChybi > 0) {
        // Text žije v líném ns `rules` (mimo jazykový balík) — lite má rozpočet
        // 490 kB a je PŘESNĚ na prahu; texty pravidel do něj nepatří.
        // ⚠️ Překládat přes i18next.t, NE přes `t` z useTranslation('editor'):
        // to je navázané na svoje ns a na dodatečně přidaný balík nedosáhne —
        // v toastu se pak ukáže holý klíč (naměřeno, ne odhad).
        await ensureNs('rules');
        toast({ title: t('toasts.mapSaved'), description: i18next.t('rules:rules.templateRulesFailed', { count: pravidlaChybi }) });
      } else {
        toast({ title: t('toasts.mapSaved'), description: t(vzor ? 'toasts.mapFromTemplateDesc' : 'toasts.mapSavedDesc') });
      }
    } catch (e) {
      console.error(e);
      toast({ title: t('toasts.error'), description: t('toasts.saveMapFailed'), variant: 'destructive' });
    } finally {
      setSavingTemplate(false);
    }
  }, [nodes, edges, title, toast, user, navigate, nasadNaPlatno, mapKind]);

  // Archivace (jen vlastník; server hlídá totéž). Update jde přes stejný
  // konfliktní mechanismus jako autosave (base_updated → 409).
  // one toggle at a time: a double click used to archive the project and restore it at once (x2-1)
  const [, runArchive] = useBusy();
  const handleToggleArchive = useCallback(() => {
    if (!activeMapId) return undefined;
    return runArchive(async () => {
      const updated = await base44.entities.GoalMap.update(activeMapId, {
        archived: !archived,
        base_updated: baseUpdated.current,
      });
      baseUpdated.current = updated.updated_date;
      setArchived(!!updated.archived);
      // the same notice as on the project card: archiving offers "Undo" (analysis 5, x3-4)
      if (updated.archived) sayDone(mapKind === 'process' ? 'done.processArchived' : 'done.projectArchived', { name: title }, () => toggleArchiveRef.current());
      else sayDone('done.projectRestored', { name: title });
    }, { failed: t('toasts.changeFailed') });
  }, [activeMapId, archived, mapKind, title, runArchive]);
  // "Undo" runs later: it must toggle from the state of that moment, not of this render
  const toggleArchiveRef = useRef(handleToggleArchive);
  toggleArchiveRef.current = handleToggleArchive;

  // Styl mapy přepnul asistent (set_map_style, karta provedena → kb-map-changed s mapIds):
  // hlídač změn převezme uzly, styl si editor načte sám — jinak by otevřená mapa
  // ukazovala starý styl až do znovunačtení.
  useEffect(() => {
    if (!activeMapId || isPublicView || isTemplatePreview) return undefined;
    const h = (ev) => {
      const ids = ev?.detail?.mapIds;
      if (!Array.isArray(ids) || !ids.includes(activeMapId)) return;
      base44.entities.GoalMap.get(activeMapId, { fields: 'kind' }).then((m) => { if (m) setMapKind(m.kind === 'process' ? 'process' : ''); }).catch(() => {});
    };
    window.addEventListener('kb-map-changed', h);
    return () => window.removeEventListener('kb-map-changed', h);
  }, [activeMapId, isPublicView, isTemplatePreview]);

  // PŘEPNUTÍ STYLU Projekt ↔ Proces (Richard 21. 10. 2026: kdykoliv, oběma
  // směry, jen vlastník — server hlídá totéž). Kroky ani termíny se nemění;
  // obnovu podkroků u opakovacích pravidel přidá/odebere SERVER podle stylu
  // (/checkup 29. 10. 2026) — tady se jen přenačtou pravidla.
  const handleSwitchStyle = useCallback(async () => {
    if (!activeMapId) return;
    const doProcesu = mapKind !== 'process';
    setStyleBusy(true);
    try {
      const updated = await base44.entities.GoalMap.update(activeMapId, {
        kind: doProcesu ? 'process' : '',
        base_updated: baseUpdated.current,
      });
      baseUpdated.current = updated.updated_date;
      setMapKind(updated.kind || '');
      if ((mapRulesNow.current || []).length) {
        try { setMapRules(await rulesApi.list(activeMapId)); } catch { /* pravidla se přenačtou s mapou */ }
      }
      toast({ title: t(doProcesu ? 'process.switchedToProcess' : 'process.switchedToProject') });
      setStyleDialogOpen(false);
    } catch (e) {
      notifyFailure(t('toasts.changeFailed'), e);
    } finally {
      setStyleBusy(false);
    }
  }, [activeMapId, mapKind, toast, t]);

  // Vše hotovo → jednorázová nabídka archivace (jen vlastník, poznámky se nepočítají)
  useEffect(() => {
    if (!isMapOwner || !activeMapId || archived || isPublicView || isTemplatePreview) return;
    // PROCES se nedokončuje — nabídka „Vše hotovo → archivovat" se u něj nikdy neukáže
    if (mapKind === 'process') return;
    if (archiveOfferShown.current) return;
    const goals = nodes.filter((n) => n.type !== 'note');
    if (goals.length === 0 || !goals.every((n) => n.data?.status === 'done')) return;
    archiveOfferShown.current = true;
    toast({
      title: t('toasts.allDone'),
      description: t('toasts.allDoneDesc'),
      action: <ToastAction altText={t('toasts.archiveAction')} onClick={handleToggleArchive}>{t('toasts.archiveAction')}</ToastAction>,
    });
  }, [nodes, isMapOwner, activeMapId, archived, isPublicView, isTemplatePreview, toast, handleToggleArchive, mapKind]);

  // Hlavní uzel NEJDE smazat (Richard 2. 8.): přejmenovat ano, pryč jen s celou
  // mapou. Vrchol JE projekt — mapa bez něj je nesmysl (a MCP/API ho taky odmítá).
  const isApexNode = useCallback(
    (nodeId) => isApexNodeShared(nodes.find((x) => x.id === nodeId)),
    [nodes]
  );
  const apexDeleteRefused = useCallback(() => {
    toast({ title: t('node.apexNoDelete'), description: t('node.apexNoDeleteHint') });
  }, [toast, t]);

  // Uzel se zadaným úkolem (termínem) odstraní jen zadavatel (assignedBy,
  // u starších uzlů fallback vlastník mapy) nebo vlastník — „smazat cizí
  // zadání = odstranit důkaz" (Richard 7. 8.). Server to vynucuje na PATCH;
  // tady jen nenecháme uživatele doklikat do chyby.
  const canRemoveNodeShared = useCallback(
    (n) => jeZadavatelNeboVlastnik(n, { isMapOwner, ownerEmail: effectiveMapAccess.ownerEmail, userEmail: user?.email }),
    [isMapOwner, effectiveMapAccess.ownerEmail, user?.email]
  );
  const assignedDeleteRefused = useCallback((n) => {
    const assigner = n?.data?.assignedBy || effectiveMapAccess.ownerEmail || '';
    toast({ title: t('node.assignedNoDelete'), description: t('node.assignedNoDeleteHint', { email: labelForEmail(members, assigner) }) });
  }, [toast, t, effectiveMapAccess.ownerEmail]);

  // Tažení uzlu ve VODOROVNÉM (mobilním) zobrazení. Do 4. 10. 2026 bylo vodorovné
  // view jen náhled (uzly nešly tahat), protože se ukládají jen svislé (kanonické)
  // pozice — tah na telefonu by se tiše zahodil. Richard to zrušil: na telefonu
  // se má posouvat prstem i propojovat. Proto se posun PROMÍTNE do kanonických
  // pozic: osy jsou prohozené (hloubka = x vodorovně / y svisle, řada sourozenců
  // = y vodorovně / x svisle), takže se na kanonickou pozici přičte PŘEVRÁCENÝ
  // rozdíl (dx→y, dy→x). Pořadí v řadě, které člověk vidí na telefonu, tak sedí
  // i na počítači; autosave (cleanMapData) čte canonicalPosRef. Ve svislém view
  // se nic nepřepočítává — pozice uzlu je rovnou kanonická.
  // Every drag is also ONE step of Undo (analysis 5, c4-1) — in both views, for one node or a
  // whole selection: the positions before the drag are noted at its start and handed to the
  // history at its end (hooks/useMapHistory.js, pushMove). In the horizontal view the step also
  // carries the canonical positions it moved, so that Undo puts back what gets SAVED as well.
  const dragStartRef = useRef(new Map());
  const onNodeDragStart = useCallback((_e, _node, tazene) => {
    beginMove();
    dragStartRef.current = new Map((tazene || []).map((n) => [n.id, { ...n.position }]));
  }, [beginMove]);
  const onNodeDragStop = useCallback((_e, _node, tazene) => {
    const starts = dragStartRef.current;
    dragStartRef.current = new Map();
    const moved = new Map();
    const ends = new Map();
    const canonSteps = [];
    const horizontal = directionRef.current === 'horizontal';
    const canon = canonicalPosRef.current;
    for (const n of tazene || []) {
      const start = starts.get(n.id);
      if (!start) continue;
      const dx = n.position.x - start.x, dy = n.position.y - start.y;
      if (!dx && !dy) continue;
      moved.set(n.id, start);
      ends.set(n.id, { ...n.position });
      if (!horizontal || n.type === 'note') continue;
      // bez kanonické pozice (uzel vzniklý ve vodorovném view) se vezme prohozená výchozí
      const from = canon.get(n.id) || null;
      const puv = from || { x: start.y, y: start.x };
      const to = { x: puv.x + dy, y: puv.y + dx };
      canon.set(n.id, to);
      canonSteps.push({ id: n.id, from, to });
    }
    pushMove(moved, ends, { canon: canonSteps });
  }, [directionRef, canonicalPosRef, pushMove]);
  // Dragging the frame around several selected nodes reports itself through other callbacks
  // (no "node under the cursor") — same handling.
  const onSelectionDragStart = useCallback((e, tazene) => onNodeDragStart(e, null, tazene), [onNodeDragStart]);
  const onSelectionDragStop = useCallback((e, tazene) => onNodeDragStop(e, null, tazene), [onNodeDragStop]);

  const handleNodesChange = useCallback(
    (changes) => {
      let filtered = !canEdit ? changes.filter((c) => c.type !== 'remove') : changes;
      // klávesa Delete/Backspace nad vybraným vrcholem — odfiltrovat a říct proč
      const apexRemoves = filtered.filter((c) => c.type === 'remove' && isApexNode(c.id));
      if (apexRemoves.length) {
        filtered = filtered.filter((c) => !(c.type === 'remove' && isApexNode(c.id)));
        apexDeleteRefused();
      }
      // uzel s cizím zadaným úkolem — stejná mechanika jako u vrcholu
      const lockedRemove = filtered.find((c) => c.type === 'remove' && !canRemoveNodeShared(nodes.find((x) => x.id === c.id)));
      if (lockedRemove) {
        assignedDeleteRefused(nodes.find((x) => x.id === lockedRemove.id));
        filtered = filtered.filter((c) => !(c.type === 'remove' && !canRemoveNodeShared(nodes.find((x) => x.id === c.id))));
      }
      onNodesChange(filtered);
    },
    [canEdit, onNodesChange, isApexNode, apexDeleteRefused, nodes, canRemoveNodeShared, assignedDeleteRefused]
  );

  // Vrchol má deletable:false, takže ho xyflow (VČETNĚ jeho hran) z mazání
  // vynechá už při výpočtu — sem se dostane až očištěný výběr. Tady jen
  // vysvětlíme uživateli, proč se po Delete nad vrcholem „nic nestalo".
  // ⚠️ Richard 15. 9. 2026: otevřel dialog uzlu, stiskl Delete dřív, než klikl
  // do pole — xyflow poslouchá klávesy globálně, vybraný uzel POD dialogem
  // zmizel a Zpět ho neuměl vrátit (klávesové mazání nešlo přes pushHistory).
  // → s otevřeným dialogem se klávesou nemaže vůbec; jinak se před smazáním
  // uloží krok do historie, aby Zpět fungovalo stejně jako u koše.
  // The library knows only the VISIBLE lines and sends them apart from the steps, so the answer is the exact list
  // (analysis 6, F1-02): the steps this person may remove with ALL their lines (also to collapsed substeps), and the
  // lines selected on their own. What stays keeps its lines, even when the selection frame marked them with it.
  const handleBeforeDelete = useCallback(
    ({ nodes: delNodes, edges: delEdges }) => {
      if (document.querySelector('[role="dialog"][data-state="open"]')) return false;
      const apex = nodes.filter((n) => n.selected && isApexNodeShared(n));
      const foreign = delNodes.filter((n) => !canRemoveNodeShared(n));
      if (apex.length) apexDeleteRefused();
      if (foreign.length) assignedDeleteRefused(foreign[0]);
      const stays = new Set([...apex, ...foreign].map((n) => n.id));
      const gone = delNodes.filter((n) => !stays.has(n.id));
      const goneIds = new Set(gone.map((n) => n.id));
      const picked = new Set(delEdges.filter((e) => e.selected && !stays.has(e.source) && !stays.has(e.target)).map((e) => e.id));
      const lines = edges.filter((e) => goneIds.has(e.source) || goneIds.has(e.target) || picked.has(e.id));
      if (!gone.length && !lines.length) return false;
      pushHistory();
      sayRemoved(gone, gone.length ? 0 : lines.length);
      return { nodes: gone, edges: lines };
    },
    [nodes, edges, apexDeleteRefused, assignedDeleteRefused, pushHistory, sayRemoved, canRemoveNodeShared]
  );

  const handleEdgesChange = useCallback(
    (changes) => {
      if (!canEdit) {
        onEdgesChange(changes.filter((c) => c.type !== 'remove'));
      } else {
        onEdgesChange(changes);
      }
    },
    [canEdit, onEdgesChange]
  );

  // MAPA JE STROM (lib/mapStructure.js). Spojení, které by udělalo kruh nebo
  // uzlu druhého rodiče, nesmí vzniknout — rozvržení je algoritmus pro strom a
  // na takové mapě se zacyklí (prohlížeč zatuhne na 100 % procesoru).
  // `isValidConnection` čáru rovnou obarví jako neplatnou, důvod si odložíme a
  // v `onConnectEnd` ho člověku VYSVĚTLÍME — tiché odmítnutí vypadá jako vada.
  const odmitnutoRef = useRef(null);
  const isValidConnection = useCallback(
    (spojeni) => {
      const duvod = spojeniPovoleno(edges, spojeni);
      odmitnutoRef.current = duvod;
      return !duvod;
    },
    [edges]
  );

  const onConnectStart = useCallback(() => { odmitnutoRef.current = null; }, []);

  const onConnectEnd = useCallback(() => {
    const duvod = odmitnutoRef.current;
    odmitnutoRef.current = null;
    if (!duvod) return;
    const klic = duvod === 'multiParent' ? 'connectMultiParent' : (duvod === 'cycle' ? 'connectCycle' : 'connectSelf');
    toast({ title: t(`node.${klic}`), description: t(`node.${klic}Hint`) });
  }, [toast, t]);

  const onConnect = useCallback(
    (params) => {
      // druhá závora: isValidConnection drží myš, tohle drží i klikací spojení
      if (spojeniPovoleno(edges, params)) return;
      pushHistory(); // naklikaná hrana musí jít vzít Zpět (dřív nešla)
      setEdges((eds) => addEdge(params, eds));
    },
    [edges, setEdges, pushHistory]
  );

  const handleAddGoal = useCallback(() => {
    const newId = `node-${Date.now()}`;
    pushHistory(); // přidání musí jít Vrátit zpět (stejně jako v handleAddChild)
    let position = { x: 250, y: 150 };
    if (rfInstance) {
      const center = rfInstance.screenToFlowPosition({
        x: window.innerWidth / 2,
        y: window.innerHeight / 2,
      });
      position = { x: center.x - 110, y: center.y - 60 };
    }
    setNodes((prev) => [
      ...prev,
      {
        id: newId,
        type: 'goalNode',
        position,
        data: { title: '', status: 'todo', description: '', color: '', nodeType: 'normal', goalType: '', apexText: '' },
      },
    ]);
    setEditNodeId(newId);
  }, [rfInstance, setNodes, setEditNodeId, pushHistory]);

  const handleUpdateNote = useCallback(
    (nodeId, patch) => {
      setNodes((prev) => prev.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, ...patch } } : n)));
    },
    [setNodes]
  );

  const handleAddChild = useCallback(
    (parentId, extra = null) => {
      const newId = `node-${Date.now()}`;
      const edgeId = `edge-${Date.now()}`;
      pushHistory(); // přidání musí jít Vrátit zpět (mazání to umělo, tohle ne)
      // volné místo přes sdílenou funkci — pevný offset od rodiče pokládal
      // nový uzel PŘES existující sourozence/potomky (Richardova reprodukce
      // na šabloně Budování startupu). Hne se JEN nový uzel, nic se nepřerovnává.
      const position = findFreeChildSpot(nodes, edges, parentId, directionRef.current);
      setNodes((prev) => {
        const parent = prev.find((n) => n.id === parentId);
        return [
          // nový uzel je vybraný (ring) — ostatní odznačit, ať je jasné, KTERÝ přibyl
          ...prev.map((n) => (n.selected ? { ...n, selected: false } : n)),
          {
            id: newId,
            type: 'goalNode',
            position,
            selected: true,
            data: {
              // org struktura: nový uzel je POZICE, ne podcíl (nález Richardova klik-testu)
              title: mapKind === 'org' ? t('editor:node.orgNewPosition') : mapKind === 'process' ? t('editor:process.newStep') : t('tasks:tasksPage.newSubgoal'),
              status: 'todo', description: '', color: parent?.data?.color || '',
              ...(mapKind === 'org' ? { positionKind: 'position' } : {}),
              ...(extra || {}), // nový krok procesu z dialogu: název a první termín rytmu
            },
          },
        ];
      });
      setEdges((prev) => [...prev, { id: edgeId, source: parentId, target: newId, type: 'deletable' }]);
      // najet na nový uzel — když volné místo padne mimo výřez, uživatel by ho
      // jinak vůbec neviděl (stejná mechanika jako deep-link ?node=)
      centerOnNode(newId, { pos: position, delay: 120 });
      return newId;
    },
    [nodes, edges, setNodes, setEdges, pushHistory, centerOnNode, mapKind]
  );

  // NOVÝ KROK PROCESU (maketa 8099/kb-proces): „+" v procesu otevře dialog
  // s názvem a nepovinným rytmem. Opakování je pravidlo mapy a server ho
  // přijme jen k uzlu, který už v uložené mapě je — proto se nejdřív vynutí
  // uložení (stejný flush jako před zavřením okna) a teprve pak se pravidlo založí.
  const [addStep, setAddStep] = useState(null); // { parentId } | null
  const handleAddStep = useCallback(async ({ title: nazev, rytmus, deadline }) => {
    const parentId = addStep?.parentId;
    setAddStep(null);
    if (!parentId) return;
    // řešitel = já, jako v prototypu (saveAdd: owner ME; /checkup 29. 10. — dorovnáno 1:1)
    const newId = handleAddChild(parentId, { title: nazev, ...(deadline ? { deadline } : {}), ...(user?.email ? { owner: user.email } : {}) });
    if (!rytmus || !activeMapId) return;
    const ulozeno = async () => {
      await new Promise((res) => setTimeout(res, 60)); // nechat autosave naplánovat zápis
      let zapis = null;
      window.dispatchEvent(new CustomEvent('kb-desktop-flush', { detail: { wait: (p) => { zapis = p; } } }));
      if (zapis) await zapis;
    };
    const payload = { map: activeMapId, ...buildRecurrenceRule(newId, rytmus, t(`recurrence.ruleName.${rytmus.freq}`, { title: nazev.slice(0, 60) }), { reset: true }) };
    try {
      await ulozeno();
      try {
        await rulesApi.save(payload);
      } catch {
        await new Promise((res) => setTimeout(res, 1500)); // zápis mapy mohl ještě letět
        await ulozeno();
        await rulesApi.save(payload);
      }
      setMapRules(await rulesApi.list(activeMapId));
    } catch {
      toast({ title: t('recurrence.saveFailed'), description: t('process.rhythmLater'), variant: 'destructive' });
    }
  }, [addStep, handleAddChild, activeMapId, t, toast, user?.email]);

  // opts.silent: the caller says what happened itself (stash)
  const handleDeleteNode = useCallback(
    (nodeId, opts) => {
      if (isApexNode(nodeId)) { apexDeleteRefused(); return; } // vrchol jen s celou mapou
      const n = nodes.find((x) => x.id === nodeId);
      if (!canRemoveNodeShared(n)) { assignedDeleteRefused(n); return; } // cizí zadaný úkol
      pushHistory();
      setNodes((prev) => prev.filter((x) => x.id !== nodeId));
      setEdges((prev) => prev.filter((e) => e.source !== nodeId && e.target !== nodeId));
      if (!opts?.silent) sayRemoved([n], 0);
    },
    [setNodes, setEdges, pushHistory, isApexNode, apexDeleteRefused, nodes, canRemoveNodeShared, assignedDeleteRefused, sayRemoved]
  );

  const handleDeleteEdge = useCallback(
    (edgeId) => {
      pushHistory();
      setEdges((prev) => prev.filter((e) => e.id !== edgeId));
      sayRemoved([], 1);
    },
    [setEdges, pushHistory, sayRemoved]
  );

  // Zásobník: dostupnost, vložení nápadu (tlačítko/drag&drop) a odložení uzlu —
  // hooks/useBufferInsert.js (F1-07). Volá se až tady: čte pushHistory,
  // handleDeleteNode a canRemoveNodeShared; `buffer` (useBufferNodes) vzniká
  // výš, protože jeho items čte efekt „Mojí mapy".
  const {
    bufferEnabled, insertBufferItem, handleBufferDragOver, handleBufferDrop, handleStashNode,
  } = useBufferInsert({
    user, isPublicView, isTemplatePreview, nodes, edges, setNodes, setEdges, direction, rfInstance, activeMapId,
    pushHistory, buffer, canRemoveNodeShared, assignedDeleteRefused, handleDeleteNode, setEditNodeId, toast, t, sayStep,
  });

  // What Undo needs and what only exists down here (hooks/useMapHistory.js): the guard of the
  // trash button, the way back into the buffer for an undone idea, and the words for a step
  // that can no longer be taken back.
  undoEnv.current = {
    onStep: dismissUndo,
    canRemove: canRemoveNodeShared,
    // a move not confirmed yet is only called off (the idea is still in the buffer, KB-02);
    // one that is finished already gets the idea back as a new entry
    restoreBufferItem: (item) => (buffer.cancelMove(item.id) ? Promise.resolve() : buffer.add({
      title: item.title, description: item.description || '', color: item.color || '', deadline: item.deadline || '', planned_on: item.planned_on || '',
    })),
    onRefused: (r) => toast({
      title: t('toasts.undoRefused'),
      description: `${t(`toasts.undoReason.${r.reason}`, { title: r.title || t('toasts.undoNode') })} ${t('toasts.undoNothingChanged')}`,
      duration: 12000,
    }),
    onRestoreFailed: () => toast({ title: t('tasks:tasksPage.stashFailed'), description: t('common:misc.tryAgainPlease'), variant: 'destructive' }),
    restoreProjectColor: (c) => setColor((cur) => ((cur || '') === c.to ? c.from : cur)),
    // a drag in the horizontal view moved the canonical position too; it goes back only while it
    // still is where that drag left it
    restoreCanon: (list) => {
      const canon = canonicalPosRef.current;
      for (const c of list || []) {
        const cur = canon.get(c.id);
        if (!cur || cur.x !== c.to.x || cur.y !== c.to.y) continue;
        if (c.from) canon.set(c.id, c.from); else canon.delete(c.id);
      }
    },
  };

  // Ctrl+Z / Cmd+Z = the Undo button. Not while typing (the field keeps its own undo), not over
  // an open dialog or menu, and only for somebody who has the button (canEdit).
  useEffect(() => {
    if (!canEdit) return undefined;
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || String(e.key).toLowerCase() !== 'z') return;
      const el = e.target;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName || ''))) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      e.preventDefault();
      handleUndo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canEdit, handleUndo]);

  // Odpojení uzlu od rodiče (ikonka na uzlu) — smaže příchozí hrany
  const handleDetachNode = useCallback(
    (nodeId) => {
      pushHistory();
      setEdges((prev) => prev.filter((e) => e.target !== nodeId));
      sayStep('done.stepDetached', { name: nodes.find((n) => n.id === nodeId)?.data?.title || '' });
    },
    [setEdges, pushHistory, sayStep, nodes]
  );

  const handleToggleCollapse = useCallback(
    (nodeId) => {
      setNodes((prev) =>
        prev.map((n) =>
          n.id === nodeId
            ? { ...n, data: { ...n.data, collapsed: !n.data.collapsed } }
            : n
        )
      );
    },
    [setNodes]
  );

  // blokované „čekající" uzly (waitForChildren + nehotový podstrom)
  const waitingSet = useMemo(() => computeWaitingSet(nodes, edges), [nodes, edges]);
  // Uzly, kde mám SVOU práci: jsem garant uzlu, nebo na něm mám úkol jako
  // řešitel. Stejný předpis jako serverová kontrola v /node-status — podle něj
  // dostane ČTENÁŘ mapy tlačítka u svého kroku (a jen u něj).
  const mojePracovniUzly = useMemo(() => mojePracovniUzlyZ(nodes, mapTasks, user?.email), [nodes, mapTasks, user]);
  // Čtenář (ani vlastník, ani editor, ani spolupracovník), který v mapě přesto
  // nějakou práci má. Veřejný náhled a demo šablony se sem nepočítají — tam se
  // nic neukládá a uživatel nemusí být ani přihlášený.
  // ⚠️ A NIKDY „Moje mapa": ta je dopočítaný POHLED přes všechny projekty, ne
  // uložená mapa (`canEdit` je tam false, uzly nesou složené id `mapa::uzel`
  // a `activeMapId` k nim nepatří). Bez téhle podmínky dostal uživatel tlačítka
  // na svých kartách a klik skončil na 404 „mapa nebyla nalezena" — změřeno
  // 20. 8. 2026 na 11 z 19 karet. Skok do zdrojového projektu (onNodeClick)
  // navíc přebíjel štítek stavu, takže se ztratila i jediná funkční akce.
  const ctenarSPraci = !!user && !!activeMapId && !personalMap && !isPublicView
    && !canEdit && !canWork && mojePracovniUzly.size > 0;
  // automatizační pravidla mapy (dialog, načtení, blesk/opakování, kanban) — hooks/useMapRules.js (F1-07)
  const {
    rulesOpen, setRulesOpen, rulesDefaults, setRulesDefaults, mapRules, setMapRules,
    ruleNodes, recurrenceNodes, kanbanAktivni, kanbanNsReady, openRulesFromNode, handleEnableWaiting,
  } = useMapRules({ activeMapId, canEdit, isPublicView, setNodes, mapRulesNow });

  // Deep-link /map/:id?node=<id>&open=1 — a notification about assigned work opens the STEP itself,
  // not only the map around it (analysis 5, c3-5). Once per address: the parameter leaves it, so a
  // reload or a step back does not open the window again. Who may not open the step keeps the highlight.
  useEffect(() => {
    if (loading) return;
    const q = new URLSearchParams(location.search);
    const id = q.get('node');
    if (q.get('open') !== '1' || !id || !nodes.some((n) => n.id === id)) return;
    q.delete('open');
    navigate({ pathname: location.pathname, search: `?${q.toString()}` }, { replace: true });
    if (canEdit || canWork || ctenarSPraci) setEditNodeId(id);
  }, [loading, nodes, location.search, location.pathname, navigate, canEdit, canWork, ctenarSPraci]);
  // rytmus kroků + zdraví běhu (proces) — vidí ho i čtenář, na rozdíl od pravidel
  const { health: processHealth, rhythmById: rytmusZeServeru } = useProcessHealth({
    mapId: activeMapId, enabled: !!activeMapId && !personalMap && !isTemplatePreview && mapKind !== 'org', nodes, rules: mapRules,
  });
  // editor má pravidla v ruce → rytmus z nich HNED (bez čekání na server);
  // čtenář a veřejný náhled pravidla nevidí → rytmus ze serveru
  const rhythmById = useMemo(() => {
    if (!canEdit || isPublicView) return rytmusZeServeru;
    const out = {};
    for (const r of mapRules) {
      if (!r?.node_id || out[r.node_id]) continue;
      const st = recurrenceOf(mapRules, r.node_id);
      if (st && !st.custom) out[r.node_id] = { freq: st.freq, every: st.every, reset: !!st.reset, ...(st.days ? { days: st.days } : {}), ...(st.day ? { day: st.day } : {}) };
    }
    return out;
  }, [canEdit, isPublicView, mapRules, rytmusZeServeru]);

  // spolupracovník: stav vlastního uzlu přes cílenou routu (RLS mu PATCH mapy nedá)
  const handleCycleStatusWork = useCallback(
    async (nodeId) => {
      const node = nodes.find((n) => n.id === nodeId);
      if (!node) return;
      const current = node.data?.status || 'todo';
      if (current === 'todo' && waitingSet.has(nodeId)) {
        if (!(await askConfirm(t('tasks:tasksPage.confirmStartWaiting')))) return;
      }
      const next = cycleStatus(current);
      try {
        const res = await nodeStatus(activeMapId, nodeId, next);
        setNodes((prev) => prev.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, status: next } } : n)));
        zrcadliStavDoZakladny(nodeId, next);
        if (res?.updated) baseUpdated.current = res.updated;
      } catch (err) {
        // kdo smí co, rozhoduje server (garant NEBO řešitel úkolu na uzlu) —
        // lokální predikát řešitelskou větev neznal a lhal by
        if (err?.status === 403) {
          toast({ title: t('common:permissions.othersWork'), variant: 'destructive' });
        } else {
          notifyFailure(t('common:misc.statusChangeFailed'), err);
        }
      }
    },
    [nodes, activeMapId, waitingSet, toast, t, setNodes]
  );

  // PRŮCHOD opakovaného kroku (maketa 8099/kb-proces): po odškrtnutí říct, co
  // se stane — krok se vrátí s dalším termínem (a s obnovenými podkroky). Vrací
  // ho pravidlo na serveru; plátno to dorovná slitím změn.
  const ohlasPruchod = useCallback((node) => {
    const rytmus = node && rhythmById[node.id];
    if (!rytmus) return;
    const dnes = todayKey();
    const dl = node.data?.deadline || '';
    const potomci = [];
    const fronta = [node.id];
    while (fronta.length) {
      const cur = fronta.shift();
      for (const e of edges) if (e.source === cur && !potomci.includes(e.target)) { potomci.push(e.target); fronta.push(e.target); }
    }
    const obnoveno = rytmus.reset   // jen když pravidlo obnovu opravdu má (ne podle stylu mapy)
      ? nodes.filter((n) => potomci.includes(n.id) && (n.data?.status || 'todo') !== 'todo').length : 0;
    toast({
      title: t('process.passedTitle', { title: node.data?.title || '' }) + (isOverdue(dl, false, dnes) ? ` ${t('process.passedLate')}` : ''),
      description: t('process.passedNext', { date: formatDay(nextDue(dl, rytmus, dnes), i18next.language) })
        + (obnoveno ? ` · ${t('process.passedSubs', { count: obnoveno })}` : ''),
    });
    // Krok vrací pravidlo na serveru PO uložení — hlídač změn by si toho všiml
    // až za 45 s a plátno by zatím ukazovalo „Hotovo". Po autosave (1,2 s)
    // si o slití řekneme hned; je to vlastní akce uživatele (vzor AI chatu,
    // kb-map-changed), druhý pokus pro pomalejší síť.
    for (const ms of [3000, 6500]) setTimeout(() => window.dispatchEvent(new Event('kb-map-changed')), ms);
  }, [rhythmById, edges, nodes, mapKind, toast, t]);

  const handleCycleStatus = useCallback(
    async (nodeId) => {
      const node = nodes.find((n) => n.id === nodeId);
      const current = node?.data?.status || 'todo';
      if (current === 'todo' && waitingSet.has(nodeId)) {
        if (!(await askConfirm(t('tasks:tasksPage.confirmStartWaiting')))) return;
      }
      if (cycleStatus(current) === 'done') ohlasPruchod(node);
      setNodes((prev) =>
        prev.map((n) => {
          if (n.id !== nodeId) return n;
          return { ...n, data: { ...n.data, status: cycleStatus(n.data?.status || 'todo') } };
        })
      );
    },
    [setNodes, nodes, waitingSet, ohlasPruchod]
  );

  const progressMap = useMemo(() => computeProgressMap(nodes, childrenMap), [nodes, childrenMap]);

  // A request for another deadline (sent / withdrawn / declined in the node dialog) is written
  // by its own server route, not by the save of the map. The canvas and the merge base take the
  // result over at once — the canvas used to keep the node from before the request, so the next
  // save of the map ran into 409 and "Keep my changes" wiped the request, while the dialog went
  // on claiming it (analysis 5, c3-1). Somebody without the right to edit only gets the badge.
  const handleDeadlineRequestChanged = useCallback((nodeId, fields) => {
    setNodes((prev) => prev.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, ...fields } } : n)));
    if (!canEdit) return;
    mirrorNodeDataToBase(nodeId, fields);
    takeOverOwnWrite();
  }, [canEdit, setNodes, mirrorNodeDataToBase, takeOverOwnWrite]);

  const handleSaveNode = useCallback(
    (nodeId, newData, nodeType) => {
      const uzel = nodes.find((n) => n.id === nodeId);
      // A save from the node dialog is ONE step of Undo (title, description, assignee, deadline,
      // status…). A save that changed nothing leaves an empty step, which Undo skips. The dialog
      // of the top node also sets the project colour — the step remembers it to take it back.
      const barvaProjektu = uzel?.type === 'apexNode' && newData.color !== undefined && (newData.color || '') !== (color || '');
      // nothing changed → no step (Undo would be spent on it); the unset colour of the top node
      // shown as the project colour is not a change
      // (a field the node never had equals the dialog's default for it)
      const vychozi = { nodeType: uzel?.type === 'apexNode' ? 'apex' : 'normal', status: 'todo', executorKind: 'human', positionKind: 'position' };
      const hodnota = (k, v) => JSON.stringify(v || vychozi[k] || '');
      const zmena = barvaProjektu || Object.keys(newData).some((k) => (k !== 'color' || uzel?.type !== 'apexNode')
        && hodnota(k, newData[k]) !== hodnota(k, uzel?.data?.[k]));
      if (zmena) pushHistory(barvaProjektu ? { projectColor: { from: color || '', to: newData.color || '' } } : undefined);
      setNodes((prev) =>
        prev.map((n) =>
          n.id === nodeId ? { ...n, type: nodeType || n.type, data: { ...n.data, ...newData } } : n
        )
      );
      // Vrchol JE projekt: barva nastavená v dialogu hlavního uzlu je barva
      // PROJEKTU — táž, kterou nastavuje paleta u řádku mapy v tabulce úkolů
      // (rámeček mapy, prstenec vrcholu, nadpis). Dřív skončila jen v
      // data.color vrcholu a nikam viditelně nevedla (Richard 6. 8. 2026 večer).
      if (newData.status === 'done' && (uzel?.data?.status || 'todo') !== 'done') ohlasPruchod(uzel);
      if (uzel?.type === 'apexNode' && newData.color !== undefined) {
        setColor(newData.color || '');
      }
      setEditNodeId(null);
    },
    [setNodes, nodes, ohlasPruchod, pushHistory, color]
  );

  // AI: rozpad/přepis uzlu z jeho menu — hooks/useAiActions.js (F1-07).
  // Volá se až tady (ne u ostatních useState nahoře): layoutAllForView a
  // centerOnNode vznikají výš v tomhle pořadí, žádný podmíněný return nad tím
  // není a výstupy (expandingNodeId, handler) čte teprve contextValue a JSX pod ním.
  const { expandingNodeId, handleExpandNode } = useAiActions({
    nodes, edges, nodesNow, edgesNow, setNodes, setEdges, pushHistory, layoutAllForView, centerOnNode, toast, t,
  });

  const handleDeleteSelected = useCallback(() => {
    // vrchol se z hromadného mazání vyjme — smazat ho jde jen s celou mapou;
    // výběr se čte ze stavu PŘED updaterem, ať toast a pushHistory neběží
    // uvnitř render fáze a prázdný výběr nezanechá prázdný krok v undo
    const apexSelected = nodes.some((n) => n.selected && isApexNodeShared(n));
    // A task assigned by someone else (deadline set by another person) is SKIPPED and
    // reported — same as the trash button and the Delete key (canRemoveNodeShared).
    // Otherwise the server (nodeDeleteDenied) refused the WHOLE map PATCH, the app did
    // not report it, the goal vanished from the canvas and all further work was lost
    // after a reload (F082, feature analysis 5 Nov 2026: "Delete selection" = silent data loss).
    const selectedGoals = nodes.filter((n) => n.selected && !isApexNodeShared(n));
    const foreign = selectedGoals.filter((n) => !canRemoveNodeShared(n));
    const selectedIds = new Set(selectedGoals.filter((n) => canRemoveNodeShared(n)).map((n) => n.id));
    if (apexSelected) apexDeleteRefused();
    if (foreign.length > 0) {
      toast({ title: t('node.assignedNoDelete'), description: t('node.assignedNoDeleteSkipped', { skipped: foreign.length, total: selectedGoals.length }) });
    }
    if (selectedIds.size === 0) return;
    pushHistory();
    setEdges((eds) => eds.filter((e) => !selectedIds.has(e.source) && !selectedIds.has(e.target)));
    setNodes((prev) => prev.filter((n) => !selectedIds.has(n.id)));
    sayRemoved(nodes.filter((n) => selectedIds.has(n.id)), 0);
  }, [nodes, setNodes, setEdges, pushHistory, apexDeleteRefused, canRemoveNodeShared, toast, t, sayRemoved]);

  const selectedNodeCount = nodes.filter((n) => n.selected).length;

  // Hromadná úprava označených cílů. Stejný merge do `data` jako handleSaveNode,
  // jen přes celý výběr — mapa je jeden JSON blob, takže autosave pošle JEDEN
  // PATCH a žádný dávkový endpoint není potřeba.
  //
  // ⚠️ Termín se u cizího zadání PŘESKAKUJE. Server (deadlineChangeDenied)
  // odmítne CELÝ PATCH mapy kvůli jedinému uzlu, na který uživatel nemá právo —
  // uživateli by se autosave tiše zasekl a nevěděl by proč. Předfiltr je tady,
  // ne v dialogu, a počet přeskočených se hlásí nahlas.
  const smiMenitTermin = useCallback(
    (n) => jeZadavatelNeboVlastnik(n, { isMapOwner, ownerEmail: effectiveMapAccess.ownerEmail, userEmail: user?.email }),
    [isMapOwner, effectiveMapAccess.ownerEmail, user?.email]
  );
  // Poznámky (lístky) NEJSOU cíle: server u nich cizí pole při normalizaci zahodí,
  // ale barvu si drží pod vlastním klíčem — hromadné přebarvení by jim ji tiše
  // sebralo (StickyNoteNode hledá hodnotu ve svém výčtu a jinak spadne na výchozí).
  // Vrchol se vylučuje taky: ten se hromadně needituje ani nemaže.
  const jeUpravitelny = (n) => n.selected && !isApexNodeShared(n) && n.type !== 'note';
  const selectedEditable = nodes.filter(jeUpravitelny);
  const selectedDeadlineOk = selectedEditable.filter(smiMenitTermin).length;

  const handleBulkApply = useCallback(async (zmeny) => {
    let cile = nodes.filter(jeUpravitelny);
    if (cile.length === 0) return;
    const meniTermin = Object.prototype.hasOwnProperty.call(zmeny, 'deadline');
    // „Termín je termín" (rozhodnutí 27. 7. 2026) — hromadná změna termínu se
    // potvrzuje, u ostatních polí stačí Zpět
    if (meniTermin && !(await askConfirm(i18next.t('hromadne:hromadne.potvrdit', { count: cile.length })))) return;
    // the question is asynchronous now: the canvas may have moved while it was open (a colleague's
    // change merged in) — work over the canvas as it is NOW, not the one the handler was made with
    const platno = nodesNow.current || nodes;
    cile = platno.filter(jeUpravitelny);
    if (cile.length === 0) return;

    const ids = new Set(cile.map((n) => n.id));
    let zmeneno = 0;
    let preskoceno = 0;
    const dalsi = platno.map((n) => {
      if (!ids.has(n.id)) return n;
      const patch = { ...zmeny };
      if (meniTermin && !smiMenitTermin(n)) { delete patch.deadline; preskoceno += 1; }
      // beze změny → uzel nechat NETKNUTÝ, ať autosave ani záznamník nedostanou
      // práci zadarmo (a undo krok nevznikne z ničeho)
      const jineHodnoty = Object.keys(patch).some((k) => (n.data?.[k] || '') !== (patch[k] || ''));
      if (!jineHodnoty) return n;
      zmeneno += 1;
      return { ...n, data: { ...n.data, ...patch } };
    });

    if (zmeneno === 0) {
      // rozlišit „hodnoty už tam byly" od „nesměl jsem na to sáhnout" — druhé
      // je odmítnutí a tvářit se u něj, že se nic nezměnilo, je zavádějící
      toast(preskoceno > 0
        ? { title: i18next.t('hromadne:hromadne.terminCizi', { pocet: preskoceno, celkem: cile.length }) }
        : { title: i18next.t('hromadne:hromadne.nicSeNezmenilo') });
      setBulkOpen(false);
      return;
    }
    pushHistory();
    setNodes(dalsi);
    setBulkOpen(false);
    // "Undo" right in the notice — it used to send people to "the Undo button", hidden under ⋮ (c4-5)
    notifyUndo(i18next.t('hromadne:hromadne.hotovo', { count: zmeneno }), () => handleUndo(), {
      description: preskoceno > 0 ? i18next.t('hromadne:hromadne.terminCizi', { pocet: preskoceno, celkem: cile.length }) : undefined,
    });
  }, [nodes, setNodes, pushHistory, toast, smiMenitTermin, handleUndo]);

  // Export obrázek/PDF/JSON — hooks/useMapExport.js (F1-07). Volá se až tady
  // (ne u ostatních useState nahoře): visibleNodes a cleanMapData vznikají
  // až pod nimi a `exporting` čte jen JSX, takže pořadí hodnot nic nemění.
  const { exporting, handleExport, handleExportJson } = useMapExport({
    visibleNodes, title, cleanMapData, activeMapId, user, t, toast, mapKind,
  });

  const contextValue = useMemo(
    () => ({
      onAddChild: canEdit ? (mapKind === 'process'
        ? (pid) => (isApexNode(pid) ? setAddStep({ parentId: pid }) : handleAddChild(pid, { title: t('editor:process.newSubStep') }))
        : handleAddChild) : undefined,
      // spolupracovník (work) uzel od 14. 8. 2026 OTEVÍRÁ taky — dostane
      // zjednodušené okno (variant="work" níže); cyklování stavu klikem na
      // odznak zůstává beze změny (anti-bloat: žádný klik navíc).
      // Od 20. 8. 2026 totéž ČTENÁŘ, ale JEN na uzlech se svou prací
      // (statusCycleNodeIds níže) — kdo dostal úkol, musí ho umět odškrtnout.
      onEditNode: canEdit || canWork || ctenarSPraci ? setEditNodeId : undefined,
      onDeleteNode: canEdit ? handleDeleteNode : undefined,
      onDeleteEdge: canEdit ? handleDeleteEdge : undefined,
      onExpandNode: canEdit && ai.has('expand') && user ? handleExpandNode : undefined,
      onToggleCollapse: handleToggleCollapse,
      onCycleStatus: canEdit ? handleCycleStatus : (canWork || ctenarSPraci ? handleCycleStatusWork : undefined),
      // null = bez omezení (vlastník, editor, spolupracovník). Množina = ČTENÁŘ:
      // štítek stavu i tužka jen tam, kde má svou práci. Kdo smí doopravdy,
      // rozhoduje server (/node-status) — tohle je jen to, co má smysl nabídnout.
      statusCycleNodeIds: canEdit || canWork ? null : mojePracovniUzly,
      // Whoever may not save the map changes the status ONLY on their own work (the server's
      // rule for /node-status). A collaborator opens every step, but the badge of somebody
      // else's step is greyed with the reason instead of answering 403 after the click (x7-5).
      statusOwnNodeIds: canEdit ? null : mojePracovniUzly,
      onUpdateNote: canEdit ? handleUpdateNote : undefined,
      getProgress: (nodeId) => progressMap[nodeId] || 0,
      childCount: (nodeId) => hiddenCounts[nodeId] || 0,
      collapsed: (nodeId) => nodes.find((n) => n.id === nodeId)?.data?.collapsed || false,
      expandingNodeId,
      searchQuery,
      readOnly: !canEdit,
      // a visitor WITHOUT an account on a public link: not even the personal stopwatch (there is no person to
      // log the time for). A signed-in colleague on the public copy keeps it — decision of 20 Aug 2026.
      publicView: isPublicView && !user,
      myTasksOnly,
      currentUserEmail: user?.email,
      commentCounts,
      fileCounts,
      onStashNode: bufferEnabled && canEdit ? handleStashNode : undefined,
      onDetachNode: canEdit ? handleDetachNode : undefined,
      hasParent: (nodeId) => edges.some((e) => e.target === nodeId),
      taskStats,
      waitingSet,
      runningAgentNodes,
      ruleNodes,
      recurrenceNodes,
      onShowNodeTasks: user && activeMapId && !isPublicView ? setTaskNodeId : undefined,
      activeMapId, // pro hodinky na uzlu (start měření s map_id)
      direction, // směr stromu → konektory uzlů nahoře/dole vs vlevo/vpravo
      compactNode: personalMap, // „Moje mapa": název 1 řádek + bez progress baru → jednotná výška
      citelnost, // stupeň velikosti písma v uzlu (tlačítko Čitelnost)
      orgMap: mapKind === 'org', // organizační struktura: uzel = pozice/funkce (jiná karta)
      processMap: mapKind === 'process', // proces: bez %, vrchol ukazuje zdraví běhu
      // KROKY procesu = přímé děti vrcholu; hlubší uzly jsou jejich podkroky (kontrolní seznam)
      // not in a template preview: the rules come only with the project, every step would claim it does not repeat (F1-07)
      processStepIds: mapKind === 'process' && !isTemplatePreview ? new Set(edges.filter((e) => isApexNodeShared(nodes.find((n) => n.id === e.source))).map((e) => e.target)) : null,
      processHealth,
      rhythmById,
      showBottlenecks,
      bottleneckNodeIds: bottleneckAnalysis.bottleneckNodeIds,
      bottleneckAnalysisMap: bottleneckAnalysis.nodeAnalysisMap,
      totalBottlenecks: bottleneckAnalysis.totalBottlenecks,
    }),
    [handleAddChild, handleDeleteNode, handleDeleteEdge, handleExpandNode, handleToggleCollapse, handleCycleStatus, handleCycleStatusWork, canWork, ctenarSPraci, mojePracovniUzly, progressMap, hiddenCounts, nodes, edges, searchQuery, canEdit, expandingNodeId, myTasksOnly, user, commentCounts, fileCounts, handleUpdateNote, bufferEnabled, handleStashNode, handleDetachNode, taskStats, activeMapId, isPublicView, ai, waitingSet, runningAgentNodes, ruleNodes, recurrenceNodes, direction, personalMap, citelnost, mapKind, showBottlenecks, bottleneckAnalysis, processHealth, rhythmById, isPublicView]
  );

  if (loading) {
    return (
      <div className="h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="h-screen flex flex-col items-center justify-center gap-4" data-testid="map-load-error">
        <p className="text-muted-foreground">{t('loadError.message')}</p>
        <div className="flex gap-2">
          <Button data-testid="map-load-retry" onClick={() => { setLoading(true); setLoadAttempt((n) => n + 1); }}>{t('loadError.retry')}</Button>
          <Button variant="outline" onClick={() => navigate('/')}>
            <ArrowLeft className="w-4 h-4" /> {t('notFound.backToOverview')}
          </Button>
        </div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="h-screen flex flex-col items-center justify-center gap-4 px-4 text-center">
        <p className="text-muted-foreground">{t(user ? 'notFound.message' : 'notFound.signIn')}</p>
        {user ? (
          <Button className="kb-tap" onClick={() => navigate('/')}>
            <ArrowLeft className="w-4 h-4" /> {t('notFound.backToOverview')}
          </Button>
        ) : (
          <Button className="kb-tap" onClick={() => navigate(loginAddress())}>{t('auth:login.submit')}</Button>
        )}
      </div>
    );
  }

  // Výška = VIDITELNÁ plocha (`dvh`), ne `100vh`. Na telefonu je `100vh` výška
  // okna BEZ adresního řádku, takže s vysunutým řádkem byla stránka o jeho výšku
  // vyšší, dala se posunout a první řada lišty (logo, zpět, akce) odjela nahoru
  // — vypadalo to, že tlačítko Zpět chybí (Richard 1. 10. 2026: „ty dvě hlavní
  // řádky horní bych zakotvil"). `h-screen` zůstává jako záloha pro prohlížeče
  // bez `dvh`; lišta sama je navíc `sticky top-0` (EditorToolbar).
  // ⚠️ Musí to být varianta `supports-[…]`, NE holé `h-screen h-dvh`: Tailwind
  // řadí `.h-dvh` v CSS PŘED `.h-screen`, takže by vyhrálo staré 100vh a oprava
  // by tiše nic nedělala (headless to nepozná — obě výšky jsou tam stejné).
  return (
    <div className="h-screen supports-[height:100dvh]:h-dvh flex flex-col bg-background" data-testid="editor-koren">
      {/* the editor has its own bar, so the strip "trial / subscription over — writing is paused" was
          missing exactly where nothing gets saved (analysis 5, x7-4). Only once the instance IS
          locked — the trial countdown stays out of the editor. */}
      {writeLock && user && !isPublicView && <TrialBanner />}
      <ConflictBanners
        conflict={conflict}
        exporting={exporting}
        handleExportJson={handleExportJson}
        saveStatus={saveStatus}
        handleKeepMine={handleKeepMine}
        isPublicView={isPublicView}
        navigate={navigate}
        archived={archived}
        isMapOwner={isMapOwner}
        handleToggleArchive={handleToggleArchive}
        isTemplatePreview={isTemplatePreview}
        savingTemplate={savingTemplate}
        handleSaveTemplate={handleSaveTemplate}
        remoteChanged={remoteChanged}
        saveError={saveError}
        retrySave={retrySave}
      />
      <EditorToolbar
        nav={{ navigate, org }}
        layout={{
          direction, setDirMode, recenterMap, kanbanAktivni, kanbanNsReady,
          alignStyle, alignLock, handleAlign, handleAlignLock, handleSrovnatVse,
          citelnost, handleCitelnost, usporadani, handleUsporadat,
        }}
        access={{
          user, canEdit, canShare, canWork, isPublicView, isDraft, isTemplatePreview,
          isMapOwner, personalMap, archived, activeMapId, ai, mapKind,
        }}
        state={{
          saveStatus, sharedCount, mapTaskCount, exporting,
          visibleNodes, canUndo, personalView, showBottlenecks, bottleneckAnalysis,
        }}
        actions={{
          setShareOpen, handleUndo,
          setPersonalView, handleExport, handleExportJson,
          setSaveTplOpen, handleToggleArchive, setShowBottlenecks,
          handleAddGoal: mapKind === 'process' && nodes.some((n) => isApexNodeShared(n))
            ? () => setAddStep({ parentId: nodes.find((n) => isApexNodeShared(n)).id })
            : handleAddGoal,
          openStyleDialog: () => setStyleDialogOpen(true),
        }}
      />
      <ProcessStyleDialog
        open={styleDialogOpen}
        title={title}
        toProcess={mapKind !== 'process'}
        busy={styleBusy}
        onConfirm={handleSwitchStyle}
        onClose={() => setStyleDialogOpen(false)}
      />
      <AddStepDialog open={!!addStep} onAdd={handleAddStep} onClose={() => setAddStep(null)} />
      <DelegatedGroupingBar personalMap={personalMap} personalView={personalView} delegatedGrouping={delegatedGrouping} setDelegatedGrouping={setDelegatedGrouping} />
      <div
        className="flex-1 relative bg-background"
        style={color ? { borderWidth: 3, borderStyle: 'solid', borderColor: color } : undefined}
        onDragOver={bufferEnabled && canEdit ? handleBufferDragOver : undefined}
        onDrop={bufferEnabled && canEdit ? handleBufferDrop : undefined}
      >
        {/* malůvka POD plátnem — ReactFlow je proto průhledný (bg drží tenhle
            wrapper); export mapy fotí jen .react-flow, malůvku nezachytí.
            Odsazení zprava = ať ji nezakrývá minimapa (Richardův screenshot 31. 7.) */}
        {!exporting && (
          <SkinPattern
            position={`absolute inset-x-0 bottom-0 ${miniMapOpen && !narrow && !personalMap ? 'pr-56' : ''}`}
          />
        )}
        <TitleStrip
          dashboardOpen={dashboardOpen}
          railLeft={railLeft}
          searchOpen={searchOpen}
          nazevEditace={nazevEditace}
          canEdit={canEdit}
          title={title}
          projectNumber={projectNumber}
          setTitle={setTitle}
          setNazevEditace={setNazevEditace}
          mapKind={personalMap || isTemplatePreview || mapKind === 'org' || !activeMapId ? null : mapKind}
        />
        {dashboardOpen ? (
          <ProgressDashboard nodes={nodes} edges={edges} mapTitle={title} mapId={personalMap ? '' : (activeMapId || '')} projectNumber={projectNumber} processMap={mapKind === 'process'} processHealth={processHealth} />
        ) : (
        <GoalMapContext.Provider value={contextValue}>
        {/* adresář členů pro uzly: iniciály a bublina garanta ze ZOBRAZOVANÉHO
            jména místo e-mailu (Richard 8. 8. 2026) */}
        <MembersContext.Provider value={members}>
          <ReactFlow
            ariaLabelConfig={flowLabels}
            nodes={visibleNodes}
            edges={visibleEdges}
            onNodesChange={handleNodesChange}
            onEdgesChange={handleEdgesChange}
            onBeforeDelete={handleBeforeDelete}
            onConnect={canEdit ? onConnect : undefined}
            isValidConnection={isValidConnection}
            onConnectStart={onConnectStart}
            onConnectEnd={onConnectEnd}
            onNodeClick={onNodeClick}
            onInit={(inst) => {
              setRfInstance(inst);
              // Dofit po inicializaci plátna: mobilní auto-překlopení směru běží
              // PŘED initem (rfInstance je v tu chvíli null a jeho fitView se
              // neprovede) — bez tohoto dofitu zůstane výřez na svislých pozicích
              setTimeout(() => {
                try { if (!pendingDeepLink.current) inst.fitView({ padding: 0.2 }); } catch { /* ignore */ }
              }, 120);
            }}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            defaultEdgeOptions={defaultEdgeOptions}
            edgesFocusable
            nodesDraggable={canEdit && !locked}
            nodesConnectable={canEdit && !locked}
            onNodeDragStart={onNodeDragStart}
            onNodeDragStop={onNodeDragStop}
            onSelectionDragStart={onSelectionDragStart}
            onSelectionDragStop={onSelectionDragStop}
            elementsSelectable={canEdit}
            selectionOnDrag
            selectionActivationKeyCode="Shift"
            panOnDrag
            selectionMode={SelectionMode.Partial}
            fitView
            fitViewOptions={{ padding: 0.25 }}
            minZoom={0.2}
            deleteKeyCode={canEdit ? ['Backspace', 'Delete'] : []}
            // whoever may not change the map cannot even start drawing a connection (the library let them try
            // and the editor answered with messages about a connection that could never be made)
            className={`bg-transparent kb-late-edges-${LATE_EDGES} ${canEdit ? '' : 'kb-canvas-readonly'}`}
          >
            {!exporting && <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="hsl(var(--canvas-dots))" />}
            {/* na mobilu vyzdvihnout ovládání (+/−/fit) nad systémovou lištu, ať jde zmáčknout */}
            {!exporting && (
              <Controls
                showInteractive={false}
                style={{ marginLeft: bufferEnabled && bufferOpen ? 296 : 0, bottom: narrow ? 88 : undefined }}
              >
                {canEdit && (
                  <ControlButton
                    onClick={() => setLocked((v) => !v)}
                    title={locked ? t('controls.lockLockedTitle') : t('controls.lockUnlockedTitle')}
                    data-locked={locked ? '1' : '0'}
                    style={locked ? { background: '#ef4444', color: '#fff' } : undefined}
                  >
                    {locked ? <Lock size={14} /> : <Unlock size={14} />}
                  </ControlButton>
                )}
                <ControlButton
                  onClick={toggleTheme}
                  title={theme === 'dark' ? t('controls.themeToLight') : t('controls.themeToDark')}
                  data-theme-toggle="1"
                >
                  {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
                </ControlButton>
                {/* skin jde měnit i z mapy — dialog Vzhled byl jen v hlavičce
                    titulky a z editoru se k němu nešlo dostat (Richard 31. 7.) */}
                <ControlButton
                  onClick={() => setSkinOpen(true)}
                  title={t('controls.skinTitle')}
                  data-skin-controls="1"
                >
                  <Palette size={14} />
                </ControlButton>
              </Controls>
            )}
            {/* Osobní mapa („Moje mapa" / „Zadal jsem") je SEZNAM, ne mapa
                k procházení — minimapa tam nic nepřidá a naopak překrývá
                poslední kartu (klik-test 27. 7. 2026: při 7 kartách byla
                poslední schovaná za ní). */}
            {!exporting && !narrow && !personalMap && miniMapOpen && (
              <MiniMap
                nodeColor={(node) => statusConfig[node.data?.status]?.color || 'hsl(var(--canvas-node))'}
                className="!bg-card !border"
                /* o 30 % menší než výchozí 200×150 (Richard 18. 8.) — na plátně
                   zabírala víc místa, než kolik reálně pomůže */
                style={{ width: 140, height: 105 }}
                // the area outside the view in the skin's own colour — React Flow's default light grey made the minimap a pale
                // rectangle in the dark skins (Midnight, finding from the website 14 Dec 2026); index.css lost to its variable
                maskColor="hsl(var(--background) / 0.6)"
                pannable
                zoomable
              />
            )}
            {/* Minimalizace minimapy (Richard 31. 7.: překrývá malůvku skinu
                a na menších mapách jen zavazí). Tlačítko sedí v jejím rohu. */}
            {!exporting && !narrow && !personalMap && (
              <button
                type="button"
                data-minimap-toggle
                onClick={() => {
                  setMiniMapOpen((v) => { ulozKlic('kb-minimap-open', v ? '0' : '1'); return !v; });
                }}
                title={miniMapOpen ? t('controls.minimapHide') : t('controls.minimapShow')}
                aria-label={miniMapOpen ? t('controls.minimapHide') : t('controls.minimapShow')}
                className="absolute bottom-2 right-2 z-10 w-7 h-7 rounded-md border bg-card text-muted-foreground hover:text-foreground flex items-center justify-center shadow-sm"
              >
                {miniMapOpen ? <ChevronDown className="w-4 h-4" /> : <MapIcon className="w-4 h-4" />}
              </button>
            )}
          </ReactFlow>
          {rizika && Array.isArray(rizika.items) && rizika.items.length > 0 && (
            <>
              <style data-testid="mapa-rizika-css">{rizika.items.map((it) => `.react-flow__node[data-id="${String(it.node_id).replace(/["\\]/g, '')}"]{outline:3px solid ${barvaRizika(it.druhy)};outline-offset:3px;border-radius:16px;}`).join('\n')}</style>
              {/* under the project title, from the same left edge (TitleStrip: top-2, ~38 px tall) — at top-2 centred it lay
                  over the title and, wrapped on a phone, over the first cards too (finding from the website, 14 Dec 2026) */}
              <div style={{ left: railLeft + 48, maxWidth: `calc(100% - ${railLeft + 56}px)` }} className="absolute top-14 z-20 flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5 rounded-xl border bg-card shadow-lg text-xs" data-testid="mapa-rizika">
                <span className="font-medium">{t('rizika.titulek')}</span>
                {PORADI_DRUHU.filter((d) => (rizika.pocty || {})[d] > 0).map((d) => (
                  <span key={d} className="inline-flex items-center gap-1"><span className="inline-block w-2 h-2 rounded-full" style={{ background: BARVY[d] }} />{t(`rizika.${d}`, { n: rizika.pocty[d] })}</span>
                ))}
                <button type="button" onClick={() => zrusRizika(mapId)} className="rounded-md border px-2 py-0.5 text-muted-foreground hover:text-foreground" data-testid="mapa-rizika-zrusit">{t('rizika.zrusit')}</button>
              </div>
            </>
          )}
          {canEdit && selectedNodeCount > 0 && (
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-3 px-4 py-2 rounded-xl border bg-card shadow-lg">
              <span className="text-sm font-medium text-muted-foreground">
                {t('selection.selected', { count: selectedNodeCount })}
              </span>
              {/* Když ve výběru není žádný SKUTEČNÝ cíl (jen vrchol nebo poznámky),
                  tlačítko se nenabízí — jinak se otevře „Upravit 0 cílů" a klik
                  na Použít mlčky neudělá nic. */}
              {selectedEditable.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setBulkOpen(true)}
                data-bulk-open
              >
                <SlidersHorizontal className="w-4 h-4" />
                {t('selection.editSelection')}
              </Button>
              )}
              <Button
                variant="destructive"
                size="sm"
                onClick={handleDeleteSelected}
              >
                <Trash2 className="w-4 h-4" />
                {t('selection.deleteSelection')}
              </Button>
            </div>
          )}
          {canEdit && bulkOpen && (
            <BulkEditDialog
              open={bulkOpen}
              onOpenChange={setBulkOpen}
              pocet={selectedEditable.length}
              pocetSmiTermin={selectedDeadlineOk}
              mapAccess={effectiveMapAccess}
              members={members}
              onShareAdd={handleShareAdd}
              onContactsChanged={reloadMembers}
              onApply={handleBulkApply}
            />
          )}
        </MembersContext.Provider>
        </GoalMapContext.Provider>
        )}
        <LeftRail
          bufferEnabled={bufferEnabled}
          dashboardOpen={dashboardOpen}
          buffer={buffer}
          canEdit={canEdit}
          insertBufferItem={insertBufferItem}
          bufferOpen={bufferOpen}
          toggleBuffer={toggleBuffer}
          timeLogOpen={timeLogOpen}
          user={user}
          isPublicView={isPublicView}
          isTemplatePreview={isTemplatePreview}
          activeMapId={activeMapId}
          mapId={mapId}
          nodes={nodes}
          toggleTimeLog={toggleTimeLog}
          railLeft={railLeft}
          searchOpen={searchOpen}
          setSearchOpen={setSearchOpen}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          myTasksOnly={myTasksOnly}
          setMyTasksOnly={setMyTasksOnly}
          mapRules={mapRules}
          setRulesDefaults={setRulesDefaults}
          setRulesOpen={setRulesOpen}
          setDashboardOpen={setDashboardOpen}
          mapTaskCount={mapTaskCount}
        />
        {canEdit && nodes.length === 0 && !dashboardOpen && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="text-center pointer-events-auto">
              <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-4">
                <Target className="w-8 h-8 text-primary" />
              </div>
              <p className="text-muted-foreground text-sm mb-4">
                {t('empty.start')}
              </p>
              <Button onClick={handleAddGoal}>
                <Plus className="w-4 h-4" /> {t('empty.createApex')}
              </Button>
            </div>
          </div>
        )}
      </div>
      <EditorDialogs
        mapa={{
          activeMapId, mapId, mapKind, title, nodes, edges, members, effectiveMapAccess,
          ownerOptions, isMapOwner, mapRules,
        }}
        access={{ user, canEdit, canWork, ctenarSPraci, isPublicView, bufferEnabled, mojePracovniUzly }}
        node={{
          editNode, handleSaveNode, setEditNodeId, handleShareAdd, handleStashNode,
          setTaskStatsVersion, reloadMembers, setNodes, zrcadliStavDoZakladny, baseUpdated, handleDeadlineRequestChanged,
          openRulesFromNode, setMapRules,
        }}
        dialogs={{
          rulesOpen, rulesDefaults, setRulesOpen, handleEnableWaiting,
          taskNodeId, setTaskNodeId, saveTplOpen, setSaveTplOpen, skinOpen, setSkinOpen,
          shareOpen, setShareOpen, handleAccessChanged, takeOverOwnWrite,
        }}
      />
    </div>
  );
}

export default function GoalMapEditor({ personalMap = false }) {
  const { id } = useParams();
  // One editor instance = ONE map (code analysis 4, F1-01/F1-06). The route keeps this component
  // mounted when the address goes from one map straight to another (user menu → organisation
  // structure, a notification from the bell, the browser's Back between two maps), so without the
  // key the undo history, the "changed elsewhere" banner, the conflict dialog and an open node
  // dialog of map A stayed alive over map B — one click on Undo then wrote A's content into B.
  // The unmount flushes a pending save of A with A's own closure (cleanup of the load effect).
  // A new map keeps its instance: after the first save the address is replaced without the
  // router (history.replaceState), so `id` stays "new" until the person leaves.
  return (
    <ReactFlowProvider key={id || ''}>
      <EditorContent mapId={id} personalMap={personalMap} />
    </ReactFlowProvider>
  );
}
