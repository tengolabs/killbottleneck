import { useState, useMemo, useCallback, Fragment } from 'react';
import { Link } from 'react-router-dom';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ChevronRight, Pencil, Plus, Map as MapIcon, Inbox } from 'lucide-react';
import { labelForEmail } from '@/lib/memberLabel';
import { accessOfMap } from '@/lib/people';
import { projectIcon, projectName } from '@/lib/projectColors';
import { cycleStatus } from '@/lib/statusMeta';
import { compareLocale } from '@/lib/locale';
import { useTranslation } from 'react-i18next';
import { nactiKlic, ulozKlic } from '@/lib/storageKeys';
import TaskTableContext from './table/TaskTableContext';
import NodeItemRow from './table/NodeItemRow';
import TaskRow from './table/TaskRow';
import BufferRow from './table/BufferRow';
import AppearancePopover from './table/AppearancePopover';
import { SortHead } from './table/RowBits';
import { RowWindow, WindowedRow } from './table/RowWindow';
import { useProcessRhythms } from '@/hooks/useProcessHealth';
import { projectLevel, stepPermissions, deniedReasonKey, DENIED_CLASS } from '@/lib/permissions';
import { useWriteLock } from '@/hooks/useWriteLock';
import { useBusy } from '@/hooks/useBusy';

const STATUS_ORDER = { todo: 0, in_progress: 1, done: 2 };
// The first rows of the table are full from the first render; the rest start light and turn full near the screen
// (table/RowWindow.jsx). About one tall screen of rows.
const EAGER_ROWS = 30;

// Průběžná osnova: řádek pro rychlé psaní cílů projektu (Enter = uložit a psát dál)
// denied = why I may not add here (the row stays in its place, greyed, and says why)
function QuickAddNodeRow({ onAdd, process = false, denied = '' }) {
  const { t } = useTranslation('tasks');
  const [val, setVal] = useState('');
  const [busy, run] = useBusy();
  const submit = () => {
    if (!val.trim()) return;
    run(async () => {
      try {
        await onAdd(val.trim());
        setVal('');
      } catch { /* toast řeší volající */ }
    });
  };
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={6} className="py-1">
        <div className="flex items-center gap-2 pl-2" title={denied || undefined}>
          <Plus className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          <input
            value={val}
            onChange={(e) => setVal(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            placeholder={t(process ? 'taskTable.quickAddPlaceholderProcess' : 'taskTable.quickAddPlaceholder')}
            disabled={busy || !!denied}
            title={denied || undefined}
            data-denied={denied ? 'addChild' : undefined}
            className={`flex-1 h-7 bg-transparent text-sm outline-none placeholder:text-muted-foreground/60 ${denied ? DENIED_CLASS : ''}`}
          />
        </div>
      </TableCell>
    </TableRow>
  );
}

// tasks = úkoly nejvyšší úrovně (už profiltrované), byParent = všechny podúkoly,
// nodeTrees = { mapId: [kořeny stromu uzlů] } — osnova projektu (editovatelná),
// bufferItems = nápady ze zásobníku (editovatelné, sekce na konci)
export default function TaskTable({ tasks, byParent, maps, members = [], nodeTrees = {}, bufferItems = [], meEmail, onEditAppearance, onSetProjectIcon, onEditProject, onSetNodeIcon, onEdit, onCycle, onDelete, onAssign, onOpenNode, onOpenTaskMap, onEditNodeItem, onCycleNodeItem, onAssignNodeItem, onAddChildNode, onQuickAddNode, onEditBuffer, onDeleteBuffer, onConvertBuffer, onStashTask, onStashNodeItem, onRowAction, onShareMap, onContactsChanged, commentCounts = {}, myWorkNodes = {} }) {
  const { t } = useTranslation('tasks');
  // what I may do in which project — one answer for the whole table (lib/permissions.js)
  const locked = useWriteLock();
  const levels = useMemo(() => Object.fromEntries((maps || []).map((m) => [m.id, projectLevel(m, { email: meEmail })])), [maps, meEmail]);
  // "My work" = the same rule as the map editor and the server (lib/nodePermissions.js, lib/myWorkNodes.js): I am the
  // step's assignee OR I have a task hung on it. myWorkNodes = { mapId: Set(nodeId) } from the page.
  const isMyWork = useCallback((mapId, nodeId) => !!nodeId && !!myWorkNodes[mapId]?.has(nodeId), [myWorkNodes]);
  const stepPerms = useCallback((mapId, mine, apex) => {
    const perms = stepPermissions({ level: levels[mapId] || 'none', mine: !!mine, locked, apex: !!apex });
    return { ...perms, level: levels[mapId] || 'none', locked, why: perms.reason ? t(`common:${deniedReasonKey(perms, locked)}`) : '' };
  }, [levels, locked, t]);
  const canEditMap = (m) => !!m && stepPerms(m.id, false).edit;
  const [expanded, setExpanded] = useState(() => new Set());
  const [collapsedNodes, setCollapsedNodes] = useState(() => new Set());
  const [collapsedSections, setCollapsedSections] = useState(() => {
    try {
      return new Set(JSON.parse(nactiKlic('kb-collapsed-projects') || '[]'));
    } catch {
      return new Set();
    }
  });
  const [sort, setSort] = useState({ key: 'created_date', dir: 'desc' });

  const toggleNodeCollapse = (id) => setCollapsedNodes((prev) => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });

  const toggleSection = (key) => setCollapsedSections((prev) => {
    const next = new Set(prev);
    next.has(key) ? next.delete(key) : next.add(key);
    ulozKlic('kb-collapsed-projects', JSON.stringify([...next]));
    return next;
  });

  const countNodes = (items) => items.reduce((a, n) => a + 1 + countNodes(n.children || []), 0);

  // Dedup uzel+úkol v počtu sekce: úkol pověšený na zobrazený uzel je jeho
  // detail — jednotku práce počítá uzel. Úkol s osiřelým/odfiltrovaným uzlem
  // se počítá samostatně.
  const collectNodeIds = (items, acc = new Set()) => {
    for (const n of items) { acc.add(n.node_id); collectNodeIds(n.children || [], acc); }
    return acc;
  };
  const sectionCount = (sec) => {
    const shown = collectNodeIds(sec.nodeRoots);
    return sec.tasks.filter((task) => !(task.node_id && shown.has(task.node_id))).length + countNodes(sec.nodeRoots);
  };

  // counts down over ONE render of the table, top to bottom (the sections are rendered in order)
  let eagerLeft = EAGER_ROWS;
  const renderNodeRows = (items, depth) => items.flatMap((n) => [
    <WindowedRow key={n.id} eager={eagerLeft-- > 0}>
      {(light, ref) => (
        <NodeItemRow
          light={light}
          rowRef={ref}
          item={n}
          depth={depth}
          hasChildren={(n.children || []).length > 0}
          collapsed={collapsedNodes.has(n.id)}
          onToggleCollapse={toggleNodeCollapse}
        />
      )}
    </WindowedRow>,
    ...(!collapsedNodes.has(n.id) ? renderNodeRows(n.children || [], depth + 1) : []),
  ]);

  const mapById = useMemo(() => Object.fromEntries(maps.map((m) => [m.id, m])), [maps]);

  const nodeLabel = (task) => {
    if (!task.node_id) return <span className="text-xs text-muted-foreground">—</span>;
    const map = mapById[task.map_id];
    const node = (map?.nodes || []).find((n) => n.id === task.node_id);
    if (!node) {
      return <span className="text-xs text-red-600 dark:text-red-400">{t('taskTable.nodeDeleted')}</span>;
    }
    return (
      <Link
        to={`/map/${task.map_id}?node=${task.node_id}`}
        onClick={(e) => e.stopPropagation()}
        className="text-xs text-muted-foreground line-clamp-1 hover:text-primary hover:underline"
        title={t('taskTable.openNodeInMap')}
      >
        {node.data?.title || node.data?.apexText || t('common:misc.untitled')}
      </Link>
    );
  };

  const toggle = (id) => setExpanded((prev) => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });

  // ascending → descending → back to the order of the map (the third click on the same header)
  const sortBy = (key) => setSort((s) => (s.key !== key ? { key, dir: 'asc' }
    : s.dir === 'asc' ? { key, dir: 'desc' } : { key: 'created_date', dir: 'desc' }));

  // cache popisků pro řazení (plní se líně, resetuje se změnou members)
  const labelCacheMap = useMemo(() => new Map(), [members]);
  const labelCache = (em) => {
    if (!em) return '';
    let v = labelCacheMap.get(em);
    if (v === undefined) { v = labelForEmail(members, em); labelCacheMap.set(em, v); }
    return v;
  };

  const cmp = (a, b) => {
    const dir = sort.dir === 'asc' ? 1 : -1;
    switch (sort.key) {
      case 'title': return dir * compareLocale(a.title || '', b.title || '');
      case 'status': return dir * ((STATUS_ORDER[a.status] ?? 0) - (STATUS_ORDER[b.status] ?? 0));
      // řadí se podle zobrazeného JMÉNA (externí kontakt by se jinak řadil podle
      // pseudo-e-mailu); labely předpočítané — find v komparátoru byl O(n·log n·m)
      case 'assignee': return dir * compareLocale(labelCache(a.assignee_email) || '￿', labelCache(b.assignee_email) || '￿');
      case 'deadline': return dir * (a.deadline || '9999').localeCompare(b.deadline || '9999');
      default: return dir * ((a.created_date || '') < (b.created_date || '') ? -1 : 1);
    }
  };

  // seskupení podle mapy; volné úkoly na konec jako „Bez mapy"
  const sections = useMemo(() => {
    const groups = {};
    const grp = (k) => (groups[k] = groups[k] || { tasks: [], nodeRoots: [] });
    for (const task of tasks) grp(task.map_id || '').tasks.push(task);
    for (const [mapId, roots] of Object.entries(nodeTrees)) grp(mapId).nodeRoots = roots;
    const keys = Object.keys(groups).sort((a, b) => {
      if (!a) return 1;
      if (!b) return -1;
      return compareLocale(mapById[a]?.title || '', mapById[b]?.title || '');
    });
    // Node rows ARE the table since "a node is a task" — the clickable headers sorted only the
    // residual `tasks` records, so a click turned the arrow and nothing else (code analysis 4,
    // F3-03). Siblings are sorted on every level of the outline (a child stays under its
    // parent); until a header is clicked the order of the map is kept. Copies only — the trees
    // belong to the hook.
    const sortNodes = (list) => (sort.key === 'created_date' ? list
      : [...list].sort(cmp).map((n) => ({ ...n, children: sortNodes(n.children || []) })));
    return keys.map((k) => ({
      mapId: k,
      map: mapById[k],
      tasks: [...groups[k].tasks].sort(cmp),
      nodeRoots: sortNodes(groups[k].nodeRoots),
    }));
  }, [tasks, nodeTrees, mapById, sort, members]);

  // Handlery a sdílená data pro řádky (F3-07) — dřív 18 props prodrátovaných
  // přes NodeItemRow/TaskRow/BufferRow. Obal onCycle (cycleStatus) je tentýž,
  // jaký dřív dostával každý TaskRow inline.
  const rhythms = useProcessRhythms(maps);
  const accessOf = useCallback((mapId) => accessOfMap(mapById[mapId]), [mapById]);
  const tableCtx = useMemo(() => ({
    members,
    meEmail,
    commentCounts,
    // the project a row's work is in → the person picker asks before work goes to somebody without access
    accessOf, onShareMap, onContactsChanged,
    node: {
      onEdit: onEditNodeItem,
      onCycle: onCycleNodeItem,
      onAssign: onAssignNodeItem,
      onAddChild: onAddChildNode,
      onOpen: onOpenNode,
      onSetIcon: onSetNodeIcon,
      onStash: onStashNodeItem,
    },
    task: {
      onEdit,
      onCycle: (changed) => onCycle(changed, cycleStatus(changed.status)),
      onDelete,
      onAssign,
      onOpenMap: onOpenTaskMap,
      onStash: onStashTask,
    },
    buffer: { onEdit: onEditBuffer, onDelete: onDeleteBuffer, onConvert: onConvertBuffer },
    project: { onEditAppearance, onSetProjectIcon },
    onRowAction,
    rhythms,
    stepPerms,
    isMyWork,
  }), [accessOf, onShareMap, onContactsChanged, stepPerms, isMyWork, rhythms, members, meEmail, commentCounts, onEditNodeItem, onCycleNodeItem, onAssignNodeItem, onAddChildNode, onOpenNode, onSetNodeIcon, onStashNodeItem, onEdit, onCycle, onDelete, onAssign, onOpenTaskMap, onStashTask, onEditBuffer, onDeleteBuffer, onConvertBuffer, onEditAppearance, onSetProjectIcon, onRowAction]);

  if (tasks.length === 0 && Object.keys(nodeTrees).length === 0 && bufferItems.length === 0) {
    return (
      <div className="text-center py-16 text-sm text-muted-foreground">
        {t('taskTable.emptyFiltered')}
      </div>
    );
  }

  return (
    <TaskTableContext.Provider value={tableCtx}>
    <RowWindow className="rounded-xl border kb-card overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <SortHead label={t('taskTable.colStatus')} sortKey="status" className="w-[110px]" sort={sort} onSort={sortBy} />
            <SortHead label={t('taskTable.colTask')} sortKey="title" sort={sort} onSort={sortBy} />
            <TableHead className="hidden md:table-cell">{t('taskTable.colNode')}</TableHead>
            <SortHead label={t('taskTable.colAssignee')} sortKey="assignee" className="w-[90px]" sort={sort} onSort={sortBy} />
            <SortHead label={t('taskTable.colDeadline')} sortKey="deadline" className="w-[110px]" sort={sort} onSort={sortBy} />
            <TableHead className="w-[110px]" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {sections.map((sec, si) => (
            <Fragment key={sec.mapId || 'none'}>
              {si > 0 && (
                <tr aria-hidden="true" className="h-3 bg-transparent hover:bg-transparent">
                  <td colSpan={6} className="p-0" />
                </tr>
              )}
              <TableRow
                className="border-t-2 border-primary/40 bg-secondary hover:bg-secondary cursor-pointer"
                style={sec.map?.color ? { backgroundColor: `${sec.map.color}30`, borderTopColor: sec.map.color } : undefined}
                onClick={() => toggleSection(sec.mapId)}
              >
                <TableCell colSpan={6} className="py-2.5 border-l-4 border-l-primary" style={{ borderLeftColor: sec.map?.color || undefined }}>
                  <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                    <button
                      onClick={(e) => { e.stopPropagation(); toggleSection(sec.mapId); }}
                      className="shrink-0 text-muted-foreground hover:text-foreground"
                      title={collapsedSections.has(sec.mapId) ? t('taskTable.expandProject') : t('taskTable.collapseProject')}
                    >
                      <ChevronRight className={`w-4 h-4 transition-transform ${collapsedSections.has(sec.mapId) ? '' : 'rotate-90'}`} />
                    </button>
                    {sec.map && projectIcon(sec.map) ? (
                      <span className="text-base leading-none shrink-0">{projectIcon(sec.map)}</span>
                    ) : (
                      <MapIcon className="w-4 h-4 text-primary shrink-0" style={{ color: sec.map?.color || undefined }} />
                    )}
                    {sec.map ? (
                      <Link to={`/map/${sec.mapId}`} className="hover:text-primary hover:underline" onClick={(e) => e.stopPropagation()}>
                        {projectName(sec.map) || t('common:misc.untitled')}
                      </Link>
                    ) : (
                      t('taskTable.noMapSection')
                    )}
                    {sec.map?.kind === 'process' && (
                      <span className="text-3xs font-medium px-1.5 py-0.5 rounded-full bg-primary/10 text-primary shrink-0" data-testid="task-section-process">🔁 {t('taskTable.processBadge')}</span>
                    )}
                    <span className="text-xs font-normal text-muted-foreground tabular-nums px-1.5 py-0.5 rounded-full bg-background/70">
                      {sectionCount(sec)}
                    </span>
                    {sec.map && canEditMap(sec.map) && (
                      <span className="inline-flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                        {onEditProject && (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); onEditProject(sec.map); }}
                            title={t('taskTable.editApexTitle')}
                            className="shrink-0 text-muted-foreground hover:text-primary opacity-60 hover:opacity-100 transition-all"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {onEditAppearance && <AppearancePopover map={sec.map} />}
                      </span>
                    )}
                  </span>
                </TableCell>
              </TableRow>
              {!collapsedSections.has(sec.mapId) && (
                <Fragment>
              {renderNodeRows(sec.nodeRoots, 0)}
              {sec.mapId && onQuickAddNode && (
                <QuickAddNodeRow process={sec.map?.kind === 'process'} onAdd={(title) => onQuickAddNode(sec.mapId, title)}
                  denied={stepPerms(sec.mapId, false, true).addChild ? '' : stepPerms(sec.mapId, !!meEmail).why} />
              )}
              {sec.tasks.map((task) => (
                <Fragment key={task.id}>
                  <TaskRow
                    task={task}
                    subCount={(byParent[task.id] || []).length}
                    expanded={expanded.has(task.id)}
                    onToggle={toggle}
                    nodeLabel={nodeLabel(task)}
                    canDelete={task.created_by === meEmail || mapById[task.map_id]?.created_by === meEmail}
                  />
                  {expanded.has(task.id) && [...(byParent[task.id] || [])].sort(cmp).map((s) => (
                    <TaskRow
                      key={s.id}
                      task={s}
                      sub
                      nodeLabel={nodeLabel(s)}
                      canDelete={s.created_by === meEmail || mapById[s.map_id]?.created_by === meEmail}
                    />
                  ))}
                </Fragment>
              ))}
                </Fragment>
              )}
            </Fragment>
          ))}
          {bufferItems.length > 0 && (
            <Fragment>
              {sections.length > 0 && (
                <tr aria-hidden="true" className="h-3 bg-transparent hover:bg-transparent">
                  <td colSpan={6} className="p-0" />
                </tr>
              )}
              <TableRow className="border-t-2 border-primary/40 bg-secondary hover:bg-secondary">
                <TableCell colSpan={6} className="py-2.5 border-l-4 border-l-muted-foreground/40">
                  <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                    <Inbox className="w-4 h-4 text-muted-foreground shrink-0" />
                    {t('taskTable.bufferSection')}
                    <span className="text-xs font-normal text-muted-foreground tabular-nums px-1.5 py-0.5 rounded-full bg-background/70">
                      {bufferItems.length}
                    </span>
                  </span>
                </TableCell>
              </TableRow>
              {bufferItems.map((b) => (
                <BufferRow key={b.id} item={b} />
              ))}
            </Fragment>
          )}
        </TableBody>
      </Table>
    </RowWindow>
    </TaskTableContext.Provider>
  );
}
