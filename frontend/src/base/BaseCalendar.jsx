// The calendar of the Everyday view: a week ahead (the approved mock-up) — events, task deadlines in my projects,
// my plan (when I want to do my tasks) and who is away; on a phone the same week as an agenda. Arrows move it a
// week back or forth (Richard 17 Dec 2026). A new event from a small form (or tell the assistant: "Dentist on
// Tuesday at 10").
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, Clock, Flag, Sparkles } from 'lucide-react';
import { pb } from '@/api/pb';
import { listUdalosti, listKdoJePryc } from '@/api/udalosti';
import { todayKey, shiftDay, parseDay } from '@/lib/day';
import { fmtDate } from '@/lib/locale';
import { useLiveReload } from '@/hooks/useLiveReload';
import { planState } from '@/lib/taskActions';
import { isPendingRemoval, usePendingRemovals } from './pendingRemoval';

export function weekDays(start) {
  const d0 = start || todayKey();
  return [0, 1, 2, 3, 4, 5, 6].map((n) => shiftDay(d0, n));
}

export default function BaseCalendar({ data, me, nameOf, assistantWorks, onBack, onNewEvent, onOpenTask, reloadKey }) {
  const { t } = useTranslation(['base', 'lite']);
  usePendingRemovals(); // a deadline of a task deleted here hides at once (its delete waits for the "Undo" notice)
  const today = todayKey();
  const tomorrow = shiftDay(today, 1);
  const [start, setStart] = useState(today); // the first day shown: today, or a week before / after it
  const days = weekDays(start);
  const [events, setEvents] = useState([]);
  const [away, setAway] = useState([]);
  const [deadlines, setDeadlines] = useState([]);
  const from = days[0];
  const to = days[6];
  // an answer for a week no longer shown is dropped (quick clicks on the arrows)
  const shown = useRef('');
  shown.current = `${from}|${to}`;
  const load = useCallback(() => {
    const key = `${from}|${to}`;
    listUdalosti(from, to).then((r) => { if (shown.current === key) setEvents((r && r.events) || []); }).catch(() => {});
    listKdoJePryc(from, to).then((r) => { if (shown.current === key) setAway((r && r.away) || []); }).catch(() => {});
  }, [from, to]);
  useEffect(() => { load(); }, [load, reloadKey]);
  useLiveReload(load, 'events');
  // deadlines of open tasks in my projects for the week shown — asked again whenever the list of projects
  // reloads (a task changed somewhere)
  useEffect(() => {
    const key = `${from}|${to}`;
    pb.send(`/api/kb/base-deadlines?from=${from}&to=${to}`, { method: 'GET' })
      .then((r) => { if (shown.current === key) setDeadlines(((r && r.deadlines) || []).map((u) => ({ ...u, mapId: u.map }))); })
      .catch(() => {});
  }, [from, to, data.projects, reloadKey]);

  // my plan: my open tasks from My day
  const plans = [];
  const s = (data.day && data.day.sections) || {};
  for (const k of ['overdue', 'today', 'tomorrow', 'week', 'blocking', 'stuck', 'later', 'noDate']) {
    for (const it of s[k] || []) if (it.kind === 'node' && planState(it.planned)) plans.push(it);
  }

  const itemsOf = (day) => {
    const out = [];
    const awayIds = new Set(away.map((a) => a.event_id));
    for (const e of events) {
      if (awayIds.has(e.id)) continue; // an absence is shown once, as "who is away"
      const last = e.end_day || e.day;
      if (e.day <= day && last >= day) {
        out.push(<div key={`e${e.id}`} className="zb-cal-it" data-kind="ev">{e.time && e.day === day ? <b>{e.time} </b> : null}{e.title}</div>);
      }
    }
    for (const a of away) {
      if (a.from <= day && a.to >= day) out.push(<div key={`a${a.event_id}${a.email}`} className="zb-cal-it" data-kind="away">{t('base:cal.away', { name: nameOf(a.email) })}{a.title ? ` · ${a.title}` : ''}</div>);
    }
    for (const u of deadlines) {
      if (u.deadline !== day || isPendingRemoval(u.mapId, u.id)) continue; // deleted, waiting for its "Undo" notice
      out.push(
        <button key={`d${u.mapId}${u.id}`} type="button" className="zb-cal-it" data-kind="dl" onClick={() => onOpenTask(u.mapId, u.id)}>
          <Flag className="w-3 h-3 inline -mt-0.5" /> {u.title}{u.owner && u.owner !== me ? ` · ${nameOf(u.owner)}` : ''}
        </button>,
      );
    }
    for (const it of plans) {
      if (it.planned !== day || it.deadline === day) continue;
      out.push(
        <button key={`p${it.mapId}${it.id}`} type="button" className="zb-cal-it" data-kind="pl" onClick={() => onOpenTask(it.mapId, it.nodeId || it.id)}>
          <Clock className="w-3 h-3 inline -mt-0.5" /> {it.title}
        </button>,
      );
    }
    return out;
  };

  const short = (day) => fmtDate(parseDay(day), { day: 'numeric', month: 'numeric' });
  const range = { from: short(days[0]), to: short(days[6]) };
  return (
    <>
      <header className="zb-head">
        <button type="button" className="kb-btn kb-btn-ghost kb-btn-icon zb-back h-9 w-9" onClick={onBack} aria-label={t('base:nav.back')} title={t('base:nav.back')}><ArrowLeft className="w-5 h-5" /></button>
        <div className="flex-1 min-w-0">
          <h1><CalendarDays className="w-5 h-5 shrink-0" /><span className="zb-tt">{t('base:cal.title')}</span></h1>
          <div className="zb-head-sub"><span data-testid="zb-week-range">{t(start === today ? 'base:cal.sub' : 'base:cal.subOther', range)}</span></div>
        </div>
        <button type="button" className="kb-btn kb-btn-primary kb-btn-sm" onClick={() => onNewEvent(start === today ? '' : start)} data-testid="zb-new-event">
          <CalendarPlus className="w-4 h-4" /><span className="zb-hide-ph"> {t('base:cal.newEvent')}</span>
        </button>
      </header>
      <div className="zb-scroll" data-testid="zb-cal">
        <div className="zb-wrap zb-wrap-wide">
          <div className="zb-seg zb-weeknav" role="group" aria-label={t('base:cal.nav')} data-testid="zb-weeknav">
            <button type="button" onClick={() => setStart(shiftDay(start, -7))} aria-label={t('base:cal.prevLong')} title={t('base:cal.prevLong')} data-testid="zb-week-prev">
              <ChevronLeft className="w-4 h-4" />{t('base:cal.prev')}
            </button>
            <button type="button" aria-pressed={start === today} onClick={() => setStart(today)} title={t('base:cal.thisWeekLong')} data-testid="zb-week-today">{t('base:cal.thisWeek')}</button>
            <button type="button" onClick={() => setStart(shiftDay(start, 7))} aria-label={t('base:cal.nextLong')} title={t('base:cal.nextLong')} data-testid="zb-week-next">
              {t('base:cal.next')}<ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <div className="zb-week">
            {days.map((day) => {
              const it = itemsOf(day);
              return (
                <div key={day} className="zb-wday kb-card" data-today={day === today ? '1' : undefined}>
                  <div className="zb-wday-h">{fmtDate(parseDay(day), { weekday: 'short' })} <b>{fmtDate(parseDay(day), { day: 'numeric' })}</b>
                    {day === today && <span className="zb-chip zb-chip-plan ml-auto">{t('base:cal.today')}</span>}
                  </div>
                  {it.length ? it : <span className="text-2xs text-muted-foreground">{t('base:cal.free')}</span>}
                </div>
              );
            })}
          </div>
          <div className="zb-agenda">
            {days.map((day) => {
              const it = itemsOf(day);
              return (
                <div key={day} className="zb-aday">
                  <div className="zb-aday-h">{day === today ? t('lite:calendar.today') : day === tomorrow ? t('lite:calendar.tomorrow') : fmtDate(parseDay(day), { weekday: 'long' })}
                    <span className="text-2xs text-muted-foreground font-normal">{short(day)}</span></div>
                  {it.length ? it : <div className="text-2xs text-muted-foreground">{t('base:cal.nothing')}</div>}
                </div>
              );
            })}
          </div>
          <div className="zb-legend">
            <span><i style={{ background: 'hsl(var(--chart-2))' }} />{t('base:cal.legendEvents')}</span>
            <span><i style={{ background: 'hsl(var(--destructive))' }} />{t('base:cal.legendDeadlines')}</span>
            <span><i style={{ background: 'hsl(var(--primary))' }} />{t('base:cal.legendPlans')}</span>
            <span><i style={{ background: 'hsl(var(--chart-4))' }} />{t('base:cal.legendAway')}</span>
          </div>
          {assistantWorks && <p className="zb-small mt-3"><Sparkles className="w-3.5 h-3.5 shrink-0" />{t('base:cal.aiHint')}</p>}
        </div>
      </div>
    </>
  );
}
