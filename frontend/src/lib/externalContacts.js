// Externí kontakty (Richard 11. 8. 2026): lidé mimo systém — účetní, dodavatelé —
// kterým jde zadat uzel/úkol s termínem. Nemají účet, NIKDY jim nic nechodí
// a o ničem nevědí; čistě interní evidence pro sekci „Zadal jsem".
//
// Řešitel se v datech (node.data.owner, tasks.assignee_email) nese jako
// PSEUDO-E-MAIL ext-<id kontaktu>@kontakt.invalid — serverové dvojče helpers.js
// (isExternalOwner/extContactId/extPseudoEmail), formát držet 1:1. Jméno žije
// JEN v kolekci external_contacts pod RLS: privátní kontakt vidí jen zakladatel,
// ostatním se totéž id ukáže jako anonymní „Externí kontakt".
import { useCallback, useEffect, useRef, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { getMembers } from '@/api/kb';

const EXT_OWNER_RE = /^ext-([a-z0-9]+)@kontakt\.invalid$/;

export const isExternalOwner = (v) =>
  typeof v === 'string' && EXT_OWNER_RE.test(v.trim().toLowerCase());

export const extContactId = (v) => {
  if (typeof v !== 'string') return '';
  const m = v.trim().toLowerCase().match(EXT_OWNER_RE);
  return m ? m[1] : '';
};

export const extPseudoEmail = (contactId) => `ext-${String(contactId).toLowerCase()}@kontakt.invalid`;

// Kontakty převlečené za členy: stejný tvar jako řádky z /api/kb/members
// (email/name/full_name), takže memberLabel, iniciály i sorty fungují beze změny.
// Navíc `external: true` — výběry podle toho kreslí vlastní skupinu a správa
// členů je nikdy nenačítá (ta jde mimo getMembers, přímo přes users).
export const contactsToMemberRows = (contacts) =>
  (contacts || []).map((c) => ({
    id: c.id,
    email: extPseudoEmail(c.id),
    name: c.name,
    full_name: c.name,
    external: true,
    private: !!c.private,
    note: c.note || '',
    contact_email: c.email || '',
  }));

// Seznam kontaktů viditelných přihlášenému (RLS: veřejné + moje privátní).
export const listExternalContacts = async () => {
  try {
    return await base44.entities.ExternalContact.list('name', 500);
  } catch (err) {
    return []; // bez kontaktů se aplikace chová jako dřív
  }
};

// Members of the instance + external contacts in ONE list (contacts carry external:true) —
// THE directory of people for the whole client (analysis 5, x5-4). It is one shared store: every
// page and every picker reads the same rows, a reload (after the contact directory changed, or
// when another screen mounts) reaches all of them at once. Pickers and names go through
// lib/people.js (usePeople / personRows), which is built on this.
const dir = { userId: '', members: [], key: '[]', loadedAt: 0, loading: null, retries: 0, timer: null, subs: new Set() };
const emitDir = () => { for (const f of dir.subs) f(dir.members); };
function loadDirectory() {
  if (dir.loading) return dir.loading;
  const forUser = dir.userId;
  let teamFailed = false;
  dir.loading = Promise.all([
    getMembers().catch(() => { teamFailed = true; return null; }),
    listExternalContacts(),
  ]).then(([team, contacts]) => {
    dir.loading = null;
    if (forUser !== dir.userId) return; // signed out / another account in the meantime
    // A failed read of the members used to leave an empty list until a manual reload: an empty assignee
    // picker and e-mails instead of names (code analysis 4, F5-08). Keep what is already shown and ask
    // again — 5 s, 20 s, then once a minute, six times at most.
    const next = [...(team || dir.members.filter((m) => !m.external)), ...contactsToMemberRows(contacts)];
    const key = JSON.stringify(next);
    dir.loadedAt = Date.now();
    // the same rows keep the same array: forms that reset on a new `members` must not lose typed text
    if (key !== dir.key) { dir.key = key; dir.members = next; emitDir(); }
    clearTimeout(dir.timer);
    if (teamFailed && dir.retries < 6) {
      dir.retries += 1;
      dir.timer = setTimeout(loadDirectory, dir.retries === 1 ? 5000 : dir.retries === 2 ? 20000 : 60000);
    } else if (!teamFailed) dir.retries = 0;
  });
  return dir.loading;
}

// reload() — call after the contact directory changed (onContactsChanged).
export function useMembersWithContacts(user) {
  const userId = user?.id || '';
  const [members, setMembers] = useState(() => (userId && dir.userId === userId ? dir.members : []));
  useEffect(() => {
    if (!userId) return undefined;
    if (dir.userId !== userId) {
      clearTimeout(dir.timer);
      Object.assign(dir, { userId, members: [], key: '[]', loadedAt: 0, loading: null, retries: 0 });
      emitDir();
    }
    dir.subs.add(setMembers);
    setMembers(dir.members);
    // every screen that mounts asks again (as each page did before); screens mounting together share one request
    if (Date.now() - dir.loadedAt > 2000) loadDirectory();
    return () => { dir.subs.delete(setMembers); };
    // the ID, not the identity of the `user` object (patchUser makes a new one — F3-04)
  }, [userId]);
  // a rename in the account dialog shows in the member list
  const name = `${user?.full_name || ''}|${user?.name || ''}`;
  const lastName = useRef(name);
  useEffect(() => {
    if (lastName.current === name) return;
    lastName.current = name;
    if (userId) loadDirectory();
  }, [name, userId]);
  const reload = useCallback(() => { if (userId && dir.userId === userId) loadDirectory(); }, [userId]);
  return [members, reload];
}
