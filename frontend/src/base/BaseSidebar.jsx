// The left list of the Everyday view (the approved mock-up): My day · Calendar · Assistant (with the last
// conversations, like ChatGPT) · the projects as conversations (the last change under the name, the number of
// unread notifications) · New project · and at the bottom the level switch, visible without opening a menu.
import { lazy, Suspense, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Sun, CalendarDays, Sparkles, Plus, Search, Lock, Layers, ChevronDown, Crosshair, Map as MapIcon, Settings, SquarePen, FileText, Bell } from 'lucide-react';
import { Avatar } from './BaseParts';
import { changeKey, isEmoji, fold } from './util';

// The bell is a Radix dropdown (about 90 kB with its parts): it comes once the projects are on screen, not before
// them. On a phone on mobile data that is most of the gap between Everyday's first visit and Focus's (the plan's
// target: at most 20 % slower). Until then the same button, drawn by hand (button.jsx would bring Radix along).
const NotificationBell = lazy(() => import('@/components/shared/NotificationBell'));
const bellStandIn = (
  <span className="kb-btn kb-btn-outline kb-btn-icon relative pointer-events-none" aria-hidden="true"><Bell className="w-4 h-4" /></span>
);

export default function BaseSidebar({ data, view, projectId, me, meName, nameOf, assistant, onGo, onProject, onNewProject, onLevelMenu, onLevel, onMeMenu, onQuickAdd }) {
  const { t } = useTranslation(['base', 'lite', 'nav']);
  const [search, setSearch] = useState('');
  const day = data.day;
  const counts = (day && day.counts) || {};
  const late = counts.overdue || 0;
  const today = counts.today || 0;
  const events = (day && day.sections && day.sections.events) || [];
  const projects = useMemo(() => {
    const q = fold(search.trim());
    const list = data.projects || [];
    return q ? list.filter((p) => fold(p.title).includes(q)) : list;
  }, [data.projects, search]);
  const chats = data.chats || [];

  const lastLine = (p) => {
    const c = p.last;
    const k = changeKey(c);
    if (k) {
      const who = !c.actor ? t('base:last.someone') : c.actor === me ? t('base:last.you') : nameOf(c.actor);
      return t(`base:last.${k}`, { who, title: c.title });
    }
    // the tasks the list shows (the server's steps / open: the goal and the groups are no tasks) — the completion of
    // the map counted a project with its goal alone as one open task ("0 open tasks") and skipped a second root
    if (p.kind === 'process' && !p.open) return p.goal;
    if (!p.steps) return t('base:side.noTasks');
    if (!p.open) return t('base:side.allDone');
    return t('base:side.open', { count: p.open });
  };

  const navSub = () => (
    <span className="zb-nav-sub">
      {today ? t('base:nav.myDayToday', { count: today }) : t('base:nav.myDayNothing')}
      {late ? <> · <span className="zb-late-t">{t('base:nav.myDayLate', { count: late })}</span></> : null}
    </span>
  );

  return (
    <aside className="zb-side kb-bar" aria-label={t('base:side.projects')} data-testid="zb-side">
      <div className="zb-side-top">
        <span className="flex items-center" aria-hidden="true">
          <img src="/znak-tmavy.webp" alt="" width="525" height="320" className="hidden dark:block h-6 w-auto" />
          <img src="/znak-svetly.webp" alt="" width="493" height="320" className="dark:hidden h-6 w-auto" />
        </span>
        <span className="flex-1" />
        {data.projects !== null || data.failed ? <Suspense fallback={bellStandIn}><NotificationBell /></Suspense> : bellStandIn}
        <button type="button" className="kb-btn kb-btn-ghost kb-btn-icon h-9 w-9" title={t('base:side.newProject')} aria-label={t('base:side.newProject')} onClick={onNewProject} data-testid="zb-new-top">
          <SquarePen className="w-4 h-4" />
        </button>
      </div>
      <div className="px-3 pb-1">
        <label className="relative block">
          <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
          <input className="kb-field zb-f w-full h-9 pl-8 pr-2 text-sm" type="search" placeholder={t('base:side.search')} aria-label={t('base:side.search')}
            value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" data-testid="zb-search" />
        </label>
      </div>
      {/* the list scrolls; on a phone the round "+" floats over its end, just above the level switch and the account,
          so nothing under them is left empty for it (Richard 17 Dec 2026: "the bottom is not used on a phone") */}
      <div className="zb-side-mid">
      <div className="zb-side-scroll">
        <button type="button" className="zb-nav" aria-current={view === 'day' ? 'page' : undefined} onClick={() => onGo('day')} data-testid="zb-nav-day">
          <span className="zb-ico"><Sun className="w-4 h-4" /></span>
          <span className="zb-nav-body"><span className="zb-nav-title"><span>{t('base:nav.myDay')}</span></span>{navSub()}</span>
          {today + late ? <span className={`zb-badge ${late ? 'zb-badge-late' : ''}`}>{today + late}</span> : null}
        </button>
        <button type="button" className="zb-nav" aria-current={view === 'cal' ? 'page' : undefined} onClick={() => onGo('cal')} data-testid="zb-nav-cal">
          <span className="zb-ico"><CalendarDays className="w-4 h-4" /></span>
          <span className="zb-nav-body">
            <span className="zb-nav-title"><span>{t('base:nav.calendar')}</span></span>
            <span className="zb-nav-sub">{events.length ? t('base:nav.calendarToday', { title: `${events[0].title}${events[0].time ? ` ${events[0].time}` : ''}` }) : t('base:nav.calendarNothing')}</span>
          </span>
        </button>
        {assistant.shown && (
          <>
            <button type="button" className="zb-nav" aria-current={assistant.open ? 'true' : undefined} onClick={assistant.toggle} data-testid="zb-nav-ai">
              <span className="zb-ico"><Sparkles className="w-4 h-4" /></span>
              <span className="zb-nav-body">
                <span className="zb-nav-title"><span>{t('base:nav.assistant')}</span></span>
                <span className="zb-nav-sub">{assistant.works ? t('base:nav.assistantSub') : assistant.none ? t('base:nav.assistantNone') : t('base:nav.assistantDown')}</span>
              </span>
            </button>
            {chats.slice(0, 2).map((c) => (
              <button key={c.id} type="button" className="zb-nav zb-nav-conv" title={c.title} onClick={() => assistant.openChat(c.id)} data-testid="zb-conv">
                <span>{c.title || t('base:nav.newChat')}</span>
              </button>
            ))}
            {chats.length > 2 && (
              <button type="button" className="zb-nav zb-nav-conv" onClick={assistant.allChats} data-testid="zb-conv-all">
                <span>{t('base:nav.allChats', { count: chats.length })}</span>
              </button>
            )}
            <button type="button" className="zb-nav zb-nav-conv" onClick={assistant.documents} data-testid="zb-docs">
              <span className="inline-flex items-center gap-1.5"><FileText className="w-3.5 h-3.5" />{t('base:nav.documents')}</span>
            </button>
          </>
        )}
        <div className="zb-label">
          <span>{t('base:side.projects')}</span>
          <button type="button" className="kb-btn kb-btn-ghost kb-btn-icon h-7 w-7" title={t('base:side.newProject')} aria-label={t('base:side.newProject')} onClick={onNewProject}>
            <Plus className="w-4 h-4" />
          </button>
        </div>
        {data.projects === null && !data.failed && <div className="kb-skeleton h-12 rounded-md mx-1 mb-2" />}
        {projects.map((p) => {
          const unread = (data.unread[p.id] || []).length;
          const priv = !(p.shared_with || []).length && !p.team_access;
          return (
            <button key={p.id} type="button" className="zb-nav" aria-current={view === 'proj' && projectId === p.id ? 'page' : undefined}
              onClick={() => onProject(p.id)} data-testid="zb-proj" data-id={p.id}>
              {/* backgroundColor, not background: a stored colour is not checked, and `background` took url(…) — a request
                  to anywhere from everybody who sees the project (checkup 24 Dec 2026); the first letter whole, an emoji too */}
              <span className="zb-ico zb-ico-proj" style={p.color && !isEmoji(p.icon) ? { backgroundColor: p.color, color: '#fff' } : undefined}>
                {isEmoji(p.icon) ? p.icon : (Array.from(p.title || '?')[0] || '?').toUpperCase()}
              </span>
              <span className="zb-nav-body">
                <span className="zb-nav-title"><span>{p.title}</span>{priv && <Lock className="w-3 h-3 shrink-0 text-muted-foreground" aria-label={t('base:side.private')} />}</span>
                <span className="zb-nav-sub">{lastLine(p)}</span>
              </span>
              {unread ? <span className="zb-badge" title={t('base:side.bell')}>{unread}</span> : null}
            </button>
          );
        })}
        {data.projects && !projects.length && (
          <p className="text-2xs text-muted-foreground px-2 py-1">{search ? t('base:side.noMatch') : t('base:side.noProjects')}</p>
        )}
        <button type="button" className="zb-nav zb-nav-add" onClick={onNewProject} data-testid="zb-new">
          <span className="zb-ico"><Plus className="w-4 h-4" /></span>
          <span className="zb-nav-body"><span className="zb-nav-title"><span>{t('base:side.newProject')}</span></span></span>
        </button>
      </div>
      {onQuickAdd && (
        <button type="button" className="kb-btn kb-btn-primary zb-fab" aria-label={t('base:qa.title')} title={t('base:qa.title')} onClick={onQuickAdd} data-testid="zb-fab">
          <Plus className="w-6 h-6" />
        </button>
      )}
      </div>
      <div className="zb-side-foot">
        <button type="button" className="zb-level" aria-haspopup="menu" onClick={(e) => onLevelMenu(e.currentTarget)} data-testid="zb-level">
          <Layers className="w-4 h-4 shrink-0" />
          <span className="flex-1 min-w-0">{t('lite:levels.label')}: <b>{t('lite:levels.base')}</b></span>
          <ChevronDown className="w-4 h-4 shrink-0" />
        </button>
        <div className="zb-level-quick">
          <button type="button" className="kb-btn kb-btn-outline kb-btn-sm" title={t('base:level.focusDesc')} onClick={() => onLevel('focus')} data-testid="zb-to-focus">
            <Crosshair className="w-3.5 h-3.5" /> {t('lite:levels.focus')}
          </button>
          <button type="button" className="kb-btn kb-btn-outline kb-btn-sm" title={t('base:level.fullDesc')} onClick={() => onLevel('full')} data-testid="zb-to-full">
            <MapIcon className="w-3.5 h-3.5" /> {t('lite:levels.full')}
          </button>
        </div>
        <div className="zb-me">
          <Avatar email={me} label={meName} />
          <span className="flex-1 min-w-0"><b className="text-sm block truncate">{meName}</b><span className="zb-nav-sub">{me}</span></span>
          <button type="button" className="kb-btn kb-btn-ghost kb-btn-icon h-9 w-9" title={t('base:side.settings')} aria-label={t('base:side.settings')}
            onClick={(e) => onMeMenu(e.currentTarget)} data-testid="zb-me"><Settings className="w-4 h-4" /></button>
        </div>
      </div>
    </aside>
  );
}
