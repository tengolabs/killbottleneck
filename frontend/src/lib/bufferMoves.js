// Ideas on their way from the buffer into a map (KB-02, external review 14. 12. 2026).
//
// Moving an idea used to delete it from the buffer at once and save the map later; a refused save
// (a full map, a conflict, no connection) lost the idea for good. Now the idea leaves the buffer only
// after the server confirmed a save of a map that holds the new task. Until then the move is written
// down here — in localStorage, so a move whose deletion did not get through (the map was saved, the
// delete failed, the tab was closed) is finished the next time the editor sees the map, and the idea
// never ends up both in the map and in the buffer.
//
// A move: { itemId, nodeId, mapId, at }. nodeId is the id of the task made from the idea (unique);
// mapId is the map it was inserted into ('' for a map that does not exist yet).

const KEY = (userId) => `kb-buffer-moves:${userId}`;
const MAX_AGE_MS = 30 * 24 * 3600 * 1000;

export function readMoves(userId) {
  if (!userId) return [];
  try {
    const list = JSON.parse(localStorage.getItem(KEY(userId)) || '[]');
    const now = Date.now();
    return Array.isArray(list) ? list.filter((m) => m && m.itemId && m.nodeId && now - (m.at || 0) < MAX_AGE_MS) : [];
  } catch { return []; }
}

function writeMoves(userId, list) {
  if (!userId) return;
  try {
    if (list.length) localStorage.setItem(KEY(userId), JSON.stringify(list));
    else localStorage.removeItem(KEY(userId));
  } catch { /* storage full or blocked — the move then lives only as long as the page */ }
}

export function addMove(userId, move) {
  const list = readMoves(userId).filter((m) => m.itemId !== move.itemId);
  list.push({ itemId: move.itemId, nodeId: move.nodeId, mapId: move.mapId || '', at: Date.now() });
  writeMoves(userId, list);
}

export function dropMove(userId, itemId) {
  writeMoves(userId, readMoves(userId).filter((m) => m.itemId !== itemId));
}

// The moves a stored map settles: `done` = its task is in the map (the idea may leave the buffer),
// `gone` = the move was into THIS map and the task is not there (inserted, then removed or never saved
// before the page was left) — the idea stays in the buffer and shows again.
export function settledBy(userId, mapId, nodes) {
  const ids = new Set((nodes || []).map((n) => n && n.id));
  const done = [];
  const gone = [];
  for (const m of readMoves(userId)) {
    if (ids.has(m.nodeId)) done.push(m);
    else if (mapId && m.mapId === mapId) gone.push(m);
  }
  return { done, gone };
}
