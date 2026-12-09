// A repeated load of a list of projects downloads in full only what changed since the last one.
//
// A screen computed from whole projects (Tasks) used to download ALL of them, steps included,
// after every change of any project — measured on a large account: 9.95 MB and about 50 s on a
// slow line after each row action. The cheap listing (no steps) already says which projects
// there are, in which order and in which version (`updated_date`), so:
//   - a project that is new, or whose version differs from the one downloaded last → downloaded;
//   - a project whose record on the screen is not the one a load put there (a row action, an
//     added or removed step wrote into it meanwhile) → downloaded: such a write may carry OLDER
//     content than the version remembered (its answer came after the load), and nothing else
//     would ever correct it;
//   - a project the listing does not hold any more (deleted, unshared) → dropped. An archived
//     project stays in the listing — the screen filters those itself;
//   - the rest stays as the screen holds it, with the listing's own fields laid over it — the
//     server rewrites the share columns of a project WITHOUT moving its version
//     (pb_hooks/helpers.js writeShareMirror), so the version alone would miss that;
//   - the order is the listing's.
// The identity of a record is the signal "nobody wrote into it since the load": every local
// write makes a new object, and the assembly keeps the object where nothing differs.
// The decision and the assembly are pure functions (tests/reload-changed-unit.js); this module
// imports nothing but the pager, so Node can load it as it is.
import { listAllPages } from './listAll.js';

// ids per request — a filter of 30 ids is under 1 kB of URL
export const ID_BATCH = 30;
// more changed projects than this many requests → one plain listing of everything is cheaper
export const MAX_BATCHES = 3;

// What a load remembers: id → { v: version of the full record downloaded last, rec: the object
// the load put on the screen }.
export const heldOf = (list) => new Map((list || []).map((m) => [m.id, { v: m.updated_date, rec: m }]));

// Which projects of the fresh listing must be downloaded in full.
//   meta    fresh listing (cheap records: id + updated_date + the listing's fields)
//   held    what the last load remembered (heldOf / heldAfter)
//   shown   the list the screen holds now
export function changedIds(meta, held, shown) {
  const onScreen = new Map((shown || []).map((m) => [m.id, m]));
  return (meta || [])
    .filter((m) => { const h = held.get(m.id); return !h || h.v !== m.updated_date || onScreen.get(m.id) !== h.rec; })
    .map((m) => m.id);
}

// Many changed projects → read everything with one listing, as the first load does: more than
// MAX_BATCHES requests by id, or more than half of what the listing holds.
export const readAllInstead = (wantedCount, listedCount, size = ID_BATCH) =>
  wantedCount > MAX_BATCHES * size || wantedCount * 2 > listedCount;

const sameValue = (a, b) => a === b
  || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]));

// The new list: the listing's order; a downloaded record where there is one, otherwise the
// held one with the listing's fields over it — the SAME object when none of them differs. A
// project wanted and not downloaded (gone between the two requests) and a project the screen
// does not hold are left out. Nothing differs at all → `shown` itself (nothing to redraw).
//   wanted   ids that were asked for (changedIds)
//   fetched  the full records that arrived
//   keys     the DTO fields the cheap listing really carries (the rest of a cheap record is
//            defaults — it must never overwrite a full one)
export function assembleReload(meta, shown, wanted, fetched, keys) {
  const byId = (list) => new Map((list || []).map((m) => [m.id, m]));
  const fresh = byId(fetched);
  const old = byId(shown);
  const asked = new Set(wanted || []);
  const out = [];
  for (const m of meta || []) {
    if (asked.has(m.id)) {
      if (fresh.has(m.id)) out.push(fresh.get(m.id));
      continue;
    }
    const kept = old.get(m.id);
    if (!kept) continue;
    const differs = (keys || []).filter((k) => !sameValue(kept[k], m[k]));
    if (!differs.length) { out.push(kept); continue; }
    const over = {};
    for (const k of differs) over[k] = m[k];
    out.push({ ...kept, ...over });
  }
  const list = shown || [];
  return out.length === list.length && out.every((m, i) => m === list[i]) ? list : out;
}

// What to remember after such a load: the objects of the assembled list; what was downloaded
// now carries its own version (it may be newer than the listing's), what was kept the one it had.
export function heldAfter(list, held, fetched) {
  const fresh = new Set((fetched || []).map((m) => m.id));
  const next = new Map();
  for (const m of list || []) {
    if (fresh.has(m.id)) next.set(m.id, { v: m.updated_date, rec: m });
    else if (held.has(m.id)) next.set(m.id, { v: held.get(m.id).v, rec: m });
  }
  return next;
}

// The assembled list was computed from `base` (the screen when the load decided); the screen
// may hold something else by now. A kept project somebody wrote into meanwhile keeps that
// write — its object then differs from the remembered one, so the next load downloads it. A
// downloaded project wins over such a write. A project the screen dropped meanwhile (deleted,
// archived, restored from the archive here) stays dropped, and one it put in meanwhile (an
// "Undo") stays in, in front — the listing was read before either; the next load settles both.
export function overCurrent(list, base, current, wanted) {
  if (current === base) return list;
  const was = new Map((base || []).map((m) => [m.id, m]));
  const now = new Map((current || []).map((m) => [m.id, m]));
  const asked = new Set(wanted || []);
  const inList = new Set(list.map((m) => m.id));
  const putIn = current.filter((m) => !was.has(m.id) && !inList.has(m.id));
  const out = putIn.concat(list.filter((m) => !(was.has(m.id) && !now.has(m.id))).map((m) => {
    const c = now.get(m.id);
    return !asked.has(m.id) && c && was.has(m.id) && c !== was.get(m.id) ? c : m;
  }));
  return out.length === current.length && out.every((m, i) => m === current[i]) ? current : out;
}

export function idBatches(ids, size = ID_BATCH) {
  const out = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

// PocketBase filter for a set of ids; the ids come from the server's own listing, quoted anyway
export const idFilter = (ids) => ids.map((id) => `id="${String(id).replace(/[\\"]/g, '\\$&')}"`).join('||');

// Downloads the full records of `ids`, a batch per request, one after another. `alsoFilter`
// (the filter of the listing itself, e.g. `archived != true`) keeps out a record that left the
// listing between the two requests.
export async function fetchByIds(entity, ids, sort, size = ID_BATCH, alsoFilter = '') {
  let out = [];
  for (const batch of idBatches(ids, size)) {
    const rawFilter = alsoFilter ? `(${idFilter(batch)}) && (${alsoFilter})` : idFilter(batch);
    out = out.concat(await listAllPages(entity, sort, size, { rawFilter }));
  }
  return out;
}

// What the cheap listing of projects asks for (PocketBase names) and the same as fields of the
// DTO — the only fields the server may change WITHOUT moving the version are among them.
export const MAP_META_FIELDS = 'id,title,owner,owner_email,shared_with,shared_with_edit,shared_with_work,is_public,team_access,color,archived,kind,created,updated';
export const MAP_META_KEYS = ['title', 'created_by_id', 'created_by', 'shared_with', 'shared_with_edit', 'shared_with_work', 'is_public', 'team_access', 'color', 'archived', 'kind'];

// One repeated load of a list of projects for a screen that keeps whole records (Home, the
// Archive, My map): the cheap listing, then only the changed ones in full.
//   held   what the last load remembered (heldOf / the `held` of the last answer); empty → null
//   base   the list the screen holds now
//   opts   sort, rawFilter (the listing's own filter), pageSize
// Answers null when everything should be read with one plain listing (nothing remembered, or
// too many changed); otherwise { list, held, over(current) } — `list` is what to show, `held`
// what to remember, `over` lays the list over a screen that changed while the load ran.
export async function loadChangedOnly(entity, held, base, { sort, rawFilter = '', pageSize = 200 } = {}) {
  if (!held || !held.size) return null;
  const meta = await listAllPages(entity, sort, pageSize, { fields: MAP_META_FIELDS, ...(rawFilter ? { rawFilter } : {}) });
  const wanted = changedIds(meta, held, base);
  if (readAllInstead(wanted.length, meta.length)) return null;
  const fetched = await fetchByIds(entity, wanted, sort, ID_BATCH, rawFilter);
  const list = assembleReload(meta, base, wanted, fetched, MAP_META_KEYS);
  return { list, held: heldAfter(list, held, fetched), over: (current) => overCurrent(list, base, current, wanted) };
}
