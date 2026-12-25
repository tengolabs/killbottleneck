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
import { compareLocale } from '@/lib/locale';
import { useTranslation } from 'react-i18next';
import { nactiKlic, ulozKlic } from '@/lib/storageKeys';
import TaskTableContext from './table/TaskTableContext';
import NodeItemRow from './table/NodeItemRow';
import BufferRow from './table/BufferRow';
import AppearancePopover from './table/AppearancePopover';
import { SortHead } from './table/RowBits';
import { RowWindow, WindowedRow } from './table/RowWindow';
import { useProcessRhythms } from '@/hooks/useProcessHealth';
import { DENIED_CLASS } from '@/lib/permissions';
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
      <TableCell colSpan={5} className="py-1">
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

// nodeTrees = { mapId: [kořeny stromu uzlů] } — osnova projektu (editovatelná, už profiltrovaná),
// bufferItems = nápady ze zásobníku (editovatelné, sekce na konci),
// permsOf(mapId, assignee, apex) = what I may do with a step of that project and why not (pages/Tasks.jsx)
export default function TaskTable({ maps, members = [], nodeTrees = {}, bufferItems = [], meEmail, onEditAppearance, onSetProjectIcon, onEditProject, onSetNodeIcon, onOpenNode, onEditNodeItem, onCycleNodeItem, onAssignNodeItem, onAddChildNode, onQuickAddNode, onEditBuffer, onDeleteBuffer, onConvertBuffer, onStashNodeItem, onRowAction, onShareMap, onContactsChanged, permsOf }) {
  const { t } = useTranslation('tasks');
  const canEditMap = (m) => !!m && permsOf(m.id).edit;
  const [collapsedNodes, setCollapsedNodes] = useState(() => new Set());
  const [collapsedSections, setCollapsedSections] = useState(() => {
    try {
      return new Set(JSON.parse(nactiKlic('kb-collapsed-projects') || '[]'));
    } catch {
      return new Set();
    }
  });
  const [sort, setSort] = useState({ key: '', dir: 'asc' }); // no key = the order of the map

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

  // ascending → descending → back to the order of the map (the third click on the same header)
  const sortBy = (key) => setSort((s) => (s.key !== key ? { key, dir: 'asc' }
    : s.dir === 'asc' ? { key, dir: 'desc' } : { key: '', dir: 'asc' }));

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
      default: return dir * (a.deadline || '9999').localeCompare(b.deadline || '9999');
    }
  };

  // One section per project, by the project's name. The siblings are sorted on every level of the
  // outline (a child stays under its parent); until a header is clicked the order of the map is
  // kept. Copies only — the trees belong to the hook.
  const sections = useMemo(() => {
    const sortNodes = (list) => (!sort.key ? list
      : [...list].sort(cmp).map((n) => ({ ...n, children: sortNodes(n.children) })));
    return Object.keys(nodeTrees)
      .sort((a, b) => compareLocale(mapById[a]?.title || '', mapById[b]?.title || ''))
      .map((mapId) => ({ mapId, map: mapById[mapId], nodeRoots: sortNodes(nodeTrees[mapId]) }));
  }, [nodeTrees, mapById, sort, members]);

  // Handlery a sdílená data pro řádky (F3-07) — dřív props prodrátované přes řádky.
  const rhythms = useProcessRhythms(maps);
  const accessOf = useCallback((mapId) => accessOfMap(mapById[mapId]), [mapById]);
  const tableCtx = useMemo(() => ({
    members,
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
    buffer: { onEdit: onEditBuffer, onDelete: onDeleteBuffer, onConvert: onConvertBuffer },
    project: { onEditAppearance, onSetProjectIcon },
    onRowAction,
    rhythms,
    permsOf,
  }), [accessOf, onShareMap, onContactsChanged, permsOf, rhythms, members, onEditNodeItem, onCycleNodeItem, onAssignNodeItem, onAddChildNode, onOpenNode, onSetNodeIcon, onStashNodeItem, onEditBuffer, onDeleteBuffer, onConvertBuffer, onEditAppearance, onSetProjectIcon, onRowAction]);

  if (Object.keys(nodeTrees).length === 0 && bufferItems.length === 0) {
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
            <SortHead label={t('taskTable.colAssignee')} sortKey="assignee" className="w-[90px]" sort={sort} onSort={sortBy} />
            <SortHead label={t('taskTable.colDeadline')} sortKey="deadline" className="w-[110px]" sort={sort} onSort={sortBy} />
            <TableHead className="w-[110px]" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {sections.map((sec, si) => (
            <Fragment key={sec.mapId}>
              {si > 0 && (
                <tr aria-hidden="true" className="h-3 bg-transparent hover:bg-transparent">
                  <td colSpan={5} className="p-0" />
                </tr>
              )}
              <TableRow
                className="border-t-2 border-primary/40 bg-secondary hover:bg-secondary cursor-pointer"
                style={sec.map?.color ? { backgroundColor: `${sec.map.color}30`, borderTopColor: sec.map.color } : undefined}
                onClick={() => toggleSection(sec.mapId)}
              >
                <TableCell colSpan={5} className="py-2.5 border-l-4 border-l-primary" style={{ borderLeftColor: sec.map?.color || undefined }}>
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
                    <Link to={`/map/${sec.mapId}`} className="hover:text-primary hover:underline" onClick={(e) => e.stopPropagation()}>
                      {projectName(sec.map) || t('common:misc.untitled')}
                    </Link>
                    {sec.map?.kind === 'process' && (
                      <span className="text-3xs font-medium px-1.5 py-0.5 rounded-full bg-primary/10 text-primary shrink-0" data-testid="task-section-process">🔁 {t('taskTable.processBadge')}</span>
                    )}
                    <span className="text-xs font-normal text-muted-foreground tabular-nums px-1.5 py-0.5 rounded-full bg-background/70">
                      {countNodes(sec.nodeRoots)}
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
              {onQuickAddNode && (
                <QuickAddNodeRow process={sec.map?.kind === 'process'} onAdd={(title) => onQuickAddNode(sec.mapId, title)}
                  denied={permsOf(sec.mapId, '', true).addChild ? '' : permsOf(sec.mapId, meEmail).why} />
              )}
                </Fragment>
              )}
            </Fragment>
          ))}
          {bufferItems.length > 0 && (
            <Fragment>
              {sections.length > 0 && (
                <tr aria-hidden="true" className="h-3 bg-transparent hover:bg-transparent">
                  <td colSpan={5} className="p-0" />
                </tr>
              )}
              <TableRow className="border-t-2 border-primary/40 bg-secondary hover:bg-secondary">
                <TableCell colSpan={5} className="py-2.5 border-l-4 border-l-muted-foreground/40">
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
