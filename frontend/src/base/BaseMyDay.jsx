// My day in the Everyday view: a greeting, today's events and who is away, then my open tasks in the same
// sections as the full app and Focus (the server builds them — /api/kb/my-day), tasks done today, and the tab
// "Assigned by me" (work I gave to others; they tick it off, I only see how it stands).
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Sun, CalendarDays, Flag, ArrowLeft } from 'lucide-react';
import { TaskRow, Avatar } from './BaseParts';
import { isEmoji } from './util';
import { fmtDate } from '@/lib/locale';
import { todayKey, parseDay } from '@/lib/day';
import { isOverdue } from '@/lib/placement';

const SECTIONS = ['overdue', 'today', 'tomorrow', 'week', 'blocking', 'stuck', 'later', 'noDate'];
const LABEL = { overdue: 'overdue', today: 'dueToday', tomorrow: 'tomorrow', week: 'week', blocking: 'blocking', stuck: 'stuck', later: 'later', noDate: 'noDate' };

export default function BaseMyDay({ data, me, meName, nameOf, ops, onOpenTask, onProject, onPlanMenu, onAssignMenu, onBack, composer }) {
  const { t } = useTranslation(['base', 'lite']);
  const [tab, setTab] = useState('mine');
  const day = data.day;
  const s = (day && day.sections) || {};
  const byId = Object.fromEntries((data.projects || []).map((p) => [p.id, p]));

  const rowOf = (it, owner) => {
    const p = byId[it.mapId];
    return {
      key: `${it.kind}:${it.id}`, kind: it.kind === 'task' ? 'task' : 'node', id: it.id, mapId: it.mapId, nodeId: it.nodeId || it.id,
      title: it.title, status: it.status, deadline: it.deadline, planned: it.planned, owner,
      projectTitle: p ? p.title : it.mapTitle, projectIcon: p && isEmoji(p.icon) ? p.icon : '',
    };
  };
  const row = (item, extra) => {
    const project = byId[item.mapId];
    const acc = ops.access(project, item);
    return (
      <TaskRow key={item.key} item={item} opts={{
        project: true, me, meLabel: meName, nameOf, ...extra,
        canStatus: acc.perms.status, deniedStatus: acc.reason, canPlan: acc.perms.plan && item.kind === 'node', canAssign: acc.perms.assign && item.kind === 'node',
        onToggle: () => ops.toggle(item, acc),
        onOpen: () => (item.kind === 'node' ? onOpenTask(item.mapId, item.nodeId) : item.mapId && onProject(item.mapId)),
        onProject: () => item.mapId && onProject(item.mapId),
        onPlan: (el) => onPlanMenu(el, item, acc),
        onAssign: (el) => onAssignMenu(el, item, project, acc),
      }} />
    );
  };

  const h = new Date().getHours();
  const greet = h < 10 ? 'greetMorning' : h < 12 ? 'greetForenoon' : h < 18 ? 'greetAfternoon' : 'greetEvening';
  const dateLine = fmtDate(parseDay(todayKey()), { weekday: 'long', day: 'numeric', month: 'long' });
  const counts = (day && day.counts) || {};
  const tabs = (
    <div className="zb-tabs" role="tablist" aria-label={t('base:nav.myDay')}>
      {['mine', 'delegated'].map((k) => (
        <button key={k} type="button" role="tab" className="zb-tab" aria-selected={tab === k} onClick={() => setTab(k)} data-testid={`zb-tab-${k}`}>
          {t(k === 'mine' ? 'base:day.tabMine' : 'base:day.tabDelegated')}
        </button>
      ))}
    </div>
  );

  let body;
  if (!day) {
    body = <div className="kb-skeleton h-40 rounded-xl mt-4" />;
  } else if (tab === 'delegated') {
    const items = (s.delegated || []).map((it) => rowOf(it, it.assignee));
    const today = todayKey();
    const late = items.filter((x) => isOverdue(x.deadline, false, today));
    const rest = items.filter((x) => !isOverdue(x.deadline, false, today)).sort((a, b) => (a.deadline || '9999').localeCompare(b.deadline || '9999'));
    body = (
      <>
        <p className="text-sm text-muted-foreground mt-1">{t('base:day.delegatedIntro')}</p>
        {late.length > 0 && (
          <>
            <div className="zb-sec" data-late="1"><Flag className="w-3.5 h-3.5" /> {t('base:day.delegatedLate')}<span className="zb-cnt">{late.length}</span></div>
            <div className="kb-card zb-list">{late.map((x) => row(x, { owner: true, noPlan: true }))}</div>
          </>
        )}
        <div className="zb-sec">{t('base:day.delegatedRest')}<span className="zb-cnt">{rest.length}</span></div>
        <div className="kb-card zb-list">
          {rest.length ? rest.map((x) => row(x, { owner: true, noPlan: true })) : <p className="text-sm text-muted-foreground p-3">{t('base:day.nothingMore')}</p>}
        </div>
      </>
    );
  } else {
    const open = SECTIONS.reduce((n, k) => n + (s[k] || []).length, 0);
    const events = s.events || [];
    const away = s.away || [];
    const done = (s.doneToday || []).map((it) => rowOf({ ...it, nodeId: it.nodeId || it.id }, me));
    body = (
      <>
        <div className="zb-greet">{t(`base:day.${greet}`)}</div>
        <p className="text-sm text-muted-foreground">
          {counts.today ? t('base:day.introToday', { count: counts.today }) : t('base:day.introNothing')}
          {counts.overdue ? t('base:day.introLate', { count: counts.overdue }) : ''}.
        </p>
        {(events.length > 0 || away.length > 0) && (
          <div className="zb-strip" data-testid="zb-day-strip">
            {events.map((e) => (
              <span key={e.id} className="zb-mini kb-card"><CalendarDays className="w-3.5 h-3.5" /><b>{e.time || t('lite:today.allDay')}</b> {e.title}</span>
            ))}
            {away.map((a) => (
              <span key={a.email} className="zb-mini kb-card"><Avatar email={a.email} label={a.name} size="xs" /> {t('base:day.awayOne', { name: a.name || nameOf(a.email) })}{a.title ? ` · ${a.title}` : ''}</span>
            ))}
          </div>
        )}
        {SECTIONS.map((k) => {
          const list = s[k] || [];
          if (!list.length) return null;
          return (
            <section key={k} data-testid={`zb-sec-${k}`}>
              <div className="zb-sec" data-late={k === 'overdue' ? '1' : undefined}>{t(`lite:today.${LABEL[k]}`)}<span className="zb-cnt">{list.length}</span></div>
              <div className="kb-card zb-list">{list.map((it) => row(rowOf(it, me), { noPlan: k !== 'week' && k !== 'later' }))}</div>
            </section>
          );
        })}
        {!open && (
          <div className="kb-card p-5 mt-4 text-center" data-testid="zb-day-empty">
            <b>{t('base:day.allDone')}</b>
            <p className="text-sm text-muted-foreground">{t('base:day.allDoneHint')}</p>
          </div>
        )}
        {done.length > 0 && (
          <>
            <div className="zb-sec">{t('lite:today.doneList')}<span className="zb-cnt">{done.length}</span></div>
            <div className="kb-card zb-list">{done.map((x) => row(x, {}))}</div>
          </>
        )}
      </>
    );
  }

  return (
    <>
      <header className="zb-head">
        <button type="button" className="kb-btn kb-btn-ghost kb-btn-icon zb-back h-9 w-9" onClick={onBack} aria-label={t('base:nav.back')} title={t('base:nav.back')}>
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="flex-1 min-w-0">
          <h1><Sun className="w-5 h-5 shrink-0" /><span className="zb-tt">{t('base:nav.myDay')}</span></h1>
          <div className="zb-head-sub"><span>{dateLine}</span></div>
        </div>
        <div className="zb-hide-ph">{tabs}</div>
      </header>
      <div className="zb-scroll" data-testid="zb-day">
        <div className="zb-wrap">
          <div className="zb-ph-only mb-2">{tabs}</div>
          {data.truncated && <p className="text-xs text-muted-foreground">{t('lite:truncated')}</p>}
          {body}
        </div>
      </div>
      {composer}
    </>
  );
}
