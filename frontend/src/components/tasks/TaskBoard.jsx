import { useState, useMemo, useCallback } from 'react';
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  pointerWithin,
  useDraggable,
  useDroppable,
} from '@dnd-kit/core';
import { Calendar, Map as MapIcon, ListChecks, MessageSquare, Target, CalendarCheck, Handshake } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { STATUSES } from '@/lib/statusMeta';
import { useDndAccessibility } from '@/lib/dndAccessibility';
import { labelForEmail, isFormerMember } from '@/lib/memberLabel';
import FormerMemberBadge from '@/components/shared/FormerMemberBadge';
import { isExternalOwner } from '@/lib/externalContacts';
import { getDeadlineStatus, formatDeadline, getInitials } from '@/lib/nodeMeta';
import { planState } from '@/lib/taskActions';

const deadlineClass = (task) => {
  const st = getDeadlineStatus(task.deadline, task.status);
  if (st === 'overdue') return 'text-red-600 dark:text-red-400';
  if (st === 'upcoming') return 'text-orange-600 dark:text-orange-400';
  return 'text-muted-foreground';
};

// pořadí ve sloupci: sort_order vzestupně, bez sort_order na konec dle vzniku
const orderCmp = (a, b) =>
  (a.sort_order || Number.MAX_SAFE_INTEGER) - (b.sort_order || Number.MAX_SAFE_INTEGER)
  || ((a.created_date || '') < (b.created_date || '') ? -1 : 1);

// Node cards of one column: the dated ones first, the undated ones last (each group keeps the order
// of the map). `nodes` = both groups, for the counter in the column header.
const splitByDeadline = (nodes) => {
  const dated = nodes.filter((n) => n.deadline);
  const undated = nodes.filter((n) => !n.deadline);
  return { nodes, dated, undated };
};

// Kolečko řešitele. EXTERNÍ kontakt vypadá jinak než člen (Richard 21. 8. 2026):
// plné kolečko budí dojem, že „na tom někdo dělá" — externímu nikdy nic nechodí.
// Kroužek s iniciálami nestačil (klik-test) → celý štítek se jménem a „externě".
function AssigneeDot({ email, labelOf, isFormer }) {
  const { t } = useTranslation('nav');
  const label = labelOf ? labelOf(email) : email;
  if (isExternalOwner(email)) {
    return (
      <span
        className="inline-flex items-center gap-1 text-3xs font-medium px-1.5 py-0.5 rounded border border-dashed border-amber-600/70 bg-amber-500/15 text-amber-700 dark:text-amber-400 max-w-[9rem]"
        title={t('externalContacts.cardHint', { name: label })}
      >
        <Handshake className="w-2.5 h-2.5 shrink-0" />
        <span className="truncate">{t('externalContacts.cardBadge', { name: label })}</span>
      </span>
    );
  }
  if (isFormer && isFormer(email)) return <FormerMemberBadge email={email} className="max-w-[9rem]" />;
  return (
    <span
      className="w-5 h-5 rounded-full bg-primary/20 text-primary text-4xs font-bold inline-flex items-center justify-center"
      title={label}
    >
      {getInitials(label)}
    </span>
  );
}

function TaskCard({ task, mapTitle, subStats, commentCount, onEdit, labelOf, isFormer }) {
  const { t: tt } = useTranslation('tasks');
  return (
    <div
      onClick={() => onEdit?.(task)}
      data-testid="board-card"
      className="rounded-lg border p-3 kb-card kb-card-hover cursor-pointer"
    >
      <p className={`text-sm font-medium ${task.status === 'done' ? 'line-through opacity-50' : ''}`}>
        {task.title}
      </p>
      {/* Jen ZNAČKA připnutí. Akce tu nejsou vědomě: celá karta je úchyt pro
          přetahování (dnd-kit listeners), takže tlačítko uvnitř by soupeřilo
          se startem tažení. Plánovat se dá v tabulce a v „Můj den". */}
      {planState(task.planned_on) && (
        <span className="mt-1 inline-flex items-center gap-0.5 text-3xs font-semibold px-1.5 py-0.5 rounded-full bg-primary/10 text-primary">
          <CalendarCheck className="w-2.5 h-2.5" />{tt('common:rowActions.plannedBadge')}
        </span>
      )}
      {(mapTitle || subStats || commentCount > 0) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          {mapTitle && (
            <span className="inline-flex items-center gap-1 text-3xs text-muted-foreground min-w-0">
              <MapIcon className="w-3 h-3 shrink-0" />
              <span className="truncate max-w-[140px]">{mapTitle}</span>
            </span>
          )}
          {subStats && (
            <span className="inline-flex items-center gap-1 text-3xs text-muted-foreground tabular-nums">
              <ListChecks className="w-3 h-3" /> {subStats.done}/{subStats.total}
            </span>
          )}
          {commentCount > 0 && (
            <span className="inline-flex items-center gap-1 text-3xs text-muted-foreground tabular-nums">
              <MessageSquare className="w-3 h-3" /> {commentCount}
            </span>
          )}
        </div>
      )}
      {(task.deadline || task.assignee_email) && (
        <div className="mt-2 flex items-center justify-between">
          {task.deadline ? (
            <span className={`inline-flex items-center gap-1 text-3xs ${deadlineClass(task)}`}>
              <Calendar className="w-3 h-3" /> {formatDeadline(task.deadline)}
            </span>
          ) : <span />}
          {task.assignee_email && <AssigneeDot email={task.assignee_email} labelOf={labelOf} isFormer={isFormer} />}
        </div>
      )}
    </div>
  );
}

// obal karty: draggable (celá karta) + droppable (drop před tuto kartu)
function DraggableTaskCard({ task, children }) {
  const { attributes, listeners, setNodeRef: setDragRef, isDragging } = useDraggable({ id: task.id, data: { title: task.title } });
  const { setNodeRef: setDropRef } = useDroppable({ id: `before:${task.id}` });
  return (
    <div
      ref={(el) => { setDragRef(el); setDropRef(el); }}
      {...attributes}
      {...listeners}
      style={{ touchAction: 'manipulation' }}
      className={isDragging ? 'opacity-30' : ''}
    >
      {children}
    </div>
  );
}

// karta odvozená z uzlu mapy — nejde přetahovat (stav se mění v mapě)
function NodeCard({ item, mapTitle, onOpenNode, labelOf, isFormer }) {
  const { t } = useTranslation('tasks');
  return (
    <div
      onClick={() => onOpenNode(item)}
      title={t('board.nodeCardTitle')}
      data-testid="board-card"
      data-deadline={item.deadline || ''}
      data-assignee={item.assignee_email || ''}
      className="rounded-lg border border-dashed bg-secondary/30 p-3 cursor-pointer hover:border-primary/50 transition-all"
    >
      <div className="flex items-start gap-1.5">
        <Target className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
        <p className={`text-sm font-medium ${item.status === 'done' ? 'line-through opacity-50' : ''}`}>
          {item.title}
        </p>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-3xs font-medium px-1.5 py-0.5 rounded-full bg-primary/10 text-primary">{t('board.nodeBadge')}</span>
        {mapTitle && (
          <span className="inline-flex items-center gap-1 text-3xs text-muted-foreground min-w-0">
            <MapIcon className="w-3 h-3 shrink-0" />
            <span className="truncate max-w-[140px]">{mapTitle}</span>
          </span>
        )}
      </div>
      {(item.deadline || item.assignee_email) && (
        <div className="mt-2 flex items-center justify-between">
          {item.deadline ? (
            <span className={`inline-flex items-center gap-1 text-3xs ${deadlineClass(item)}`}>
              <Calendar className="w-3 h-3" /> {formatDeadline(item.deadline)}
            </span>
          ) : <span />}
          {item.assignee_email && <AssigneeDot email={item.assignee_email} labelOf={labelOf} isFormer={isFormer} />}
        </div>
      )}
    </div>
  );
}

function Column({ col, highlighted, children }) {
  const { setNodeRef } = useDroppable({ id: `col:${col.value}` });
  return (
    <div
      ref={setNodeRef}
      data-testid={`board-col-${col.value}`}
      className={`rounded-xl border bg-secondary/30 p-3 min-h-[200px] transition-colors ${
        highlighted ? 'border-primary/60 bg-primary/5' : ''
      }`}
    >
      <div className="flex items-center gap-2 mb-3 px-1">
        <span className={`w-2 h-2 rounded-full ${col.dot}`} />
        <h3 className="text-sm font-semibold">{col.label}</h3>
        <span className="text-xs text-muted-foreground tabular-nums" data-testid="board-col-count">{col.tasks.length + col.nodes.length}</span>
      </div>
      <div className="space-y-2">{children}</div>
    </div>
  );
}

// tasks = top-level tasks (already filtered); subtasks only as a counter on the card;
// nodeItems = the nodes that match the filters themselves, dated or not (read-only cards) — the rows of
// the table without the parent rows it keeps only as the context of the outline.
// Order in a column: dated node cards (order of the map), task cards (manual order), undated node cards.
// DnD přes dnd-kit: myš (od 6 px) i dotyk (podržení 250 ms — krátký tap = otevřít,
// scroll prstem zůstává volný).
export default function TaskBoard({ tasks, byParent, maps, nodeItems = [], members = [], onEdit, onUpdate, onOpenNode, commentCounts = {} }) {
  const { t } = useTranslation('tasks');
  const [activeId, setActiveId] = useState(null);
  const [overCol, setOverCol] = useState(null);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } })
  );

  const mapById = useMemo(() => Object.fromEntries(maps.map((m) => [m.id, m])), [maps]);
  // jméno místo e-mailu (a jméno kontaktu místo pseudo-e-mailu externího řešitele)
  const labelOf = useMemo(() => (em) => labelForEmail(members, em), [members]);
  const isFormer = useMemo(() => (em) => isFormerMember(members, em), [members]);

  const columns = useMemo(
    () => STATUSES.map((s) => ({
      ...s,
      tasks: tasks.filter((task) => task.status === s.value).sort(orderCmp),
      ...splitByDeadline(nodeItems.filter((n) => n.status === s.value)),
    })),
    [tasks, nodeItems]
  );

  const colOfTask = (taskId) => columns.find((c) => c.tasks.some((task) => task.id === taskId));

  // screen reader: a drop target in words (a column, or "before the task …")
  const { t: tc } = useTranslation('common');
  const describeTarget = useCallback((over) => {
    const id = String(over.id);
    if (id.startsWith('col:')) { const c = STATUSES.find((s) => s.value === id.slice(4)); return c ? tc('dnd.column', { name: c.label }) : ''; }
    if (id.startsWith('before:')) { const tk = tasks.find((it) => it.id === id.slice(7)); return tk ? tc('dnd.beforeTask', { name: tk.title }) : ''; }
    return '';
  }, [tasks, tc]);
  const accessibility = useDndAccessibility(describeTarget);

  // id droppablu → sloupec, nad kterým se vznáší (kvůli zvýraznění)
  const resolveOverCol = (overId) => {
    if (!overId) return null;
    if (String(overId).startsWith('col:')) return String(overId).slice(4);
    if (String(overId).startsWith('before:')) return colOfTask(String(overId).slice(7))?.value || null;
    return null;
  };

  // drop na sloupec = změna stavu (na konec); drop na kartu = zařazení před ni
  const handleDragEnd = ({ active, over }) => {
    setActiveId(null);
    setOverCol(null);
    if (!over) return;
    const taskId = active.id;
    const task = tasks.find((it) => it.id === taskId);
    if (!task) return;

    let col, beforeTask = null;
    if (String(over.id).startsWith('before:')) {
      const beforeId = String(over.id).slice(7);
      if (beforeId === taskId) return;
      col = colOfTask(beforeId);
      beforeTask = col?.tasks.find((it) => it.id === beforeId) || null;
    } else if (String(over.id).startsWith('col:')) {
      col = columns.find((c) => c.value === String(over.id).slice(4));
    }
    if (!col) return;

    const colTasks = col.tasks.filter((it) => it.id !== taskId);
    let sortOrder;
    if (!beforeTask) {
      const last = colTasks[colTasks.length - 1];
      sortOrder = last ? (last.sort_order || 0) + 1000 : 1000;
    } else {
      const idx = colTasks.findIndex((it) => it.id === beforeTask.id);
      const prev = idx > 0 ? colTasks[idx - 1] : null;
      const nextOrder = beforeTask.sort_order || 0;
      // průměr sousedů; před první kartou půlka její hodnoty
      sortOrder = prev ? ((prev.sort_order || 0) + nextOrder) / 2 : nextOrder / 2;
    }
    const patch = { sort_order: sortOrder };
    if (task.status !== col.value) patch.status = col.value;
    onUpdate(taskId, patch);
  };

  const subStats = (task) => {
    const subs = byParent[task.id] || [];
    if (subs.length === 0) return null;
    return { total: subs.length, done: subs.filter((s) => s.status === 'done').length };
  };

  const nodeCard = (n) => (
    <NodeCard key={n.id} item={n} mapTitle={mapById[n.map_id]?.title || ''} onOpenNode={onOpenNode} labelOf={labelOf} isFormer={isFormer} />
  );

  const activeTask = activeId ? tasks.find((task) => task.id === activeId) : null;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      accessibility={accessibility}
      onDragStart={({ active }) => setActiveId(active.id)}
      onDragOver={({ over }) => setOverCol(resolveOverCol(over?.id))}
      onDragCancel={() => { setActiveId(null); setOverCol(null); }}
      onDragEnd={handleDragEnd}
    >
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-start">
        {columns.map((col) => (
          <Column key={col.value} col={col} highlighted={overCol === col.value}>
            {col.dated.map(nodeCard)}
            {col.tasks.map((task) => (
              <DraggableTaskCard key={task.id} task={task}>
                <TaskCard
                  task={task}
                  mapTitle={task.map_id ? (mapById[task.map_id]?.title || '') : ''}
                  subStats={subStats(task)}
                  commentCount={commentCounts[task.id] || 0}
                  onEdit={onEdit}
                  labelOf={labelOf} isFormer={isFormer}
                />
              </DraggableTaskCard>
            ))}
            {col.undated.map(nodeCard)}
            {col.tasks.length === 0 && col.nodes.length === 0 && (
              <p className="text-xs text-muted-foreground text-center py-6" data-testid="board-col-empty">{t('board.emptyColumn')}</p>
            )}
          </Column>
        ))}
      </div>
      <DragOverlay dropAnimation={null}>
        {activeTask && (
          <div className="rotate-2 shadow-xl">
            <TaskCard
              task={activeTask}
              mapTitle={activeTask.map_id ? (mapById[activeTask.map_id]?.title || '') : ''}
              subStats={subStats(activeTask)}
              commentCount={commentCounts[activeTask.id] || 0}
              labelOf={labelOf} isFormer={isFormer}
            />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
