// The placement of a task — the ONE place in the client that says whether a deadline has passed and
// where the task belongs in "My day". The MIRROR of the server's dayMath(...).place in
// pb_hooks/helpers.js (whole-app analysis 5, package "overdue — one count"; parity is held by
// tests/horizont-parity.js, the source guard by tests/one-overdue-number.js).
//
//   overdue  — the DEADLINE has passed and the task is not done. NEVER depends on the plan.
//   daysOver — whole days past the deadline (0 when not overdue).
//   planDay  — the valid plan 'YYYY-MM-DD' ("when I want to do it"); a plan in the past = ''.
//   byPlan   — true when the plan decides the section (a valid plan at most a week ahead).
//   horizon  — days to the task by the rule of My day: the plan decides while it reaches at most
//              a week ahead; further than a week it does not overshadow the deadline (min).
//              null = neither a deadline nor a plan.
//   section  — 'overdue' | 'today' | 'tomorrow' | 'week' | 'later' | 'noDate' (from the horizon).
//
// Rule R1 — who reads what: the plan is the assignee's own decision, so `section` / `horizon` apply
// only in the view "my work" (My day, the phone version, Tasks → My tasks). Every view of other
// people's work (Assigned by me, Anyone, Organisation, a project, the calendar) reads `overdue`
// alone: pass no `planned`.
// Pure module: only ./day.js — the suites import it straight from node and the phone bundle
// carries it (it must not pull lib/kalendar.js).
import { todayKey, diffDays } from './day.js';

const day10 = (v) => { const s = String(v || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ''; };

// item = { deadline, planned, done }
export function taskPlacement(item, today = todayKey()) {
  const it = item || {};
  const deadline = day10(it.deadline);
  const dl = deadline ? diffDays(deadline, today) : null;
  const planRaw = day10(it.planned);
  const pl = planRaw && planRaw >= today ? diffDays(planRaw, today) : null;
  const byPlan = pl !== null && pl <= 7;
  const horizon = pl === null ? dl : (byPlan ? pl : (dl === null ? pl : Math.min(pl, dl)));
  const overdue = !it.done && dl !== null && dl < 0;
  const section = horizon === null ? 'noDate' : horizon < 0 ? 'overdue' : horizon === 0 ? 'today'
    : horizon === 1 ? 'tomorrow' : horizon <= 7 ? 'week' : 'later';
  return { overdue, daysOver: overdue ? -dl : 0, planDay: pl === null ? '' : planRaw, byPlan, horizon, section };
}

// the deadline alone: has it passed? (every view of other people's work, and the red date)
export function isOverdue(deadline, done, today) {
  return taskPlacement({ deadline, done }, today).overdue;
}
