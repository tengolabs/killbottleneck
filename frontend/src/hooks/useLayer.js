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
//   focus  — false: the layer returns the focus itself (library menus)
//
// Focus comes back (analysis 5, x9-3): a layer remembers what had the focus when it opened and, once it is gone and
// the focus is nowhere, gives it back — the next Tab continues from the button that opened the window, not from the
// logo. Opened from a menu item (which is gone by then), it is the button of that menu.
// (This file is loaded by the phone version, whose size limit is tight — hence the plain objects and short code.)
const open = [];
let opened = 0; // counts every layer ever opened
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

const opener = () => {
  const a = document.activeElement;
  const menu = a && a.closest('[role="menu"]');
  return (menu && document.getElementById(menu.getAttribute('aria-labelledby'))) || a;
};

export function useLayer(active, onClose, opts = {}) {
  // one object per layer, refreshed on every render; lib/backLayers.js reads `level` and `get()` → { onBack, block }
  const o = useRef({}).current;
  Object.assign(o, { esc: true, level: 0, block: false, ...opts, onBack: onClose, get: () => o });
  const back = opts.back !== false;
  if (active && !o.on) o.from = opener(); // while rendering: the library moves the focus into the layer before our effect runs
  o.on = active;
  useEffect(() => {
    if (!active) return undefined;
    if (back) openLayer(o); // the browser's back: one history entry per open layer
    open.push(o);
    opened++;
    open.sort((x, y) => x.level - y.level); // stable: equals keep the order they opened in
    return () => {
      open.splice(open.indexOf(o), 1);
      closeLayer(o);
      const from = o.focus !== false && o.from;
      const then = opened;
      // now, and once more after the layer has faded out (until then the focus still sits inside it); never when
      // another layer has opened meanwhile (a menu item that opens a window) — the focus is that layer's now, and
      // taking it elsewhere would close a window that closes on a press or focus outside
      const give = () => { const a = document.activeElement; if (opened === then && from && from.isConnected && (!a || a === document.body) && !(FIELD.test(from.tagName) && matchMedia('(pointer: coarse)').matches)) from.focus({ preventScroll: true }); }; // (a field on a phone would bring the keyboard up)
      setTimeout(give); setTimeout(give, 400);
    };
  }, [active, back]); // (the level of a layer is fixed)
}
