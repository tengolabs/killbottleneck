// Pravidla automatizace přes asistenta: schémata nástrojů (list/create/update/delete_rule, šablony, zapnutí), vykonání, kontroly před kartou a popisy karet.
// Vzniklo rozdělením chat.js po skupinách nástrojů (5. 10. 2026, bod 2 prověrky asistenta): kód přesunut DOSLOVA, chování beze změny.
// Sdílené resolvery (mapaId, uzelId, sDocasnymKlicem, …) jsou v chat-spolecne.js; chat.js skládá seznam nástrojů v PŮVODNÍM pořadí
// (PORADI_NASTROJU — pořadí schémat je součást prefixu promptu, cache musí držet) a podle `modul` u nástroje sem deleguje
// vykonej / overZapis / popisAkce. ⚠️ PocketBase JSVM: require() uvnitř funkcí (líné přístupové funkce níže).
const HOOKS = typeof __hooks !== "undefined" ? __hooks : __dirname; // mimo PocketBase (testy v node) složka souboru
const SPOL = () => require(`${HOOKS}/chat-spolecne.js`);
const { shorten, treeRows, untitled, UNTITLED } = require(`${HOOKS}/chat-cards.js`);

const RULE_TRIGGER = {
  type: "object",
  properties: {
    type: { type: "string", enum: ["node_status_changed", "node_unblocked", "deadline_approaching", "node_created", "file_uploaded", "schedule"] },
    status: { type: "string", enum: ["todo", "in_progress", "done"], description: "node_status_changed only" },
    when: { type: "string", enum: ["before", "overdue"], description: "deadline_approaching only" },
    days: { type: "integer", description: "deadline_approaching only, 0-365" },
    freq: { type: "string", enum: ["daily", "weekly"], description: "schedule only" },
    weekday: { type: "integer", description: "schedule weekly: 1 = Monday … 7 = Sunday" },
    hour: { type: "integer", description: "schedule: 0-23" },
  },
  required: ["type"],
  additionalProperties: false,
};
const RULE_CONDITION = {
  type: "object",
  properties: {
    field: { type: "string", enum: ["status", "owner", "deadline", "executor_kind", "parent"] },
    op: { type: "string", enum: ["eq", "ne", "empty", "not_empty", "before", "after"] },
    value: { type: "string", description: "parent: the exact title of the parent step (also a step added in this same reply)" },
  },
  required: ["field", "op"],
  additionalProperties: false,
};
const RULE_ACTION = {
  type: "object",
  properties: {
    type: { type: "string", enum: ["set_status", "set_owner", "set_deadline", "move_node", "create_subnodes", "notify", "run_agent", "offer_assistant", "reset_subtree"], description: "reset_subtree = sub-goals and tasks of the trigger node back to todo (checklist of a recurring step starts over). offer_assistant = notification whose link opens the AI assistant in the given package (mode) for the trigger node — nothing runs until the person clicks" },
    status: { type: "string", enum: ["todo", "in_progress", "done"] },
    target: { type: "string", description: "\"trigger_node\" (default), \"parent\" or the exact title of a step" },
    owner: { type: "string", description: "set_owner: member e-mail, or deputy_of_node_owner / position:<nodeId>" },
    date: { type: "string", description: "set_deadline: YYYY-MM-DD" },
    relative_days: { type: "integer" },
    advance: { type: "string", enum: ["daily", "weekly", "monthly"] },
    every: { type: "integer", description: "set_deadline with advance only: every N-th day/week/month (1-4, default 1)" },
    days: { type: "array", items: { type: "integer" }, description: "set_deadline with advance weekly only: weekdays 1 = Monday … 7 = Sunday (e.g. [2,4] = Tuesday and Thursday); default = the weekday of the current deadline" },
    month_day: { type: "integer", description: "set_deadline with advance monthly only: day of the month 1-31 (a shorter month gets its last day, the next month this day again). Left out = the day of the target step's deadline; REQUIRED when the rule is not on one step with a deadline (a whole-map rule, a template, a step without a deadline or one added in this reply)" },
    parent: { type: "string", description: "create_subnodes: \"trigger_node\" (default) or the exact title of a step" },
    items: { type: "array", items: { $ref: "#/$defs/treeItem" } },
    to: { type: "string", description: "REQUIRED for notify and move_node. notify: node_owner (only if the node has an owner) / map_owner / an e-mail; move_node: the exact title of the new parent step (also a step added in this same reply)" },
    message: { type: "string" },
    agent_name: { type: "string" },
    mode: { type: "string", enum: ["porada", "nocni", "rozbor", "trideni", "po_schuzce", "revize", "priprava"], description: "offer_assistant only: rozbor | po_schuzce | priprava | revize | trideni | porada | nocni; `to` as in notify (default node_owner)" },
  },
  required: ["type"],
  additionalProperties: false,
};
// Step references in a rule (condition parent, move_node.to, create_subnodes.parent, action target) may be ids or
// exact step titles — the model is never shown node ids (chat-spolecne bezId), and a stage board ("done → next
// column", Richard 16. 11. 2026) took three attempts because the columns only got ids after a confirmation.
// `planned` = titles of steps proposed earlier in the same reply (add_nodes still waiting for the user): for the
// check before the card they stand in as the apex, at execution (after the earlier cards ran) they resolve for real.
function withNodeIds(app, auth, a, planned) {
  const mid = SPOL().mapaId(app, auth, a && a.map_id);
  if (!mid || !a) return a;
  const klic = SPOL().klicKroku;
  const plannedKeys = (planned || []).map(klic).filter(Boolean);
  let apex = null;
  const apexId = () => {
    if (apex === null) {
      const { v1ReadableMap, nodesOf } = require(`${__hooks}/helpers.js`);
      const r = v1ReadableMap(app, mid, auth);
      apex = r ? ((nodesOf(r.map).find((n) => n && n.type === "apexNode") || {}).id || "") : "";
    }
    return apex;
  };
  const ref = (v) => {
    const s = String(v === undefined || v === null ? "" : v).trim();
    if (!s) return v;
    if (plannedKeys.includes(klic(s))) return apexId() || v; // checked as a placeholder, resolved at execution
    return SPOL().uzelId(app, auth, mid, s) || v; // unknown stays as it is — validation tells the model
  };
  return mapStepRefs(a, ref);
}
// a copy of the rule with every step reference inside it replaced by ref(reference)
function mapStepRefs(a, ref) {
  const out = Object.assign({}, a);
  if (Array.isArray(a.conditions)) out.conditions = a.conditions.map((c) => (c && c.field === "parent" ? Object.assign({}, c, { value: ref(c.value) }) : c));
  if (Array.isArray(a.actions)) {
    out.actions = a.actions.map((x) => {
      if (!x || typeof x !== "object") return x;
      const b = Object.assign({}, x);
      if (b.type === "move_node" && b.to) b.to = ref(b.to);
      if (b.type === "create_subnodes" && b.parent && b.parent !== "trigger_node") b.parent = ref(b.parent);
      if (b.target && b.target !== "trigger_node" && b.target !== "parent") b.target = ref(b.target);
      return b;
    });
  }
  return out;
}
// Same rule twice: the assistant does not always look at the rules a map already has and offered the stage
// rules of an existing board again (Richard 16. 11. 2026, three duplicate cards). Compared after the v1
// normalisation (validateRuleInput), so ids vs titles and key order do not matter; planned steps cannot match.
function stabilni(v) {
  if (Array.isArray(v)) return "[" + v.map(stabilni).join(",") + "]";
  if (v && typeof v === "object") return "{" + Object.keys(v).sort().filter((k) => v[k] !== undefined && v[k] !== null && v[k] !== "").map((k) => JSON.stringify(k) + ":" + stabilni(v[k])).join(",") + "}";
  return JSON.stringify(v === undefined ? null : v);
}
// A rule from the model as v1 would store it, or null. On a deep copy — validateRuleInput rewrites create_subnodes owners in
// place. map = null: a template.
function asStored(app, auth, map, a) {
  const { validateRuleInput } = require(`${__hooks}/helpers.js`);
  const x = JSON.parse(JSON.stringify(map ? withNodeIds(app, auth, a, []) : a));
  const body = { name: String(a.name || "").trim() || "rule", trigger: x.trigger, actions: x.actions, conditions: x.conditions };
  if (map && a.node_id) body.node_id = SPOL().uzelId(app, auth, map.id, a.node_id);
  const v = validateRuleInput(app, map, body, map ? { strict: true, userId: auth.id } : { strict: true, template: true });
  return v && !v.error && v.data ? v.data : null;
}
// everything a rule says and does, for a comparison; whether it is switched on is not a part of it
const wholeRule = (r) => stabilni({ name: r.name, node_id: r.node_id || "", trigger: r.trigger || {}, conditions: r.conditions || [], actions: r.actions || [] });
function chybaDuplicity(app, auth, a) {
  try {
    const { v1ReadableMap } = require(`${__hooks}/helpers.js`);
    const mid = SPOL().mapaId(app, auth, a.map_id);
    const r = mid ? v1ReadableMap(app, mid, auth) : null;
    if (!r) return null;
    // the free wording of a notification is not part of what the rule does: the same rule said a second time comes
    // with another sentence from the model and used to be created twice
    const bezTextu = (acts) => (Array.isArray(acts) ? acts : []).map((y) => {
      if (!y || typeof y !== "object" || y.type !== "notify") return y;
      const z = Object.assign({}, y); delete z.message; return z;
    });
    const klic = (d) => stabilni({ node_id: d.node_id || "", trigger: d.trigger || {}, conditions: d.conditions || [], actions: bezTextu(d.actions) });
    // the same rule already proposed on a card that still waits (this reply or an earlier one): "Do all" would create
    // both. Compared by the arguments as written — they may point at steps that exist only after "Do all", so the v1
    // normalisation (ids) cannot be used; step references compare by title without a leading emoji
    const kk = SPOL().klicKroku;
    const doslovne = (x) => stabilni({
      node_id: x.node_id ? kk(x.node_id) : "", trigger: x.trigger || {},
      conditions: (Array.isArray(x.conditions) ? x.conditions : []).map((c) => (c && c.field === "parent" ? Object.assign({}, c, { value: kk(c.value) }) : c)),
      actions: bezTextu(x.actions).map((y) => (y && typeof y === "object" ? Object.assign({}, y, y.to ? { to: kk(y.to) } : {}, y.parent && y.parent !== "trigger_node" ? { parent: kk(y.parent) } : {}, y.target && y.target !== "trigger_node" && y.target !== "parent" ? { target: kk(y.target) } : {}) : y)),
    });
    const tento = doslovne(a);
    for (const p of (a.__pendingRules || [])) {
      if (p && SPOL().mapaId(app, auth, p.map_id) === mid && doslovne(p) === tento) return `Error: the same rule is already proposed on a card above ("${SPOL().ocisti(p.name, 120)}") — do not propose it twice.`;
    }
    const nove = asStored(app, auth, r.map, a);
    if (!nove) return null;
    const novy = klic(nove);
    const R = require(`${__hooks}/rules-api.js`);
    const shoda = (((R.listRules(app, r.map) || {}).body || {}).rules || []).find((p) => klic(p) === novy);
    if (!shoda) return null;
    const jmeno = SPOL().ocisti(shoda.name, 120);
    return shoda.enabled
      ? `Error: this rule already exists in the map as "${jmeno}" and is switched on — nothing to create. Do not offer it again; tell the user it already works.`
      : `Error: the same rule already exists in the map as "${jmeno}" but is switched off — offer set_rule_enabled instead of a new rule.`;
  } catch (err) { return null; }
}

// Plain-language summary of a rule on the confirmation card. The card used to end with
// "(node_status_changed → set_status, move_node)" — Richard 16. 11. 2026: "mám to odkliknout a nevím co to udělá".
const STAV_NAZEV = { cs: { todo: "Založeno", in_progress: "Probíhá", done: "Hotovo" }, en: { todo: "To do", in_progress: "In progress", done: "Done" } };
const DNY_CS = ["", "každé pondělí", "každé úterý", "každou středu", "každý čtvrtek", "každý pátek", "každou sobotu", "každou neděli"];
const DNY_EN = ["", "every Monday", "every Tuesday", "every Wednesday", "every Thursday", "every Friday", "every Saturday", "every Sunday"];
// the packages an "offer the assistant" action opens — the names of the rule editor (i18n rules.assistModes)
const ASSIST_NAMES = {
  cs: { rozbor: "Rozebrat projekt / úkol", po_schuzce: "Po schůzce", priprava: "Příprava na schůzku", revize: "Týdenní revize", trideni: "Roztřídit poznámky", porada: "Ranní porada", nocni: "Noční plánování" },
  en: { rozbor: "Review the project / task", po_schuzce: "After the meeting", priprava: "Meeting prep", revize: "Weekly review", trideni: "Sort notes", porada: "Morning briefing", nocni: "Evening planning" },
};
// how the card writes the title of a step and a state
const quoted = (s, cs) => (cs ? `„${s}“` : `"${s}"`);
const stateName = (s, cs) => (cs ? STAV_NAZEV.cs : STAV_NAZEV.en)[s] || String(s || "");
function stepTitle(app, auth, a, ref) {
  const s = String(ref === undefined || ref === null ? "" : ref).trim();
  if (!s) return "";
  // a step proposed in this reply: its own title — a lookup could hit a similar existing step by a partial match
  if (isPlanned(a, s)) return shorten(s, 200);
  let t = "";
  if (a.map_id) { try { t = SPOL().pojmenovani(app, auth).nazevUzlu(a.map_id, s); } catch (err) { t = ""; } }
  return shorten(t && t.charAt(0) !== "?" ? t : s, 200);
}
// what a set_deadline action does: another day of a rhythm, a number of days from the moment the rule fires, or a day
function deadlineWords(x, cs) {
  if (x.advance) {
    const r = { freq: x.advance, every: x.every, days: x.days, day: x.month_day };
    // a month without a given day keeps the day of the deadline — which one, only the step knows
    const rhythm = x.advance !== "monthly" || Number.isInteger(x.month_day) ? rytmusText(r, "", cs ? "cs" : "en")
      : x.every > 1 ? (cs ? `každý ${x.every}. měsíc` : `every ${x.every} months`) : (cs ? "každý měsíc" : "every month");
    return cs ? `termín se posune dál (${rhythm})` : `the deadline moves on (${rhythm})`;
  }
  if (x.relative_days !== undefined && x.relative_days !== null) {
    const n = Number(x.relative_days);
    if (!n) return cs ? "termín se nastaví na ten den" : "the deadline is set to that day";
    return cs ? `termín se nastaví na ${n} ${n === 1 ? "den" : n < 5 ? "dny" : "dní"} od té chvíle` : `the deadline is set to ${n} ${n === 1 ? "day" : "days"} from then`;
  }
  const day = `${SPOL().datumKratce(x.date, cs ? "cs" : "en")} ${String(x.date || "").slice(0, 4)}`.trim();
  return cs ? `termín se nastaví na ${day}` : `the deadline is set to ${day}`;
}
// the conditions of a rule in words, but the one the sentence says itself ("a task under X")
function conditionWords(app, auth, a, cs) {
  const F = cs ? { status: "stav", owner: "zodpovědná osoba", deadline: "termín", executor_kind: "vykonavatel", parent: "nadřazený úkol" }
    : { status: "status", owner: "owner", deadline: "deadline", executor_kind: "executor", parent: "parent task" };
  const O = cs ? { eq: "je", ne: "není", empty: "je prázdné", not_empty: "není prázdné", before: "je před", after: "je po" }
    : { eq: "is", ne: "is not", empty: "is empty", not_empty: "is not empty", before: "is before", after: "is after" };
  const value = (c) => {
    if (c.op === "empty" || c.op === "not_empty") return "";
    const v = String(c.value === undefined ? "" : c.value);
    if (c.field === "status") return ` ${stateName(v, cs)}`;
    if (c.field === "deadline") return ` ${SPOL().datumKratce(v, cs ? "cs" : "en")} ${v.slice(0, 4)}`;
    if (c.field === "parent") return ` ${quoted(stepTitle(app, auth, a, v), cs)}`;
    if (c.field === "executor_kind") return ` ${require(`${__hooks}/helpers.js`).normalizeExecutorKind(v) === "human" ? (cs ? "člověk" : "a person") : (cs ? "automatizace" : "an automation")}`;
    return ` ${SPOL().jmenaLidi(app, auth).sEmailem(shorten(v, 254))}`;
  };
  return furtherConditions(a).map((c) => `${F[c.field] || c.field} ${O[c.op] || c.op}${value(c)}`);
}
const conditionsOf = (a) => (Array.isArray(a.conditions) ? a.conditions.filter(Boolean) : []);
const actionsOf = (a) => (Array.isArray(a.actions) ? a.actions.filter(Boolean) : []);
const underStep = (a) => (a.node_id ? undefined : conditionsOf(a).find((c) => c.field === "parent" && c.op === "eq" && c.value)); // on one given step the sentence has no place for it
const furtherConditions = (a) => conditionsOf(a).filter((c) => c !== underStep(a));
// `said` = e-mails of those the sentence about access right behind this one names with the address
function vetaPravidla(app, auth, a, cs, said) {
  const q = (s) => quoted(s, cs);
  const krok = (ref) => stepTitle(app, auth, a, ref);
  const st = (s) => stateName(s, cs);
  const t = a.trigger || {};
  const pod = krok((underStep(a) || {}).value);
  const dalsi = furtherConditions(a).length;
  const days = Number.isInteger(t.days) ? t.days : 1; // left out = one day (helpers.js, the scheduled rules)
  // "u kroku …" (where) and "krok …" (subject)
  const u = a.node_id ? (cs ? `u úkolu ${q(krok(a.node_id))}` : `on the task ${q(krok(a.node_id))}`)
    : pod ? (cs ? `u úkolu pod ${q(pod)}` : `on a task under ${q(pod)}`) : (cs ? "u kteréhokoli úkolu" : "on any task");
  const co = a.node_id ? (cs ? `úkol ${q(krok(a.node_id))}` : `the task ${q(krok(a.node_id))}`)
    : pod ? (cs ? `úkol pod ${q(pod)}` : `a task under ${q(pod)}`) : (cs ? "kterýkoli úkol" : "any task");
  const hod = Number.isInteger(t.hour) ? `${t.hour}:00` : "";
  let kdy;
  switch (t.type) {
    case "node_status_changed": kdy = t.status ? (cs ? `Když ${u} dáte ${st(t.status)}` : `When you set ${st(t.status)} ${u}`)
      : (cs ? `Když se ${u} změní stav` : `When the status changes ${u}`); break;
    case "node_unblocked": kdy = cs ? `Když se ${co} uvolní (to, na co čekal, je hotové)` : `When ${co} is unblocked (what it waited for is done)`; break;
    case "deadline_approaching": kdy = t.when === "overdue"
      ? (cs ? `Když je ${co} ${days || 1} d po termínu` : `When ${co} is ${days || 1} d overdue`)
      : (!days ? (cs ? `V den termínu (${co})` : `On the deadline day (${co})`) : (cs ? `${days} d před termínem (${co})` : `${days} d before the deadline (${co})`)); break;
    case "node_created": kdy = cs ? `Když přibude nový úkol${pod ? ` pod ${q(pod)}` : ""}` : `When a new task is added${pod ? ` under ${q(pod)}` : ""}`; break;
    case "file_uploaded": kdy = cs ? `Když se ${u} nahraje soubor` : `When a file is uploaded ${u}`; break;
    case "schedule": kdy = t.freq === "weekly"
      ? (cs ? `${(DNY_CS[t.weekday] || "každý týden").replace(/^./, (c) => c.toUpperCase())}${hod ? ` v ${hod}` : ""}` : `${(DNY_EN[t.weekday] || "every week").replace(/^./, (c) => c.toUpperCase())}${hod ? ` at ${hod}` : ""}`)
      : (cs ? `Každý den${hod ? ` v ${hod}` : ""}` : `Every day${hod ? ` at ${hod}` : ""}`);
      if (a.node_id) kdy += ` ${u}`;
      break;
    default: kdy = cs ? "Když nastane zvolená událost" : "When the chosen event happens";
  }
  if (dalsi) kdy += cs ? " (a platí další podmínky)" : " (and further conditions hold)";
  const cil = (x) => {
    const tg = x.target;
    if (!tg || tg === "trigger_node") return null;
    if (tg === "parent") return cs ? "nadřazený úkol" : "the parent task";
    return q(krok(tg));
  };
  // the position a notification goes to — by its title in the organization structure
  const position = (ref) => {
    const H = require(`${__hooks}/helpers.js`);
    const org = H.findOrgMap(app);
    const id = ref.slice(ref.indexOf(":") + 1);
    const row = org ? H.orgStructureRows(org).find((r) => r.node_id === id) : null;
    return row ? ` ${q(shorten(SPOL().quotedName(row.title), 200))}` : "";
  };
  // always with the e-mail: anybody may call themselves "Jan Novák", and a rule sends work and notifications for good
  const who = SPOL().jmenaLidi(app, auth);
  const person = (x) => ((said || []).includes(x) ? who.bare(x) : who.sEmailem(x));
  const komu = (to) => {
    const s = String(to || "");
    if (s === "node_owner") return cs ? "řešiteli úkolu" : "the task owner";
    if (s === "map_owner") return cs ? "vlastníkovi projektu" : "the project owner";
    if (s === "deputy_of_node_owner") return cs ? "zástupci řešitele" : "the owner's deputy";
    if (/^deputy_of_position:/.test(s)) return (cs ? "zástupci na pozici" : "the deputy of the position") + position(s);
    if (/^position:/.test(s)) return (cs ? "držiteli pozice" : "the holder of the position") + position(s);
    return person(shorten(s, 254));
  };
  // nominative for "dostane řešitele: …" (komu() is the dative of "upozornění komu"); a name is not declined, so what a
  // person gets is said with the nominative as well: "upozornění dostane Jana Malá"
  const kdo = (to) => {
    const s = String(to || "");
    if (s === "node_owner") return "řešitel úkolu";
    if (s === "map_owner") return "vlastník projektu";
    if (s === "deputy_of_node_owner") return "zástupce řešitele";
    if (/^deputy_of_position:/.test(s)) return `zástupce na pozici${position(s)}`;
    if (/^position:/.test(s)) return `držitel pozice${position(s)}`;
    return person(shorten(s, 254));
  };
  const isPerson = (to) => String(to || "").includes("@");
  const akce = actionsOf(a).slice()
    .sort((x, y) => (x.type === "move_node" ? 0 : 1) - (y.type === "move_node" ? 0 : 1))
    .map((x) => {
      const c = cil(x);
      switch (x.type) {
        case "move_node": return cs ? `přesune se pod ${q(krok(x.to))}` : `it moves under ${q(krok(x.to))}`;
        case "set_status": return c ? (cs ? `${c} dostane ${st(x.status)}` : `${c} gets ${st(x.status)}`)
          : (cs ? (x.status === "todo" ? `vrátí se na ${st(x.status)}` : `přepne se na ${st(x.status)}`) : `it is set to ${st(x.status)}`);
        case "set_owner": return !x.owner ? (cs ? `${c || "úkol"} zůstane bez řešitele` : `${c || "the task"} is left without an owner`)
          : cs ? `${c || "úkol"} dostane řešitele: ${kdo(x.owner)}` : `${c || "the task"} gets the owner ${komu(x.owner)}`;
        case "set_deadline": return `${c ? c + ": " : ""}${deadlineWords(x, cs)}`;
        case "create_subnodes": {
          const under = x.parent && x.parent !== "trigger_node" ? q(krok(x.parent)) : "";
          return cs ? `${under ? `pod ${under} ` : ""}přibudou podúkoly (${(x.items || []).length})` : `subtasks are added${under ? ` under ${under}` : ""} (${(x.items || []).length})`; // which ones: the rows of the card
        }
        case "notify": return !cs ? `${komu(x.to)} gets a notification` : isPerson(x.to) ? `upozornění dostane ${kdo(x.to)}` : `přijde upozornění ${komu(x.to)}`;
        case "run_agent": return cs ? `spustí se agent ${q(shorten(x.agent_name, 100))}` : `the agent ${q(shorten(x.agent_name, 100))} runs`;
        case "offer_assistant": {
          const what = q((cs ? ASSIST_NAMES.cs : ASSIST_NAMES.en)[x.mode] || (cs ? ASSIST_NAMES.cs : ASSIST_NAMES.en).rozbor);
          const to = x.to || "node_owner";
          return !cs ? `${komu(to)} gets the assistant offer ${what}` : isPerson(to) ? `nabídku asistenta ${what} dostane ${kdo(to)}` : `přijde nabídka asistenta ${what} ${komu(to)}`;
        }
        case "reset_subtree": return cs ? `jeho podúkoly se vrátí na ${st("todo")}` : `its subtasks go back to ${st("todo")}`;
        default: return "";
      }
    }).filter(Boolean);
  if (!akce.length) return `${kdy}.`;
  const spoj = akce.length === 1 ? akce[0] : akce.slice(0, -1).join(", ") + (cs ? " a " : " and ") + akce[akce.length - 1];
  return `${kdy}, ${spoj}.`;
}

// Whoever gets a task from a rule gets into the project as well, with the rights of the rule's author (helpers.js
// executeRuleActions) — said on the card like for a task handed over right away. A deputy or a holder of a position is only
// known when the rule runs.
function handedTo(a) {
  const given = [];
  for (const x of actionsOf(a)) {
    if (x.type === "set_owner" && x.owner) given.push(String(x.owner));
    if (x.type === "create_subnodes") SPOL().vlastniciStromu(x.items, given);
  }
  return given;
}
function accessWords(app, auth, a, cs) {
  const { jmenaLidi, komuSeNasdili, sdiliSePridelenim, vetaNasdileni } = SPOL();
  const given = handedTo(a);
  const later = given.some((x) => /^(deputy_of_|position:)/.test(x)) && sdiliSePridelenim(app, auth, a.map_id);
  return vetaNasdileni(cs, komuSeNasdili(app, auth, a.map_id, given).map(jmenaLidi(app, auth).sEmailem))
    + (later ? (cs ? " (kdo úkol dostane, dostane i přístup k projektu)" : " (whoever gets the task gets access to the project too)") : "");
}
// what the rule does and whom it lets into the project
const ruleWords = (app, auth, a, cs) => vetaPravidla(app, auth, a, cs, SPOL().komuSeNasdili(app, auth, a.map_id, handedTo(a))) + accessWords(app, auth, a, cs);

const isPlanned = (a, ref) => !!ref && (a.__planned || []).some((t) => SPOL().klicKroku(t) === SPOL().klicKroku(ref));
// Pravidlo „blíží se termín“, které by nikdy nevystřelilo nebo by nikomu nepřišlo, se nezaloží —
// model by jinak slíbil připomenutí, které nepřijde (Richard 16. 9. 2026: uzel s plánem, bez termínu
// i bez vlastníka, „upozornění 16. 9. večer“). Spouštění: helpers.js runScheduledRules — hodinově od
// deadlineHour(), before = PŘESNĚ den termín − N, uzly ve stavu done se přeskakují.
// Stejná validace jako v1 POST /rules, ale PŘED kartou — jinak uživatel potvrdí pravidlo, které
// v1 zamítne (chybějící notify.to), a model zkouší další a další karty (měření 16. 9.: 6 karet za sebou).
function chybaTvaruPravidla(app, auth, a, nazev) {
  try {
    const { validateRuleInput, v1ReadableMap } = require(`${__hooks}/helpers.js`);
    const mid = SPOL().mapaId(app, auth, a.map_id);
    const r = mid ? v1ReadableMap(app, mid, auth) : null;
    if (!r) return null;
    const body = { name: a.name, trigger: a.trigger, actions: a.actions, conditions: a.conditions };
    if (a.node_id) body.node_id = SPOL().uzelId(app, auth, mid, a.node_id);
    // the same view of people as the v1 route that will store it (rules-api.js saveRule)
    let prevActions = null;
    if (a.rule_id) {
      try { prevActions = JSON.parse(app.findRecordById("automation_rules", SPOL().pravidloId(app, mid, a.rule_id)).getString("actions") || "[]"); } catch (err) { prevActions = null; }
    }
    const v = validateRuleInput(app, r.map, body, { strict: true, userId: auth.id, prevActions: prevActions });
    return v && v.error ? `Error: invalid rule — ${v.error}. Fix the arguments and call ${nazev || "create_rule"} again (the user has not been asked yet).` : null;
  } catch (err) { return null; }
}
function terminovaPravidlaUzly(app, auth, a) {
  const { v1ReadableMap, nodesOf } = require(`${__hooks}/helpers.js`);
  const mid = SPOL().mapaId(app, auth, a.map_id);
  const r = mid ? v1ReadableMap(app, mid, auth) : null;
  if (!r) return null;
  const nid = a.node_id ? SPOL().uzelId(app, auth, mid, a.node_id) : "";
  return nodesOf(r.map).filter((n) => n && n.type === "goalNode" && (!nid || n.id === nid) && (n.data || {}).status !== "done");
}
function chybaTerminovehoPravidla(app, auth, a) {
  const t = a.trigger || {};
  if (t.type !== "deadline_approaching" || t.when === "overdue") return null;
  const uzly = terminovaPravidlaUzly(app, auth, a);
  if (!uzly) return null;
  if (a.node_id && !uzly.length) return `Error: the node "${String(a.node_id)}" is already done, so a deadline_approaching rule would never fire for it.`;
  const sTerminem = uzly.filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(String((n.data || {}).deadline || "")));
  const kde = a.node_id ? `the node "${String(a.node_id)}"` : "this map";
  if (!sTerminem.length) return `Error: ${kde} has no deadline, so a deadline_approaching rule would NEVER fire (a plan/planned_on is not a deadline). First set the deadline with update_node (deadline; the user confirms), and only after it is confirmed create the rule. Tell the user plainly.`;
  const dni = Number.isInteger(t.days) ? Math.max(0, Math.min(365, t.days)) : 1;
  const dnesStr = require(`${__hooks}/helpers.js`).instanceDay(); // rules fire by the day of the instance
  const pujde = sTerminem.filter((n) => SPOL().posunDatum(n.data.deadline, -dni) >= dnesStr);
  if (!pujde.length) return `Error: the reminder day (deadline minus ${dni} day(s)) has already passed for ${kde} — the rule would never fire. Offer a smaller number of days (0 = on the deadline day) or tell the user plainly.`;
  const komu = (a.actions || []).filter((x) => x && x.type === "notify");
  if (a.node_id && komu.some((x) => x.to === "node_owner") && !String((uzly[0].data || {}).owner || "")) {
    return `Error: the node "${String(a.node_id)}" has no owner, so notify to node_owner would reach NOBODY. Use notify.to = the user's e-mail (${auth.email()}) or map_owner, or set the owner first.`;
  }
  return null;
}
// Pro model do výsledku create_rule: kdy a komu pravidlo skutečně pošle upozornění — ať nic nedomýšlí.
function kdyVystreli(app, auth, a) {
  try {
    const { deadlineHour } = require(`${__hooks}/helpers.js`);
    const t = a.trigger || {};
    if (t.type !== "deadline_approaching") return "";
    const hod = deadlineHour();
    if (t.when === "overdue") return ` It is checked every hour from ${hod}:00 local time and fires once per deadline when a node is at least ${Number.isInteger(t.days) ? Math.max(1, t.days) : 1} day(s) overdue.`;
    const dni = Number.isInteger(t.days) ? Math.max(0, Math.min(365, t.days)) : 1;
    const dnes = require(`${__hooks}/helpers.js`).instanceDay(); // rules fire by the day of the instance
    const kdy = (terminovaPravidlaUzly(app, auth, a) || []).filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(String((n.data || {}).deadline || "")))
      .map((n) => ({ t: (n.data || {}).title || "?", d: SPOL().posunDatum(n.data.deadline, -dni) })).filter((x) => x.d >= dnes).slice(0, 3)
      .map((x) => `"${x.t}" on ${x.d}${x.d === dnes ? " (today — within the next hour if it is already past " + hod + ":00)" : " from " + hod + ":00 local time"}`);
    const komu = (a.actions || []).filter((x) => x && x.type === "notify").map((x) => x.to).join(", ");
    return kdy.length ? ` Exact timing: the notification${komu ? " (to " + komu + ")" : ""} arrives for ${kdy.join("; ")}. Tell the user only this, nothing more precise.` : "";
  } catch (err) { return ""; }
}

const NASTROJE = [
  { name: "list_rules", skupina: "pravidla", kind: "read", description: "Automation rules of a map: what each one does, for whom, and its full shape for update_rule (the user must be an editor of the map).",
    parameters: { type: "object", properties: { map_id: { type: "string" } }, required: ["map_id"], additionalProperties: false } },
  { name: "list_rule_templates", skupina: "pravidla", kind: "read", description: "Rule templates of the instance (reusable rule shapes).",
    parameters: { type: "object", properties: {}, required: [], additionalProperties: false } },
  { name: "update_rule", skupina: "pravidla", kind: "write", description: "Change an automation rule of a map: pass the FULL new shape (name, trigger, actions, optional conditions and node_id) — fields are not merged, so read the rule with list_rules in this same reply first (an older answer of it is shortened for you); to only switch it on/off use set_rule_enabled. rule_id = the id from list_rules or the exact rule name. The user confirms first.",
    parameters: { type: "object", properties: { map_id: { type: "string" }, rule_id: { type: "string" }, name: { type: "string" }, node_id: { type: "string", description: "the exact node title (omit = whole map)" }, trigger: RULE_TRIGGER, conditions: { type: "array", items: RULE_CONDITION }, actions: { type: "array", items: RULE_ACTION } }, required: ["map_id", "rule_id", "name", "trigger", "actions"], additionalProperties: false, $defs: { treeItem: SPOL().TREE_ITEM } } },
  { name: "delete_rule", skupina: "pravidla", kind: "write", description: "Delete an automation rule of a map for good. rule_id = the id from list_rules or the exact rule name. The user confirms first.",
    parameters: { type: "object", properties: { map_id: { type: "string" }, rule_id: { type: "string" } }, required: ["map_id", "rule_id"], additionalProperties: false } },
  { name: "save_rule_template", skupina: "pravidla", kind: "write", description: "Save a rule shape as an instance-wide template in the template library (name unique; template_id = change an existing template, author or administrator only — read it with list_rule_templates in this same reply first). Templates have no map and no node scope. The user confirms first.",
    parameters: { type: "object", properties: { template_id: { type: "string" }, name: { type: "string" }, trigger: RULE_TRIGGER, conditions: { type: "array", items: RULE_CONDITION }, actions: { type: "array", items: RULE_ACTION } }, required: ["name", "trigger", "actions"], additionalProperties: false, $defs: { treeItem: SPOL().TREE_ITEM } } },
  { name: "delete_rule_template", skupina: "pravidla", kind: "write", description: "Delete a rule template from the library (author or administrator). template_id = the id from list_rule_templates or the exact name. The user confirms first.",
    parameters: { type: "object", properties: { template_id: { type: "string" } }, required: ["template_id"], additionalProperties: false } },
  { name: "create_rule", skupina: "pravidla", kind: "write", description: "Create an automation rule in a map (trigger → actions, optional conditions, optional node_id scope). Steps are referenced by their exact titles, also steps you add with add_nodes in this same reply — then propose add_nodes, move_node and the rules together, the user confirms them at once. Stages a step travels through (columns such as Lead → Offer → Deal, \"when I mark it done it jumps to the next one\"): one rule per stage that has a next stage — trigger node_status_changed done, condition parent eq <stage title>, actions set_status todo + move_node to <next stage title>; the last stage and any stage the user excluded get no rule; steps already in the map that should travel through the stages are moved into a stage with move_node in the same reply (the first stage unless the user said otherwise). The user confirms first.",
    parameters: { type: "object", properties: { map_id: { type: "string", description: "the exact map title" }, name: { type: "string" }, node_id: { type: "string", description: "the exact node title (omit = whole map)" }, trigger: RULE_TRIGGER, conditions: { type: "array", items: RULE_CONDITION }, actions: { type: "array", items: RULE_ACTION } }, required: ["map_id", "name", "trigger", "actions"], additionalProperties: false, $defs: { treeItem: SPOL().TREE_ITEM } } },
  { name: "set_rule_enabled", skupina: "pravidla", kind: "write", description: "Enable or disable a rule of a map. The user confirms first.",
    parameters: { type: "object", properties: { map_id: { type: "string" }, rule_id: { type: "string" }, enabled: { type: "boolean" } }, required: ["map_id", "rule_id", "enabled"], additionalProperties: false } },
  { name: "set_step_rhythm", skupina: "pravidla", kind: "write", description: "Make a step repeat, change its rhythm or stop it repeating — the same as the Recurrence switch in the step's window. A ticked-off step returns to To do and its deadline moves to the next occurrence (in a process map its sub-steps start over too); a step without a deadline gets its first occurrence. Use this, never create_rule, whenever a step should repeat (\"every Monday\", \"every weekday\", \"monthly on the 5th\"). One call per step; several steps = several calls side by side. The user confirms first.",
    parameters: { type: "object", properties: {
      map_id: { type: "string", description: "the exact map title" },
      node_id: { type: "string", description: "the exact step title" },
      freq: { type: "string", enum: ["none", "daily", "weekly", "monthly"], description: "none = stop repeating" },
      every: { type: "integer", description: "every N-th day/week/month, 1-4 (default 1)" },
      days: { type: "array", items: { type: "integer" }, description: "weekly only: weekdays 1 = Monday … 7 = Sunday; every weekday = [1,2,3,4,5]; default = the weekday of the deadline" },
      month_day: { type: "integer", description: "monthly only: day of the month 1-31 (moves the deadline to the nearest such day)" },
    }, required: ["map_id", "node_id", "freq"], additionalProperties: false } },
];

// Rytmus kroku přes asistenta (styl Proces, 25. 10. 2026): totéž co přepínač Opakování v okně kroku
// (RecurrenceSwitch.jsx) — čisté opakovací pravidlo jako buildRecurrenceRule (lib/recurrenceRule.js)
// a první výskyt jako firstOccurrence/terminProDen (lib/rhythm.js). Model z obecného create_rule tvar
// neposkládal (lokální model 25. 10.: schedule → set_deadline denně místo „každý všední den“).
const RYTMUS_TEXT = {
  cs: { daily: "každý den", dailyN: "každý {n}. den", workdays: "každý všední den", weekly: "každý týden", weeklyN: "každý {n}. týden", monthlyDay: "každý měsíc {d}.", monthlyNDay: "každý {n}. měsíc {d}.",
    each: { 1: "každé pondělí", 2: "každé úterý", 3: "každou středu", 4: "každý čtvrtek", 5: "každý pátek", 6: "každou sobotu", 7: "každou neděli" }, dow: { 1: "Po", 2: "Út", 3: "St", 4: "Čt", 5: "Pá", 6: "So", 7: "Ne" } },
  en: { daily: "every day", dailyN: "every {n} days", workdays: "every weekday", weekly: "every week", weeklyN: "every {n} weeks", monthlyDay: "every month on day {d}", monthlyNDay: "every {n} months on day {d}",
    each: { 1: "every Monday", 2: "every Tuesday", 3: "every Wednesday", 4: "every Thursday", 5: "every Friday", 6: "every Saturday", 7: "every Sunday" }, dow: { 1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat", 7: "Sun" } },
};
const RYTMUS_PRAVIDLO = { cs: { daily: "Opakování (denně): ", weekly: "Opakování (týdně): ", monthly: "Opakování (měsíčně): " }, en: { daily: "Recurrence (daily): ", weekly: "Recurrence (weekly): ", monthly: "Recurrence (monthly): " } };
const DEN_MS = 86400000;
// „dnes“ serverového rytmu (helpers.js dnesRytmu) = den v pásmu instance (TZ kontejneru), ne UTC (/checkup 29. 10.).
// On purpose the day of the INSTANCE, not of the person: the next due date is computed by the server when the
// step is ticked off, and this preview has to say the same day.
const dnesInstance = () => require(`${__hooks}/helpers.js`).instanceDay();
const plusDny = (s, k) => new Date(Date.parse(s + "T00:00:00Z") + k * DEN_MS).toISOString().slice(0, 10);
const denTydne = (s) => { const x = new Date(s + "T00:00:00Z").getUTCDay(); return x === 0 ? 7 : x; };
const jeDatum = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));

function rytmusText(r, termin, L) {
  const T = RYTMUS_TEXT[L === "en" ? "en" : "cs"];
  const n = r.every > 1 ? r.every : 1;
  if (r.freq === "daily") return n === 1 ? T.daily : T.dailyN.replace("{n}", n);
  if (r.freq === "weekly") {
    const ds = (r.days && r.days.length ? r.days : (jeDatum(termin) ? [denTydne(termin)] : [])).slice().sort();
    if (n === 1 && ds.join() === "1,2,3,4,5") return T.workdays;
    if (n === 1 && ds.length === 7) return T.daily;
    if (n === 1 && ds.length === 1) return T.each[ds[0]];
    const hlava = n === 1 ? T.weekly : T.weeklyN.replace("{n}", n);
    return ds.length ? `${hlava}: ${ds.map((d) => T.dow[d]).join(", ")}` : hlava;
  }
  const md = Number.isInteger(r.day) ? r.day : (jeDatum(termin) ? Number(termin.slice(8, 10)) : 1);
  return n === 1 ? T.monthlyDay.replace("{d}", md) : T.monthlyNDay.replace("{n}", n).replace("{d}", md);
}

// argumenty → { rytmus, md } nebo { chyba }
function rytmusZArgumentu(a, termin) {
  const freq = String(a.freq || "");
  if (["daily", "weekly", "monthly"].indexOf(freq) < 0) return { chyba: "Error: freq must be none, daily, weekly or monthly." };
  const every = a.every === undefined || a.every === null ? 1 : Number(a.every);
  if (!Number.isInteger(every) || every < 1 || every > 4) return { chyba: "Error: every must be a whole number 1-4." };
  const r = { freq, every };
  if (freq === "weekly") {
    let days = Array.isArray(a.days) && a.days.length ? a.days.map(Number) : [denTydne(jeDatum(termin) ? termin : dnesInstance())];
    if (days.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) return { chyba: "Error: days are weekdays 1 = Monday … 7 = Sunday." };
    r.days = days.filter((d, i) => days.indexOf(d) === i).sort();
  } else if (Array.isArray(a.days) && a.days.length) return { chyba: "Error: days work only with freq weekly." };
  let md = 0;
  if (a.month_day !== undefined && a.month_day !== null) {
    md = Number(a.month_day);
    if (freq !== "monthly") return { chyba: "Error: month_day works only with freq monthly." };
    if (!Number.isInteger(md) || md < 1 || md > 31) return { chyba: "Error: month_day must be 1-31." };
    r.day = md;   // kotva dne v pravidle (set_deadline.month_day): 31. po únoru zase 31.
  }
  return { rytmus: r, md };
}

// výskyt v den `s` při kotvě `kotva` (zrcadlo isOccurrence v lib/rhythm.js)
function jeVyskyt(s, r, kotva) {
  const n = r.every > 1 ? r.every : 1;
  const rozdil = Math.round((Date.parse(s + "T00:00:00Z") - Date.parse(kotva + "T00:00:00Z")) / DEN_MS);
  if (r.freq === "daily") return ((rozdil % n) + n) % n === 0;
  if (r.freq === "weekly") {
    if ((r.days || [denTydne(kotva)]).indexOf(denTydne(s)) < 0) return false;
    const tydnu = Math.round((Date.parse(plusDny(s, 1 - denTydne(s)) + "T00:00:00Z") - Date.parse(plusDny(kotva, 1 - denTydne(kotva)) + "T00:00:00Z")) / (7 * DEN_MS));
    return ((tydnu % n) + n) % n === 0;
  }
  return Number(s.slice(8, 10)) === Number(kotva.slice(8, 10));
}
// New deadline. A day of the month → the nearest such day from today (a shorter month gets its last day);
// a deadline in a later month keeps that month — the 25th for a step due 25 Jan stays 25 Jan, it is not
// pulled forward to 25 Dec. Other rhythms keep the step's deadline; a step without one gets the first
// occurrence from today. Mirror of terminProDen / firstOccurrence in the step dialog (RecurrenceSwitch.jsx).
function novyTerminRytmu(r, md, termin) {
  const dnes = dnesInstance();
  if (md) {
    const odMesice = jeDatum(termin) ? termin.slice(0, 8) + "01" : "";
    let s = odMesice > dnes ? odMesice : dnes;
    for (let i = 0; i < 62; i++, s = plusDny(s, 1)) {
      const d = new Date(s + "T00:00:00Z");
      const posledni = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
      if (d.getUTCDate() === Math.min(md, posledni)) return s;
    }
    return dnes;
  }
  if (jeDatum(termin)) return termin;
  let s = dnes;
  for (let i = 0; i < 800; i++, s = plusDny(s, 1)) if (jeVyskyt(s, r, dnes)) return s;
  return dnes;
}

// stav kroku pro set_step_rhythm: mapa, uzel, jeho termín a pravidla, která termínem hýbou
function stavRytmu(app, auth, a) {
  const H = require(`${__hooks}/helpers.js`);
  const R = require(`${__hooks}/rules-api.js`);
  const { mid, nid, error } = SPOL().projectStep(app, auth, a, { word: "step" });
  if (error) return { chyba: error };
  const found = H.v1ReadableMap(app, mid, auth);
  if (!found) return { chyba: "Error: map not found." };
  const map = found.map;
  if (!H.mapEditAccess(app, map, auth)) return { chyba: "Error: only editors of the map can change how a step repeats." };
  const uzel = H.nodesOf(map).find((n) => n && n.id === nid);
  if (!uzel || uzel.type === "apexNode") return { chyba: "Error: the apex of the map cannot repeat — pick one of its steps." };
  const rules = ((R.listRules(app, map) || {}).body || {}).rules || [];
  const posun = rules.filter((r) => r.node_id === nid && (r.actions || []).some((x) => x && x.type === "set_deadline" && x.advance !== undefined));
  const cisty = posun.find((r) => H.recurrenceOfRule(r)) || null;
  return { mid, nid, map, uzel, termin: String(((uzel.data || {}).deadline) || "").slice(0, 10), cisty, vlastni: !cisty && posun.length ? posun[0] : null };
}

function chybaRytmu(app, auth, a) {
  const H = require(`${__hooks}/helpers.js`);
  const st = stavRytmu(app, auth, a);
  if (st.chyba) return st.chyba;
  if (st.vlastni) return `Error: this step repeats by a manually edited rule "${st.vlastni.name}" — change it with update_rule (list_rules), set_step_rhythm does not touch it.`;
  if (String(a.freq) === "none") return st.cisty ? null : "Error: this step does not repeat — nothing to stop.";
  if (!H.mayChangeDeadline(st.uzel, auth.email(), st.map.getString("owner_email") === auth.email())) {
    return `Error: the due date of this step was set by ${H.nodeAssigner(st.uzel) || "the project owner"}, so only that person or the project owner can turn its repetition on or change it. Tell the user in one sentence; do not retry.`;
  }
  const v = rytmusZArgumentu(a, st.termin);
  return v.chyba || null;
}

// The rules (or templates) for the assistant: what each one does in a sentence — whom the notification goes to, which tasks it
// touches — and below that its shape. update_rule takes the whole shape: without it the model had to ask the user what it could
// have known, or made it up. The sentences go first, an answer over the limit loses its end.
const MAX_SHAPES = 8000; // characters of all the shapes; the model gets 12 000 of one answer
function rulesText(app, auth, mapId, rules, tool) {
  const lines = rules.map((r) => `• ${r.name} (id: ${r.id}${r.enabled === undefined ? "" : r.enabled ? ", enabled" : ", DISABLED"}): ${vetaPravidla(app, auth, Object.assign({}, r, { map_id: mapId }), false)}${r.last_error ? ` ⚠ last_error: ${r.last_error.slice(0, 100)}` : ""}`);
  const shapes = []; const left = [];
  let room = MAX_SHAPES;
  for (const r of rules) {
    const shape = JSON.stringify({ node_id: r.node_id || undefined, trigger: r.trigger, conditions: r.conditions, actions: r.actions });
    if (shape.length > room) { left.push(r.name); continue; }
    room -= shape.length;
    shapes.push(`${r.id}: ${shape}`);
  }
  return lines.concat("", `Shapes for ${tool} — pass the whole one and change only what the user asks for:`, shapes, left.length ? `too long to show: ${left.join(", ")}` : []).join("\n");
}

function vykonej(app, auth, L, name, args, ktx) {
  const H = require(`${__hooks}/helpers.js`);
  const M = require(`${__hooks}/mcp-tools.js`);
  const a = args || {};
  switch (name) {
    case "list_rules": return H.readingOnce(() => {
      const R = require(`${__hooks}/rules-api.js`);
      let map;
      try { map = app.findRecordById("goalmaps", SPOL().mapaId(app, auth, a.map_id) || "-"); } catch (err) { return { text: SPOL().mapError(app, auth, a.map_id) }; }
      if (!H.mapEditAccess(app, map, auth)) return { text: "Error: rules are visible only to editors of the map." };
      const r = R.listRules(app, map);
      const rules = (r.body && r.body.rules) || [];
      return { text: rules.length ? rulesText(app, auth, map.id, rules, "update_rule") : "No rules in this map." };
    });
    case "list_rule_templates": {
      const R = require(`${__hooks}/rules-api.js`);
      const r = R.listRuleTemplates(app);
      const tpl = (r.body && r.body.templates) || [];
      return { text: tpl.length ? rulesText(app, auth, "", tpl, "save_rule_template") : "No rule templates." };
    }
    case "update_rule": case "delete_rule": {
      const mid = SPOL().mapaId(app, auth, a.map_id);
      const rid = SPOL().pravidloId(app, mid, a.rule_id);
      if (!mid || !rid) return { text: "Error: map or rule not found." };
      return SPOL().sDocasnymKlicem(app, auth, (v1) => {
        if (name === "delete_rule") {
          const r = v1("POST", `/v1/maps/${encodeURIComponent(mid)}/rules/${encodeURIComponent(rid)}/delete`, {});
          if (r.status !== 200) return { text: SPOL().chybaV1(r) };
          return { text: `Rule deleted from "${SPOL().titulMapy(app, auth, a.map_id)}".` };
        }
        const error = stepError(app, auth, a); // without the step it watches the rule would start to work for the whole project
        if (error) return { text: error };
        const ra = withNodeIds(app, auth, a);
        const body = { name: a.name, trigger: a.trigger, actions: ra.actions, conditions: ra.conditions || [], node_id: a.node_id ? SPOL().uzelId(app, auth, mid, a.node_id) : "" };
        const r = v1("POST", `/v1/maps/${encodeURIComponent(mid)}/rules/${encodeURIComponent(rid)}`, body);
        if (r.status !== 200) return { text: SPOL().chybaV1(r) };
        return { text: `Rule updated: ${M.renderRule(r.json.rule || {})}${kdyVystreli(app, auth, a)}`, karta: { type: "vysledek", map_id: mid, map_title: "" } };
      });
    }
    case "save_rule_template": case "delete_rule_template": {
      return SPOL().sDocasnymKlicem(app, auth, (v1) => {
        if (name === "delete_rule_template") {
          const t = SPOL().sablonaDto(app, a.template_id);
          if (!t) return { text: "Error: template not found." };
          const r = v1("POST", `/v1/rule-templates/${encodeURIComponent(t.id)}/delete`, {});
          if (r.status !== 200) return { text: SPOL().chybaV1(r) };
          return { text: `Template "${t.name}" deleted.` };
        }
        const body = { name: String(a.name).trim(), trigger: a.trigger, actions: a.actions, conditions: a.conditions || [] };
        if (a.template_id) { const t = SPOL().sablonaDto(app, a.template_id); if (!t) return { text: "Error: template not found." }; body.id = t.id; }
        const r = v1("POST", "/v1/rule-templates", body);
        if (r.status !== 200) return { text: SPOL().chybaV1(r) };
        return { text: `Template saved: ${M.renderRule(Object.assign({ enabled: true }, r.json.template || {}))}` };
      });
    }
    case "create_rule": {
      const mid = SPOL().mapaId(app, auth, a.map_id);
      const error = mid ? stepError(app, auth, a) : SPOL().mapError(app, auth, a.map_id);
      if (error) return { text: error };
      return SPOL().sDocasnymKlicem(app, auth, (v1) => {
        const ra = withNodeIds(app, auth, a);
        const body = { name: a.name, trigger: a.trigger, actions: ra.actions };
        if (a.node_id) body.node_id = SPOL().uzelId(app, auth, mid, a.node_id);
        if (ra.conditions) body.conditions = ra.conditions;
        const r = v1("POST", `/v1/maps/${encodeURIComponent(mid)}/rules`, body);
        if (r.status !== 200) return { text: SPOL().chybaV1(r) };
        return { text: `Rule created: ${M.renderRule(r.json.rule || {})}${kdyVystreli(app, auth, a)}`, karta: { type: "vysledek", map_id: mid, map_title: "" } };
      });
    }
    case "set_rule_enabled": {
      const midE = SPOL().mapaId(app, auth, a.map_id);
      const ridE = SPOL().pravidloId(app, midE, a.rule_id);
      if (!midE || !ridE) return { text: "Error: map or rule not found." };
      return SPOL().sDocasnymKlicem(app, auth, (v1) => {
        const r = v1("POST", `/v1/maps/${encodeURIComponent(midE)}/rules/${encodeURIComponent(ridE)}`, { enabled: !!a.enabled });
        if (r.status !== 200) return { text: SPOL().chybaV1(r) };
        return { text: `Rule ${a.enabled ? "enabled" : "disabled"}: ${M.renderRule(r.json.rule || {})}` };
      });
    }
    case "set_step_rhythm": {
      const st = stavRytmu(app, auth, a);
      if (st.chyba) return { text: st.chyba };
      const titul = SPOL().ocisti(((st.uzel.data || {}).title) || "", 60);
      return SPOL().sDocasnymKlicem(app, auth, (v1) => {
        const pravidla = `/v1/maps/${encodeURIComponent(st.mid)}/rules`;
        if (String(a.freq) === "none") {
          if (!st.cisty) return { text: "This step did not repeat." };
          const r = v1("POST", `${pravidla}/${encodeURIComponent(st.cisty.id)}/delete`, {});
          if (r.status !== 200) return { text: SPOL().chybaV1(r) };
          return { text: `"${titul}" no longer repeats (deadline unchanged).`, karta: { type: "vysledek", map_id: st.mid, map_title: "", node_id: st.nid } };
        }
        const v = rytmusZArgumentu(a, st.termin);
        if (v.chyba) return { text: v.chyba };
        const termin = novyTerminRytmu(v.rytmus, v.md, st.termin);
        if (termin !== st.termin) {
          const m = v1("GET", `/v1/maps/${encodeURIComponent(st.mid)}`);
          if (m.status !== 200) return { text: SPOL().chybaV1(m) };
          const u = v1("POST", `/v1/maps/${encodeURIComponent(st.mid)}/nodes/${encodeURIComponent(st.nid)}`, { base_updated: m.json.updated, deadline: termin });
          if (u.status !== 200) return { text: SPOL().chybaV1(u) };
        }
        // obnova podkroků: v procesu vždy; jinde jen když ji pravidlo už mělo (RecurrenceSwitch)
        const H = require(`${__hooks}/helpers.js`);
        const reset = st.map.getString("kind") === "process" || !!(st.cisty && (H.recurrenceOfRule(st.cisty) || {}).reset);
        const dl = { type: "set_deadline", advance: v.rytmus.freq };
        if (v.rytmus.every > 1) dl.every = v.rytmus.every;
        if (v.rytmus.days) dl.days = v.rytmus.days;
        if (v.rytmus.freq === "monthly") dl.month_day = v.rytmus.day || Number(termin.slice(8, 10));   // = přepínač (rytmusPro / den)
        const body = { name: RYTMUS_PRAVIDLO[L === "en" ? "en" : "cs"][v.rytmus.freq] + titul, node_id: st.nid, trigger: { type: "node_status_changed", status: "done" }, conditions: [],
          actions: [{ type: "set_status", status: "todo" }, dl].concat(reset ? [{ type: "reset_subtree" }] : []) };
        const r = v1("POST", st.cisty ? `${pravidla}/${encodeURIComponent(st.cisty.id)}` : pravidla, body);
        if (r.status !== 200) return { text: SPOL().chybaV1(r) };
        // názvy z UI v jazyce uživatele — model je opíše do odpovědi (lokální model 25. 10.: „vrátí do To do“)
        const en = L === "en";
        return { text: `"${titul}" now repeats ${rytmusText(v.rytmus, termin, L)} (wording shown in the app); deadline ${termin}${reset ? "; its sub-steps start over each time" : ""}. When ticked off it returns to the status "${en ? "To do" : "Založeno"}" and its deadline moves to the next occurrence.`,
          karta: { type: "vysledek", map_id: st.mid, map_title: "", node_id: st.nid } };
      });
    }
    default: return { text: "Error: unknown tool " + name };
  }
}

// null = the rule is there; more rules of that name go by their ids
function ruleError(app, auth, mid, a) {
  const { ambiguous, option } = require(`${__hooks}/names.js`);
  const f = SPOL().findRule(app, mid, a.rule_id);
  if (f.rec) return null;
  // what each of them does tells them apart, their name does not
  return f.candidates.length ? ambiguous(a.rule_id, "rules", f.candidates, (r) => option(r.id, [r.name, r.enabled ? "switched on" : "switched off", vetaPravidla(app, auth, storedSteps(app, auth, r, a.map_id, false), false)]))
    : `Error: rule "${String(a.rule_id || "")}" not found in "${SPOL().titulMapy(app, auth, a.map_id)}" (use list_rules; pass the id or the exact name).`;
}

// null = the template is there
function templateError(app, ref) {
  const { ambiguous, option } = require(`${__hooks}/names.js`);
  const f = SPOL().findTemplate(app, ref);
  if (f.rec) return null;
  return f.candidates.length ? ambiguous(ref, "rule templates", f.candidates, (t) => option(t.id, [t.name, `by ${t.created_by}`, `changed ${String(t.updated).slice(0, 10)}`]))
    : `Error: template "${String(ref || "")}" not found (list_rule_templates; pass the id or the exact name).`;
}

// A change writes the whole rule, so the model must have all of it in front of it. An older answer of a tool is shortened for it, and
// what it did not see any more it made up: "send it to Eva instead" also changed the text of the notification (24 Dec 2026).
function unreadError(a, rule, read) {
  const msgs = a.__msgs || [];
  const now = msgs.slice(msgs.map((m) => m.role).lastIndexOf("user") + 1);
  return now.some((m) => m.role === "tool" && m.name === read && String(m.content || "").includes(rule.id)) ? null
    : `Error: read it with ${read} first (in this same reply) and then send all of it, with only the change the user asked for — fields are not merged. The user has not been asked yet.`;
}

// every step the rule names has to be there: the one it watches, where it moves things, what it changes
function stepError(app, auth, a) {
  const { chybaUzlu } = SPOL().kontrolyZapisu(app, auth);
  let error = null;
  const check = (ref) => { if (ref && !error && !isPlanned(a, ref)) error = chybaUzlu(a.map_id, ref, "step"); return ref; };
  check(a.node_id);
  mapStepRefs(a, check);
  return error;
}

// A rule keeps people by the e-mail and compares by it: "owner is Eva Malá" was saved and never applied to anything, "the task
// goes to Eva Malá" gave it to nobody (23 Dec 2026). The name is turned into the address here, in place — the card shows it and
// Yes stores it.
const ROLES = /^(trigger_node|node_owner|map_owner|deputy_of_node_owner|(deputy_of_)?position:.*)$/;
function peopleError(app, auth, a) {
  let error = null;
  const address = (ref) => {
    const s = String(ref === undefined || ref === null ? "" : ref).trim();
    if (!s || s.includes("@") || ROLES.test(s)) return ref;
    if (/^(me|já|ja)$/i.test(s)) return auth.email();
    if (/^(none|nikdo|nobody|-)$/i.test(s)) return "";
    const m = SPOL().findMember(app, s).rec;
    if (m) return m.email;
    error = error || SPOL().memberError(app, s, `Error: "${SPOL().ocisti(s, 120)}" is not a member of this instance, so the rule would never apply. Use the exact e-mail (list_people), or node_owner / map_owner. Nothing was written.`);
    return ref;
  };
  for (const c of conditionsOf(a)) if (c.field === "owner" && (c.op === "eq" || c.op === "ne")) c.value = address(c.value);
  for (const x of actionsOf(a)) {
    if (x.type === "set_owner" && x.owner !== undefined) x.owner = address(x.owner);
    if ((x.type === "notify" || x.type === "offer_assistant") && x.to !== undefined) x.to = address(x.to);
  }
  return error;
}

function overZapis(app, auth, name, a) {
  const { chybaMapy } = SPOL().kontrolyZapisu(app, auth);
  if (WITH_ACTIONS.includes(name)) {
    if (actionsOf(a).some((x) => x.type === "create_subnodes" && untitled(x.items))) return UNTITLED;
    const error = peopleError(app, auth, a);
    if (error) return error;
  }
  switch (name) {
    // a deadline rule on a step proposed in this reply: the step (and its deadline) exists only after "Do all" —
    // checking it now would read some other step of the map
    case "create_rule": return chybaMapy(a.map_id) || stepError(app, auth, a) || chybaTvaruPravidla(app, auth, withNodeIds(app, auth, a, a.__planned)) || chybaDuplicity(app, auth, a) || (isPlanned(a, a.node_id) ? null : chybaTerminovehoPravidla(app, auth, a));
    case "update_rule": case "delete_rule": {
      const mid = SPOL().mapaId(app, auth, a.map_id);
      const rid = SPOL().pravidloId(app, mid, a.rule_id);
      if (!rid) return ruleError(app, auth, mid, a);
      if (name === "delete_rule") return null;
      return unreadError(a, storedRule(app, auth, a), "list_rules") || stepError(app, auth, a) || chybaTvaruPravidla(app, auth, withNodeIds(app, auth, a, a.__planned), "update_rule") || (isPlanned(a, a.node_id) ? null : chybaTerminovehoPravidla(app, auth, a));
    }
    case "save_rule_template": {
      const H = require(`${__hooks}/helpers.js`);
      if (a.template_id) { const e0 = templateError(app, a.template_id) || unreadError(a, SPOL().sablonaDto(app, a.template_id), "list_rule_templates"); if (e0) return e0; }
      const t = String(a.name || "").trim();
      if (!t || t.length > 120) return "Error: name is required (max 120 characters).";
      if (!a.template_id && (SPOL().sablonaDto(app, t) || {}).name === t) return `Error: a template named "${t}" already exists — pass its template_id to change it.`;
      try {
        const v = H.validateRuleInput(app, null, { name: t, trigger: a.trigger, actions: a.actions, conditions: a.conditions }, { strict: true, template: true });
        if (v && v.error) return `Error: invalid template — ${v.error}.`;
      } catch (err) { /* validace šablony bez mapy není dostupná — zkontroluje routa v1 */ }
      return null;
    }
    case "delete_rule_template": return templateError(app, a.template_id);
    case "set_step_rhythm": return chybaMapy(a.map_id) || chybaRytmu(app, auth, a);
    case "set_rule_enabled": return chybaMapy(a.map_id) || ruleError(app, auth, SPOL().mapaId(app, auth, a.map_id), a);
    default: return null;
  }
}

// the rule a tool points at as it is stored now, or null
const storedRule = (app, auth, a) => SPOL().findRule(app, SPOL().mapaId(app, auth, a.map_id), a.rule_id).rec;
// the name of a rule or a template for the card, between its quotation marks
const nameOf = (r) => shorten(SPOL().quotedName(r.name), 120);
// the name of what is going to be rewritten, and the new one when it changes
function renamed(stored, a, cs) {
  const q = (s) => quoted(nameOf({ name: s }), cs);
  return stored && stored.name !== SPOL().ocisti(a.name, Infinity) ? `${q(stored.name)} (${cs ? "nově" : "now"} ${q(a.name)})` : q(a.name);
}

function popisAkce(app, auth, L, name, a) {
  const cs = L !== "en";
  const { nazevMapy, nazevUzlu } = SPOL().pojmenovani(app, auth);
  switch (name) {
    case "create_rule": return cs
      ? `Nové pravidlo „${shorten(a.name, 120)}“ v projektu „${nazevMapy(a.map_id)}“: ${ruleWords(app, auth, a, cs)}`
      : `New rule "${shorten(a.name, 120)}" in "${nazevMapy(a.map_id)}": ${ruleWords(app, auth, a, cs)}`;
    case "set_rule_enabled": {
      const rule = storedRule(app, auth, a);
      const nazev = nameOf(rule || { name: a.rule_id });
      // what it does is on the line below; whom it lets into the project belongs to the decision itself
      const access = rule && a.enabled ? accessWords(app, auth, Object.assign({}, rule, { map_id: a.map_id }), cs) : "";
      return cs
        ? `${a.enabled ? "Zapnout" : "Vypnout"} pravidlo „${nazev}“ v projektu „${nazevMapy(a.map_id)}“${access}`
        : `${a.enabled ? "Enable" : "Disable"} the rule "${nazev}" in "${nazevMapy(a.map_id)}"${access}`;
    }
    case "update_rule": return cs
      ? `Změnit pravidlo ${renamed(storedRule(app, auth, a), a, cs)} v projektu „${nazevMapy(a.map_id)}“: ${ruleWords(app, auth, a, cs)}`
      : `Change the rule ${renamed(storedRule(app, auth, a), a, cs)} in "${nazevMapy(a.map_id)}": ${ruleWords(app, auth, a, cs)}`;
    case "delete_rule": {
      const nazev = nameOf(storedRule(app, auth, a) || { name: a.rule_id });
      return cs ? `Smazat pravidlo „${nazev}“ z projektu „${nazevMapy(a.map_id)}“ — nejde vrátit` : `Delete the rule "${nazev}" from "${nazevMapy(a.map_id)}" — cannot be undone`;
    }
    case "save_rule_template": {
      const which = renamed(a.template_id ? SPOL().sablonaDto(app, a.template_id) : null, a, cs);
      return cs ? `${a.template_id ? "Změnit" : "Uložit"} šablonu pravidla ${which}: ${vetaPravidla(app, auth, a, cs)}`
        : `${a.template_id ? "Change" : "Save"} the rule template ${which}: ${vetaPravidla(app, auth, a, cs)}`;
    }
    case "set_step_rhythm": {
      const st = stavRytmu(app, auth, a);
      const uzel = shorten(st.uzel ? nazevUzlu(a.map_id, a.node_id) : a.node_id, 200);
      if (String(a.freq) === "none") return cs ? `Přestat opakovat „${uzel}“ v projektu „${nazevMapy(a.map_id)}“ (termín zůstane)` : `Stop repeating "${uzel}" in "${nazevMapy(a.map_id)}" (deadline stays)`;
      const v = rytmusZArgumentu(a, st.termin || "");
      if (v.chyba) return "";
      const termin = novyTerminRytmu(v.rytmus, v.md, st.termin || "");
      const kdy = termin !== st.termin ? (cs ? ` · první termín ${SPOL().datumKratce(termin, "cs")}` : ` · first due ${SPOL().datumKratce(termin, "en")}`) : "";
      return cs ? `Opakovat „${uzel}“ ${rytmusText(v.rytmus, termin, "cs")} (projekt „${nazevMapy(a.map_id)}“)${kdy}` : `Repeat "${uzel}" ${rytmusText(v.rytmus, termin, "en")} (in "${nazevMapy(a.map_id)}")${kdy}`;
    }
    case "delete_rule_template": {
      const nazev = nameOf(SPOL().sablonaDto(app, a.template_id) || { name: a.template_id });
      return cs ? `Smazat šablonu pravidla „${nazev}“ z knihovny` : `Delete the rule template "${nazev}" from the library`;
    }
    default: return "";
  }
}

const WITH_ACTIONS = ["create_rule", "update_rule", "save_rule_template"];
const WITH_RULE = ["update_rule", "delete_rule", "set_rule_enabled"];
// a stored rule holds ids of steps; one that is gone from the project is called so
function storedSteps(app, auth, rule, mapRef, cs) {
  const steps = mapRef ? SPOL().mapSteps(app, auth, SPOL().mapaId(app, auth, mapRef)) : null;
  const gone = cs ? "smazaný úkol" : "a deleted task";
  const ref = (id) => (!id || !steps || steps.find(id).rec ? id : gone);
  return Object.assign(mapStepRefs(rule, ref), { map_id: mapRef, node_id: ref(rule.node_id), __planned: [gone] });
}
// Below the sentence: what a notification will say, what else has to hold, and what the rule that is changed, deleted or
// switched does now (of two rules of one name only this tells which one it is). A text of the model stays on one row — a line
// break in it could draw a false "Only when".
const oneRow = (s) => String(s).replace(/\s*[\n\r\u2028\u2029]+\s*/g, " ⏎ ");
function detailAkce(app, auth, L, name, a) {
  const cs = L !== "en";
  const besides = (rule) => {
    const conds = conditionWords(app, auth, rule, cs);
    return actionsOf(rule).filter((x) => x.type === "notify" && x.message).map((x) => `${cs ? "Text upozornění" : "Text of the notification"}: ${quoted(shorten(x.message, 500), cs)}`)
      .concat(conds.length ? [`${cs ? "Jen když" : "Only when"}: ${conds.join(" · ")}`] : []);
  };
  const rows = WITH_ACTIONS.includes(name) ? besides(a) : [];
  const now = WITH_RULE.includes(name) ? storedRule(app, auth, a) : name === "save_rule_template" && a.template_id ? SPOL().sablonaDto(app, a.template_id) : null;
  if (now) {
    const rule = storedSteps(app, auth, now, a.map_id, cs);
    rows.push(`${WITH_ACTIONS.includes(name) ? (cs ? "Dosud" : "Until now") : (cs ? "Co dělá" : "What it does")}: ${[vetaPravidla(app, auth, rule, cs)].concat(besides(rule)).join(" ")}`);
  }
  return rows.map(oneRow).join("\n");
}
// the rows of the card: the subtasks the rule will add
function stromAkce(app, auth, L, name, a) {
  if (!WITH_ACTIONS.includes(name)) return null;
  const rows = treeRows([].concat.apply([], actionsOf(a).filter((x) => x.type === "create_subnodes" && Array.isArray(x.items)).map((x) => x.items)));
  const who = SPOL().jmenaLidi(app, auth);
  for (const r of rows) if (r.o) r.o = who(r.o);
  return rows;
}
// chat.js onlyChanges: what a Yes would only write again
function storedAs(app, auth, name, a) {
  if (name === "set_rule_enabled") { const rule = storedRule(app, auth, a); return [[["enabled"], () => !!rule && rule.enabled === !!a.enabled]]; }
  const rule = seenRule(app, auth, name, a);
  if (!rule) return [];
  const map = a.map_id ? require(`${__hooks}/helpers.js`).v1ReadableMap(app, SPOL().mapaId(app, auth, a.map_id), auth).map : null;
  const same = () => { const next = asStored(app, auth, map, a); return !!next && wholeRule(next) === wholeRule(rule); };
  return [[["name", "node_id", "trigger", "conditions", "actions"], same]];
}
// The rule a card describes: what it rewrites, or what it switches on. A Yes said later must not count for another one that
// somebody has made of it meanwhile (chat.js changedMeanwhile).
function seenRule(app, auth, name, a) {
  if (name === "save_rule_template") return a.template_id ? SPOL().sablonaDto(app, a.template_id) : null;
  return name === "update_rule" || (name === "set_rule_enabled" && a.enabled) ? storedRule(app, auth, a) : null;
}
const seenNow = (app, auth, name, a) => { const rule = seenRule(app, auth, name, a); return rule ? wholeRule(rule) : ""; };

module.exports = { NASTROJE, vykonej, overZapis, storedAs, seenNow, popisAkce, detailAkce, stromAkce, withNodeIds, mapStepRefs, vetaPravidla, chybaDuplicity, rytmusText, novyTerminRytmu, RULE_TRIGGER, RULE_CONDITION, RULE_ACTION, chybaTvaruPravidla, terminovaPravidlaUzly, chybaTerminovehoPravidla, kdyVystreli };
