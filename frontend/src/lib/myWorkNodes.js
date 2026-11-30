// "My work", project by project — for the Tasks page (table rows and the step window opened from
// it). It used to compare the step's assignee alone, which missed the person who has a task hung
// on somebody else's step; the map editor and the server (`nodeIsMine`) count them too. The rule
// itself stays in ONE place: lib/nodePermissions.js `mojePracovniUzlyZ`.
// A file of its own on purpose: lib/nodePermissions.js travels in a chunk the phone (lite) bundle
// loads, and only the Tasks page needs this.
import { mojePracovniUzlyZ } from '@/lib/nodePermissions';

// maps = GoalMap DTOs with `nodes`, tasks = the loaded task records. Returns { mapId: Set(nodeId) }.
export function myWorkNodesByMap(maps, tasks, email) {
  const tasksOf = {};
  for (const tk of tasks || []) {
    if (tk.map_id && tk.node_id) (tasksOf[tk.map_id] = tasksOf[tk.map_id] || []).push(tk);
  }
  const out = {};
  for (const m of maps || []) out[m.id] = mojePracovniUzlyZ(m.nodes || [], tasksOf[m.id], email);
  return out;
}
