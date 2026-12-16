import { useState, useEffect, useRef } from 'react';
import { askIrreversible, sayDone, confirmText, listText } from '@/lib/confirmUndo';
import { useNavigate, useSearchParams, Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Plus, Target, Trash2, Loader2, Map as MapIcon, Users, Share2, Eye, Building2, ShieldCheck, Archive, ChevronDown, ChevronUp, BarChart3 } from 'lucide-react';
import ShareDialog from '@/components/goal-map/ShareDialog';
import TemplatesSection from '@/components/goal-map/TemplatesSection';
import { useAuth } from '@/lib/AuthContext';
import AppHeader from '@/components/shared/AppHeader';
import NewMapActions from '@/components/shared/NewMapActions';
import { useMapCreation } from '@/hooks/useMapCreation';
import BufferPanel, { useBufferNodes } from '@/components/goal-map/BufferPanel';
import TimeLogPanel from '@/components/time/TimeLogPanel';
import ReportRailButton from '@/components/shared/ReportRailButton';
import MyDaySection from '@/components/shared/MyDaySection';
import MapCard from '@/components/home/MapCard';
import { useTasks } from '@/hooks/useTasks';
import { nactiKlic, ulozKlic } from '@/lib/storageKeys';
import { useSidePanels } from '@/hooks/useSidePanels';
import SkinPattern from '@/components/shared/SkinPattern';
import { PAGE_CONTAINER } from '@/lib/layout';
import { useMembersWithContacts } from '@/lib/externalContacts';
import { chipTasksUrl } from '@/lib/myDayChips';
import { listAllPages } from '@/lib/listAll';
import { useBusy } from '@/hooks/useBusy';
import BusyIcon from '@/components/shared/BusyIcon';
import { useLiveReload } from '@/hooks/useLiveReload';
import { heldOf, loadChangedOnly } from '@/lib/reloadChanged';

const MAP_SORT = '-updated_date,id';
const LIVE = 'archived != true';
import { labelForEmail } from '@/lib/memberLabel';
import { countTasks } from '@/lib/mapNodes';

export default function Home() {
  const navigate = useNavigate();
  const { t } = useTranslation('home');
  const { user, isAuthenticated, isLoadingAuth } = useAuth();
  const [maps, setMaps] = useState([]);
  const [loading, setLoading] = useState(true);
  const { openCreate, dialogs: mapCreationDialogs } = useMapCreation();
  const [shareMapId, setShareMapId] = useState(null);
  // sbalování sekcí projektů (jako panel Můj den) — pamatuje se v localStorage
  const [collapsedSections, setCollapsedSections] = useState(() => {
    try { return JSON.parse(nactiKlic('kb-home-collapsed') || '{}'); } catch { return {}; }
  });
  const toggleSection = (key) => setCollapsedSections((s) => {
    const next = { ...s, [key]: !s[key] };
    ulozKlic('kb-home-collapsed', JSON.stringify(next));
    return next;
  });
  // filtr Vše · Projekty · Procesy (Richard 29. 10. 2026, varianta A) — jeden nad všemi sekcemi,
  // pamatuje se v localStorage; ukáže se jen tomu, kdo má na titulce aspoň jeden proces
  const [kindFilter, setKindFilter] = useState(() => nactiKlic('kb-home-kind') || 'all');
  const zvolKind = (k) => { setKindFilter(k); ulozKlic('kb-home-kind', k); };
  const [searchParams] = useSearchParams();
  const view = searchParams.get('view') === 'templates' ? 'templates' : 'maps'; // taby řídí URL (naviguje se sem i z /tasks)
  const [org, setOrg] = useState(null);
  const buffer = useBufferNodes(user);
  const [orgMembers] = useMembersWithContacts(user); // výběr člena v dialogu Sdílet i z úvodní stránky (panel 4. 10. 2026)
  // only my own tasks, all of them: the badges below count mine, not the org's first 500
  const { items: taskItems, refresh: refreshTasks } = useTasks(user, { jenMoje: true });
  const { bufferOpen, timeLogOpen, toggleBuffer, toggleTimeLog } = useSidePanels();

  useEffect(() => {
    if (isAuthenticated) {
      loadMaps();
    } else {
      setLoading(false);  // nepřihlášený nic nenačítá — titulka je jen rozcestník
    }
    base44.org.get().then(setOrg).catch(() => {});
  }, [isAuthenticated]);

  // Only LIVE maps are read, filtered on the server, and ALL of them page by page (code analysis
  // 4, F5-06). Before: the 50 most recently changed maps including archived ones, filtered in
  // the browser — the 51st project was silently missing and after a clean-up the archived maps
  // took the whole window, so live projects vanished from the page. The first page is shown at
  // once, the rest is appended in the background. The archive link gets its real count.
  const [archivedCount, setArchivedCount] = useState(null); // null = not known yet
  // the list may be incomplete (a later page failed) — the page says so with "Try again"
  const [mapsError, setMapsError] = useState(false);
  const loadedRef = useRef(false);
  const loadGen = useRef(0); // only the load started last may write (an older answer must not overwrite a newer one)
  const held = useRef(new Map()); // id → version and object of the full record a load put on the screen
  const shown = useRef(maps);
  shown.current = maps;
  const loadMaps = async () => {
    const gen = ++loadGen.current;
    const mine = () => gen === loadGen.current;
    try {
      base44.entities.GoalMap.count({ rawFilter: 'archived = true' })
        .then((n) => { if (mine()) setArchivedCount(n); })
        .catch(() => { if (mine()) setArchivedCount((c) => (c === null ? 0 : c)); });
      // A repeated load downloads in full only the projects that changed (lib/reloadChanged.js);
      // all of them, steps included, used to be read again after every change of any.
      const again = loadedRef.current
        ? await loadChangedOnly(base44.entities.GoalMap, held.current, shown.current, { sort: MAP_SORT, rawFilter: LIVE })
        : null;
      if (!mine()) return;
      if (again) {
        held.current = again.held;
        setMaps((prev) => again.over(prev));
        setMapsError(false);
        return;
      }
      const all = await listAllPages(base44.entities.GoalMap, MAP_SORT, 50, {
        rawFilter: LIVE,
        // a later reload (row action in My day) must not shrink the shown list to the first page
        onPage: (soFar) => { if (mine() && !loadedRef.current) { setMaps(soFar); setLoading(false); } },
      });
      if (!mine()) return;
      loadedRef.current = true;
      held.current = heldOf(all);
      setMaps(all);
      setMapsError(false);
    } catch (e) {
      console.error(e);
      if (mine()) setMapsError(true);
    } finally {
      if (mine()) setLoading(false);
    }
  };


  // mé nehotové úkoly a cíle v mapě — badge „X úkolů" v sekci Kde působím.
  // Dedup uzel+úkol: úkol pověšený na můj uzel je detail uzlu, počítá ho uzel;
  // osiřelý node_id (uzel smazán) se počítá samostatně.
  const myOpenCount = (m) => {
    const email = user?.email;
    const nodes = (m.nodes || []).filter((n) => n.type !== 'note');
    const myNodeIds = new Set(nodes.filter((n) => n.data?.owner === email).map((n) => n.id));
    const nodeCount = nodes.filter((n) => n.data?.owner === email && n.data?.status !== 'done').length;
    const taskCount = taskItems.filter((task) =>
      task.map_id === m.id && task.assignee_email === email && task.status !== 'done'
      && !(task.node_id && myNodeIds.has(task.node_id))).length;
    return nodeCount + taskCount;
  };
  const isParticipating = (m) =>
    (m.shared_with || []).includes(user?.email)
    || (m.nodes || []).some((n) => n.type !== 'note' && n.data?.owner === user?.email)
    || taskItems.some((task) => task.map_id === m.id && task.assignee_email === user?.email);

  // archivované projekty se na dashboardu neukazují — žijí na stránce /archive.
  // Org struktura (kind='org') taky ne: není to projekt (Richard 15. 8.) —
  // vstup má pod panáčkem a ve Správě organizace.
  const activeMaps = maps.filter((m) => !m.archived && m.kind !== 'org');
  const myAll = activeMaps.filter((m) => m.created_by_id === user?.id);
  // projekty, kde mám roli: sdílené se mnou, nebo mám přiřazený cíl/úkol
  const participatingAll = activeMaps.filter((m) => m.created_by_id !== user?.id && isParticipating(m));
  // mapy sdílené celé organizaci, kde žádnou roli nemám
  const orgAll = activeMaps.filter((m) => m.created_by_id !== user?.id && !isParticipating(m) && m.team_access);
  const naTitulce = [...myAll, ...participatingAll, ...orgAll];
  const pocetProcesu = naTitulce.filter((m) => m.kind === 'process').length;
  // bez procesu filtr není vidět a uložená volba se neuplatní (po archivaci posledního procesu nezůstane prázdno)
  const filtr = pocetProcesu > 0 && ['project', 'process'].includes(kindFilter) ? kindFilter : 'all';
  const podleFiltru = (list) => (filtr === 'all' ? list : list.filter((m) => (m.kind === 'process') === (filtr === 'process')));
  const myMaps = podleFiltru(myAll);
  const participatingMaps = podleFiltru(participatingAll);
  const orgMaps = podleFiltru(orgAll);
  // nadpisy sekcí se řídí filtrem: „Procesy“ → „Moje procesy“, „Procesy organizace“
  const sekce = (klic) => t(`sections.${filtr === 'process' ? klic.replace('Projects', 'Processes') : klic}`);

  // a colleague, the assistant or another window changed a map → the cards and counts follow
  useLiveReload(() => { refreshTasks(); loadMaps(); }, 'goalmaps', !!isAuthenticated);

  // Archiving can be taken back: done at once, the notice offers "Undo" (analysis 5, x3-4 — it
  // used to ask first here and not at all in the map).
  // One card action at a time (hooks/useBusy.js): a double click on the archive icon used to send
  // the change twice and count the project into the archive twice (x2-1).
  const [cardBusy, runCard] = useBusy();
  const handleArchive = (mapId) => runCard(async () => {
    const name = maps.find((m) => m.id === mapId)?.title || '';
    const set = async (archived) => {
      await base44.entities.GoalMap.update(mapId, { archived });
      setMaps((prev) => prev.map((m) => (m.id === mapId ? { ...m, archived } : m)));
      setArchivedCount((c) => c + (archived ? 1 : -1));
    };
    await set(true);
    sayDone('done.projectArchived', { name }, async () => { await set(false); loadMaps(); });
  }, { failed: t('toasts.archiveFailed'), key: `archive-${mapId}` });

  // Deleting cannot be taken back: the question names the project and what goes with it — from
  // what the card already has (steps, people it is shared with). Tracked time is NOT in the list:
  // time_entries.map has no cascade, the entries stay without a project.
  const handleDelete = async (mapId) => {
    const m = maps.find((x) => x.id === mapId);
    const name = m?.title || '';
    const steps = countTasks(m?.nodes); // the number and the word of the card itself (misc.goalsMeta)
    const people = (m?.shared_with || []).length;
    const extra = await confirmText('ask.projectLoses', { list: listText([
      steps ? t('misc.goalsMeta', { count: steps }) : '',
      people ? await confirmText('ask.sharedWith', { count: people }) : '',
      ...(await confirmText('ask.projectRest')).split('|'),
    ]) });
    if (!(await askIrreversible('ask.project', { name }, { extra }))) return;
    await runCard(async () => {
      await base44.entities.GoalMap.delete(mapId);
      setMaps((prev) => prev.filter((x) => x.id !== mapId));
      sayDone('done.projectDeleted', { name });
    }, { failed: t('common:failure.deleteFailed'), key: `delete-${mapId}` });
  };

  if (!isAuthenticated) {
    // Nepřihlášený jde ROVNOU na přihlašovací formulář (Richard 8. 8. 2026:
    // mezistránka „Přihlásit / Registrace" nedávala smysl — /login má odkaz
    // na registraci sám). Naplňuje původní rozhodnutí z 31. 7. „titulka se
    // očistí na login"; demo je zrušené, veřejné mapy ani šablony sem nepatří
    // (instance zákazníka není výkladní skříň). Během ověřování session se
    // NESMÍ přesměrovat — přihlášenému by login problikl při každém načtení.
    if (isLoadingAuth) return null;
    return <Navigate to="/login" replace />;
  }

  return (
    <div className="min-h-screen kb-page relative">
      <SkinPattern />
      <AppHeader
        active={view === 'templates' ? 'templates' : 'projects'}
        org={org}
        actions={
          <NewMapActions onCreate={openCreate} />
        }
      />
      {/* převod nápadu vyžaduje výběr projektu → dokončí se v dialogu na /tasks */}
      <BufferPanel buffer={buffer} canEdit={false} onConvert={(item) => navigate(`/tasks?convert=${item.id}`)} open={bufferOpen} onToggle={toggleBuffer} fixed leftOffset={timeLogOpen ? 320 : 0} />
      {user && <TimeLogPanel fixed open={timeLogOpen} onToggle={toggleTimeLog} leftOffset={bufferOpen ? 288 : 0} />}
      {user && <ReportRailButton fixed top="top-40" leftOffset={bufferOpen ? 288 : timeLogOpen ? 320 : 0} />}
      {/* odsun o levý panel (zásobník / stopky) nese OBSAH, ne kořen — ukotvená lišta nad panely je přes celou šířku (27. 10. 2026) */}
      <div data-testid="obsah" className={`transition-[padding] ${bufferOpen ? 'sm:pl-72' : timeLogOpen ? 'sm:pl-80' : ''}`}>
      <div className={`${PAGE_CONTAINER} py-6 sm:py-8`}>
        {view === 'templates' ? (
          <TemplatesSection />
        ) : loading ? (
          <div className="flex justify-center py-20">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
          </div>
        ) : (
          <>
            {user && (
              <MyDaySection
                user={user}
                maps={maps}
                ideas={buffer.items}
                onOpenIdea={() => { if (!bufferOpen) toggleBuffer(); }}
                orgName={org?.name}
                orgLogo={org?.logo_url}
                // Klik vede DO MAPY na uzel — u úkolu i u cíle stejně. Záměr
                // z commitu e55e509 („dialog zůstává jen u úkolů bez mapy") se
                // splnil až teď: od doby, co má úkol vždycky uzel, není důvod,
                // aby se dvě položky vedle sebe chovaly po kliknutí jinak.
                // Editace je v mapě (tužka / dvojklik) a v tabulce úkolů.
                // Záloha na osiřelý úkol bez uzlu (stará data) zůstává.
                onOpenTask={(item) => (item.mapId && item.nodeId
                  ? navigate(`/map/${item.mapId}?node=${item.nodeId}`)
                  : navigate(`/tasks?task=${item.id}`))}
                onOpenNode={(item) => navigate(`/map/${item.mapId}?node=${item.id}`)}
                // řádková akce mohla sáhnout na úkol i na uzel mapy → načíst obojí
                onChanged={() => { refreshTasks(); loadMaps(); }}
                // chip → filters is written once (lib/myDayChips.js), Tasks uses the same function
                onChipClick={(kind) => navigate(chipTasksUrl(kind))}
              />
            )}
            {mapsError && (
              <div role="alert" data-testid="home-load-error" className="mb-4 flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                <span className="flex-1">{t('misc.loadFailed')}</span>
                <Button variant="ghost" size="sm" className="h-7" data-testid="home-load-retry" onClick={() => loadMaps()}>{t('misc.loadRetry')}</Button>
              </div>
            )}
            {maps.length === 0 && archivedCount === 0 && !mapsError ? (
              <div className="text-center py-20">
            <div className="w-16 h-16 rounded-2xl bg-secondary flex items-center justify-center mx-auto mb-4">
              <MapIcon className="w-8 h-8 text-muted-foreground" />
            </div>
            <h3 className="font-heading text-lg font-semibold mb-1">
              {t('empty.title')}
            </h3>
            <p className="text-muted-foreground text-sm mb-4">
              {t('empty.desc')}
            </p>
            <div className="flex items-center gap-2 justify-center">
              <Button onClick={openCreate}>
                <Plus className="w-4 h-4" />
                {t('empty.createFirst')}
              </Button>
              {/* „S pomocí AI“ schováno 28. 9. 2026 (Richard) — AI projekt přes asistenta */}
            </div>
          </div>
            ) : (
              <div className="space-y-10">
              {pocetProcesu > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 -mb-4" role="group" aria-label={t('kindFilter.label')} data-testid="home-kind-filter">
                  {[['all', naTitulce.length], ['project', naTitulce.length - pocetProcesu], ['process', pocetProcesu]].map(([k, n]) => (
                    <button
                      key={k} type="button" data-testid={`home-kind-${k}`} aria-pressed={filtr === k}
                      onClick={() => zvolKind(k)}
                      className={`px-3 py-1 rounded-full border text-xs font-medium transition-colors ${filtr === k ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:text-foreground hover:border-muted-foreground/40'}`}
                    >
                      {t(`kindFilter.${k}`)} <span className="font-normal opacity-75">({n})</span>
                    </button>
                  ))}
                </div>
              )}
              {myMaps.length + participatingMaps.length + orgMaps.length === 0 && (
                <p className="text-sm text-muted-foreground" data-testid="home-kind-empty">{t(filtr === 'process' ? 'kindFilter.emptyProcesses' : 'kindFilter.emptyProjects')}</p>
              )}
              {myMaps.length > 0 && (
                <div>
                  <button onClick={() => toggleSection('my')} className="kb-tap-area w-full flex items-center justify-between mb-4 group">
                    <h2 className="font-heading text-sm font-semibold text-muted-foreground uppercase tracking-wide group-hover:text-foreground">
                      {sekce('myProjects')} <span className="normal-case font-normal">({myMaps.length})</span>
                    </h2>
                    {collapsedSections.my ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" />}
                  </button>
                  {!collapsedSections.my && (<>
                  <p className="text-xs text-muted-foreground -mt-3 mb-4">{sekce('myProjectsDesc')}</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {myMaps.map((m) => (
                      <MapCard
                        key={m.id}
                        map={m}
                        icon={Target}
                        meta={t('misc.goalsMeta', { count: countTasks(m.nodes) })}
                        onClick={() => navigate(`/map/${m.id}`)}
                        badges={
                          <div className="flex items-center gap-0.5">
                            {myOpenCount(m) > 0 && (
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-primary/10 text-primary text-xs font-medium" title={t('badges.myOpenTitle')}>
                                {t('badges.tasksCount', { count: myOpenCount(m) })}
                              </span>
                            )}
                            {!(m.shared_with?.length) && !m.team_access && !m.is_public && (
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-secondary text-muted-foreground text-xs font-medium" title={t('badges.private')}>
                                <ShieldCheck className="w-3.5 h-3.5" />
                              </span>
                            )}
                            {(m.shared_with?.length || 0) > 0 && (
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-accent text-accent-foreground text-xs font-medium" title={t('editor:share.sharedWith', { count: m.shared_with.length })}>
                                <Users className="w-3.5 h-3.5" />
                                {m.shared_with.length}
                              </span>
                            )}
                            {m.team_access && (
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-primary/10 text-primary text-xs font-medium" title={t('badges.teamAccess', { mode: m.team_access === 'edit' ? t('misc.accessEdit') : t('misc.accessRead') })}>
                                <Building2 className="w-3.5 h-3.5" />
                              </span>
                            )}
                            {m.is_public && (
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-green-50 text-green-700 dark:bg-green-950/60 dark:text-green-300 text-xs font-medium" title={t('badges.public')}>
                                <Eye className="w-3.5 h-3.5" />
                              </span>
                            )}
                          </div>
                        }
                        actions={
                          <>
                            {/* nejčastější akce vlevo: „v jaké fázi to je" na jeden klik */}
                            <button
                              onClick={(e) => { e.stopPropagation(); navigate(`/map/${m.id}?view=dashboard`); }}
                              className="kb-tap inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
                              title={t('mapCard.dashboardTitle')}
                            >
                              <BarChart3 className="w-4 h-4" /> {t('mapCard.dashboard')}
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); setShareMapId(m.id); }}
                              className="kb-tap inline-flex items-center justify-center w-7 h-7 rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
                              data-testid="home-share"
                              title={t('editor:toolbar.share')}
                              aria-label={t('editor:toolbar.share')}
                            >
                              <Share2 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); handleArchive(m.id); }}
                              className="kb-tap inline-flex items-center justify-center w-7 h-7 rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
                              title={t('editor:toasts.archiveAction')}
                              aria-label={t('editor:toasts.archiveAction')}
                              aria-busy={cardBusy === `archive-${m.id}`}
                            >
                              {/* no `disabled`: a click on a disabled button would fall through to the card and open the project */}
                              <BusyIcon busy={cardBusy === `archive-${m.id}`} icon={Archive} />
                            </button>
                            {/* koš úplně stranou (ml-auto) — co nejdál od Dashboardu */}
                            <button
                              onClick={(e) => { e.stopPropagation(); handleDelete(m.id); }}
                              className="kb-tap ml-auto inline-flex items-center justify-center w-7 h-7 rounded-md text-muted-foreground/60 hover:bg-destructive/10 hover:text-destructive transition-colors"
                              title={t('common:actions.delete')}
                              aria-label={t('common:actions.delete')}
                              aria-busy={cardBusy === `delete-${m.id}`}
                            >
                              <BusyIcon busy={cardBusy === `delete-${m.id}`} icon={Trash2} />
                            </button>
                          </>
                        }
                      />
                    ))}
                  </div>
                  </>)}
                </div>
              )}

              {participatingMaps.length > 0 && (
                <div>
                  <button onClick={() => toggleSection('participating')} className="kb-tap-area w-full flex items-center justify-between mb-4 group">
                    <h2 className="font-heading text-sm font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-2 group-hover:text-foreground">
                      <Users className="w-4 h-4" />
                      {t('sections.participating')} <span className="normal-case font-normal">({participatingMaps.length})</span>
                    </h2>
                    {collapsedSections.participating ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" />}
                  </button>
                  {!collapsedSections.participating && (<>
                  <p className="text-xs text-muted-foreground -mt-3 mb-4">{sekce(filtr === 'process' ? 'participatingProcessesDesc' : 'participatingDesc')}</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {participatingMaps.map((m) => {
                      const count = myOpenCount(m);
                      return (
                        <MapCard
                          key={m.id}
                          map={m}
                          icon={Users}
                          iconWrapClass="bg-accent"
                          iconClass="text-accent-foreground"
                          meta={`${t('misc.goalsMeta', { count: countTasks(m.nodes) })} · ${labelForEmail(orgMembers, m.created_by)}`}
                          onClick={() => navigate(`/map/${m.id}`)}
                          badges={count > 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-primary/10 text-primary text-xs font-medium" title={t('badges.myOpenTitle')}>
                              {t('badges.tasksCount', { count })}
                            </span>
                          ) : undefined}
                        />
                      );
                    })}
                  </div>
                  </>)}
                </div>
              )}

              {orgMaps.length > 0 && (
                <div>
                  <button onClick={() => toggleSection('org')} className="kb-tap-area w-full flex items-center justify-between mb-4 group">
                    <h2 className="font-heading text-sm font-semibold text-muted-foreground uppercase tracking-wide flex items-center gap-2 group-hover:text-foreground">
                      <Building2 className="w-4 h-4" />
                      {sekce('orgProjects')} <span className="normal-case font-normal">({orgMaps.length})</span>
                    </h2>
                    {collapsedSections.org ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" />}
                  </button>
                  {!collapsedSections.org && (<>
                  <p className="text-xs text-muted-foreground -mt-3 mb-4">{t('sections.orgProjectsDesc')}</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {orgMaps.map((m) => (
                      <MapCard
                        key={m.id}
                        map={m}
                        icon={Building2}
                        meta={`${t('misc.goalsMeta', { count: countTasks(m.nodes) })} · ${labelForEmail(orgMembers, m.created_by)}`}
                        onClick={() => navigate(`/map/${m.id}`)}
                        badges={<span className="text-xs text-muted-foreground">{m.team_access === 'edit' ? t('misc.accessEdit') : t('misc.accessRead')}</span>}
                      />
                    ))}
                  </div>
                  </>)}
                </div>
              )}

              {archivedCount > 0 && (
                <Button
                  variant="link"
                  className="kb-tap justify-start px-0 h-auto text-sm text-muted-foreground"
                  onClick={() => navigate('/archive')}
                >
                  <Archive className="w-4 h-4" /> {t('sections.archiveLink', { count: archivedCount })}
                </Button>
              )}
              </div>
            )}
          </>
        )}
      </div>
      </div>
      <ShareDialog
        open={!!shareMapId}
        mapId={shareMapId}
        onClose={() => setShareMapId(null)}
        orgMembers={orgMembers}
      />
      {mapCreationDialogs}
    </div>
  );
}