// Small helpers of the Everyday view: a project as an indented tree, relative days, avatars.
import { isApexNode } from '@/lib/mapNodes';
import { dayKey, todayKey, shiftDay, parseDay } from '@/lib/day';
import { intlLocale } from '@/lib/locale';
import { getInitials } from '@/lib/nodeMeta';

// My day's "no project (an idea)" picked in its menu — an empty value means "not picked yet" (the first project)
export const DAY_IDEAS = 'ideas';

export const nodeTitle = (n) => String((n && n.data && (n.data.title || n.data.apexText)) || '').trim();
export const statusOf = (n) => (n && n.data && n.data.status) || 'todo';

// A project as an indented list: the goal (apex) on top, its children below, sorted the way they stand
// in the map (left to right, or top to bottom when the map grows sideways). Notes are not tasks.
// Returns { apex, byId, kids(id) → [nodes], parentOf: {id: parentId}, steps: [non-apex nodes] }.
export function buildTree(map) {
  const nodes = ((map && map.nodes) || []).filter((n) => n && n.id && n.type !== 'note');
  const byId = {};
  for (const n of nodes) byId[n.id] = n;
  const children = {};
  const parentOf = {};
  for (const e of (map && map.edges) || []) {
    if (!e || !byId[e.source] || !byId[e.target] || parentOf[e.target]) continue;
    (children[e.source] = children[e.source] || []).push(e.target);
    parentOf[e.target] = e.source;
  }
  const apex = nodes.find(isApexNode) || nodes.find((n) => !parentOf[n.id]) || nodes[0] || null;
  // A map from an older import can hold a loop (v1.18.8 "Repair"): a line back into the goal, or steps that lead
  // into each other away from it. Walked as they stand, the list recursed without end (the project screen fell over)
  // or the steps of a loop vanished from it. So the list is made a tree: the goal hangs under nothing, a walk from it
  // takes each step once and cuts the line that comes back to a step already met, and a part of the map the walk
  // never reaches (a second root, a loop away from the goal) hangs under the goal like a second root always did.
  const cut = (from, to) => { children[from] = (children[from] || []).filter((x) => x !== to); };
  const reached = new Set();
  const reach = (start) => {
    const todo = [start];
    reached.add(start);
    while (todo.length) {
      const id = todo.pop();
      for (const k of (children[id] || []).slice()) {
        if (reached.has(k)) { cut(id, k); continue; }
        reached.add(k);
        todo.push(k);
      }
    }
  };
  if (apex) {
    if (parentOf[apex.id]) { cut(parentOf[apex.id], apex.id); delete parentOf[apex.id]; }
    reach(apex.id);
    for (const n of nodes) {
      if (reached.has(n.id)) continue;
      // the top of an unreached part: up the parents until a step without one or the first repeat (a loop)
      let top = n.id;
      const seen = new Set([top]);
      while (parentOf[top] && !reached.has(parentOf[top]) && !seen.has(parentOf[top])) { top = parentOf[top]; seen.add(top); }
      if (parentOf[top]) { cut(parentOf[top], top); delete parentOf[top]; }
      reach(top);
    }
  }
  const sortIds = (ids) => {
    const list = ids.map((id) => byId[id]).filter(Boolean);
    if (list.length < 2) return list;
    const xs = list.map((n) => (n.position && n.position.x) || 0);
    const ys = list.map((n) => (n.position && n.position.y) || 0);
    const byX = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
    return list.slice().sort((a, b) => (byX
      ? ((a.position?.x || 0) - (b.position?.x || 0)) || ((a.position?.y || 0) - (b.position?.y || 0))
      : ((a.position?.y || 0) - (b.position?.y || 0)) || ((a.position?.x || 0) - (b.position?.x || 0))));
  };
  const kidsCache = {};
  const kids = (id) => (kidsCache[id] || (kidsCache[id] = sortIds(children[id] || [])));
  // steps without a parent (a second root drawn beside the goal) hang under the goal in the list
  const orphans = apex ? nodes.filter((n) => n.id !== apex.id && !parentOf[n.id]) : [];
  if (apex && orphans.length) {
    const own = kids(apex.id);
    kidsCache[apex.id] = own.concat(sortIds(orphans.map((n) => n.id)));
    for (const o of orphans) parentOf[o.id] = apex.id;
  }
  const steps = nodes.filter((n) => !apex || n.id !== apex.id);
  return { apex, byId, kids, parentOf, steps };
}

// leaves under a node (the "3/5" of a group): every descendant without children of its own
export function leavesUnder(tree, id) {
  const out = [];
  const walk = (nid) => {
    for (const k of tree.kids(nid)) {
      if (tree.kids(k.id).length) walk(k.id);
      else out.push(k);
    }
  };
  walk(id);
  return out;
}

// "today" / "tomorrow" / "yesterday" / "Fri 18" (within a week) / "18 Dec"
export function relDay(day, t) {
  if (!day) return '';
  const d = String(day).slice(0, 10);
  const today = todayKey();
  if (d === today) return t('base:rel.today');
  if (d === shiftDay(today, 1)) return t('base:rel.tomorrow');
  if (d === shiftDay(today, -1)) return t('base:rel.yesterday');
  const date = parseDay(d);
  if (!date) return d; // a day that is no date (old data) as it stands — the row fell over on it
  const diff = Math.round((date - parseDay(today)) / 86400000);
  if (diff > 1 && diff < 7) return date.toLocaleDateString(intlLocale(), { weekday: 'short', day: 'numeric' });
  return date.toLocaleDateString(intlLocale(), { day: 'numeric', month: 'short' });
}

// search without accents and case ("stěh" finds "Stěhování", "stehovani" too)
export const fold = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// a person's colour — the same e-mail always the same hue
export function hueOf(key) {
  let h = 0;
  const s = String(key || '');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}
export const avatarStyle = (email) => ({ background: `hsl(${hueOf(email)} 55% 45%)` });
export const initialsOf = (label) => getInitials(label) || '?';

// the emoji of a project (its goal's icon) — an icon name from the map editor is not an emoji
export const isEmoji = (s) => !!s && /\p{Extended_Pictographic}/u.test(String(s));

// the time of an event in the activity: "10:12" today, otherwise "Fri 10:12" / "18 Dec"
export function stampOf(iso) {
  if (!iso) return '';
  const d = new Date(String(iso).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return '';
  const loc = intlLocale();
  const day = todayKey();
  const key = dayKey(d);
  const time = d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
  if (key === day) return time;
  const diff = Math.round((parseDay(day) - parseDay(key)) / 86400000);
  if (diff > 0 && diff < 7) return `${d.toLocaleDateString(loc, { weekday: 'short' })} ${time}`;
  return d.toLocaleDateString(loc, { day: 'numeric', month: 'short' });
}

// the key of a change line in the activity / the list (base:last.*)
export function changeKey(c) {
  if (!c) return '';
  // as Activity and the server's groups (mapChangeGroups) read it: in progress → to do is no "started"
  if (c.field === 'status') return c.to === 'done' ? 'done' : c.to === 'in_progress' ? 'started' : c.from === 'done' ? 'reopened' : '';
  if (c.field === 'created') return 'created';
  if (c.field === 'deleted') return 'deleted';
  if (c.field === 'owner') return 'owner';
  if (c.field === 'deadline') return 'deadline';
  return '';
}
