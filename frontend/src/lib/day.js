// The day — the ONE place in the client that turns a moment into a calendar day and counts with
// days (whole-app analysis 5, x10-2: the key of the day used to be put together in 17 places in
// four different ways). A day is always the LOCAL civil day of the device, written 'YYYY-MM-DD'
// (the format of the database). Rules that keep it from sliding by one:
//  · never toISOString() — that is the UTC day, a different one for part of every night;
//  · never new Date('YYYY-MM-DD') — that is midnight UTC, the day before west of Greenwich;
//    use parseDay() (local midnight);
//  · days are added through setDate and subtracted through Date.UTC, so a daylight-saving change
//    neither swallows an hour nor returns 0.96 of a day.
// The server's counterpart is instanceDay() / userDay() in pb_hooks/helpers.js; the day computed
// here travels to it with every request in the X-KB-Day header (api/pb.js).
// Pure module: no React, no `@/` alias, no date-fns — the suites import it straight from node and
// the lite bundle carries it. The watcher of a new day is hooks/useTodayKey.js.

const pad2 = (n) => (n < 10 ? '0' + n : '' + n);

// the key of the local day of a Date
export function dayKey(d) {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}
// today on this device (`now` only for tests)
export function todayKey(now) {
  return dayKey(now || new Date());
}
// 'YYYY-MM-DD' → Date at LOCAL midnight; anything else → null
export function parseDay(k) {
  const [y, m, d] = String(k || '').split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}
// the day `n` days after `k` (negative = before); a bad key → ''
export function shiftDay(k, n) {
  const d = parseDay(k);
  if (!d) return '';
  d.setDate(d.getDate() + n);
  return dayKey(d);
}
// whole days from `b` to `a` (a − b); a bad key → null
export function diffDays(a, b) {
  const x = parseDay(a), y = parseDay(b);
  if (!x || !y) return null;
  return Math.round((Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) - Date.UTC(y.getFullYear(), y.getMonth(), y.getDate())) / 86400000);
}
