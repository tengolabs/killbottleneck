// Jádro volání /api/kb/* (viz api/kb.js — tady jen to, co potřebuje i lite režim).
import { pb } from '@/api/pb';

/**
 * @param {string} path
 * @param {{ method?: string, body?: object, timeoutMs?: number }} [opts]
 */
export async function kbSend(path, { method = 'POST', body, timeoutMs } = {}) {
  // timeoutMs: po uplynutí požadavek uřízneme na klientovi (err.isTimeout) —
  // bez toho by uživatel čekal na serverový limit (u AI 120 s) bez vysvětlení.
  const ctrl = timeoutMs ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    return await pb.send(path, {
      method,
      ...(method === 'GET' ? {} : { body: body || {} }),
      ...(ctrl ? { signal: ctrl.signal } : {}),
    });
  } catch (err) {
    // The sentence for the screen is already in `err.message` — `pb.send` (api/pb.js) puts it there
    // for every request of the app. Here only the client-side time limit is marked.
    err.isTimeout = !!(ctrl?.signal?.aborted && (err?.isAbort || err?.name === 'AbortError'));
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// One step of a project changed by the targeted route (no download of the whole project, no upload of all
// its steps). Lives here, not in api/kb.js: the phone view imports it. Body and answers: the route
// /api/kb/node-update on the server.
export const nodeUpdate = (mapId, nodeId, data, type, expected) => kbSend('/api/kb/node-update', {
  body: { mapId, nodeId, data, ...(type ? { type } : {}), ...(expected ? { expected } : {}) },
});
// a new step into a project, laid out by the server in the given style (lib/alignStyles.js)
export const nodeAdd = (mapId, parentId, title, data, style) => kbSend('/api/kb/node-add', {
  body: { mapId, parentId: parentId || '', title, data: data || {}, style },
});
// takes one step out of its project (the same route; an older server answers 400 "bad_request")
export const nodeRemove = (mapId, nodeId) => kbSend('/api/kb/node-update', { body: { mapId, nodeId, remove: true } });
