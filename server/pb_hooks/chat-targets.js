// Exact targets of the assistant's confirmation cards (code analysis 6, S4-05, 22 Dec 2026).
//
// The model names things ("delete the project Web") because it is never shown the ids of projects and steps
// (chat-spolecne bezId). The card used to keep just that name and it was looked up AGAIN when the user pressed Yes —
// with the project gone in the meantime, the lookup fell back to a partial match and "Web for Novak" was deleted.
// Now the ids are taken when the card is drawn and wait next to the arguments (`target` of the pending action; the model
// never sees them). Yes then works with exactly those things, or — when one of them is gone — with nothing at all.
// A card waiting from an older version has no `target` and is carried out as before.
// ⚠️ PocketBase JSVM: require() inside functions.
const HOOKS = typeof __hooks !== "undefined" ? __hooks : __dirname; // outside PocketBase (tests in node) the folder of this file
const SPOL = () => require(`${HOOKS}/chat-spolecne.js`);

// argument → what it points at (steps are separate, they live inside the project). map_id first: rules are looked up in it.
const TARGET_ARGS = {
  map_id: "map", map: "map", rule_id: "rule", template_id: "template", event_id: "event", calendar: "calendar",
  idea_id: "idea", idea: "idea", document: "document", page: "page", position: "position", parent: "position",
};
const SHARING = ["share_map", "unshare_map", "set_team_access", "set_map_public"]; // looked up among the projects the user may share

// The very lookup the tool itself uses. Given an id it finds that record; once the record is gone it may still come up
// with a similarly NAMED one — so whoever asks with an id has to compare the answer with it.
function lookUp(app, auth, name, kind, ref, a, mapId) {
  const S = SPOL();
  const id = (r) => (r ? r.id : "");
  switch (kind) {
    case "map": return SHARING.indexOf(name) >= 0 ? id(require(`${HOOKS}/chat-nastaveni.js`).mapaKeSdileni(app, auth, ref)) : S.mapaId(app, auth, ref);
    case "rule": return S.pravidloId(app, mapId, ref);
    case "template": return id(S.sablonaDto(app, ref));
    case "event": return id(require(`${HOOKS}/chat-udalosti.js`).udalostZaznam(app, auth, ref, a.day, name !== "update_event"));
    case "calendar": return id(require(`${HOOKS}/events-api.js`).kalendarZaznam(app, ref, { user: auth }));
    case "idea": return id(S.napadZaznam(app, auth, ref));
    case "document": return id(require(`${HOOKS}/dokumenty.js`).podleOdkazu(app, auth.id, ref, true));
    case "page": return id(require(`${HOOKS}/stranky.js`).podleOdkazu(app, auth.id, ref, true));
    // "Technician [2]" is the second one only as long as nobody removes the first
    case "position": return /_org_position$/.test(name) ? (require(`${HOOKS}/chat-nastaveni.js`).poziceDle(app, ref) || {}).node_id || "" : "";
    default: return "";
  }
}

// a copy of the arguments with every reference to a step of the project replaced by fn(reference)
function withSteps(a, fn) {
  const out = Object.assign({}, a);
  for (const k of ["node_id", "parent_id"]) if (word(out[k]).trim()) out[k] = fn(out[k]);
  return require(`${HOOKS}/chat-pravidla.js`).mapStepRefs(out, fn);
}

const word = (ref) => String(ref == null ? "" : ref);
const isApexWord = (ref) => require(`${HOOKS}/names.js`).isApexRef(ref);

// the id a reference had when the card was drawn; "" = the word "apex", or a step from an earlier card
const stepId = (steps, ref) => ((steps || []).find((p) => p[0] === word(ref)) || [])[1] || "";

// When the card is drawn: { args: { argument: id }, steps: [[reference, id]], later: [reference], items: [id] } — or null
// when the tool points at nothing that exists (a new project, a setting). `planned` = titles of steps proposed on an
// earlier card of the same reply: they come to life only with that card, so they stay titles (`later`).
function bindTargets(app, auth, name, args, planned) {
  const S = SPOL();
  const a = args || {};
  const ids = {};
  for (const arg of Object.keys(TARGET_ARGS)) {
    const ref = word(a[arg]).trim();
    const id = ref ? lookUp(app, auth, name, TARGET_ARGS[arg], ref, a, ids.map_id || "") : "";
    if (id) ids[arg] = id;
  }
  if (name === "create_project_from_ideas" && Array.isArray(a.idea_ids)) {
    const list = a.idea_ids.map((ref) => lookUp(app, auth, name, "idea", ref, a, ""));
    if (list.every(Boolean)) ids.idea_ids = list;
  }
  const out = { args: ids };
  if (ids.map_id) {
    const project = S.mapSteps(app, auth, ids.map_id);
    const plannedKeys = (planned || []).map(S.klicKroku);
    const steps = [];
    const later = [];
    withSteps(a, (ref) => {
      const key = word(ref);
      if (isApexWord(key)) return ref;
      if (plannedKeys.indexOf(S.klicKroku(key)) >= 0) { if (later.indexOf(key) < 0) later.push(key); return ref; }
      const n = project.find(key).rec;
      if (n && !steps.some((p) => p[0] === key)) steps.push([key, n.id]);
      return ref;
    });
    if (steps.length) out.steps = steps;
    if (later.length) out.later = later;
    // icons for many steps at once: ids by position, the titles would only double the size of the card
    if (name === "set_node_icons" && Array.isArray(a.items)) out.items = project.all(a.items.map((it) => it && it.node_id)).map((n) => (n || {}).id || "");
    if (name === "delete_reminder") {
      const all = S.pripominkyUzlu(app, auth, ids.map_id, stepId(steps, a.node_id));
      const r = a.reminder_id ? all.find((x) => x.id === String(a.reminder_id)) : all[0];
      if (r) ids.reminder_id = r.id;
    }
  }
  return Object.keys(ids).length ? out : null;
}

// something the card points at is not there any more: a sentence for the user (on the card) and one for the model
function gone(L, kind, ref) {
  const { t } = require(`${HOOKS}/i18n.js`);
  const what = (lang) => t(lang, "chat.target." + kind);
  return { gone: {
    human: t(L, "err.chatTargetGone", { what: what(L) }),
    text: `Error: ${what("en")} "${SPOL().ocisti(ref, 120)}" this card was about no longer exists, or the user no longer has access to it. Nothing was changed. Tell the user so; do not pick a similarly named one instead.`,
  } };
}

// When the user says Yes: { args } with the exact ids, or { gone } — never a similarly named thing instead.
function exactArgs(app, auth, L, action) {
  const a = action.args || {};
  const target = action.target;
  if (!target) return { args: a }; // a card from before 22 Dec 2026
  const S = SPOL();
  const ids = target.args || {};
  const out = Object.assign({}, a);
  for (const arg of Object.keys(TARGET_ARGS)) {
    if (!ids[arg]) continue;
    if (lookUp(app, auth, action.name, TARGET_ARGS[arg], ids[arg], a, ids.map_id || "") !== ids[arg]) return gone(L, TARGET_ARGS[arg], a[arg]);
    out[arg] = ids[arg];
  }
  if (ids.idea_ids) {
    const i = ids.idea_ids.findIndex((id) => lookUp(app, auth, action.name, "idea", id, a, "") !== id);
    if (i >= 0) return gone(L, "idea", a.idea_ids[i]);
    out.idea_ids = ids.idea_ids;
  }
  if (!target.steps && !target.later && !target.items) return { args: out };
  const project = S.mapSteps(app, auth, ids.map_id);
  const isThere = (id) => (project.find(id).rec || {}).id === id;
  let missing = null;
  const exact = withSteps(out, (ref) => {
    const id = stepId(target.steps, ref);
    if (!id) {
      if ((target.later || []).indexOf(word(ref)) < 0) return ref;
      // the card with this step was declined (or not confirmed yet): a step whose name is only similar is not the one
      const f = project.find(ref, true);
      if (!f.rec && !f.candidates.length && missing === null) missing = word(ref);
      return f.rec ? f.rec.id : ref;
    }
    // imported projects use "apex" as the real id of the goal, which the tools read as a keyword — there the title
    // stays, as long as it still means the same step
    const same = isApexWord(id) ? (project.find(ref).rec || {}).id === id : isThere(id);
    if (!same && missing === null) missing = word(ref);
    return isApexWord(id) ? ref : id;
  });
  if (missing !== null) return gone(L, "step", missing);
  if (target.items) {
    exact.items = a.items.map((it, i) => (isThere(target.items[i]) ? Object.assign({}, it, { node_id: target.items[i] }) : null)).filter(Boolean);
    if (!exact.items.length) return gone(L, "step", (a.items[0] || {}).node_id);
  }
  if (ids.reminder_id) {
    if (!S.pripominkyUzlu(app, auth, ids.map_id, stepId(target.steps, a.node_id)).some((r) => r.id === ids.reminder_id)) return gone(L, "reminder", a.node_id);
    exact.reminder_id = ids.reminder_id;
  }
  return { args: exact };
}

module.exports = { bindTargets, exactArgs, TARGET_ARGS };
