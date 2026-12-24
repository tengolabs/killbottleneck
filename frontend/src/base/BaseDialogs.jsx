// The windows and menus of the Everyday view (the approved mock-up): the level switch, my menu, "when I want to do
// it", the deadline, who is on it, the project's menu, where a task from My day goes, a new project, a new event,
// people in the project, a quick task on a phone and "the map is in the full app".
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Clock, Flag, X, Check, UserPlus, Users, Map as MapIcon, CircleCheckBig, Trash2, Crosshair, Layers, Palette, UserCog, BookOpen, LogOut, ListChecks, Sparkles, SquarePen } from 'lucide-react';
import { BaseMenu, BaseDialog, Avatar } from './BaseParts';
import { relDay, isEmoji, DAY_IDEAS } from './util';
import { todayKey, shiftDay, parseDay } from '@/lib/day';
import { fmtDate } from '@/lib/locale';
import { personRows } from '@/lib/people';
import { listKalendare } from '@/api/udalosti';

const dm = (day) => fmtDate(parseDay(day), { day: 'numeric', month: 'numeric' });

export function LevelMenu({ anchor, onClose, onPick, current }) {
  const { t } = useTranslation(['base', 'lite']);
  const opts = [['focus', Crosshair, 'focusDesc'], ['base', Layers, 'baseDesc'], ['full', MapIcon, 'fullDesc']];
  return (
    <BaseMenu anchor={anchor} onClose={onClose} label={t('lite:levels.label')} testid="zb-level-menu" wide>
      <div className="zb-mh">{t('base:level.menuTitle')}</div>
      {opts.map(([k, Icon, desc]) => (
        <button key={k} type="button" role="menuitemradio" aria-checked={current === k} className="zb-opt" onClick={() => onPick(k)} data-testid={`zb-level-${k}`}>
          <span className="zb-opt-ico"><Icon className="w-4 h-4" /></span>
          <span className="min-w-0"><b>{t(`lite:levels.${k}`)}</b><span className="zb-opt-d">{t(`base:level.${desc}`)}</span></span>
        </button>
      ))}
      <div className="zb-menu-note">{t('base:level.note')}</div>
    </BaseMenu>
  );
}

export function MeMenu({ anchor, onClose, onSkin, onAccount, onLogout, docsUrl }) {
  const { t } = useTranslation('nav');
  return (
    <BaseMenu anchor={anchor} onClose={onClose} label={t('menu.myAccount')} testid="zb-me-menu">
      <button type="button" role="menuitem" className="zb-mi" onClick={onSkin}><Palette className="w-4 h-4" />{t('menu.appearance')}</button>
      <button type="button" role="menuitem" className="zb-mi" onClick={onAccount}><UserCog className="w-4 h-4" />{t('menu.myAccount')}</button>
      <a role="menuitem" className="zb-mi" href={docsUrl} target="_blank" rel="noopener noreferrer" onClick={onClose}><BookOpen className="w-4 h-4" />{t('menu.docs')}</a>
      <div className="border-t my-1" />
      <button type="button" role="menuitem" className="zb-mi" onClick={onLogout} data-testid="zb-logout"><LogOut className="w-4 h-4" />{t('menu.logout')}</button>
    </BaseMenu>
  );
}

// "When I want to do it" — my plan; never the deadline
export function PlanMenu({ anchor, onClose, onPick, current }) {
  const { t } = useTranslation('base');
  const d0 = todayKey();
  const opts = [[d0, t('qa.today')], [shiftDay(d0, 1), t('qa.tomorrow')],
    ...[2, 3, 4, 5, 6].map((n) => [shiftDay(d0, n), `${fmtDate(parseDay(shiftDay(d0, n)), { weekday: 'long' })} ${dm(shiftDay(d0, n))}`]),
    [shiftDay(d0, 7), t('menu.inWeek', { date: dm(shiftDay(d0, 7)) })]];
  return (
    <BaseMenu anchor={anchor} onClose={onClose} label={t('chip.plan')} testid="zb-plan-menu">
      <div className="zb-mh">{t('chip.plan')}</div>
      {opts.map(([day, label]) => (
        <button key={day} type="button" role="menuitem" className="zb-mi" onClick={() => onPick(day)}>
          <Clock className="w-4 h-4" /><span className="flex-1">{label}</span>{current === day && <Check className="w-4 h-4" />}
        </button>
      ))}
      <button type="button" role="menuitem" className="zb-mi" onClick={() => onPick('')}><X className="w-4 h-4" />{t('qa.none')}</button>
      <div className="zb-menu-note">{t('menu.planNote')}</div>
    </BaseMenu>
  );
}

// the deadline (binding) — from the details only
export function DeadlineMenu({ anchor, onClose, onPick, current }) {
  const { t } = useTranslation('base');
  const d0 = todayKey();
  const [other, setOther] = useState(current || '');
  const opts = [[0, t('qa.today')], [1, t('qa.tomorrow')], [2, relDay(shiftDay(d0, 2), t)], [4, relDay(shiftDay(d0, 4), t)],
    [7, t('menu.inWeek', { date: dm(shiftDay(d0, 7)) })], [14, t('menu.in14', { date: dm(shiftDay(d0, 14)) })]];
  return (
    <BaseMenu anchor={anchor} onClose={onClose} label={t('det.deadline')} testid="zb-deadline-menu">
      <div className="zb-mh">{t('menu.deadlineTitle')}</div>
      {opts.map(([n, label]) => (
        <button key={n} type="button" role="menuitem" className="zb-mi" onClick={() => onPick(shiftDay(d0, n))}><Flag className="w-4 h-4" />{label}</button>
      ))}
      <div className="flex items-center gap-2 px-2 py-1.5">
        <input type="date" className="kb-field zb-f h-9 px-2 text-sm flex-1" value={other} min={d0} onChange={(e) => setOther(e.target.value)} aria-label={t('menu.otherDate')} />
        <button type="button" className="kb-btn kb-btn-outline kb-btn-sm" disabled={!other} onClick={() => onPick(other)}>{t('menu.setDate')}</button>
      </div>
      <button type="button" role="menuitem" className="zb-mi" onClick={() => onPick('')}><X className="w-4 h-4" />{t('det.noDeadline')}</button>
    </BaseMenu>
  );
}

// who is on it: the people of the project (the whole team when the team has access) + nobody + invite
export function AssignMenu({ anchor, onClose, onPick, onInvite, map, members, me, current, canShare }) {
  const { t } = useTranslation('base');
  const rows = useMemo(() => {
    const inProject = [map.created_by, ...(map.shared_with || [])].filter(Boolean).map((e) => e.toLowerCase());
    const all = personRows(members, { me, value: current });
    return map.team_access ? all : all.filter((r) => r.me || r.former || inProject.includes(String(r.email).toLowerCase()));
  }, [map, members, me, current]);
  return (
    <BaseMenu anchor={anchor} onClose={onClose} label={t('det.owner')} testid="zb-assign-menu">
      <div className="zb-mh">{t('det.owner')}</div>
      {rows.map((r) => (
        <button key={r.email} type="button" role="menuitem" className="zb-mi" onClick={() => onPick(r.email)} data-testid="zb-assign-person" data-email={r.email}>
          <Avatar email={r.email} label={r.label} size="xs" /><span className="flex-1 min-w-0 truncate">{r.me ? t('det.assignMe') : r.label}</span>
          {current && current.toLowerCase() === String(r.email).toLowerCase() && <Check className="w-4 h-4" />}
        </button>
      ))}
      <button type="button" role="menuitem" className="zb-mi" onClick={() => onPick('')}><X className="w-4 h-4" />{t('det.assignNobody')}</button>
      {canShare && (
        <>
          <div className="border-t my-1" />
          <button type="button" role="menuitem" className="zb-mi" onClick={onInvite}><UserPlus className="w-4 h-4" />{t('det.invite')}</button>
        </>
      )}
    </BaseMenu>
  );
}

export function ProjectMenu({ anchor, onClose, rights, hideDone, onPeople, onOpenMap, onToggleDone, onArchive }) {
  const { t } = useTranslation('base');
  return (
    <BaseMenu anchor={anchor} onClose={onClose} label={t('proj.more')} testid="zb-proj-menu-list">
      <button type="button" role="menuitem" className="zb-mi" onClick={onPeople}><Users className="w-4 h-4" />{rights.share ? t('menu.shareAndPeople') : t('people.title')}</button>
      <button type="button" role="menuitem" className="zb-mi" onClick={onOpenMap}><MapIcon className="w-4 h-4" />{t('proj.openMap')}</button>
      <button type="button" role="menuitem" className="zb-mi" onClick={onToggleDone} data-testid="zb-hide-done"><CircleCheckBig className="w-4 h-4" />{hideDone ? t('proj.showDone') : t('proj.hideDone')}</button>
      {rights.owner && (
        <>
          <div className="border-t my-1" />
          <button type="button" role="menuitem" className="zb-mi text-destructive" onClick={onArchive}><Trash2 className="w-4 h-4" />{t('menu.archive')}</button>
        </>
      )}
    </BaseMenu>
  );
}

export function DayProjectMenu({ anchor, onClose, projects, onPick, current }) {
  const { t } = useTranslation('base');
  return (
    <BaseMenu anchor={anchor} onClose={onClose} label={t('comp.pickProject')} testid="zb-dayproj-menu">
      <div className="zb-mh">{t('comp.pickProject')}</div>
      {projects.map((p) => (
        <button key={p.id} type="button" role="menuitem" className="zb-mi" onClick={() => onPick(p.id)}>
          <span className="w-5 text-center" aria-hidden="true">{isEmoji(p.icon) ? p.icon : '•'}</span><span className="flex-1 min-w-0 truncate">{p.title}</span>{current === p.id && <Check className="w-4 h-4" />}
        </button>
      ))}
      <button type="button" role="menuitem" className="zb-mi" onClick={() => onPick(DAY_IDEAS)}><span className="w-5 text-center" aria-hidden="true">💡</span><span className="flex-1 min-w-0 truncate">{t('comp.ideas')}</span>{current === DAY_IDEAS && <Check className="w-4 h-4" />}</button>
    </BaseMenu>
  );
}

const EMOJIS = ['📦', '🏠', '🧰', '🎄', '🧳', '🎂', '🌱', '📣', '💼', '📚'];

export function NewProjectDialog({ onClose, onCreate, aiWorks, aiWhy }) {
  const { t } = useTranslation('base');
  const [name, setName] = useState('');
  const [goal, setGoal] = useState('');
  const [emoji, setEmoji] = useState(EMOJIS[0]);
  const [start, setStart] = useState('empty');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    const ok = await onCreate({ name: name.trim(), goal: goal.trim(), emoji, withAi: start === 'ai' && aiWorks });
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <BaseDialog label={t('np.title')} onClose={onClose} testid="zb-np">
      <h2>{t('np.title')}</h2>
      <p className="text-2xs text-muted-foreground">{t('np.private')}</p>
      <label className="zb-lab" htmlFor="zb-np-name">{t('np.name')}</label>
      <input id="zb-np-name" className="kb-field zb-f w-full h-10 px-3" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('np.namePh')} maxLength={120} autoFocus autoComplete="off"
        onKeyDown={(e) => { if (e.key === 'Enter') go(); }} data-testid="zb-np-name" />
      <label className="zb-lab" htmlFor="zb-np-goal">{t('np.goal')} <span className="text-muted-foreground font-normal">{t('np.optional')}</span></label>
      <input id="zb-np-goal" className="kb-field zb-f w-full h-10 px-3" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder={t('np.goalPh')} maxLength={300} autoComplete="off" />
      <div className="zb-lab">{t('np.icon')}</div>
      <div className="zb-seg" role="radiogroup" aria-label={t('np.icon')}>
        {EMOJIS.map((e) => <button key={e} type="button" role="radio" aria-checked={emoji === e} aria-pressed={emoji === e} onClick={() => setEmoji(e)}>{e}</button>)}
      </div>
      <div className="zb-lab">{t('np.start')}</div>
      <button type="button" className="zb-opt" role="radio" aria-checked={start === 'empty'} onClick={() => setStart('empty')} data-testid="zb-np-empty">
        <span className="zb-opt-ico"><ListChecks className="w-4 h-4" /></span><span><b>{t('np.startEmpty')}</b><span className="zb-opt-d">{t('np.startEmptyHint')}</span></span>
      </button>
      <button type="button" className="zb-opt" role="radio" aria-checked={start === 'ai'} aria-disabled={aiWorks ? undefined : 'true'} style={aiWorks ? undefined : { opacity: 0.5 }}
        title={aiWorks ? undefined : aiWhy} onClick={() => aiWorks && setStart('ai')} data-testid="zb-np-ai">
        <span className="zb-opt-ico"><Sparkles className="w-4 h-4" /></span><span><b>{t('np.withAi')}</b><span className="zb-opt-d">{t('np.withAiHint')}</span></span>
      </button>
      <div className="zb-dlg-foot">
        <button type="button" className="kb-btn kb-btn-ghost" onClick={onClose}>{t('np.cancel')}</button>
        <button type="button" className="kb-btn kb-btn-primary" onClick={go} disabled={!name.trim() || busy} data-testid="zb-np-create">{t('np.create')}</button>
      </div>
    </BaseDialog>
  );
}

export function QuickAddDialog({ onClose, projects, dayProjectId, onAdd, onNewProject, onAsk, aiWorks }) {
  const { t } = useTranslation('base');
  const [text, setText] = useState('');
  const [proj, setProj] = useState(dayProjectId === DAY_IDEAS ? '' : dayProjectId || (projects[0] && projects[0].id) || '');
  const [plan, setPlan] = useState('today');
  const go = async () => { if (!text.trim()) return; if (await onAdd(text.trim(), proj, plan)) onClose(); };
  return (
    <BaseDialog label={t('qa.title')} onClose={onClose} testid="zb-qa">
      <h2>{t('qa.title')}</h2>
      <input className="kb-field zb-f w-full h-11 px-3 mt-2" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('qa.what')} autoFocus autoComplete="off" enterKeyHint="done" maxLength={500}
        onKeyDown={(e) => { if (e.key === 'Enter') go(); }} data-testid="zb-qa-text" />
      <div className="zb-lab">{t('qa.project')}</div>
      <div className="zb-seg">
        {projects.map((p) => <button key={p.id} type="button" aria-pressed={proj === p.id} onClick={() => setProj(p.id)}>{isEmoji(p.icon) ? `${p.icon} ` : ''}{p.title.length > 16 ? `${p.title.slice(0, 15)}…` : p.title}</button>)}
        <button type="button" aria-pressed={proj === ''} onClick={() => setProj('')}>💡 {t('comp.ideas')}</button>
      </div>
      <div className="zb-lab">{t('chip.plan')}</div>
      <div className="zb-seg">
        {[['today', t('qa.today')], ['tomorrow', t('qa.tomorrow')], ['', t('qa.none')]].map(([k, l]) => <button key={k || 'none'} type="button" aria-pressed={plan === k} onClick={() => setPlan(k)}>{l}</button>)}
      </div>
      <div className="zb-dlg-foot">
        <button type="button" className="kb-btn kb-btn-ghost" onClick={onClose}>{t('np.cancel')}</button>
        <button type="button" className="kb-btn kb-btn-primary" onClick={go} disabled={!text.trim()} data-testid="zb-qa-add">{t('qa.add')}</button>
      </div>
      <div className="flex gap-2 flex-wrap mt-3 pt-3 border-t">
        <button type="button" className="kb-btn kb-btn-outline kb-btn-sm" onClick={onNewProject}><SquarePen className="w-4 h-4" /> {t('side.newProject')}</button>
        <button type="button" className="kb-btn kb-btn-outline kb-btn-sm" onClick={onAsk} disabled={!aiWorks}><Sparkles className="w-4 h-4" /> {t('qa.ask')}</button>
      </div>
    </BaseDialog>
  );
}

// The day: one tap for today and the six days after it, any other day in the date field below (Richard 17 Dec
// 2026). Opened from another week of the calendar, the form starts on that week's first day.
export function EventDialog({ onClose, onSave, day: firstDay }) {
  const { t } = useTranslation('base');
  const d0 = todayKey();
  const [title, setTitle] = useState('');
  const [day, setDay] = useState(firstDay || d0);
  const [time, setTime] = useState('');
  const [cals, setCals] = useState([]);
  const [cal, setCal] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    listKalendare().then((r) => {
      const list = ((r && r.calendars) || []).filter((c) => c.kind === 'shared' && c.can_write && !c.archived);
      setCals(list);
      if (list.length) setCal(list[0].id);
    }).catch(() => {});
  }, []);
  const go = async () => {
    if (!title.trim() || busy) return;
    setBusy(true);
    const ok = await onSave({ title: title.trim(), day, ...(time ? { time } : {}), ...(cal ? { calendar: cal } : {}) });
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <BaseDialog label={t('ev.title')} onClose={onClose} testid="zb-ev">
      <h2>{t('ev.title')}</h2>
      <label className="zb-lab" htmlFor="zb-ev-title">{t('ev.name')}</label>
      <input id="zb-ev-title" className="kb-field zb-f w-full h-10 px-3" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('ev.namePh')} maxLength={200} autoFocus autoComplete="off" data-testid="zb-ev-title" />
      <div className="zb-lab">{t('ev.day')}</div>
      <div className="zb-seg">
        {[0, 1, 2, 3, 4, 5, 6].map((n) => {
          const k = shiftDay(d0, n); // the Czech day brings its own dot ("so 19."), English has none ("Sat 19")
          return <button key={k} type="button" aria-pressed={day === k} onClick={() => setDay(k)} data-testid={`zb-ev-day-${n}`}>{n === 0 ? t('rel.today') : n === 1 ? t('rel.tomorrow') : `${fmtDate(parseDay(k), { weekday: 'short' })} ${fmtDate(parseDay(k), { day: 'numeric' })}`}</button>;
        })}
      </div>
      <label className="zb-lab" htmlFor="zb-ev-date">{t('ev.otherDay')}</label>
      <input id="zb-ev-date" type="date" className="kb-field zb-f h-10 px-3" style={{ maxWidth: '11rem' }} value={day} required
        onChange={(e) => { if (e.target.value) setDay(e.target.value); }} data-testid="zb-ev-date" />
      <label className="zb-lab" htmlFor="zb-ev-time">{t('ev.time')}</label>
      <input id="zb-ev-time" type="time" className="kb-field zb-f h-10 px-3" style={{ maxWidth: '9rem' }} value={time} onChange={(e) => setTime(e.target.value)} />
      {cals.length > 0 && (
        <>
          <div className="zb-lab">{t('ev.for')}</div>
          <div className="zb-seg">
            {cals.map((c) => <button key={c.id} type="button" aria-pressed={cal === c.id} onClick={() => setCal(c.id)}>{c.name}</button>)}
            <button type="button" aria-pressed={cal === ''} onClick={() => setCal('')}>{t('ev.justMe')}</button>
          </div>
        </>
      )}
      <div className="zb-dlg-foot">
        <button type="button" className="kb-btn kb-btn-ghost" onClick={onClose}>{t('np.cancel')}</button>
        <button type="button" className="kb-btn kb-btn-primary" onClick={go} disabled={!title.trim() || busy} data-testid="zb-ev-save">{t('ev.save')}</button>
      </div>
    </BaseDialog>
  );
}

export function OpenMapDialog({ map, nodeTitle, onClose, onGo }) {
  const { t } = useTranslation('base');
  return (
    <BaseDialog label={t('map.title')} onClose={onClose} testid="zb-map-dlg">
      <h2 className="flex items-center gap-2"><MapIcon className="w-5 h-5" /> {t('map.title')}</h2>
      <p className="text-sm mt-2">{nodeTitle ? t('map.textNode', { project: map.title, title: nodeTitle }) : t('map.text', { project: map.title })}</p>
      <p className="text-2xs text-muted-foreground mt-2">{t('map.back')}</p>
      <div className="zb-dlg-foot">
        <button type="button" className="kb-btn kb-btn-ghost" onClick={onClose}>{t('np.cancel')}</button>
        <button type="button" className="kb-btn kb-btn-primary" onClick={onGo} data-testid="zb-map-go">{t('proj.openMap')}</button>
      </div>
    </BaseDialog>
  );
}

// people in a project I cannot share: who is in it and who may invite more
export function PeopleDialog({ map, me, nameOf, onClose }) {
  const { t } = useTranslation('base');
  const rows = [];
  const seen = new Set();
  const add = (email, role) => { const k = String(email || '').toLowerCase(); if (!k || seen.has(k)) return; seen.add(k); rows.push({ email, role }); };
  add(map.created_by, 'owner');
  for (const e of map.shared_with_edit || []) add(e, 'comanager');
  for (const e of map.shared_with_work || []) add(e, 'work');
  for (const e of map.shared_with || []) add(e, 'read');
  const sharers = [map.created_by, ...(map.shared_with_edit || [])].filter(Boolean);
  return (
    <BaseDialog label={t('people.title')} onClose={onClose} testid="zb-people-dlg">
      <h2>{t('people.title')}</h2>
      <p className="text-2xs text-muted-foreground">{map.title}</p>
      {rows.map((r) => (
        <div key={r.email} className="zb-member">
          <Avatar email={r.email} label={r.email === me ? '' : nameOf(r.email)} size="lg" />
          <span className="flex-1 min-w-0"><b className="block truncate">{r.email === me ? `${nameOf(r.email)} (${t('det.you')})` : nameOf(r.email)}</b><span className="zb-nav-sub">{t(`people.${r.role}`)}</span></span>
        </div>
      ))}
      {map.team_access && <p className="zb-small">{t(map.team_access === 'edit' ? 'people.teamEdit' : 'people.teamRead')}</p>}
      <p className="zb-small">{t('people.whoShares', { names: sharers.map((e) => (e === me ? t('det.you') : nameOf(e))).join(', ') })}</p>
      <div className="zb-dlg-foot"><button type="button" className="kb-btn kb-btn-primary" onClick={onClose}>{t('people.done')}</button></div>
    </BaseDialog>
  );
}
