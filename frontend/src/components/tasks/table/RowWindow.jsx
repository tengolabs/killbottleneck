import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

// The Tasks table draws in full only the rows near the screen (whole-app analysis 5, C4; wave 5 "speed").
//
// A full row is about 60 elements (status, person picker, timer, five buttons) and the table used to draw every
// row of every project at once. A row far from the screen is now drawn LIGHT — the same height, indent and title,
// nothing else — and becomes a full row for good the moment it comes within one screen of the viewport (one
// IntersectionObserver for the whole table). No row is positioned by script: the table stays a
// table, so sorting, filtering, collapsing and the keyboard work as before. A light row keeps its title as text
// on purpose: the browser's "find on page" finds every task, and the column of titles keeps its width.
// Printing draws everything (`beforeprint`). No IntersectionObserver (an old browser) = every row full, as before.
// The height of a light row is the height the full rows really have at this width (measured from the full rows
// that are there, kept in --kb-row-h on the wrapper) — the page keeps its length while the rows fill in.
const WATCH_MARGIN = '900px 0px'; // a row turns full this far before it reaches the screen (about one screen)
// Read once, at the first use: a test may take the observer away before the page starts.
const canObserve = () => typeof window !== 'undefined' && typeof window.IntersectionObserver === 'function';

const RowWindowContext = createContext(null);

// the usual height of a full step row inside `el` (the median of the first few), or 0 when there is none yet
const fullRowHeight = (el) => {
  const h = [...el.querySelectorAll('tbody > tr[data-row-full]')].slice(0, 12).map((r) => r.offsetHeight).filter(Boolean).sort((a, b) => a - b);
  return h.length ? h[Math.floor(h.length / 2)] : 0;
};

// Renders the wrapper of the table (className) — the measured row height lives on it.
export function RowWindow({ className, children }) {
  const [all, setAll] = useState(() => !canObserve());
  const wrap = useRef(null);
  // after every render of the table (the text size may have changed) and when the width changes; rows that
  // turn full on their own do not re-render the table — the first rows are full from the start, so there is
  // always something to measure
  const measure = () => {
    const el = wrap.current;
    const h = el ? fullRowHeight(el) : 0;
    if (h && el.style.getPropertyValue('--kb-row-h') !== `${h}px`) el.style.setProperty('--kb-row-h', `${h}px`);
  };
  useLayoutEffect(measure);
  useEffect(() => {
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  const watcher = useMemo(() => {
    const waiting = new Map(); // <tr> → the function that turns its row full
    let io = null;
    const observer = () => io || (io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        const show = waiting.get(en.target);
        waiting.delete(en.target);
        io.unobserve(en.target);
        if (show) show(); // React batches the rows of one callback into one render
      }
    }, { rootMargin: WATCH_MARGIN }));
    return {
      watch(el, show) {
        waiting.set(el, show);
        observer().observe(el);
        return () => { waiting.delete(el); if (io) io.unobserve(el); };
      },
      stop() { if (io) io.disconnect(); io = null; waiting.clear(); },
    };
  }, []);
  useEffect(() => {
    // the print layout is made right after this event — the rows must be there synchronously
    const onPrint = () => flushSync(() => setAll(true));
    window.addEventListener('beforeprint', onPrint);
    return () => { window.removeEventListener('beforeprint', onPrint); watcher.stop(); };
  }, [watcher]);
  const value = useMemo(() => ({ watch: watcher.watch, all }), [watcher, all]);
  return (
    <RowWindowContext.Provider value={value}>
      <div ref={wrap} className={className}>{children}</div>
    </RowWindowContext.Provider>
  );
}

// eager = full from the first render (the first rows of the table: no second pass for what is on the screen anyway)
// children(light, ref) renders the row in either form and puts `ref` on its <tr>. The row component renders
// BOTH forms itself, on the same <tr>: when a row turns full, the element stays and only its cells change —
// whatever holds on to the row (the browser's scroll anchoring, a selection made by "find on page") keeps it.
export function WindowedRow({ eager = false, children }) {
  const win = useContext(RowWindowContext);
  const [seen, setSeen] = useState(eager);
  const ref = useRef(null);
  // `eager` as it is NOW: a row mounted far down that a filter or a sort brings to the top is full at once
  const full = seen || eager || !win || win.all;
  useEffect(() => {
    if (full || !ref.current) return undefined;
    return win.watch(ref.current, () => setSeen(true));
  }, [full, win]);
  return children(!full, ref);
}

// The props of a light row's <tr> and its cells: the cells of NodeItemRow with only the title in them. Same
// classes as the full row (ui/table.jsx: p-2), so nothing moves when the row turns full.
export const LIGHT_ROW = { 'data-row-light': '', style: { height: 'var(--kb-row-h, 45px)' } };
export function LightNodeCells({ item, depth = 0 }) {
  return (
    <>
      <td className="p-2 w-[110px]" />
      <td className="p-2 align-middle">
        <div className="flex items-center gap-1.5" style={{ paddingLeft: `${depth * 1.5}rem` }}>
          <span className="w-4 shrink-0" />
          <span className={`text-sm ${item.isApex ? 'font-semibold' : ''} ${item.status === 'done' ? 'line-through opacity-50' : ''}`}>{item.title}</span>
        </div>
      </td>
      <td className="p-2 hidden md:table-cell" />
      <td className="p-2" colSpan={3} />
    </>
  );
}
