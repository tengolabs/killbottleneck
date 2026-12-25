import { memo, useState, useMemo, useCallback, useRef } from 'react';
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
import { Calendar, Map as MapIcon, Target, Handshake } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { STATUSES, statusConfig } from '@/lib/statusMeta';
import { useDndAccessibility } from '@/lib/dndAccessibility';
import { useMedia } from '@/lib/useMedia';
import { labelForEmail, isFormerMember } from '@/lib/memberLabel';
import FormerMemberBadge from '@/components/shared/FormerMemberBadge';
import { isExternalOwner } from '@/lib/externalContacts';
import { getDeadlineStatus, formatDeadline, getInitials } from '@/lib/nodeMeta';
import { deniedTitle } from '@/lib/permissions';
import { compareLocale } from '@/lib/locale';
import { toast } from '@/components/ui/use-toast';
import { dismissUndo } from '@/lib/undoNotice';

const deadlineClass = (task) => {
  const st = getDeadlineStatus(task.deadline, task.status);
  if (st === 'overdue') return 'text-red-600 dark:text-red-400';
  if (st === 'upcoming') return 'text-orange-600 dark:text-orange-400';
  return 'text-muted-foreground';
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

// What a card looks like — the same in a column and while it is carried (`lifted`). Kept apart from the handle around it and
// memoised: dnd-kit renders every handle again when a card is lifted or comes over another column, and with a thousand
// cards drawing their insides each time made the card stick for a quarter of a second.
const CardFace = memo(function CardFace({ item, mapTitle, labelOf, isFormer, lifted = false }) {
  const { t } = useTranslation('tasks');
  return (
    <div
      data-testid={lifted ? 'board-lifted' : 'board-card'}
      data-deadline={item.deadline || ''}
      data-assignee={item.assignee_email || ''}
      className={`rounded-lg border border-dashed p-3 transition-all ${lifted ? 'bg-card shadow-xl rotate-2 cursor-grabbing' : 'bg-secondary/30 cursor-pointer hover:border-primary/50'}`}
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
});

// The whole card is the handle (no buttons inside, they would compete with the start of a drag): the mouse lifts it after
// 6 px, a finger after holding it for 250 ms; a press or a short tap opens the task and a swipe scrolls the page.
// `why` = the reason I may not change the status of this one, '' when I may.
const StepCard = memo(function StepCard({ item, mapTitle, why, onOpen, labelOf, isFormer }) {
  const { t } = useTranslation('tasks');
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: item.id, data: { title: item.title, denied: why } });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      aria-roledescription={why ? undefined : t('common:dnd.role')}
      aria-describedby={why ? undefined : attributes['aria-describedby']}
      title={why ? deniedTitle(t('taskTable.openTask'), why) : t('taskTable.openTask')}
      onClick={() => onOpen(item)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(item); } }}
      style={{ touchAction: 'manipulation' }}
      className={`rounded-lg select-none ${isDragging && !why ? 'opacity-30' : ''}`}
    >
      <CardFace item={item} mapTitle={mapTitle} labelOf={labelOf} isFormer={isFormer} />
    </div>
  );
});

// The place to drop in is the whole strip down to the end of the longest column, not only the box with the cards: from the
// lower half of a long column the shortest one (usually "Done") was out of reach. The box shows it while a card is carried.
function Column({ col, over, carrying, children }) {
  const { setNodeRef } = useDroppable({ id: `col:${col.value}`, data: { status: col.value } });
  return (
    <div ref={setNodeRef} data-testid={`board-col-${col.value}`} data-board-over={over ? 'true' : undefined}>
      <div className={`rounded-xl border bg-secondary/30 p-3 min-h-[200px] transition-colors ${carrying ? 'h-full' : ''} ${over ? 'border-primary/60 bg-primary/5' : ''}`}>
        <div className="flex items-center gap-2 mb-3 px-1">
          <span className={`w-2 h-2 rounded-full ${col.dot}`} />
          <h3 className="text-sm font-semibold">{col.label}</h3>
          <span className="text-xs text-muted-foreground tabular-nums" data-testid="board-col-count">{col.cards.length}</span>
        </div>
        <div className="space-y-2">{children}</div>
      </div>
    </div>
  );
}

// A phone has the columns one under another, so the next one is usually off the screen: while a card is carried, the three
// of them stand at the bottom edge, above the card (the finger would hide them otherwise).
function DropBar({ over }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-[60] grid grid-cols-3 gap-2 border-t bg-card p-2 shadow-lg" style={{ paddingBottom: 'calc(0.5rem + env(safe-area-inset-bottom))' }}>
      {STATUSES.map((s) => <BarTarget key={s.value} status={s} over={over === s.value} />)}
    </div>
  );
}

function BarTarget({ status, over }) {
  const { setNodeRef } = useDroppable({ id: `bar:${status.value}`, data: { status: status.value } });
  return (
    <div
      ref={setNodeRef}
      data-testid={`board-drop-${status.value}`}
      className={`flex h-14 items-center justify-center gap-1.5 rounded-lg border text-sm font-medium transition-colors ${over ? 'border-primary bg-primary/20' : 'bg-secondary/30'}`}
    >
      <span className={`w-2 h-2 shrink-0 rounded-full ${status.dot}`} />
      {status.label}
    </div>
  );
}

// the bar of a phone lies over the columns → it wins where both are under the finger
const overBarFirst = (args) => {
  const hits = pointerWithin(args);
  const bar = hits.filter((h) => String(h.id).startsWith('bar:'));
  return bar.length ? bar : hits;
};

const moved = (delta) => Math.hypot(delta.x, delta.y) >= 5;

// Order in a column: by the due date — the nearest first, in "Done" the latest first — and the undated ones below. Cards due
// the same day go by the name of the project, as the table has the projects, and inside one by its map (`places`: map id → place).
// The page lists the projects by their last change; with that order every drop sent its project to the top and the cards of
// all the others jumped.
const byDueDate = (places, latestFirst) => (a, b) => {
  if (!a.deadline !== !b.deadline) return a.deadline ? -1 : 1;
  if (a.deadline !== b.deadline) return (a.deadline < b.deadline) === latestFirst ? 1 : -1;
  return places.get(a.map_id) - places.get(b.map_id);
};

// nodeItems = the steps that match the filters themselves, dated or not — the rows of the table without the parent rows it
// keeps only as the context of the outline. A step has no place of its own on the board (byDueDate above gives it one), so a
// drop changes its status and nothing else.
// whyNot(item) = the reason I may not change its status, '' when I may; onMove(item, status) resolves when it is over
// (saved, refused by the question, or failed — the page says which).
export default function TaskBoard({ maps, nodeItems = [], members = [], whyNot, onOpenNode, onMove }) {
  const { t } = useTranslation('tasks');
  const { t: tc } = useTranslation('common');
  const [carried, setCarried] = useState(null); // id of the card in the hand
  const [over, setOver] = useState('');         // the column under it
  // a card stands in its new column from the drop until the answer is in the data (or it goes back): { id: { status, turn } }
  const [moving, setMoving] = useState({});
  const turn = useRef(0);
  const told = useRef(false);
  const phone = useMedia('(max-width: 639.98px)'); // below `sm` the columns are one under another

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } })
  );

  const mapById = useMemo(() => Object.fromEntries(maps.map((m) => [m.id, m])), [maps]);
  // jméno místo e-mailu (a jméno kontaktu místo pseudo-e-mailu externího řešitele)
  const labelOf = useMemo(() => (em) => labelForEmail(members, em), [members]);
  const isFormer = useMemo(() => (em) => isFormerMember(members, em), [members]);

  const places = useMemo(() => new Map([...maps]
    .sort((a, b) => compareLocale(a.title, b.title) || (a.id < b.id ? -1 : 1)).map((m, i) => [m.id, i])), [maps]);
  const statusOf = useCallback((n) => moving[n.id]?.status || n.status, [moving]);
  const columns = useMemo(() => STATUSES.map((s) => ({
    ...s, cards: nodeItems.filter((n) => statusOf(n) === s.value).sort(byDueDate(places, s.value === 'done')),
  })), [nodeItems, statusOf, places]);
  const itemOf = (id) => nodeItems.find((n) => n.id === id) || null;

  // screen reader: a drop target in words
  const describeTarget = useCallback((o) => {
    const s = statusConfig[o.data.current?.status];
    return s ? tc('dnd.column', { name: s.label }) : '';
  }, [tc]);
  const accessibility = useDndAccessibility(describeTarget);

  const lift = ({ active }) => {
    told.current = false;
    if (active.data.current?.denied) return;
    if (phone) dismissUndo(); // the notice of the previous move lies where the bar comes
    setCarried(active.id);
  };
  const letGo = () => { setCarried(null); setOver(''); };

  const move = async (item, status) => {
    turn.current += 1;
    const mine = turn.current;
    setMoving((m) => ({ ...m, [item.id]: { status, turn: mine } }));
    try { await onMove(item, status); } finally {
      setMoving((m) => {
        if (m[item.id]?.turn !== mine) return m; // carried on in the meantime — the later drop decides
        const { [item.id]: _over, ...rest } = m;
        return rest;
      });
    }
  };

  const handleDragMove = ({ active, delta }) => {
    const why = active.data.current?.denied;
    if (!why || told.current || !moved(delta)) return;
    told.current = true;
    toast({ title: why });
  };

  const handleDragEnd = ({ active, over: target, delta, activatorEvent }) => {
    letGo();
    const item = itemOf(active.id);
    if (!item) return; // gone in the meantime (somebody deleted it)
    // the finger only rested on the card longer than the hold → it meant to open it
    if (activatorEvent?.type === 'touchstart' && !moved(delta)) { onOpenNode(item); return; }
    const status = target?.data.current?.status;
    if (!status || active.data.current?.denied || status === statusOf(item)) return;
    // carried on before the first answer came: it leaves the column it stands in, not the one the data still say
    move({ ...item, status: statusOf(item) }, status);
  };

  const inHand = carried ? itemOf(carried) : null;
  const titleOf = (n) => mapById[n.map_id]?.title || '';

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={overBarFirst}
      accessibility={accessibility}
      autoScroll={!phone}
      onDragStart={lift}
      onDragMove={handleDragMove}
      onDragOver={({ active, over: o }) => setOver((!active.data.current?.denied && o?.data.current?.status) || '')}
      onDragCancel={letGo}
      onDragEnd={handleDragEnd}
    >
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {columns.map((col) => (
          <Column key={col.value} col={col} over={over === col.value} carrying={!!inHand && !phone}>
            {col.cards.map((n) => (
              <StepCard key={n.id} item={n} mapTitle={titleOf(n)} why={whyNot(n)} onOpen={onOpenNode} labelOf={labelOf} isFormer={isFormer} />
            ))}
            {col.cards.length === 0 && (
              <p className="text-xs text-muted-foreground text-center py-6" data-testid="board-col-empty">{t('board.emptyColumn')}</p>
            )}
          </Column>
        ))}
      </div>
      {inHand && phone && <DropBar over={over} />}
      <DragOverlay dropAnimation={null} zIndex={50}>
        {inHand && <CardFace item={inHand} mapTitle={titleOf(inHand)} labelOf={labelOf} isFormer={isFormer} lifted />}
      </DragOverlay>
    </DndContext>
  );
}
