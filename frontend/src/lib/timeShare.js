// Worked time "today / this week" and its breakdown by project and client — pure, no imports (unit-tested in
// tests/cas-souhrn.js). Only time that falls INTO a period counts (KB-09, external review 14. 12. 2026): the
// period used to be limited at its start only, so an entry of next Monday counted into this week and into today.

const parseDate = (s) => (s ? new Date(String(s).replace(' ', 'T')) : null);

// Local midnight of today, of tomorrow, Monday of this week and of the next one. Days are counted in the local
// calendar (setDate), so a day the clocks change has 23 or 25 hours, as it really has.
export function hraniceObdobi(now) {
  const today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow0 = new Date(today0); tomorrow0.setDate(tomorrow0.getDate() + 1);
  const week0 = new Date(today0); week0.setDate(week0.getDate() - ((today0.getDay() + 6) % 7)); // Monday
  const nextWeek0 = new Date(week0); nextWeek0.setDate(nextWeek0.getDate() + 7);
  return { today0, tomorrow0, week0, nextWeek0 };
}

// Minutes of a FINISHED entry that fall into [from, to) — the end is exclusive. A measurement over midnight (or over
// Monday 00:00) is split by the time that really falls into the period (F6-08).
/** @param {{duration_min?: number, started?: string, ended?: string}} e @param {Date} from @param {Date} to */
export function minutyVObdobi(e, from, to) {
  if (!e || !e.duration_min || !e.ended) return 0; // a running timer counts once stopped
  const day = parseDate(e.started);
  const end = parseDate(e.ended);
  if (!day || !end) return 0;
  const t0 = day.getTime(), t1 = end.getTime(), od = from.getTime(), doo = to.getTime();
  const span = t1 - t0;
  if (span <= 0) return t0 >= od && t0 < doo ? e.duration_min : 0;
  const prekryv = Math.min(t1, doo) - Math.max(t0, od);
  return prekryv > 0 ? e.duration_min * prekryv / span : 0;
}

// { todayMin, weekMin, projects: [{name, min}], clients: [{name, min, color}] } — top 5 each
/**
 * @param {Array<any>} entries
 * @param {Date} now
 * @param {{mapTitle?: Record<string, string>, clientById?: Record<string, {name?: string, color?: string}>,
 *   names?: {deletedProject?: string, noProject?: string, deletedClient?: string}}} [opts]
 */
export function souhrnCasu(entries, now, { mapTitle = {}, clientById = {}, names = {} } = {}) {
  const { today0, tomorrow0, week0, nextWeek0 } = hraniceObdobi(now);
  let todayMin = 0, weekMin = 0;
  const byProject = {}, byClient = {};
  for (const e of entries || []) {
    const inWeek = minutyVObdobi(e, week0, nextWeek0);
    if (inWeek <= 0) continue;
    weekMin += inWeek;
    todayMin += minutyVObdobi(e, today0, tomorrow0);
    const pKey = e.map_id || '';
    const pName = pKey ? (mapTitle[pKey] || names.deletedProject) : (e.label || names.noProject);
    byProject[pName] = (byProject[pName] || 0) + inWeek;
    if (e.client_id) {
      const c = clientById[e.client_id];
      const cName = (c && c.name) || names.deletedClient;
      if (!byClient[cName]) byClient[cName] = { min: 0, color: (c && c.color) || '' };
      byClient[cName].min += inWeek;
    }
  }
  const top = (obj, val) => Object.entries(obj).sort((a, b) => val(b[1]) - val(a[1])).slice(0, 5);
  return {
    todayMin: Math.round(todayMin),
    weekMin: Math.round(weekMin),
    projects: top(byProject, (v) => v).map(([name, min]) => ({ name, min: Math.round(min) })),
    clients: top(byClient, (v) => v.min).map(([name, v]) => ({ name, min: Math.round(v.min), color: v.color })),
  };
}
