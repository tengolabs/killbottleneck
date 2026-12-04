// People — THE one source of "who can I pick" and "who is this" for the whole client
// (analysis 5, x5-4: eight different pickers on 21 places each built their own list).
//
//   const [members, reload] = usePeople();            // the shared directory (team + external contacts)
//   const rows = personRows(members, { me, externals, exclude, value });
//   const nameOf = usePersonLabel();  nameOf(email)   // a person is shown by NAME everywhere
//
// The look of the list is components/shared/PersonPicker.jsx; this file is the data:
// one order (me first, then by name), one mark for "me", one way to tell two equal names apart
// (the address, small), one search (name or address, accents ignored), one answer to "is this
// person away" and one question before work goes to somebody without access to the project.
import { useCallback, useEffect, useState } from 'react';
import i18next from 'i18next';
import { useAuth } from '@/lib/AuthContext';
import { askConfirm } from '@/lib/appDialogs';
import { memberLabel, labelForEmail } from '@/lib/memberLabel';
import { isExternalOwner, useMembersWithContacts } from '@/lib/externalContacts';
import { listKdoJePryc } from '@/api/udalosti';
import { todayKey } from '@/lib/day';

const lower = (v) => String(v || '').trim().toLowerCase();
const fold = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// the directory of the signed-in user (team + external contacts with external:true)
export function usePeople() {
  const { user } = useAuth();
  return useMembersWithContacts(user);
}

// email → name, for places deep in the tree that have no `members` prop
export function usePersonLabel() {
  const [members] = usePeople();
  return useCallback((email) => labelForEmail(members, email), [members]);
}

// The rows a picker offers. Always the same shape and the same order:
//   me first · the team by name · external contacts by name (only with `externals`)
//   { email, id, label, hint, me, external, former, search }
// `hint` is the address — filled only where two people carry the same name.
// `value` / `extra`: addresses that must be shown although nobody in the directory has them
// (the current assignee whose account was deleted) — they come first, marked `former`.
export function personRows(members, { me = '', externals = false, exclude = [], value = '', extra = [] } = {}) {
  const skip = new Set((exclude || []).map(lower));
  const mine = lower(me);
  const seen = new Set();
  const rows = [];
  for (const m of members || []) {
    const key = lower(m.email);
    if (!key || seen.has(key) || skip.has(key) || (m.external && !externals)) continue;
    seen.add(key);
    rows.push({
      email: m.email, id: m.id || '', label: memberLabel(m), hint: '', external: !!m.external, former: false,
      me: !m.external && key === mine,
      search: fold([m.name, m.full_name, m.external ? m.contact_email : m.email].filter(Boolean).join(' ')),
    });
  }
  const names = {};
  for (const r of rows) if (!r.external) names[fold(r.label)] = (names[fold(r.label)] || 0) + 1;
  for (const r of rows) if (!r.external && names[fold(r.label)] > 1 && r.label !== r.email) r.hint = r.email;
  rows.sort((a, b) => (a.external - b.external) || (b.me - a.me)
    || a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }) || a.email.localeCompare(b.email));
  // addresses outside the directory, only while the team is loaded (otherwise everybody would flash as "former")
  const teamLoaded = (members || []).some((m) => !m.external);
  const out = [];
  for (const e of [value, ...(extra || [])]) {
    const key = lower(e);
    if (!key || seen.has(key) || skip.has(key)) continue;
    seen.add(key);
    if (isExternalOwner(e)) {
      // a contact I do not see (somebody's private one, or deleted): anonymous, never the pseudo address
      out.push({ email: e, id: '', label: i18next.t('nav:externalContacts.unknown'), hint: '', external: true, former: false, me: false, search: '' });
    } else {
      out.push({ email: e, id: '', label: teamLoaded ? i18next.t('nav:formerMember.option', { email: e }) : e, hint: '', external: false, former: teamLoaded, me: key === mine, search: fold(e) });
    }
  }
  return [...out.filter((r) => !r.external), ...rows, ...out.filter((r) => r.external)];
}

export const personMatches = (row, query) => {
  const q = fold(query).trim();
  return !q || row.search.includes(q) || fold(row.label).includes(q);
};

// ---------- who is away ----------
// The app already knows it (absence calendars, GET /api/kb/away — My day and the calendar show it);
// pickers mark the same people. One request per day, shared by every picker for a minute.
const awayCache = new Map(); // day → { at, promise }
const loadAway = (day) => {
  const hit = awayCache.get(day);
  if (hit && Date.now() - hit.at < 60000) return hit.promise;
  const promise = listKdoJePryc(day, day)
    .then((r) => {
      const out = {};
      for (const a of (r && r.away) || []) {
        const key = lower(a.email);
        if (!out[key] || a.to > out[key].to) out[key] = { from: a.from, to: a.to, title: a.title || '', calendar: a.calendar || '' };
      }
      return out;
    })
    // the mark is extra information: without it the picker works as it did before
    .catch(() => { awayCache.delete(day); return {}; });
  awayCache.set(day, { at: Date.now(), promise });
  return promise;
};
window.addEventListener?.('kb-udalosti-changed', () => awayCache.clear());

// { [address in lower case]: { from, to, title, calendar } } for `day` ('' = today); `on` = ask only when shown
export function useAway(day, on = true) {
  const [away, setAway] = useState({});
  const wanted = /^\d{4}-\d{2}-\d{2}$/.test(day || '') ? day : todayKey();
  useEffect(() => {
    if (!on) return undefined;
    let alive = true;
    loadAway(wanted).then((m) => { if (alive) setAway(m); });
    return () => { alive = false; };
  }, [wanted, on]);
  return away;
}
export const awayOf = (away, email) => (away && away[lower(email)]) || null;

// ---------- access to the project when work is assigned ----------
// access = { ownerEmail, sharedWith, sharedWithWork, sharedWithEdit, teamAccess, title }
// Whoever may save a project may also share it by name (owner, co-manager) — or the whole team edits
// it and then nobody is outside. So a picker that is offered at all can always share; who may not
// save gets the picker greyed as a whole (lib/permissions.js `assign`).
export function accessOfMap(map) {
  if (!map) return null;
  return {
    ownerEmail: map.created_by || '', title: map.title || '',
    sharedWith: map.shared_with || [], sharedWithWork: map.shared_with_work || [], sharedWithEdit: map.shared_with_edit || [],
    teamAccess: map.team_access || '',
  };
}
const inList = (list, email) => (list || []).some((x) => lower(x) === email);
// 'work' = can do the work without a question · 'read' = sees the project read-only · 'none'
export function accessLevelOf(access, email) {
  const e = lower(email);
  if (!access || !e || isExternalOwner(email)) return 'work'; // an external contact has no account — nothing to share
  if (lower(access.ownerEmail) === e || inList(access.sharedWithWork, e) || inList(access.sharedWithEdit, e) || access.teamAccess === 'edit') return 'work';
  if (inList(access.sharedWith, e) || access.teamAccess) return 'read';
  return 'none';
}

// THE question before work goes to somebody who cannot do it in this project (Richard 20 Aug 2026:
// "whoever gets a task must be able to do it — or the one who assigns must be offered to give other
// rights"). The same from every picker:
//   no access        → "share as a collaborator and assign?"   no = nothing happens
//   reads only       → "give collaborator rights?"             no = assigned anyway (a reader can finish their own step)
// share(email) does the sharing and resolves true when it worked. Resolves: assign or not.
export async function confirmAssign({ email, name, access, share }) {
  const level = accessLevelOf(access, email);
  if (level === 'work') return true;
  if (!share) return level === 'read';
  const vars = { name: name || email, title: access.title || i18next.t('common:misc.untitled') };
  if (!(await askConfirm(i18next.t(level === 'read' ? 'tasks:tasksPage.confirmUpgradeAssign' : 'tasks:tasksPage.confirmShareAssign', vars)))) return level === 'read';
  const ok = await share(email);
  return !!ok || level === 'read';
}
