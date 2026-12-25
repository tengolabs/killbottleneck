// Messages to the assistant wait for their turn (24 Dec 2026).
//
// A hosted instance has half a gigabyte of memory and one processor. A message in progress keeps a JS runtime with the whole
// assistant in it (about 5 MB) for as long as the model thinks, and a project of a thousand steps takes another 8 MB while it
// is being read. Twenty-five messages in the same second brought the instance down — for everybody who worked in it.
// So there are two lines, each served in the order people came:
//   turns   how many answers may be in progress; the rest wait at the door, and after TURN_WAIT_MS the person is told so.
//           A recording or a photo takes the room of several messages (turnSize).
//   work    reading projects, preparing cards and carrying them out: two at a time. The place is given up whenever somebody
//           else is asked (the model, the transcription) — see outside() — so nobody waits for a model that thinks.
// A line is a text in the app store, "ticket:until,ticket:until…"; the first ones of it have a place. Whoever needs several
// places is in it as many times, one behind the other. A place that becomes free is not announced, everybody looks by
// themselves (a look costs microseconds, a message that waits about 1 MB).
// ⚠️ PocketBase JSVM: require() inside functions — and nothing of the assistant may be loaded here before a place is taken:
// loading it is what takes the memory.

const TURN_WAIT_MS = 25000;
const TURN_LEASE_MS = 30 * 60 * 1000; // a place nobody gave back (cannot happen with `finally`) — like the lock of a conversation
const WORK_PLACES = 2;
const WORK_WAIT_MS = 30000;  // waited this long → go on without a place, the person is not to lose the answer
const WORK_LEASE_MS = 10000; // working longer than this = waiting for something (a mail server that hangs): the next one may go

// Answers in progress: what the memory of the server (GOMEMLIMIT, set by start.sh from the limit of the container) holds next
// to the server itself. 0 = nobody gave it a limit, as on a computer of one's own → no line at the door.
const SERVER_MB = 130;
const TURN_MB = 7;
function turnPlaces(limit) {
  const m = /^(\d+)(|B|KiB|MiB|GiB|TiB)$/.exec(String(limit || ""));
  if (!m) return 0;
  const mb = Number(m[1]) * Math.pow(1024, ["", "KiB", "MiB", "GiB", "TiB"].indexOf(m[2] === "B" ? "" : m[2])) / 1048576;
  return Math.max(4, Math.floor((mb - SERVER_MB) / TURN_MB));
}
// How many of them a message takes by the length of its body: a recording or a photo is in the memory about five times (the
// body, its text, the copies it is checked and sent on in). Twenty-five voice messages of 3 MB brought 512 MB down as well.
const MESSAGE_MB = 5;
const LONGEST_MB = 4; // nobody told the length → as long as it may be (CHAT_BODY_LIMIT)
function turnSize(bytes, places) {
  const mb = bytes < 0 ? LONGEST_MB : bytes / 1048576;
  return Math.min(places, Math.ceil((MESSAGE_MB + 5 * mb) / TURN_MB));
}

// Takes `size` places (one, unless told otherwise) in the line, waiting for them at most `wait` ms → { leave } or null.
// most = how long the line may be with those who have a place (0 = as long as it gets); lease = for how long a place counts.
function enter(name, places, wait, lease, most, size) {
  const store = $app.store();
  const key = "chat:line:" + name;
  const mine = $security.randomString(12);
  const living = (text) => String(text || "").split(",").filter((x) => Number(x.split(":")[1]) > Date.now());
  const place = (line) => line.map((x) => x.startsWith(mine)).lastIndexOf(true); // the last of mine: the others are before it
  // ⚠️ nothing but work with the text inside setFunc: PocketBase holds the lock of the whole app store meanwhile
  const change = (fn) => { let line; store.setFunc(key, (text) => { line = fn(living(text)); return line.join(","); }); return place(line); };
  const leave = () => { change((line) => line.filter((x) => !x.startsWith(mine))); };
  const until = Date.now() + wait;
  const tickets = Array(size || 1).fill(`${mine}:${until + 5000}`);
  let at = change((line) => (most && line.length + tickets.length > most ? line : line.concat(tickets)));
  if (at < 0) return null;
  while (at >= places) {
    if (Date.now() >= until) { leave(); return null; }
    sleep(Math.min(200, 10 * (at - places + 1)));
    at = place(living(store.get(key)));
  }
  change((line) => line.map((x) => (x.startsWith(mine) ? `${mine}:${Date.now() + lease}` : x)));
  return { leave: leave };
}

// Runs the handler `fn` of a route of the assistant when its turn comes. skip = the answer of a request that is not worth
// waiting for: sent at once when there is no free place.
function inTurn(e, fn, skip) {
  const places = turnPlaces($os.getenv("GOMEMLIMIT"));
  if (!places) return fn();
  const place = enter("turns", places, skip ? 0 : TURN_WAIT_MS, TURN_LEASE_MS, skip ? places : 2 * places, turnSize(e.request.contentLength, places));
  if (place) { try { return fn(); } finally { place.leave(); } }
  if (skip) return skip();
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  try { $app.logger().warn("chat: too many messages at once, one was turned away", "user", e.auth.id, "places", places); } catch (err) { /* the log is a bonus */ }
  return e.json(429, { error: t(userLang(e.auth), "err.chatFull"), code: "chat_full" });
}

// The place THIS request has in the line for work (one request = one JS runtime for its whole duration, and this module lives
// in it).
let held = null;
const take = () => { held = enter("work", WORK_PLACES, WORK_WAIT_MS, WORK_LEASE_MS) || { leave: () => {} }; };
const giveUp = () => { const place = held; held = null; place.leave(); };
function working(fn) {
  if (held) return fn();
  take();
  try { return fn(); } finally { giveUp(); }
}
// fn asks somebody else and waits for the answer: the place goes to the next one meanwhile
function outside(fn) {
  if (!held) return fn();
  giveUp();
  try { return fn(); } finally { take(); }
}

// The reads of connected agents that walk EVERY project a person sees (GET /v1/search, /v1/my-day, /v1/portfolio): one at
// a time on the instance. Each of them holds the steps of all those projects in the memory; on an account with 4 MB of text
// three searches, or five reads of My day, at the same moment took the 512 MB of a hosted instance and the server was killed
// for everybody (measured 25 Dec 2026 — an assistant asked several things at once does exactly that). The others wait in
// a line of their own, at most 8 of them and 20 s; → { value } or null when the turn did not come (the caller answers 429).
const WALK_WAIT_MS = 20000;
const WALK_LEASE_MS = 60000;
const WALK_LINE = 8;
function walking(fn) {
  const place = enter("v1walk", 1, WALK_WAIT_MS, WALK_LEASE_MS, WALK_LINE);
  if (!place) return null;
  try { return { value: fn() }; } finally { place.leave(); }
}

module.exports = { inTurn, working, outside, turnPlaces, turnSize, enter, walking };
