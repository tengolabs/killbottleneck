// Brain zone — TESTS (owner's plan 18 Nov 2026): personality (Big Five), reasoning, emotional intelligence, work style.
// Pure logic (no PocketBase objects here, except the small record readers jsonField/memberName), so the suite can
// `require` it.
// Routes live in brain-tests.pb.js; the page contract in frontend/src/components/brain/README.md ("Tests").
//
// What the server decides:
//   • big5 and work are SCORED HERE from the raw answers (the key lives only in this file — the item texts in
//     public/brain/tests-items.js carry the same key and tests/brain-tests-api.js fails when the two drift);
//   • reason and eq generate their items in the browser (every attempt differs), so their scores come from the page
//     and are only clamped here — personal statistics, the same conscious decision as the games' scores;
//   • results are private: the owner reads her rows; the work style is visible to the team ONLY while she shares it.
// No IQ number, no norms (owner 18 Nov 2026): the page shows points, bands in words and the change over time.

// version = bump when items or the key change (stored with every row → old rows can be re-scored or shown as such)
const TESTS = {
  big5: { version: 1, items: 50 },
  work: { version: 1, items: 30, choices: 8 },
  reason: { version: 1, dims: { matrix: 8, series: 8, analogy: 8 } },
  eq: { version: 1, dims: { faces: 18, situations: 10, self: 100 } },
};
const TEST_IDS = Object.keys(TESTS);
const isTest = (t) => typeof t === "string" && Object.prototype.hasOwnProperty.call(TESTS, t);

// A test may be paused and continued later in the same browser (answers are kept by the page) → a long window.
const TEST_FINISH_WINDOW_MS = 7 * 86400000;
const TESTS_PER_MINUTE = 20;
const HISTORY_PER_TEST = 20;
const MAX_ANSWERS = 120;          // reason/eq: one compact entry per item
// reason/eq answer strings: "<item>:<value>" — plain characters only, so the stored JSON never grows by escaping
const ANSWER_RX = /^[A-Za-z0-9_.:-]{1,40}$/;
// unfinished attempts a person may hold (a test is opened only when its result is saved; more = something loops)
const MAX_OPEN_ATTEMPTS = 5;
const MAX_DURATION_MS = TEST_FINISH_WINDOW_MS;

// ---- Big Five: IPIP 50-item Big-Five factor markers (Goldberg 1992, public domain, ipip.ori.org) ----
// Item i (0-based) measures BIG5_DIMS[i % 5]; "+" = agreeing raises the trait, "-" = reverse keyed.
// E extraversion, A agreeableness, C conscientiousness, S emotional stability (IPIP "emotional stability" — the
// positive pole of neuroticism, shown as stability), O intellect / openness.
const BIG5_DIMS = ["E", "A", "C", "S", "O"];
const BIG5_KEY = [
  "+", "-", "+", "-", "+", //  1 life of the party · 2 little concern · 3 always prepared · 4 stressed easily · 5 rich vocabulary
  "-", "+", "-", "+", "-", //  6 don't talk a lot · 7 interested in people · 8 leave belongings · 9 relaxed · 10 abstract ideas hard
  "+", "-", "+", "-", "+", // 11 comfortable around people · 12 insult people · 13 details · 14 worry · 15 vivid imagination
  "-", "+", "-", "+", "-", // 16 keep in background · 17 sympathize · 18 make a mess · 19 seldom feel blue · 20 not interested in abstract
  "+", "-", "+", "-", "+", // 21 start conversations · 22 not interested in problems · 23 chores right away · 24 easily disturbed · 25 excellent ideas
  "-", "+", "-", "-", "-", // 26 little to say · 27 soft heart · 28 forget to put back · 29 upset easily · 30 no good imagination
  "+", "-", "+", "-", "+", // 31 talk to many at parties · 32 not interested in others · 33 like order · 34 change mood · 35 quick to understand
  "-", "+", "-", "-", "+", // 36 don't draw attention · 37 time out for others · 38 shirk duties · 39 mood swings · 40 difficult words
  "+", "+", "+", "-", "+", // 41 centre of attention · 42 feel others' emotions · 43 follow a schedule · 44 irritated easily · 45 reflecting
  "-", "+", "+", "-", "+", // 46 quiet around strangers · 47 make people at ease · 48 exacting · 49 often feel blue · 50 full of ideas
];

// ---- Work style (our own model, not a validated psychometric test) ----
// 30 statements, item i → WORK_ROLES[i % 6], all agree-keyed; then 8 either/or choices, pair i → WORK_AXES[i % 4]
// (0 = the first option "A", 1 = the second "B").
const WORK_ROLES = ["planner", "driver", "finisher", "connector", "explorer", "critic"];
const WORK_AXES = ["pace", "together", "pressure", "motive"];

const clampInt = (v, lo, hi) => { const n = Math.round(Number(v)); return isFinite(n) ? Math.max(lo, Math.min(hi, n)) : null; };
const pct = (sum, n, lo, hi) => Math.round(((sum - n * lo) / (n * (hi - lo))) * 100);

// Big Five answers = 50 integers 1–5 → { E, A, C, S, O } as 0–100.
function scoreBig5(answers) {
  const sums = {}, counts = {};
  for (const d of BIG5_DIMS) { sums[d] = 0; counts[d] = 0; }
  for (let i = 0; i < BIG5_KEY.length; i++) {
    const a = Number(answers[i]);
    const d = BIG5_DIMS[i % 5];
    sums[d] += BIG5_KEY[i] === "+" ? a : 6 - a;
    counts[d]++;
  }
  const out = {};
  for (const d of BIG5_DIMS) out[d] = pct(sums[d], counts[d], 1, 5);
  return out;
}

// Work answers = { likert: 30 × 1–5, choice: 8 × 0/1 } → { roles: {id: 0–100}, axes: {id: 0–100 = share of "B"}, top: [2 roles] }
function scoreWork(answers) {
  const roles = {}, n = {};
  for (const r of WORK_ROLES) { roles[r] = 0; n[r] = 0; }
  answers.likert.forEach((a, i) => { const r = WORK_ROLES[i % 6]; roles[r] += Number(a); n[r]++; });
  for (const r of WORK_ROLES) roles[r] = pct(roles[r], n[r], 1, 5);
  const axes = {}, m = {};
  for (const x of WORK_AXES) { axes[x] = 0; m[x] = 0; }
  answers.choice.forEach((c, i) => { const x = WORK_AXES[i % 4]; axes[x] += Number(c); m[x]++; });
  for (const x of WORK_AXES) axes[x] = Math.round((axes[x] / m[x]) * 100);
  // the two strongest roles; a tie keeps the order of WORK_ROLES (stable sort)
  const top = WORK_ROLES.slice().sort((a, b) => roles[b] - roles[a]).slice(0, 2);
  return { roles, axes, top };
}

function validateTestStart(body) {
  const b = body || {};
  const test = String(b.test || "");
  if (!isTest(test)) return { error: "unknown test" };
  return { test };
}

const intArray = (v, len, lo, hi) => {
  if (!Array.isArray(v) || v.length !== len) return null;
  const out = [];
  for (const x of v) {
    if (typeof x !== "number" && typeof x !== "string") return null;
    const n = Number(x);
    if (!isFinite(n) || Math.round(n) !== n || n < lo || n > hi) return null;
    out.push(n);
  }
  return out;
};

// `startedMs` = server time of /test/start; returns { answers, scores, durationMs } to store, or { error }.
function validateTestFinish(body, startedMs, nowMs, test) {
  const b = body || {};
  if (!isTest(test)) return { error: "unknown test" };
  const elapsed = Number(nowMs) - Number(startedMs);
  if (!(elapsed >= 0)) return { error: "bad timestamps" };
  if (elapsed > TEST_FINISH_WINDOW_MS) return { error: "test expired" };
  // the page measures ACTIVE time, also across visits (an untimed test continued days later opens a new attempt each
  // visit) → not capped by this attempt's elapsed time, only by the week; it is informational, never a score
  let duration = Math.round(Number(b.durationMs));
  if (!isFinite(duration) || duration < 0) duration = 0;
  duration = Math.min(duration, MAX_DURATION_MS);
  const T = TESTS[test];
  let answers, scores;
  if (test === "big5") {
    answers = intArray(b.answers, T.items, 1, 5);
    if (!answers) return { error: "answers: 50 numbers 1–5" };
    scores = scoreBig5(answers);
  } else if (test === "work") {
    const a = b.answers || {};
    const likert = intArray(a.likert, T.items, 1, 5);
    const choice = intArray(a.choice, T.choices, 0, 1);
    if (!likert || !choice) return { error: "answers: likert 30 × 1–5, choice 8 × 0/1" };
    answers = { likert, choice };
    scores = scoreWork(answers);
  } else {
    // generated items: the page scores them; answers = compact per-item entries kept for later analysis
    if (!Array.isArray(b.answers) || b.answers.length > MAX_ANSWERS) return { error: "answers: an array of at most " + MAX_ANSWERS };
    answers = [];
    for (const x of b.answers) {
      if (typeof x === "number" && isFinite(x)) answers.push(Math.round(x));
      else if (typeof x === "string") { const v = x.slice(0, 40); if (!ANSWER_RX.test(v)) return { error: "answers: plain item codes" }; answers.push(v); }
      else if (typeof x === "boolean") answers.push(x ? 1 : 0);
      else return { error: "answers: numbers or short strings" };
    }
    const s = b.scores || {};
    scores = {};
    let total = 0;
    for (const d of Object.keys(T.dims)) {
      const v = clampInt(s[d], 0, T.dims[d]);
      if (v === null) return { error: "scores." + d + " missing" };
      scores[d] = v;
      total += d === "self" ? 0 : v;
    }
    if (test === "reason") scores.total = total;
  }
  return { answers, scores, durationMs: duration, version: T.version };
}

// A JSON field of a record (null when empty or broken).
function jsonField(rec, f) {
  try { const s = rec.getString(f); return s && s !== "null" ? JSON.parse(s) : null; } catch (err) { return null; }
}

// How a colleague is named in the team view: the name, else the part of the e-mail before @ (never the whole address).
function memberName(u) {
  const n = u.getString("name") || u.getString("full_name");
  if (n) return n;
  return String(u.getString("email") || "").split("@")[0] || "?";
}

// One stored row → what the client may see.
function rowOut(r) {
  return { id: r.id, test: r.test, version: Number(r.version) || 0, day: r.day, finished: r.finished, duration_ms: Number(r.duration_ms) || 0, scores: r.scores || {}, shared: !!r.shared };
}

// History of one user from plain rows (finished only): newest first, at most HISTORY_PER_TEST per test.
function buildHistory(rows) {
  const out = {};
  for (const t of TEST_IDS) out[t] = [];
  const sorted = (rows || []).filter((r) => r.finished && isTest(r.test)).sort((a, b) => (a.finished < b.finished ? 1 : a.finished > b.finished ? -1 : 0));
  for (const r of sorted) if (out[r.test].length < HISTORY_PER_TEST) out[r.test].push(rowOut(r));
  return { tests: out, sharing: !!(out.work[0] && out.work[0].shared) };
}

// The team's shared work styles: `rows` = each member's LATEST finished work row with `shared`; `members` = users of
// the instance { id, name, guest }. Guests (people from another organisation) neither appear nor may look.
function buildTeam(rows, members) {
  const byId = {};
  for (const m of members || []) byId[m.id] = m;
  const people = [];
  const cover = {};
  for (const r of WORK_ROLES) cover[r] = 0;
  for (const r of rows || []) {
    const m = byId[r.user];
    if (!m || m.guest || !r.shared) continue;
    const s = r.scores || {};
    const top = Array.isArray(s.top) ? s.top.filter((x) => WORK_ROLES.includes(x)).slice(0, 2) : [];
    for (const x of top) cover[x]++;
    people.push({ user: r.user, name: m.name, day: r.day, top, roles: s.roles || {}, axes: s.axes || {} });
  }
  people.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  return { people, cover, missing: WORK_ROLES.filter((x) => cover[x] === 0) };
}

module.exports = {
  TESTS, TEST_IDS, isTest, TEST_FINISH_WINDOW_MS, TESTS_PER_MINUTE, HISTORY_PER_TEST, MAX_ANSWERS, MAX_OPEN_ATTEMPTS,
  BIG5_DIMS, BIG5_KEY, WORK_ROLES, WORK_AXES,
  scoreBig5, scoreWork, validateTestStart, validateTestFinish, buildHistory, buildTeam, rowOut, jsonField, memberName,
};
