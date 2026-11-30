// Step → buffer, when taking the step out of the map failed: did the step CERTAINLY stay in the map?
// Only then may the idea created a moment ago be deleted again (hooks/useMapNodeActions.js
// `stashNode`). Otherwise the answer got lost somewhere and the step may be gone already — the
// idea is then the only place where its text exists.
//   true   the server answered "no" (4xx), or a local error without `status`: those are thrown
//          before anything is sent (the project is gone, the removal belongs to the assigner)
//   false  no answer / a cut or timed-out request (status 0), a server failure (5xx, 408, 429)
// Kept out of lib/serverReason.js on purpose — that file is part of the phone (lite) bundle.
import { failureKind } from '@/lib/serverReason';

export function stashFailureKeepsStep(err) {
  if (typeof err?.status !== 'number') return true;
  return failureKind(err) === 'refused';
}
