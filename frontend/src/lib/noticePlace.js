// Where the notice of the last action (lib/undoNotice.jsx) goes in the full app: the spot nearest to
// the bottom edge where it lies over nothing a person can press and — when a window is open —
// beside that window, not over it (analysis 5 wave 3: the notice covered "Close" of the share window
// and, on a phone, the controls of the map). Measured when the notice appears; it does not move
// afterwards. The phone version (lite) does not load this file itself and keeps the fixed place from
// components/ui/toaster.jsx (its size limit) — until the full app or its assistant panel has loaded it once
// in the tab; from then on lite notices are placed here too.
import { placer } from '@/lib/undoNotice';

const PRESSABLE = 'button, a[href], input, select, textarea, summary, [role="button"], [role="switch"], [role="tab"], [role="menuitem"]';
const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.right) - Math.max(a.x, b.left)) * Math.max(0, Math.min(a.y + a.h, b.bottom) - Math.max(a.y, b.top));

// The rows of the page that are on the screen. With a phone's keyboard up the visual viewport is shorter than the
// layout one and scrolled down in it (Android Chrome, Everyday's field at the bottom: 360–786 of 786 px): a place
// measured against innerHeight alone came out above it, so the notice of an add was off the screen while typing
// (found in the Android emulator, 23 Dec 2026). getBoundingClientRect, elementFromPoint and `position: fixed` all
// stay in layout coordinates, so the visible part is given in them too. Only the top and the height are taken: the
// width stays the window's, so a scrollbar does not move the places a computer has always used.
function screenRows() {
  const H = window.innerHeight;
  const v = window.visualViewport;
  if (!v || (v.offsetTop <= 0 && v.height >= H - 1)) return { top: 0, h: H };
  const top = Math.max(0, Math.min(H - 1, v.offsetTop));
  return { top, h: Math.max(1, Math.min(H - top, v.height)) };
}
// The field being typed in: the notice never lies over it. With the keyboard up the whole visible part can be rows
// and the field, every spot covers something, and of those the field must never be the one.
function typingIn() {
  const el = document.activeElement;
  if (!el || !el.matches || !el.matches('input, textarea, [contenteditable=""], [contenteditable="true"]')) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? r : null;
}

// what can be pressed right now: on the screen and on top at its centre (a control under the cover of an
// open window, or scrolled out of its box, is not in the way). Read with the notice taken out of the page for
// that moment (display, not visibility: the notice has a transition on everything and stays "visible" to
// elementFromPoint until the transition ends — it then hid the very buttons it was lying over).
function surroundings(slot) {
  const vw = window.innerWidth;
  const rows = screenRows();
  const top = rows.top; const bottom = rows.top + rows.h;
  const before = slot.style.display;
  slot.style.display = 'none';
  const pressable = [];
  for (const el of document.querySelectorAll(PRESSABLE)) {
    if (slot.contains(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom <= top || r.top >= bottom || r.right <= 0 || r.left >= vw) continue;
    const hit = document.elementFromPoint(Math.min(vw - 1, Math.max(0, (r.left + r.right) / 2)), Math.min(bottom - 1, Math.max(top, (r.top + r.bottom) / 2)));
    if (hit && (el.contains(hit) || hit.closest(PRESSABLE) === el)) pressable.push(r);
  }
  slot.style.display = before;
  const windows = [...document.querySelectorAll('[role="dialog"][data-state="open"]')].map((d) => d.getBoundingClientRect());
  return { pressable, windows, rows, typing: typingIn() };
}

function place(slot) {
  const box = slot.firstElementChild;
  const vw = window.innerWidth;
  const phone = vw < 640;
  const edge = phone ? 8 : 16;
  const s = slot.style;
  const { pressable, windows, rows, typing } = surroundings(slot);
  // heights and places within the rows on the screen (all of the window, unless a phone's keyboard is up)
  const vh = rows.h; const top = rows.top;
  // (never hidden with `visibility` while it is measured: the notice has a transition on everything and a
  // hidden → visible flip inside one task left it invisible for the length of that transition)
  s.cssText = 'left:0;top:0;right:auto;bottom:auto;padding:0;max-width:none';
  const heights = {};
  const heightAt = (w) => { if (!heights[w]) { s.width = `${w}px`; heights[w] = box.offsetHeight; } return heights[w]; };

  // candidates: full width first, then the gaps beside an open window, on a phone also narrower ones
  const full = Math.min(420, vw - 2 * edge);
  const columns = phone
    ? [[edge, full], [44, vw - 44 - edge], [edge, 230], [vw - 230 - edge, 230]]
    : [[(vw - full) / 2, full], [edge, full], [vw - full - edge, full]];
  for (const d of windows) {
    for (const [from, to] of [[0, d.left], [d.right, vw]]) {
      const w = Math.min(420, to - from - 2 * edge);
      if (w >= 240) columns.push([from + (to - from - w) / 2, w]);
    }
  }
  let best = null;
  columns.forEach(([x, w], order) => {
    const h = heightAt(Math.round(w));
    for (let y = top + vh - h - edge; y >= top + edge; y -= 12) {
      const c = { x, y, w, h };
      // ties: the earlier column (wider), the lower place. On a phone only within the lowest third of the screen:
      // a full-width notice found its free spot between two rows in the middle of the list and lay over the row
      // under it (18. 12. 2026) — a narrower one at the bottom edge covers less of what is being read
      let score = order + (top + vh - y) / vh;
      if (phone && y + h < top + vh * 0.67) score += 10;
      for (const r of pressable) if (overlap(c, r) > 0) score += 1e6;
      if (typing && overlap(c, typing) > 0) score += 1e7;
      for (const r of windows) score += overlap(c, r);
      if (!best || score < best.score) best = { ...c, score };
      if (score < 1e3 && !windows.length) break; // free and lowest in this column
    }
  });
  if (!best) { s.cssText = ''; return; }
  s.cssText = `left:${Math.round(best.x)}px;top:${Math.round(best.y)}px;right:auto;bottom:auto;padding:0;max-width:none;width:${Math.round(best.w)}px`;
}

let placed = null;
// The page changes under a notice that is already shown (the window it appeared beside closes, a bar comes
// back from under a cover): when it now lies over something that can be pressed, or over a window, it moves.
function recheck() {
  const slot = document.querySelector('[data-slot="action"]');
  const box = slot && slot.firstElementChild;
  if (!box || box !== placed) return;
  const r = box.getBoundingClientRect();
  const me = { x: r.left, y: r.top, w: r.width, h: r.height };
  const { pressable, windows, rows } = surroundings(slot);
  // a keyboard that came up (or went down) under a notice already shown can leave it off the screen
  const off = r.top < rows.top || r.bottom > rows.top + rows.h;
  if (off || [...pressable, ...windows].some((o) => overlap(me, o) > 0)) place(slot);
}
// While a notice is shown the page is looked at again: at once when a window, a menu or a cover is added to or
// removed from <body> (the notice must not lie on the buttons of a window that has just opened, not even for a
// moment), when an open window changes its size (a list unfolds in it and its buttons move down, under the
// notice), and three times a second for the few seconds the notice lives, for everything else that moves.
// A window that changes its size is seen in the same frame (ResizeObserver), before anybody can press in it.
const grown = new ResizeObserver(() => recheck());
const seen = new WeakSet();
const watchWindows = () => {
  for (const d of document.querySelectorAll('[role="dialog"][data-state="open"]')) if (!seen.has(d)) { seen.add(d); grown.observe(d); }
};
new MutationObserver(() => { watchWindows(); recheck(); }).observe(document.body, { childList: true });
// the keyboard going up or down is a change of the visual viewport, seen at once rather than at the next look
if (window.visualViewport) window.visualViewport.addEventListener('resize', () => recheck());
let watch = 0;
const watchWhileShown = () => {
  clearInterval(watch);
  watchWindows();
  watch = setInterval(() => {
    if (!placed || !placed.isConnected) { clearInterval(watch); return; }
    watchWindows();
    recheck();
  }, 300);
};

// the notice is on the page a frame or two after it was asked for; a new notice is a new element
placer.run = () => {
  let tries = 0;
  const tick = () => {
    const slot = document.querySelector('[data-slot="action"]');
    const box = slot && slot.firstElementChild;
    if (box && box !== placed) { placed = box; place(slot); watchWhileShown(); return; }
    if (++tries < 40) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};
