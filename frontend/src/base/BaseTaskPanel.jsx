// The details of one task, beside the list (full screen on a phone) — the approved mock-up: where it sits,
// its status, who is on it, when I want to do it (my plan) and the deadline (an agreement — set only here, on
// purpose), the description, subtasks, comments, "Show in the map" and Delete.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X, Eye, Clock, Flag, CircleHelp, Map as MapIcon, Trash2 } from 'lucide-react';
import { useLayer } from '@/hooks/useLayer';
import { TaskRow, Avatar } from './BaseParts';
import { buildTree, nodeTitle, statusOf, relDay, isEmoji } from './util';
import { planState } from '@/lib/taskActions';
import { todayKey } from '@/lib/day';
import { isOverdue } from '@/lib/placement';

// comments come with the details, not with Everyday's first screen (Radix label and the list state with them)
const CommentThread = lazy(() => import('@/components/shared/CommentThread'));

export default function BaseTaskPanel({ map, nodeId, me, meName, nameOf, ops, onClose, onOpenTask, onPlanMenu, onAssignMenu, onDeadlineMenu, onOpenMap }) {
  const { t } = useTranslation(['base', 'common']);
  const box = useRef(null);
  useLayer(true, onClose, { typing: box });
  const tree = useMemo(() => (map ? buildTree(map) : null), [map]);
  const node = tree ? tree.byId[nodeId] : null;
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  // a fresh read of the project (a change from elsewhere) refills the fields
  // the map reloads under the panel (a colleague, the assistant): fresh values come in, but never over a field that is
  // being written in — what the person types wins until they leave the field (then it is saved)
  const titleRef = useRef(null);
  const descRef = useRef(null);
  useEffect(() => {
    const typing = (el) => el && document.activeElement === el;
    if (!typing(titleRef.current)) setTitle(node ? nodeTitle(node) : '');
    if (!typing(descRef.current)) setDesc((node && node.data && node.data.description) || '');
  }, [node]);

  const close = (
    <button type="button" className="kb-btn kb-btn-ghost kb-btn-icon h-9 w-9 shrink-0" onClick={onClose} aria-label={t('common:actions.close')} title={t('base:nav.back')} data-testid="zb-detail-close">
      <X className="w-4 h-4" />
    </button>
  );
  if (!map || !tree) {
    return <aside ref={box} className="zb-detail kb-window" role="dialog" aria-label={t('base:det.label')}><div className="zb-detail-head"><div className="kb-skeleton h-6 flex-1 rounded" />{close}</div></aside>;
  }
  if (!node) {
    return (
      <aside ref={box} className="zb-detail kb-window" role="dialog" aria-label={t('base:det.label')} data-testid="zb-detail">
        <div className="zb-detail-head"><p className="flex-1 text-sm">{t('base:det.notFound')}</p>{close}</div>
      </aside>
    );
  }

  const d = node.data || {};
  const isApex = !!tree.apex && tree.apex.id === node.id;
  const parent = tree.parentOf[node.id] && tree.parentOf[node.id] !== (tree.apex && tree.apex.id) ? tree.byId[tree.parentOf[node.id]] : null;
  const item = {
    key: node.id, kind: 'node', id: node.id, mapId: map.id, nodeId: node.id, title: nodeTitle(node) || t('common:misc.untitled'),
    status: statusOf(node), deadline: d.deadline || '', planned: d.plannedOn || d.pinnedOn || '', owner: d.owner || '', addedBy: d.addedBy || '',
  };
  const acc = ops.access(map, item);
  const p = acc.perms;
  const kids = tree.kids(node.id);
  const st = item.status;
  const projIcon = tree.apex && isEmoji(tree.apex.data && tree.apex.data.icon) ? `${tree.apex.data.icon} ` : '';
  const plan = planState(item.planned) ? item.planned : '';
  const late = isOverdue(item.deadline, st === 'done', todayKey());

  return (
    <aside ref={box} className="zb-detail kb-window" role="dialog" aria-label={t('base:det.label')} data-testid="zb-detail">
      <div className="zb-detail-head">
        <div className="flex-1 min-w-0">
          <div className="zb-crumb">{projIcon}{map.title}{parent ? ` › ${nodeTitle(parent)}` : ''}</div>
          {p.rename && !isApex ? (
            <input ref={titleRef} className="kb-field zb-f zb-f-title w-full text-lg font-bold px-1.5 py-1 -ml-1.5" value={title} aria-label={t('base:det.titleLabel')}
              onChange={(e) => setTitle(e.target.value)} onBlur={() => { if (title.trim() && title.trim() !== item.title) ops.rename(item, title); else setTitle(item.title); }}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} maxLength={200} data-testid="zb-detail-title" />
          ) : <h2 className="text-lg font-bold leading-snug" data-testid="zb-detail-title">{item.title}</h2>}
        </div>
        {close}
      </div>
      <div className="zb-detail-body">
        {isApex && <div className="zb-small mb-2"><CircleHelp className="w-3.5 h-3.5 shrink-0" />{t('base:det.goalNote')}</div>}
        {!p.edit && acc.reason && <div className="zb-small mb-3" data-testid="zb-detail-deny"><Eye className="w-3.5 h-3.5 shrink-0" />{acc.reason}</div>}
        {!isApex && (
          <div className="zb-seg" role="group" aria-label={t('base:det.label')} data-testid="zb-detail-status">
            {[['todo', 'open'], ['in_progress', 'prog'], ['done', 'done']].map(([k, l]) => (
              <button key={k} type="button" aria-pressed={st === k} aria-disabled={p.status ? undefined : 'true'} title={p.status ? undefined : acc.reason}
                onClick={() => (p.status ? ops.status(item, k, acc) : ops.say(acc.reason))}>{t(`base:det.${l}`)}</button>
            ))}
          </div>
        )}
        {!isApex && (
          <>
            <div className="zb-kv">
              <span className="zb-k">{t('base:det.owner')}</span>
              <span className="zb-v" data-testid="zb-detail-owner">
                {item.owner ? <><Avatar email={item.owner} label={item.owner === me ? meName : nameOf(item.owner)} /> {item.owner === me ? t('base:det.you') : nameOf(item.owner)}</> : <span className="text-muted-foreground">{t('base:det.nobody')}</span>}
                {p.assign && <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm h-7 px-2" onClick={(e) => onAssignMenu(e.currentTarget, item, map, acc)} data-testid="zb-detail-assign">{t('base:det.change')}</button>}
              </span>
            </div>
            <div className="zb-kv">
              <span className="zb-k">{t('base:chip.plan')}</span>
              <span className="zb-v">
                {plan ? <span className="zb-chip zb-chip-plan"><Clock /><span>{relDay(plan, t)}</span></span> : <span className="text-muted-foreground">{t('base:det.noPlan')}</span>}
                {p.plan && <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm h-7 px-2" onClick={(e) => onPlanMenu(e.currentTarget, item, acc)} data-testid="zb-detail-plan">{t('base:det.change')}</button>}
              </span>
            </div>
            <div className="zb-kv">
              <span className="zb-k">{t('base:det.deadline')}</span>
              <span className="zb-v">
                {item.deadline ? <span className={`zb-chip ${late ? 'zb-chip-late' : ''}`}><Flag /><span>{relDay(item.deadline, t)}</span></span> : <span className="text-muted-foreground">{t('base:det.noDeadline')}</span>}
                {p.edit && <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm h-7 px-2" onClick={(e) => onDeadlineMenu(e.currentTarget, item, acc)} data-testid="zb-detail-deadline">{item.deadline ? t('base:det.change') : t('base:det.set')}</button>}
                {!p.edit && p.deadlineRequest && <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm h-7 px-2" onClick={() => onOpenMap(map, node.id)} title={t('base:proj.openMapHint')}>{t('base:det.requestOther')}</button>}
              </span>
            </div>
            <div className="zb-small"><CircleHelp className="w-3.5 h-3.5 shrink-0" />{t('base:det.planNote')}</div>
          </>
        )}
        <label className="zb-lab" htmlFor="zb-desc">{t('base:det.description')}</label>
        {p.edit ? (
          <textarea ref={descRef} id="zb-desc" className="kb-field zb-f w-full text-sm p-2" rows={3} value={desc} placeholder={t('base:det.descriptionPh')} maxLength={5000}
            onChange={(e) => setDesc(e.target.value)} onBlur={() => { if (desc !== (d.description || '')) ops.describe(item, desc); }} data-testid="zb-detail-desc" />
        ) : <p className="text-sm whitespace-pre-wrap">{d.description || <span className="text-muted-foreground">{t('base:det.noDescription')}</span>}</p>}
        {kids.length > 0 && (
          <>
            <div className="zb-lab">{t('base:det.subtasks')}</div>
            <div className="kb-card zb-list">
              {kids.map((k) => {
                const sub = {
                  key: k.id, kind: 'node', id: k.id, mapId: map.id, nodeId: k.id, title: nodeTitle(k) || t('common:misc.untitled'),
                  status: statusOf(k), deadline: (k.data && k.data.deadline) || '', planned: (k.data && k.data.plannedOn) || '', owner: (k.data && k.data.owner) || '',
                };
                const a = ops.access(map, sub);
                return <TaskRow key={k.id} item={sub} opts={{ owner: true, me, meLabel: meName, nameOf, canStatus: a.perms.status, deniedStatus: a.reason, onToggle: () => ops.toggle(sub, a), onOpen: () => onOpenTask(map.id, k.id) }} />;
              })}
            </div>
          </>
        )}
        <div className="zb-lab">{t('base:chip.comments')}</div>
        <Suspense fallback={null}><CommentThread key={`${map.id}:${node.id}`} entity="Comment" filter={{ goalmap_id: map.id, node_id: node.id }} /></Suspense>
        <div className="flex gap-2 flex-wrap mt-5 pt-3 border-t">
          <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm" onClick={() => onOpenMap(map, node.id)} data-testid="zb-detail-map"><MapIcon className="w-4 h-4" /> {t('base:det.showInMap')}</button>
          {p.delete && !isApex && (
            <button type="button" className="kb-btn kb-btn-ghost kb-btn-sm text-destructive" disabled={kids.length > 0} title={kids.length ? t(p.edit ? 'base:det.deleteHasChildren' : 'base:det.deleteHasChildrenWork') : undefined}
              onClick={async () => { if (await ops.remove(item)) onClose(); }} data-testid="zb-detail-delete">
              <Trash2 className="w-4 h-4" /> {t('base:det.delete')}
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
