// Numbers for the colourful mails (morning summary, weekly overview — approved look of 9 Dec 2026):
// what a person finished per day, the streak, the record day, badges and the mood of the day.
// NOTHING is stored — everything is computed from the change log (map_changes) at send time.
//
// "Done" is the SAME rule as My day's "done today" (helpers.js buildMyDay): the LAST status change of an
// item within the day decides, and only "→ done" counts (ticked by mistake and reopened = not done).
// Here the rule runs day by day over a window instead of for today only.
//
// Decisions (Richard 9 Dec 2026):
//  · the weekend does not break a streak — Saturday and Sunday without work are skipped, with work they count
//  · badges are computed on the fly: 🔥 streak 3/7/14/30, 🏆 record day, 🧹 zero overdue, 🎯 everything due
//    yesterday done, 🚀 better than last week (weekly), 🧠 brain x/11 (only for people who play)
//  · mood priority: celebrate → catchup → monday → busy → calm
// ⚠️ PocketBase JSVM: require() inside functions.

const WINDOW_DAYS = 50;           // a 30-day streak with its weekends, and a margin
const ROW_CAP = 4000;             // status changes of one person in the window; more = the oldest days are cut
const STREAK_STEPS = [3, 7, 14, 30];
const MOODS = ["celebrate", "catchup", "monday", "busy", "calm"];
const RECORD_MIN = 3;             // a "record" of 1 or 2 tasks is no record
const CATCHUP_MIN = 3;            // overdue items that make it a catch-up day
const BUSY_MIN = 5;               // items for today that make it a busy day

// ---------- pure functions (tests/mail-stats.js) ----------

// ISO weekday of a YYYY-MM-DD day: 1 = Monday … 7 = Sunday (independent of the time zone)
function weekday(day) {
  const [y, m, d] = String(day).split("-").map(Number);
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return w === 0 ? 7 : w;
}
const isWeekend = (day) => weekday(day) >= 6;
function shift(day, n) {
  const [y, m, d] = String(day).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + Number(n || 0))).toISOString().slice(0, 10);
}
// Monday of the week the day is in
const mondayOf = (day) => shift(day, 1 - weekday(day));

// rows newest first: { day, kind, item_id, to, map, title, via } → { day: [{ kind, id, map, title }] }
function doneByDay(rows) {
  const seen = {}, out = {};
  for (const r of rows || []) {
    const key = r.day + "|" + r.kind + ":" + (r.map || "") + ":" + r.item_id;
    if (seen[key]) continue;          // only the item's LAST change that day decides
    // …made by a person: a recurring task that its rule put back for the next time was done all the same
    if (r.to !== "done" && /^rule:/.test(r.via || "")) continue;
    seen[key] = true;
    if (r.to !== "done") continue;
    (out[r.day] = out[r.day] || []).push({ kind: r.kind, id: r.item_id, map: r.map || "", title: r.title || "" });
  }
  return out;
}
const countOn = (byDay, day) => (byDay[day] || []).length;

// n days ending with `last` (oldest first): [{ day, value }]
function series(byDay, last, n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) { const d = shift(last, -i); out.push({ day: d, value: countOn(byDay, d) }); }
  return out;
}

// days in a row with at least one done item, counted back from `day` (inclusive). A weekend day without work
// is skipped; a workday without work ends the streak — except `day` itself when it is still running (today).
function streakOf(byDay, day, running) {
  let n = 0;
  let d = day;
  if (running) { if (countOn(byDay, d)) n++; d = shift(d, -1); }
  for (let i = 0; i < WINDOW_DAYS; i++, d = shift(d, -1)) {
    if (countOn(byDay, d)) n++;
    else if (!isWeekend(d)) break;
  }
  return n;
}

// the highest streak badge reached and the next one: { step, next }
function streakSteps(n) {
  let step = 0;
  for (const s of STREAK_STEPS) if (n >= s) step = s;
  const next = STREAK_STEPS.find((s) => s > n) || 0;
  return { step: step, next: next };
}

// yesterday is the record of the last 7 days: at least RECORD_MIN and more than each of the 6 days before it
function isRecord(week7) {
  const last = week7[week7.length - 1];
  return !!last && last.value >= RECORD_MIN && week7.slice(0, -1).every((x) => x.value < last.value);
}

// mood of the day (fixed rules, the order is the priority)
function pickMood(s) {
  if (s.record || s.newStreakStep) return "celebrate";
  if (s.overdue >= CATCHUP_MIN) return "catchup";
  if (s.isMonday) return "monday";
  if (s.today >= BUSY_MIN) return "busy";
  return "calm";
}

// badges of the morning summary: [{ id, emoji, params, isNew }], new ones first (stable)
function dailyBadges(s) {
  const out = [];
  if (s.record) out.push({ id: "record", emoji: "🏆", params: {}, isNew: true });
  if (s.overdue === 0 && (s.yesterday > 0 || s.open > 0)) out.push({ id: "zeroOverdue", emoji: "🧹", params: {}, isNew: s.yesterday > 0 });
  if (s.allDueDone) out.push({ id: "allDue", emoji: "🎯", params: {}, isNew: true });
  if (s.streakStep) out.push({ id: "streak" + s.streakStep, emoji: "🔥", params: {}, isNew: s.newStreakStep === s.streakStep });
  if (s.brain && s.brain.count > 0) out.push({ id: "brain", emoji: "🧠", params: { n: s.brain.count, total: s.brain.total }, isNew: s.brain.count === s.brain.total });
  return out.filter((b) => b.isNew).concat(out.filter((b) => !b.isNew));
}

// badges of the weekly overview
function weeklyBadges(w) {
  const out = [];
  if (w.streakStep) out.push({ id: "streak" + w.streakStep, emoji: "🔥", params: {}, isNew: w.streakStep > w.streakStepBefore });
  if (w.total > w.lastTotal) out.push({ id: "better", emoji: "🚀", params: {}, isNew: true });
  if (w.best >= RECORD_MIN) out.push({ id: "recordWeek", emoji: "🏆", params: { n: w.best }, isNew: true });
  if (w.overdue === 0 && w.total > 0) out.push({ id: "zeroOverdue", emoji: "🧹", params: {}, isNew: false });
  if (w.brain && w.brain.count > 0) out.push({ id: "brain", emoji: "🧠", params: { n: w.brain.count, total: w.brain.total }, isNew: w.brain.count === w.brain.total });
  return out.filter((b) => b.isNew).concat(out.filter((b) => !b.isNew));
}

// deterministic choice from a list: the same person gets the same sentence all day, another day another one
function pickIndex(n, seed) {
  let h = 2166136261;
  const s = String(seed);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return n > 0 ? h % n : 0;
}

// on time: items done in the window whose due day was known — share done on or before it (0–100), or null
function onTimePct(done) {
  const withDue = (done || []).filter((x) => /^\d{4}-\d{2}-\d{2}/.test(String(x.deadline || "")));
  if (!withDue.length) return null;
  const ok = withDue.filter((x) => x.day <= String(x.deadline).slice(0, 10)).length;
  return Math.round((ok / withDue.length) * 100);
}

// ---------- reading the data (app) ----------

// status changes of one person in the window → doneByDay; `today` = the instance day
function loadDone(app, email, today) {
  const H = require(`${__hooks}/helpers.js`);
  const [y, m, d] = shift(today, -WINDOW_DAYS).split("-").map(Number);
  const since = H.pbDateString(new Date(y, m - 1, d)); // local midnight → UTC stamp
  let rows = [];
  try {
    rows = app.findRecordsByFilter("map_changes", 'actor_email = {:e} && field = "status" && created >= {:since}',
      "-created", ROW_CAP, 0, { e: email, since: since }) || [];
  } catch (err) { rows = []; }
  return doneByDay(rows.map((r) => ({
    day: H.fmtDateLocal(H.parsePbDate(r.getString("created"))),
    kind: r.getString("kind"), item_id: r.getString("item_id"), to: r.getString("to"),
    map: r.getString("map"), title: r.getString("title"), via: r.getString("via"),
  })));
}

// Where a rule moved the due dates of these steps from, oldest first: { "map:step": [{ day, from }] }. A recurring task
// has its next due date already when the statistics are counted; the day it was done FOR is what the move started from.
function movedByRules(app, items) {
  const H = require(`${__hooks}/helpers.js`);
  const out = {};
  const nodes = (items || []).filter((x) => x.kind !== "task" && x.map && x.day);
  if (!nodes.length) return out;
  const [y, m, d] = nodes.map((x) => x.day).sort()[0].split("-").map(Number);
  const since = H.pbDateString(new Date(y, m - 1, d));
  for (let i = 0; i < nodes.length; i += 40) {
    const params = { since: since };
    const parts = nodes.slice(i, i + 40).map((x, k) => { params["m" + k] = x.map; params["i" + k] = x.id; return "(map = {:m" + k + "} && item_id = {:i" + k + "})"; });
    let rows = [];
    try {
      rows = app.findRecordsByFilter("map_changes", 'field = "deadline" && via ~ "rule:%" && created >= {:since} && (' + parts.join(" || ") + ")", "created", ROW_CAP, 0, params) || [];
    } catch (err) { rows = []; }
    for (const r of rows) {
      const key = r.getString("map") + ":" + r.getString("item_id");
      (out[key] = out[key] || []).push({ day: H.fmtDateLocal(H.parsePbDate(r.getString("created"))), from: r.getString("from") });
    }
  }
  return out;
}

// the due day of done items (tasks by record, nodes from their map) — for 🎯 and "on time"
function withDeadlines(app, items) {
  const H = require(`${__hooks}/helpers.js`);
  const maps = {};
  const moves = movedByRules(app, items);
  const nodeDue = (mapId, id) => {
    if (!(mapId in maps)) {
      maps[mapId] = {};
      try {
        for (const n of H.jsonVal(app.findRecordById("goalmaps", mapId), "nodes", [])) maps[mapId][n.id] = String((n.data || {}).deadline || "");
      } catch (err) { /* map gone */ }
    }
    return maps[mapId][id] || "";
  };
  return (items || []).map((x) => {
    let due = "";
    const moved = (moves[x.map + ":" + x.id] || []).find((mv) => mv.day >= x.day);
    if (x.kind === "task") { try { due = app.findRecordById("tasks", x.id).getString("deadline"); } catch (err) { due = ""; } }
    else if (moved) due = moved.from;
    else if (x.map) due = nodeDue(x.map, x.id);
    return Object.assign({}, x, { deadline: String(due || "").slice(0, 10) });
  });
}

// brain training summary for the day `day` (null when the person does not play)
function brainOf(app, userId, nowMs) {
  try {
    const B = require(`${__hooks}/brain.js`);
    const tz = -new Date(nowMs).getTimezoneOffset();
    const s = B.buildSummary(B.statsOf(app, userId, nowMs, tz), nowMs, tz, userId);
    const played = (s.last30 || []).some((x) => x.count > 0);
    return played ? { count: s.week.count, total: s.week.total } : null;
  } catch (err) { return null; }
}

const overduePlannedOf = (my) => Number((my && my.counts && my.counts.overduePlanned) || 0);

// everything the morning summary shows besides the AI text; `my` = buildMyDay of the person (sections)
function dailyStats(app, user, my, now) {
  const H = require(`${__hooks}/helpers.js`);
  const today = H.instanceDay(now);
  const yesterday = shift(today, -1);
  const byDay = loadDone(app, user.email(), today);
  const week7 = series(byDay, yesterday, 7);
  const record = isRecord(week7);
  const streak = streakOf(byDay, today, true);
  const st = streakSteps(streak);
  // a new streak badge = the streak reached the step exactly with yesterday's work
  const newStreakStep = st.step && streak === st.step && countOn(byDay, yesterday) > 0 && countOn(byDay, today) === 0 ? st.step : 0;
  const noIdeas = (a) => (a || []).filter((i) => i.kind !== "idea");
  const sec = (my && my.sections) || {};
  const overdue = noIdeas(sec.overdue), dueToday = noIdeas(sec.today), week = noIdeas([].concat(sec.tomorrow || [], sec.week || []));
  // a step past its deadline that the person planned ahead sits under its plan day, not in sec.overdue
  const open = [].concat(overdue, dueToday, week);
  // 🎯: something due by yesterday was finished yesterday, and nothing due yesterday is still open
  let allDueDone = false;
  if (countOn(byDay, yesterday) && !open.some((i) => String(i.deadline || "").slice(0, 10) === yesterday)) {
    allDueDone = withDeadlines(app, byDay[yesterday].map((x) => Object.assign({ day: yesterday }, x))).some((x) => x.deadline && x.deadline <= yesterday);
  }
  const s = {
    today: today, yesterday: yesterday, byDay: byDay, week7: week7,
    done: countOn(byDay, yesterday), record: record, streak: streak, streakStep: st.step, streakNext: st.next,
    newStreakStep: newStreakStep, overdue: overdue.length, dueToday: dueToday.length, week: week.length,
    open: overdue.length + dueToday.length + week.length, allDueDone: allDueDone,
    isMonday: weekday(today) === 1, brain: brainOf(app, user.id, now.getTime()),
  };
  s.mood = pickMood({ record: record, newStreakStep: newStreakStep, overdue: s.overdue, isMonday: s.isMonday, today: s.dueToday });
  // 🧹 is a claim, so it counts by the deadline like the bell: the tile number + the planned ones (rule R2)
  s.badges = dailyBadges({ record: record, overdue: s.overdue + overduePlannedOf(my), yesterday: s.done, open: s.open, allDueDone: allDueDone,
    streakStep: st.step, newStreakStep: newStreakStep, brain: s.brain });
  return s;
}

// the week that ended yesterday (the overview goes out on Monday morning: Monday–Sunday of last week)
function weeklyStats(app, user, my, now) {
  const H = require(`${__hooks}/helpers.js`);
  const today = H.instanceDay(now);
  const sunday = shift(mondayOf(today), -1);
  const monday = shift(sunday, -6);
  const byDay = loadDone(app, user.email(), today);
  const days = series(byDay, sunday, 7);
  const lastDays = series(byDay, shift(sunday, -7), 7);
  const total = days.reduce((a, x) => a + x.value, 0);
  const lastTotal = lastDays.reduce((a, x) => a + x.value, 0);
  const best = Math.max(0, ...days.map((x) => x.value));
  const streak = streakOf(byDay, sunday, false);
  const streakBefore = streakOf(byDay, shift(sunday, -7), false);
  // items of the week (one per item: the last day it was finished)
  const items = [];
  const seen = {};
  for (let i = days.length - 1; i >= 0; i--) {
    for (const x of byDay[days[i].day] || []) {
      const k = x.kind + ":" + x.id;
      if (seen[k]) continue;
      seen[k] = true;
      items.push(Object.assign({ day: days[i].day }, x));
    }
  }
  // where it went best: maps by items finished this week, with the map's own progress (done / all steps)
  const perMap = {};
  for (const x of items) if (x.map) perMap[x.map] = (perMap[x.map] || 0) + 1;
  const top = [];
  for (const id of Object.keys(perMap).sort((a, b) => perMap[b] - perMap[a]).slice(0, 3)) {
    try {
      const m = app.findRecordById("goalmaps", id);
      // the map's progress exactly as the app shows it on the project card (leaf steps under the apex)
      const c = H.mapCompletion(H.jsonVal(m, "nodes", []), H.jsonVal(m, "edges", []));
      top.push({ id: id, title: m.getString("title"), week: perMap[id], done: c.done, all: c.total });
    } catch (err) { /* map gone */ }
  }
  const noIdeas = (a) => (a || []).filter((i) => i.kind !== "idea");
  const sec = (my && my.sections) || {};
  const ahead = noIdeas([].concat(sec.today || [], sec.tomorrow || [], sec.week || []))
    .filter((i) => String(i.deadline || "").slice(0, 10) <= shift(today, 6));
  const w = {
    today: today, monday: monday, sunday: sunday, days: days, total: total, lastTotal: lastTotal, best: best,
    streak: streak, streakStep: streakSteps(streak).step, streakStepBefore: streakSteps(streakBefore).step,
    onTime: onTimePct(withDeadlines(app, items)), top: top, ahead: ahead,
    overdue: noIdeas(sec.overdue).length, brain: brainOf(app, user.id, now.getTime() - 86400000),
  };
  w.badges = weeklyBadges(Object.assign({}, w, { overdue: w.overdue + overduePlannedOf(my) }));
  return w;
}

module.exports = {
  WINDOW_DAYS, STREAK_STEPS, MOODS, RECORD_MIN, CATCHUP_MIN, BUSY_MIN,
  weekday, isWeekend, shift, mondayOf, doneByDay, series, streakOf, streakSteps, isRecord, pickMood,
  dailyBadges, weeklyBadges, pickIndex, onTimePct, loadDone, withDeadlines, brainOf, dailyStats, weeklyStats,
};
