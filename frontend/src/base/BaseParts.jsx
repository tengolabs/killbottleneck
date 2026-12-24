// Small shared pieces of the Everyday view: a menu next to its button, a window, an avatar and THE task row
// (My day, the project's indented list, "Assigned by me", subtasks in the details).
// No Radix on purpose — the view is a chunk of its own and stays light; layers close through useLayer.
import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Clock, Flag, MessageSquare, UserPlus } from 'lucide-react';
import { useLayer } from '@/hooks/useLayer';
import { avatarStyle, initialsOf, relDay } from './util';
import { planState } from '@/lib/taskActions';
import { todayKey } from '@/lib/day';
import { isOverdue } from '@/lib/placement';

// A menu beside the button that opened it; on a phone the same content as a sheet at the bottom (base.css).
export function BaseMenu({ anchor, onClose, label, children, testid, wide }) {
  const box = useRef(null);
  useLayer(true, onClose, { box });
  const [pos, setPos] = useState(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const r = anchor ? anchor.getBoundingClientRect() : { left: 16, right: 16, top: 16, bottom: 16 };
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    let left = r.left;
    if (left + w > window.innerWidth - 8) left = Math.max(8, r.right - w);
    let top = r.bottom + 6;
    if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
    setPos({ left, top });
    const first = el.querySelector('button:not([disabled])');
    if (first && !window.matchMedia('(pointer: coarse)').matches) first.focus({ preventScroll: true });
  }, [anchor]);
  return (
    <div ref={box} className="zb-menu kb-pop" role="menu" aria-label={label} data-testid={testid}
      style={pos ? { ...pos, ...(wide ? { width: '22rem' } : null) } : { left: 0, top: 0, visibility: 'hidden' }}>
      {children}
    </div>
  );
}

// A window over the view (a sheet at the bottom on a phone). Esc, a press beside it and Back close it.
export function BaseDialog({ label, onClose, children, testid, wide }) {
  const veil = useRef(null);
  const box = useRef(null);
  useLayer(true, onClose, { veil, typing: box });
  return (
    <div ref={veil} className="zb-dlg-wrap kb-veil" data-testid={testid ? `${testid}-veil` : undefined}>
      <div ref={box} className="zb-dlg kb-window" role="dialog" aria-modal="true" aria-label={label} data-testid={testid}
        style={wide ? { width: 'min(44rem, 100%)' } : undefined}>
        {children}
      </div>
    </div>
  );
}

export function Avatar({ email, label, size }) {
  return (
    <span className={`zb-av ${size ? `zb-av-${size}` : ''}`} style={avatarStyle(email)} title={label || email} aria-hidden="true">
      {initialsOf(label || email)}
    </span>
  );
}

// The circle of a task. State: todo | in_progress | done; `denied` = the reason it cannot be pressed (greyed, the
// reason as its tooltip and said after a press — never a silent no).
export function Check2({ state, denied, onPress, label, testid }) {
  return (
    <button type="button" className="zb-check" data-state={state} aria-disabled={denied ? 'true' : undefined}
      aria-label={denied ? `${label}. ${denied}` : label} title={denied || label} onClick={onPress} data-testid={testid}>
      <Check className="w-3.5 h-3.5" strokeWidth={3} />
    </button>
  );
}

// THE task row. item = { key, title, status, deadline, planned, owner, comments, projectIcon, projectTitle, mapId, nodeId }
// opts: { project: show the project chip, owner: show who is on it, noPlan: hide the plan chip (the section says it),
//         depth, fresh, me, nameOf, canStatus, deniedStatus, canPlan, canAssign, onToggle, onOpen, onPlan, onAssign, onProject }
// (a collaborator plans their own task but hands it to nobody: the assign button needs its own right)
export function TaskRow({ item, opts }) {
  const { t } = useTranslation(['base', 'common']);
  const o = opts || {};
  const st = item.status || 'todo';
  const done = st === 'done';
  const today = todayKey();
  const late = isOverdue(item.deadline, done, today);
  const plan = !done && !o.noPlan && planState(item.planned) ? item.planned : '';
  const chips = [];
  if (o.project && item.projectTitle) {
    chips.push(
      <button key="p" type="button" className="zb-chip zb-chip-proj" onClick={o.onProject} title={item.projectTitle}>
        {item.projectIcon ? <span aria-hidden="true">{item.projectIcon}</span> : null}<span>{item.projectTitle.length > 24 ? `${item.projectTitle.slice(0, 23)}…` : item.projectTitle}</span>
      </button>,
    );
  }
  if (o.owner && item.owner) {
    const mine = item.owner === o.me;
    const label = mine ? t('base:chip.me') : (o.nameOf ? o.nameOf(item.owner) : item.owner);
    chips.push(<span key="o" className="zb-chip"><Avatar email={item.owner} label={mine ? o.meLabel : label} size="xs" /><span>{label}</span></span>);
  }
  if (plan) chips.push(<span key="pl" className="zb-chip zb-chip-plan" title={t('base:chip.plan')}><Clock /><span>{relDay(plan, t)}</span></span>);
  if (!done && item.deadline) {
    chips.push(
      <span key="d" className={`zb-chip ${late ? 'zb-chip-late' : ''}`} title={t('base:chip.deadline')}>
        <Flag /><span>{late ? `${t('base:chip.late')} · ` : ''}{relDay(item.deadline, t)}</span>
      </span>,
    );
  }
  if (st === 'in_progress') chips.push(<span key="s" className="zb-chip">{t('base:chip.inProgress')}</span>);
  if (item.comments) chips.push(<span key="c" className="zb-chip" title={t('base:chip.comments')}><MessageSquare /><span>{item.comments}</span></span>);
  return (
    <div className="zb-row" data-done={done ? '1' : undefined} data-depth={o.depth ? o.depth : undefined} style={o.depth ? { '--d': o.depth } : undefined}
      data-fresh={o.fresh ? '1' : undefined} data-testid="zb-row" data-title={item.title}>
      <Check2 state={st} denied={o.canStatus === false ? o.deniedStatus : ''} label={done ? t('base:row.reopen') : t('base:row.markDone')}
        onPress={o.onToggle} testid="zb-check" />
      <button type="button" className="zb-row-main" onClick={o.onOpen} data-testid="zb-row-open">
        <span className="zb-row-title">{item.title}</span>
        <span className="zb-meta">{chips}</span>
      </button>
      {o.canPlan && !done && (
        <div className="zb-acts">
          <button type="button" className="kb-btn kb-btn-ghost kb-btn-icon zb-when h-8 w-8" title={t('base:chip.plan')} aria-label={t('base:chip.plan')}
            onClick={(e) => o.onPlan(e.currentTarget)} data-testid="zb-row-plan"><Clock className="w-4 h-4" /></button>
          {o.canAssign && <button type="button" className="kb-btn kb-btn-ghost kb-btn-icon zb-when h-8 w-8" title={t('base:det.owner')} aria-label={t('base:det.owner')}
            onClick={(e) => o.onAssign(e.currentTarget)} data-testid="zb-row-assign"><UserPlus className="w-4 h-4" /></button>}
        </div>
      )}
    </div>
  );
}
