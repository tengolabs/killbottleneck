// What every confirmation card of the assistant shares (code analysis 6, S4-04; 23 Dec 2026).
//
// The card is the only thing between the user and an instruction smuggled in through an attachment or somebody else's
// project. So whatever is going to be saved, sent or lost is on it: a text to its last word (the panel folds the long
// ones), a rewritten text as the lines that come and those that disappear. Nothing is cut silently — what does not fit
// ends with "…" or with the number of what is missing. The size is bounded before the card, by the arguments of the
// model (chat.js MAX_PENDING_B). Covered by tests/ai-card-whole-change.js: every tool, every argument.
// ⚠️ PocketBase JSVM: require() of helpers.js only inside functions.
const HOOKS = typeof __hooks !== "undefined" ? __hooks : __dirname; // outside PocketBase (tests in node): the folder of this file
const { ocisti } = require(`${HOOKS}/chat-spolecne.js`);

const MAX_REMOVED = 20000; // characters of disappearing lines on all cards of one turn = the longest document; the rest as a number
const MAX_ROWS = 200;      // rows of the tree of new tasks

const shorten = (s, max) => {
  const x = ocisti(s, Infinity);
  return x.length > max ? x.slice(0, max - 1).trimEnd() + "…" : x;
};

// What rewriting a text does to it → { added, removed, more, stay, moved }: the lines that come and those that disappear, in
// reading order; how many more disappear than are listed (`room` = characters left for them); how many stay; whether some of
// those stand elsewhere now
function changes(before, after, room) {
  const lines = (s) => String(s == null ? "" : s).split("\n").map((x) => x.trim()).filter(Boolean);
  // splits `list` by what is still left in `pool` — equal lines are counted, not just looked up
  const split = (list, pool) => {
    const left = new Map();
    for (const x of pool) left.set(x, (left.get(x) || 0) + 1);
    const both = [], only = [];
    for (const x of list) { const n = left.get(x) || 0; if (n) left.set(x, n - 1); (n ? both : only).push(x); }
    return { both, only };
  };
  const was = lines(before);
  const next = split(lines(after), was);
  const prev = split(was, next.both);
  const removed = [];
  let left = room === undefined ? MAX_REMOVED : room;
  for (const x of prev.only) { left -= x.length; if (left < 0) break; removed.push(x); }
  return { added: next.only, removed, more: prev.only.length - removed.length, stay: next.both.length, moved: next.both.join("\n") !== prev.both.join("\n") };
}
// the same in one sentence. Lines that only change places are in neither list, and the order may turn the meaning round (a
// name under another heading) → the whole new text (`after`) follows
function changesText(c, after, L) {
  const cs = L !== "en";
  const gone = c.removed.length + c.more;
  const whole = c.moved ? `\n${cs ? "Nové znění" : "The new text"}:\n${ocisti(after, Infinity)}` : "";
  if (!c.added.length && !gone) {
    if (c.moved) return (cs ? "Mění se jen pořadí řádků." : "Only the order of the lines changes.") + whole;
    return cs ? "Mění se jen mezery a prázdné řádky." : "Only spaces and empty lines change.";
  }
  const s = [
    c.added.length && `${cs ? "nové řádky" : "new lines"}: ${c.added.length}`,
    gone && `${cs ? "zmizí" : "removed"}: ${gone}`,
    c.stay && `${cs ? "beze změny" : "unchanged"}: ${c.stay}`,
    c.moved && (cs ? "jiné pořadí řádků" : "another order of the lines"),
  ].filter(Boolean).join(" · ");
  return s.charAt(0).toUpperCase() + s.slice(1) + whole;
}
// the lines themselves as text, for a window that cannot draw the list (chat.js `about`)
function changesLines(c) {
  const line = (mark) => (x) => `${mark} ${x.replace(/^[-*•]\s+/, "")}`; // a list item: "+ - text" would be two marks
  return shorten(c.added.map(line("+")).concat(c.removed.map(line("−"))).join("\n"), 1000);
}

// The tree of what is going to be created (phase C, 1 Oct 2026): { u: level, t: title, k: description, i: icon, o: assignee,
// d: deadline, p: plan, s: status other than "to do", z: 1 = comes from the idea buffer }
// The text of something that is there already (an idea, `stored`) is whole as well: it goes into a project other people read, or it
// is lost for good. Only when all of them together are too long, the rest is shortened.
function treeRows(items, ideas) {
  const { ikonaUzlu } = require(`${HOOKS}/helpers.js`);
  const rows = [];
  let more = 0;
  let room = MAX_REMOVED;
  const storedText = (text) => { const n = ocisti(text, Infinity).length; if (n > room) return shorten(text, 240); room -= n; return shorten(text, n); };
  const add = (it, u, extra) => {
    if (rows.length >= MAX_ROWS) { more += 1; return; }
    const r = Object.assign({ u, t: shorten(it.title, 500) }, extra);
    if (it.description) r.k = r.z || it.stored ? storedText(it.description) : shorten(it.description, 10000);
    if (it.icon) r.i = ikonaUzlu(it.icon);
    if (it.owner) r.o = ocisti(it.owner, 254);
    if (it.deadline) r.d = String(it.deadline).slice(0, 10);
    if (it.planned_on) r.p = String(it.planned_on).slice(0, 10);
    if (it.status && it.status !== "todo") r.s = String(it.status);
    rows.push(r);
  };
  for (const it of ideas || []) add(it, 0, { z: 1 });
  const walk = (list, u) => { for (const it of Array.isArray(list) ? list : []) { if (!it || !it.title) continue; add(it, u); walk(it.children, u + 1); } };
  walk(items, 0);
  if (more) rows.push({ u: 0, t: `… +${more}` });
  return rows;
}

// A step without a title: the server would call it "Nový úkol", while the rows and the count of the card left it out with
// everything below it.
const untitled = (items) => (Array.isArray(items) ? items : []).some((x) => !ocisti(x && x.title, 1) || untitled(x.children));
const UNTITLED = "Error: every step needs a title, also the ones inside `children`. Nothing was written.";

module.exports = { MAX_REMOVED, shorten, changes, changesText, changesLines, treeRows, untitled, UNTITLED };
