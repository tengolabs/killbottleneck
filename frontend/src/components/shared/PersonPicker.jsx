import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown, Loader2, Plane, Search } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import ExternalContactDialog from '@/components/shared/ExternalContactDialog';
import { extPseudoEmail } from '@/lib/externalContacts';
import { useAuth } from '@/lib/AuthContext';
import { useBusy } from '@/hooks/useBusy';
import { formatDeadline } from '@/lib/nodeMeta';
import { personRows, personMatches, useAway, awayOf, accessLevelOf, confirmAssign } from '@/lib/people';
import { DENIED_CLASS, deniedTitle } from '@/lib/permissions';
import { cn } from '@/lib/utils';

// THE picker of a person (analysis 5, x5-4) — one list for every place that chooses somebody:
//   <PersonPicker value onChange members />                       one person, opens from a field
//   <PersonPicker …>{<button>…</button>}</PersonPicker>            the same list from the caller's own trigger
//   <PeopleChecklist values onChange members />                   several people (invitees, members of a calendar)
// What every one of them shows, the same way (data: lib/people.js):
//   the NAME (the address only small, where two people share a name, and in the tooltip) · me first, marked ·
//   search by typing a name or an address · who is away (✈, for `awayDay`, default today) ·
//   a former member / an unknown external contact only as the current value.
// Assigning work (`access` = lib/people.js accessOfMap): two groups — who can work in the project and
// who cannot yet; picking the second asks once ("share and assign?") and shares through `onShareAdd`.
// Where I may not assign at all, the caller passes `denied` (the reason) and the whole control is greyed.
// `externals`: also offers the external contacts; with `onContactsChanged` also the way to add one.
// A choice that saves (`onChange` returns a promise) runs once: hooks/useBusy.

const coarse = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

function PersonText({ row, away }) {
  const { t } = useTranslation();
  const a = away ? awayOf(away, row.email) : null;
  return (
    <>
      <span className="min-w-0 flex-1 truncate text-left" title={row.external || row.former ? undefined : row.email}>
        <span data-person-name>{row.label}</span>
        {row.me && <span className="ml-1.5 text-2xs text-muted-foreground" data-person-me>{t('people.me')}</span>}
        {row.hint && <span className="ml-1.5 text-2xs text-muted-foreground" data-person-hint>{row.hint}</span>}
      </span>
      {a && (
        <span className="shrink-0 inline-flex items-center gap-1 text-2xs text-amber-700 dark:text-amber-400" data-person-away
          title={[a.calendar, a.title].filter(Boolean).join(' · ')}>
          <Plane className="w-3 h-3" /> {t('people.awayUntil', { date: formatDeadline(a.to) })}
        </span>
      )}
    </>
  );
}

const rowCls = 'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none cursor-pointer hover:bg-accent hover:text-accent-foreground data-[active=true]:bg-accent data-[active=true]:text-accent-foreground';
const groupCls = 'px-2 pt-2 pb-1 text-2xs font-medium text-muted-foreground';

function SearchField({ value, onChange, onKeyDown, autoFocus, id }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-2 border-b px-2">
      <Search className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        autoFocus={autoFocus}
        placeholder={t('people.search')}
        aria-label={t('people.search')}
        data-person-search
        className="h-9 w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
      />
    </div>
  );
}

export default function PersonPicker({
  value = '', onChange, members = [],
  none, specials, placeholder,
  externals = false, exclude, extra, valueKey = 'email',
  access, onShareAdd, onContactsChanged,
  awayDay, away: showAway = false,
  id, testId, disabled = false, denied = '', className, align = 'start', children,
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const [contactsOpen, setContactsOpen] = useState(false);
  const [busy, run] = useBusy();
  const listRef = useRef(null);
  const away = useAway(awayDay, showAway && open);

  // the caller's value is an address, or (pages) a user id
  const special = (specials || []).find((s) => s.value === value) || null;
  // the current value is always in the list (a former member, an unknown contact) — unless it is a special row
  const rowsAll = useMemo(
    () => personRows(members, { me: user?.email, externals, exclude, value: valueKey === 'email' && !special ? value : '', extra }),
    [members, user?.email, externals, exclude, value, valueKey, extra, special],
  );
  const keyOf = (r) => (valueKey === 'id' ? r.id : r.email);
  const current = rowsAll.find((r) => keyOf(r) === value) || null;

  // groups: with a project → who can work in it / who cannot yet; then the external contacts
  const groups = useMemo(() => {
    const shown = rowsAll.filter((r) => personMatches(r, query));
    const team = shown.filter((r) => !r.external);
    const ext = shown.filter((r) => r.external);
    const out = [];
    if (access) {
      const level = (r) => (r.email === value ? 'work' : accessLevelOf(access, r.email));
      const inside = team.filter((r) => level(r) !== 'none');
      const outside = team.filter((r) => level(r) === 'none');
      if (inside.length) out.push({ key: 'access', label: t('nav:ownerSelect.hasAccess'), rows: inside });
      // without a way to share at all (a map not saved yet) the others are not offered, as before
      if (outside.length && onShareAdd) out.push({ key: 'others', label: t('nav:ownerSelect.others'), rows: outside });
    } else if (team.length) out.push({ key: 'team', label: '', rows: team });
    if (ext.length) out.push({ key: 'external', label: t('nav:externalContacts.group'), rows: ext });
    return out;
  }, [rowsAll, query, access, value, onShareAdd, t]);

  const topRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const tops = [];
    if (none !== undefined && none !== null) tops.push({ value: '', label: none });
    for (const s of specials || []) tops.push(s);
    return q ? tops.filter((s) => String(s.label).toLowerCase().includes(q)) : tops;
  }, [none, specials, query]);

  // one flat list for the keyboard
  const flat = useMemo(() => {
    const f = topRows.map((s) => ({ key: `s:${s.value}`, pick: s.value, special: s }));
    for (const g of groups) for (const r of g.rows) f.push({ key: `p:${r.email}`, pick: keyOf(r), row: r });
    return f;
  }, [topRows, groups, valueKey]);

  useEffect(() => { if (open) { setQuery(''); setActive(-1); } }, [open]);
  useEffect(() => { setActive(query.trim() && flat.length ? 0 : -1); }, [query]);
  useEffect(() => {
    if (active < 0) return;
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const pick = (item) => {
    setOpen(false);
    return run(async () => {
      if (item.row && access) {
        if (!(await confirmAssign({ email: item.row.email, name: item.row.label, access, share: onShareAdd }))) return;
      }
      await onChange?.(item.pick, item.row || null);
    });
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(flat.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (flat[active]) pick(flat[active]); }
  };

  const activeKey = flat[active]?.key;
  const option = (key, selected, content, onClick, extraProps = {}) => (
    <div key={key} role="option" aria-selected={selected} data-active={activeKey === key} className={rowCls} onClick={onClick} {...extraProps}>
      <Check className={cn('w-3.5 h-3.5 shrink-0', selected ? 'opacity-100' : 'opacity-0')} />
      {content}
    </div>
  );

  const triggerText = current ? current.label : special ? special.label : (value && valueKey === 'email' ? value : (none ?? placeholder ?? t('people.pick')));
  const isEmpty = !current && !special;
  const title = current && !current.external && !current.former ? current.email : undefined;

  const trigger = children || (
    <button
      type="button"
      id={id}
      role="combobox"
      aria-expanded={open}
      aria-haspopup="listbox"
      data-testid={testId}
      data-person-picker
      data-value={value || ''}
      title={title}
      disabled={disabled || !!busy}
      className={cn(
        'kb-tap flex h-9 w-full items-center justify-between gap-2 whitespace-nowrap rounded-md border bg-transparent px-3 py-2 text-sm kb-field focus:outline-none disabled:cursor-not-allowed disabled:opacity-50',
        isEmpty && placeholder !== undefined && none === undefined && 'text-muted-foreground',
        className,
      )}
    >
      <span className="truncate" data-person-value>{triggerText}</span>
      {busy ? <Loader2 className="h-4 w-4 shrink-0 animate-spin opacity-50" /> : <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />}
    </button>
  );

  if (denied) {
    // why I may not choose here — the value stays readable, greyed, with the reason (lib/permissions.js)
    return (
      <span data-denied="person" aria-disabled="true" title={deniedTitle(triggerText, denied)} className={cn('inline-flex max-w-full', DENIED_CLASS)}>
        <span className="pointer-events-none inline-flex max-w-full">{trigger}</span>
      </span>
    );
  }

  return (
    <>
      {/* modal, as the select it replaces: only so does the wheel scroll the list when it opens over a window */}
      <Popover modal open={open} onOpenChange={(v) => { if (!disabled && !busy) setOpen(v); }}>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        <PopoverContent align={align} className="w-72 max-w-[calc(100vw-2rem)] p-0" data-person-list onClick={(e) => e.stopPropagation()}
          onOpenAutoFocus={(e) => { if (coarse()) e.preventDefault(); }}>
          <SearchField value={query} onChange={setQuery} onKeyDown={onKeyDown} />
          <div ref={listRef} role="listbox" className="max-h-[min(18rem,50vh)] overflow-y-auto overscroll-contain p-1">
            {topRows.map((s) => option(`s:${s.value}`, value === s.value || (!value && s.value === ''),
              <span className="min-w-0 flex-1 truncate text-left">{s.label}</span>,
              () => pick({ pick: s.value, special: s }), { 'data-special': s.value || 'none' }))}
            {groups.map((g) => (
              <div key={g.key} role="group" data-person-group={g.key}>
                {g.label && <p className={groupCls}>{g.label}</p>}
                {g.rows.map((r) => option(`p:${r.email}`, keyOf(r) === value, <PersonText row={r} away={showAway ? away : null} />,
                    () => pick({ pick: keyOf(r), row: r }),
                    { 'data-email': r.email, 'data-person-option': r.former ? 'former' : r.external ? 'external' : 'member' }))}
              </div>
            ))}
            {flat.length === 0 && groups.every((g) => !g.rows.length) && (
              <p className="px-2 py-2 text-xs text-muted-foreground" data-person-empty>{t(query.trim() ? 'people.noMatch' : 'people.nobody')}</p>
            )}
            {externals && onContactsChanged && !query.trim() && (
              <div className="mt-1 border-t pt-1">
                <div role="option" aria-selected="false" className={rowCls} data-person-action="add-contact" onClick={() => { setOpen(false); setContactsOpen(true); }}>
                  <span className="w-3.5 shrink-0" />{t('nav:externalContacts.addNew')}
                </div>
                {rowsAll.some((r) => r.external && r.id) && (
                  <div role="option" aria-selected="false" className={rowCls} data-person-action="manage-contacts" onClick={() => { setOpen(false); setContactsOpen(true); }}>
                    <span className="w-3.5 shrink-0" />{t('nav:externalContacts.manage')}
                  </div>
                )}
              </div>
            )}
          </div>
        </PopoverContent>
      </Popover>
      {externals && onContactsChanged && (
        <ExternalContactDialog
          open={contactsOpen}
          onClose={() => { setContactsOpen(false); onContactsChanged?.(); }}
          onCreated={(c) => {
            setContactsOpen(false);
            onContactsChanged?.();
            run(() => onChange?.(extPseudoEmail(c.id), null)); // the new contact is chosen straight away
          }}
        />
      )}
    </>
  );
}

// Whose work is it — the picker of an assignee (a task, many tasks at once, a rule, a kanban column):
// the team by access to the project, the external contacts, "Nobody", who is away today.
export function AssigneeField({ mapAccess, ...props }) {
  const { t } = useTranslation('nav');
  return <PersonPicker externals away none={t('ownerSelect.none')} access={mapAccess} {...props} />;
}

// Several people at once — the same rows, the same order, the same search, shown in place.
// values = addresses; onChange(next, email, checked). `optionTestId(email)` keeps a stable handle per row.
/**
 * @param {{
 *   values?: string[], onChange: (next: string[], email?: string, checked?: boolean) => void,
 *   members?: Array<object>, exclude?: string[], awayDay?: string, away?: boolean, disabled?: boolean,
 *   testId?: string, optionTestId?: (email: string) => string, className?: string, emptyText?: string,
 * }} props
 */
export function PeopleChecklist({
  values = [], onChange, members = [], exclude, awayDay, away: showAway = true,
  disabled = false, testId, optionTestId, className, emptyText,
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [query, setQuery] = useState('');
  const away = useAway(awayDay, showAway);
  const rows = useMemo(() => personRows(members, { me: user?.email, exclude, extra: values }), [members, user?.email, exclude, values]);
  const shown = rows.filter((r) => personMatches(r, query));
  const chosen = new Set(values.map((v) => String(v).toLowerCase()));
  const toggle = (r, on) => onChange?.(on ? values.concat([r.email]) : values.filter((v) => String(v).toLowerCase() !== r.email.toLowerCase()), r.email, on);
  return (
    <div className={cn('rounded-md border', className)} data-person-checklist>
      <SearchField value={query} onChange={setQuery} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
      <div className="max-h-36 overflow-y-auto p-1 space-y-0.5" role="group" data-testid={testId}>
        {shown.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground" data-person-empty>{query.trim() ? t('people.noMatch') : (emptyText || t('people.nobody'))}</p>}
        {shown.map((r) => (
          <label key={r.email} className="flex items-center gap-2 rounded px-2 py-1 text-sm cursor-pointer hover:bg-secondary" data-email={r.email}
            data-person-option={r.former ? 'former' : 'member'}>
            <input type="checkbox" checked={chosen.has(r.email.toLowerCase())} disabled={disabled} onChange={(e) => toggle(r, e.target.checked)}
              data-testid={optionTestId ? optionTestId(r.email) : undefined} />
            <PersonText row={r} away={showAway ? away : null} />
          </label>
        ))}
      </div>
    </div>
  );
}
