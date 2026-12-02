import { useEffect, useRef } from 'react';
import { openLayer, closeLayer } from '@/lib/backLayers';

// ONE way out of every layer (whole-app analysis 5, x4-4): a window, sheet, zone, viewer or menu that is open calls
// useLayer and gets the same exits — Esc, a press beside it and the browser's back (the cross stays the layer's own
// button calling the same onClose). Before this each layer wrote its own key and mouse listeners, and no two groups
// behaved alike: Esc closed 7 of 16 custom layers, back closed 7, a press beside closed 3.
//
// The layers form one stack, the topmost last. Only the TOP layer hears Esc and the press beside it, so a layer under
// another one never closes behind its back. Library layers (the shared Dialog and the menus) sit in the same stack
// with `esc: false` — the library closes them itself, the stack only needs to know they are on top.
//
// Options:
//   block  — nothing closes the layer (relax locked with a PIN, a version conflict)
//   level  — the higher level lies on top; among equals the one opened last (a restored Office panel over the restored assistant on a phone)
//   back   — the browser's back closes it (default true; a side panel that stays open across pages says false)
//   esc    — Esc closes it (default true)
//   typing — ref: Esc closes it even from a text field inside this element (elsewhere Esc belongs to the field)
//   box    — ref: a press anywhere outside this element closes the layer (menus)
//   veil   — ref: a press right on this element closes the layer (the dimmed backdrop around a window)
// (This file is loaded by the phone version, whose size limit is tight — hence the plain objects and short code.)
const open = [];
const FIELD = /^(INPUT|TEXTAREA|SELECT)$/;
const top = () => open[open.length - 1];

// exported for scenes living in an iframe (relax): their document forwards its own key presses here
export function layerKey(e) {
  const o = top();
  if (!o || e.key !== 'Escape' || e.defaultPrevented || !o.esc || o.block) return;
  if (FIELD.test(e.target.tagName) && !(o.typing && o.typing.current && o.typing.current.contains(e.target))) return;
  e.preventDefault(); // the library layers underneath read this and stay open
  o.onBack();
}

function layerPress(e) {
  const o = top();
  const el = o && !o.block && (o.veil || o.box || {}).current;
  if (el && (o.veil ? el === e.target : !el.contains(e.target))) o.onBack();
}

// capture on window: before the library's own Esc listener (document, capture) and before any field; registered
// once for good — with no layer open both return at the first line
window.addEventListener('keydown', layerKey, true);
window.addEventListener('mousedown', layerPress, true);

export function useLayer(active, onClose, opts = {}) {
  // one object per layer, refreshed on every render; lib/backLayers.js reads `level` and `get()` → { onBack, block }
  const o = useRef({}).current;
  Object.assign(o, { esc: true, level: 0, block: false, ...opts, onBack: onClose, get: () => o });
  const back = opts.back !== false;
  useEffect(() => {
    if (!active) return undefined;
    if (back) openLayer(o); // the browser's back: one history entry per open layer
    open.push(o);
    open.sort((x, y) => x.level - y.level); // stable: equals keep the order they opened in
    return () => {
      open.splice(open.indexOf(o), 1);
      closeLayer(o);
    };
  }, [active, back]); // (the level of a layer is fixed)
}
