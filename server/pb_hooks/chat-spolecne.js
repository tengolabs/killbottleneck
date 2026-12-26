// Sdílené pomocníky asistenta (5. 10. 2026, rozdělení chat.js po skupinách): resolvery map/uzlů/nápadů podle čísla, názvu i id,
// zápis přes vlastní v1 API dočasným klíčem, formát dat, očištění textů a továrny kontrol/pojmenování pro karty.
// Kód přesunut z chat.js DOSLOVA. Používá je chat.js i moduly skupin (chat-pravidla.js, chat-udalosti.js, …).
// ⚠️ PocketBase JSVM: require() uvnitř funkcí.

const MAX_ZN = 3000;        // ořez jedné zprávy
// search_projects (2. 10. 2026): stropy výsledku hledání, ať nevyhodí kontext ani neprotekne do ai_chats.messages
const RE_CISLO_PROJEKTU = /^#?(\d{1,9})$/; // „#12“ / „12“ = číslo projektu (search_projects, mapaId)
const MAX_MAP_ZAZNAMU = 200;       // map na stav (aktivní / archiv) pro seznamy a hledání; dosažený strop výsledek přizná
const V1_BASE = "http://127.0.0.1:8090";
// Characters nobody sees (a soft hyphen from a web page, a zero-width space from a chat) and those that turn the direction
// of a text round: with them a name reads on the card as another one. The joiners inside emoji and the tags that make a
// flag (🏴…) stay.
const UNSEEN = /[\u0000\u00AD\u061C\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]|(\uD83C\uDFF4(?:\uDB40[\uDC00-\uDC7F])+)|\uDB40[\uDC00-\uDC7F]/g;
const withoutUnseen = (s) => String(s == null ? "" : s).replace(UNSEEN, (m, flag) => flag || "");
function ocisti(s, max) {
  return withoutUnseen(s).trim().slice(0, max || MAX_ZN);
}
// A name somebody gave to a thing, between the quotation marks of a card: its own quotation marks become single ones and
// line breaks spaces. Otherwise a task called „Záloha“ (an empty copy…). „x“ would end the quotation and go on as if the
// app itself was speaking (23 Dec 2026).
const SINGLE = { "„": "‚", "“": "‘", "”": "’", "\"": "'", "«": "‹", "»": "›" };
const quotedName = (s) => withoutUnseen(s).replace(/\s+/g, " ").trim().replace(/[„“”"«»]/g, (q) => SINGLE[q]);
// the same for every text among the arguments of a tool: what the card shows is what is saved
function cleanArgs(v) {
  if (typeof v === "string") return withoutUnseen(v);
  if (Array.isArray(v)) return v.map(cleanArgs);
  if (!v || typeof v !== "object") return v;
  // "9:00" is a time as well as "09:00": refused, the model called again and explained the format to the user
  const clean = (k, x) => (/^(end_)?time$/.test(k) && typeof x === "string" && /^\d:\d\d$/.test(x.trim()) ? "0" + x.trim() : cleanArgs(x));
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(k, x)]));
}
// The assistant's "today" = the day of the person who is asking (the web client sends it, the chat routes run
// inside helpers.withUserDay); without a client it is the day of the instance (TZ of the container). Never UTC —
// between midnight and 2 a.m. it would turn "tomorrow" into "today".
function dnes() { return require(`${__hooks}/helpers.js`).userDay(); }
function dosad(s, params) {
  let out = s;
  for (const k of Object.keys(params || {})) out = out.split("{" + k + "}").join(String(params[k]));
  return out;
}
const TREE_ITEM = {
  type: "object",
  properties: {
    title: { type: "string", description: "Node title (required)" },
    description: { type: "string" },
    planned_on: { type: "string", description: "YYYY-MM-DD, today to +7 days — when the owner plans to work on it" },
    deadline: { type: "string", description: "YYYY-MM-DD — a date agreed with someone (meeting, delivery). Set it when the material or the user states such a date." },
    owner: { type: "string", description: "E-mail of an instance member (see list_people), \"me\" for the user themself, or \"none\" when the user said nobody. A step with a deadline must have one." },
    status: { type: "string", enum: ["todo", "in_progress", "done"] },
    icon: { type: "string", description: "ONE emoji that fits the step (📞 call, ✉️ e-mail, 🧾 invoice, 🛒 purchase, 🤝 meeting, 📏 measuring, ✍️ writing, 🚚 delivery, 🔧 repair, 📣 marketing, 📄 permit/contract…). ALWAYS set it — the app shows it in front of the step." },
    children: { type: "array", items: { $ref: "#/$defs/treeItem" } },
  },
  required: ["title"],
  additionalProperties: false,
};
const bezDiakritiky = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
// Záložní ikona kroku podle názvu (Richard 15. 10. 2026: „asistent bude dávat ikonky automaticky“): model má icon
// v každé položce dát sám; když ji vynechá (slabší model, nápad ze zásobníku), vybere ji server podle klíčových slov
// (cs bez diakritiky i en, kmeny). Když nic nesedí, ikona zůstane prázdná — obecný terčík na všem by byl jen šum.
const IKONY_PODLE_SLOV = [
  [/telefon|zavol|hovor|\bcall|phone/, "📞"], [/e-?mail|\bmail|dopis|napsat|napis|\bwrite|\bletter/, "✉️"],
  [/faktur|invoice|platb|zaplat|payment|\bpay\b/, "🧾"], [/rozpoc|budget|cenik|cenov|\bcena|\bprice|pricing|nakladov/, "💰"],
  [/schuz|porad|meeting|jednani|sejit|setkani/, "🤝"], [/koup|nakup|objedn|\bbuy|order|purchase/, "🛒"],
  [/zmer|\bmer(it|eni)|measure/, "📏"], [/\btest|zkous|vyzkous|overit|verify|validat/, "🧪"], [/kontrol|\bcheck|audit|revize|review/, "✅"],
  [/navrh|design|grafik|\blogo|vizual|brand/, "🎨"], [/dodav|doruc|deliver|shipping|doprav|transport|zasil/, "🚚"],
  [/oprav|repair|\bfix|servis|montaz|instal|setup|nastav/, "🔧"], [/smlouv|contract|podpis|\bsign|povolen|zivnost|\burad|permit|legal|pravn|licenc/, "📄"],
  [/marketing|reklam|kampan|socia|instagram|facebook|linkedin|inzer/, "📣"], [/\bweb|stranky|website|domen|hosting/, "🌐"],
  [/dokument|docs|manual|navod|prirucka|wiki/, "📚"], [/\bplan|harmonogram|termin|schedule|kalendar|rozvrh/, "📅"],
  [/skolen|training|\bkurz|\blearn|nauc|workshop/, "🎓"], [/zakazn|klient|customer|client|poptav/, "👤"], [/\btym|\bteam|najmout|\bhire|nabor|recruit|brigad/, "👥"],
  [/prezent|presentation|\bpitch|slide/, "📊"], [/sklad|stock|inventory|zasob/, "📦"], [/stavb|\bbuild|rekonstruk|stavebn/, "🏗️"], [/vyrob|vyroba|produce|manufact|produkc/, "🏭"],
  [/uklid|\bclean|uklizet/, "🧹"], [/jidl|varit|\bcook|\bfood|kuchy|recept|menu|obcerstv/, "🍳"], [/vybav|equipment|\bstroj|nastroj|\btool|pomuck/, "🛠️"],
  [/\bfoto|video|natoc|photo|kamer/, "📷"], [/vyzkum|research|analyz|pruzkum|zjist|prozkoum|\bhled/, "🔍"], [/spust|launch|\bstart|zahaj|rozjet|\bopen|otevr/, "🚀"],
  [/pojist|insurance/, "🛡️"], [/\bbank|\bucet\b|account/, "🏦"], [/\bdan[eiy]?\b|\btax|ucetn|accounting|ucetni/, "📒"], [/\bauto\b|\bcar\b|\bvuz|vozidl|dodavk/, "🚗"],
  [/prodej|\bsell|\bsale|obchod|eshop|e-shop/, "🏷️"], [/\bprvni|\bfirst|oslav|celebrat|party/, "🎉"], [/\bdata|databaz|database|export|import|tabulk|excel/, "🗂️"],
  [/\bkod|\bcode|program|software|\bapp|aplikac|vyvoj|develop/, "💻"], [/bezpec|secur|zaloh|backup|heslo|password/, "🔒"], [/\bpeniz|\bmoney|financ|\buver|\bloan|investi|dotac|grant/, "💰"],
];
function ikonaPodleNazvu(title) {
  const t = " " + bezDiakritiky(title).toLowerCase() + " ";
  for (const [re, ik] of IKONY_PODLE_SLOV) if (re.test(t)) return ik;
  return "";
}
// doplní icon do položek stromu (rekurzivně), kde chybí — upravuje položky na místě a vrací je
function doplnIkony(items) {
  for (const it of (Array.isArray(items) ? items : [])) {
    if (!it || typeof it !== "object") continue;
    if (typeof it.icon !== "string" || !it.icon.trim()) { const ik = ikonaPodleNazvu(it.title); if (ik) it.icon = ik; else delete it.icon; }
    else it.icon = require(`${__hooks}/helpers.js`).ikonaUzlu(it.icon);
    doplnIkony(it.children);
  }
  return items;
}
// záznamy map, které uživatel vidí (vlastní, týmové, sdílené mu; ne veřejné cizí, ne org), aktivní NEBO archivované
// — práva ověřuje mapAccessLevel; vrací [{rec, access}] pro hledání i souhrny. rec is WITHOUT the steps → projectNodes
function zaznamyMap(app, auth, archived) {
  const { mapAccessLevel, shareRowsFor, mapRows } = require(`${__hooks}/helpers.js`);
  const email = auth.email();
  const rows = mapRows(app, "(owner = {:o} OR team_access != '' OR id IN (SELECT map FROM map_shares WHERE email = {:e})) AND archived = {:ar} AND kind != 'org'",
    { o: auth.id, e: email, ar: !!archived }, MAX_MAP_ZAZNAMU);
  const shareRows = shareRowsFor(app, email);
  const out = [];
  for (const mp of rows) {
    const level = mapAccessLevel(app, mp, auth.id, email, { shareRows: shareRows });
    if (!level) continue;
    out.push({ rec: mp, access: mp.getString("owner") === auth.id ? "owner" : level });
  }
  return out;
}
// Without the nodes: the map list, title lookups and the system message need id / title / number / access only,
// and parsing the nodes JSON of up to 200 maps for that was the cost of every turn.
function mapyUzivatele(app, auth, archived) {
  return zaznamyMap(app, auth, archived).map((z) => {
    const mp = z.rec;
    return { id: mp.id, title: mp.getString("title"), number: Number(mp.get("project_number")) || 0, archived: mp.getBool("archived"),
      updated: mp.getString("updated").slice(0, 10), access: z.access };
  });
}
// The steps of one project of such a list. One project after another, so a person of many big ones does not have them all
// in memory at the same time. A project deleted meanwhile has none.
function projectNodes(app, id) {
  const { jsonVal } = require(`${__hooks}/helpers.js`);
  try { return jsonVal(app.findRecordById("goalmaps", id), "nodes", []) || []; } catch (err) { return []; }
}
function napadyUzivatele(app, userId) {
  try {
    return app.findRecordsByFilter("buffer_nodes", "owner = {:u}", "-updated", 100, 0, { u: userId });
  } catch (err) { return []; }
}
// Klíč žije 2 minuty, maže se hned po použití; scope read_write; vlastník = uživatel.
// Díky tomu platí přesně to, co u MCP: klíč nikdy neumí víc než člověk v aplikaci.
function sDocasnymKlicem(app, auth, fn) {
  const token = "kb_user_" + $security.randomString(40);
  const rec = new Record(app.findCollectionByNameOrId("api_keys"));
  rec.set("owner", auth.id);
  rec.set("token_hash", $security.sha256(token));
  rec.set("label", "ai-asistent"); // štítek čte apiKeyAuth → via "asistent:<email>" do životopisu uzlu
  // "assistant" marks the key as the app's own: the administrator's switch for agents and API keys of members
  // (apiKeyAuth) is not about the built-in assistant. Only the server sets this field, so a hand-made key
  // cannot claim it — unlike the label, which a person types.
  rec.set("profile", "assistant");
  rec.set("scope", "read_write");
  rec.set("expires_at", new Date(Date.now() + 2 * 60 * 1000).toISOString());
  app.save(rec);
  const v1 = (method, path, body) => {
    const res = $http.send({
      url: V1_BASE + "/api/kb" + path, method: method,
      body: body === undefined ? "" : JSON.stringify(body),
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
      timeout: 60,
    });
    let j = null;
    try { j = res.json || null; } catch (err) { j = null; }
    return { status: res.statusCode, json: j };
  };
  try {
    return fn(v1);
  } finally {
    try { app.delete(rec); } catch (err) { /* klíč vyprší sám za 2 min */ }
  }
}
function chybaV1(r) {
  const j = r.json || {};
  return `Error ${r.status}: ${j.error || j.message || "request failed"}`;
}
// Nápad podle id NEBO názvu. Modely (i gemma4:26b) si id nápadů pletou a
// vymýšlejí (Richard 13. 9.: „34iccqosxr5t7h"), názvy drží spolehlivě —
// proto každý odkaz na nápad/mapu/uzel bere obojí. Název se porovnává bez
// ohledu na velikost písmen a diakritiku; při nejednoznačnosti null.
function norm(s) { return require(`${__hooks}/helpers.js`).normText(s); }
// A leading emoji in a step title goes to the step icon (chat.js emojiDoIkony). Code points, not \p{…} (Goja regexp).
// Arrows (U+2190–21FF) and technical signs (U+2300–23FF) count only as emoji pictures (⌚ ⌛ ⏩…⏳ ⏸…⏺) or with the
// emoji selector U+FE0F — a title "→ Next stage" keeps its arrow.
const EMOJI_23XX = [0x231A, 0x231B, 0x2328, 0x23CF, 0x23E9, 0x23EA, 0x23EB, 0x23EC, 0x23ED, 0x23EE, 0x23EF, 0x23F0, 0x23F1, 0x23F2, 0x23F3, 0x23F8, 0x23F9, 0x23FA];
function jeEmojiKod(k, dalsi) {
  if ((k >= 0x2190 && k <= 0x21FF) || (k >= 0x2300 && k <= 0x23FF)) return EMOJI_23XX.indexOf(k) >= 0 || dalsi === 0xFE0F;
  return (k >= 0x1F000 && k <= 0x1FAFF) || (k >= 0x2600 && k <= 0x27BF) || (k >= 0x2B00 && k <= 0x2BFF)
    || k === 0x2122 || k === 0x2139 || k === 0x24C2 || k === 0x3030 || k === 0x303D || k === 0x3297 || k === 0x3299;
}
// "🆕 Noví" → { em: "🆕", title: "Noví" }; null when the title does not start with an emoji (or is only an emoji)
function emojiZNazvu(title) {
  const s = String(title || "");
  let i = 0; let em = "";
  while (i < s.length) {
    const k = s.codePointAt(i); const d = k > 0xFFFF ? 2 : 1;
    const dalsi = i + d < s.length ? s.codePointAt(i + d) : 0;
    if (jeEmojiKod(k, dalsi) || (em && (k === 0xFE0F || k === 0x200D || (k >= 0x1F3FB && k <= 0x1F3FF) || (k >= 0xE0020 && k <= 0xE007F)))) { em += s.slice(i, i + d); i += d; } else break;
  }
  const zbytek = s.slice(i).replace(/^\s+/, "");
  return em && zbytek ? { em: em, title: zbytek } : null;
}
// Comparison key of a step title that ignores a leading emoji: the step proposed as "🆕 Noví" is stored as "Noví"
// (emoji → icon), while a move or rule in the same reply still points at "🆕 Noví" — both must match
function klicKroku(t) { const e = emojiZNazvu(t); return norm(e ? e.title : t); }
const NAMES = () => require(`${__hooks}/names.js`); // every lookup by name
// nápad jen podle id a vlastníka (vykonání mazání: smí zmizet jen to, co ukázala karta)
function napadPodleId(app, auth, ref) {
  try {
    const rec = app.findRecordById("buffer_nodes", String(ref || ""));
    return rec.getString("owner") === auth.id ? rec : null;
  } catch (err) { return null; }
}
// odkaz pro MAZÁNÍ → všechny nápady, kterých se týká: id (vlastní) = ten jeden; přesný název = všechny se
// stejným názvem (duplicity mají zmizet obě a karta je ukáže obě); jinak jednoznačná částečná shoda
function napadyProSmazani(app, auth, ref) {
  const id = String(ref || "");
  let rec = null;
  try { rec = app.findRecordById("buffer_nodes", id); } catch (err) { rec = null; }
  if (rec) return rec.getString("owner") === auth.id ? [rec] : [];
  const vse = napadyUzivatele(app, auth.id);
  const n = norm(id);
  if (!n) return [];
  const nazev = (r) => r.getString("title");
  // written to the letter first: "Koupit vrtacku" next to "Koupit vrtačku" are two ideas and the card must not take both
  const literal = vse.filter((r) => nazev(r).trim() === id.trim());
  if (literal.length) return literal;
  const { findByName } = NAMES();
  const presne = findByName(vse, id, nazev, { exact: true });
  const f = presne.exact ? presne : findByName(vse, id, nazev);
  return f.rec ? [f.rec] : presne.candidates;
}
function findIdea(app, auth, ref) {
  const id = String(ref || "");
  let rec = null;
  try { rec = app.findRecordById("buffer_nodes", id); } catch (err) { rec = null; /* není to id → zkusit název */ }
  // id cizího nápadu se NEhledá dál jako název (jinak by z něj vypadl vlastní nápad s krátkým názvem)
  if (rec) return { rec: rec.getString("owner") === auth.id ? rec : null, candidates: [] };
  return NAMES().findByName(napadyUzivatele(app, auth.id), id, (r) => r.getString("title"));
}
function napadZaznam(app, auth, ref) { return findIdea(app, auth, ref).rec; }
// mapa podle čísla projektu („#12“ / „12“), id nebo názvu (jen mapy, které uživatel vidí) → { id, candidates }; candidates
// = víc projektů stejného jména, odliší je číslo s názvem („#12 Web“, tak je vypisují i seznamy).
// Název se hledá nejdřív v aktivních, až když nic nesedí, v ARCHIVOVANÝCH (aktivní má přednost; 2. 10. 2026 —
// dřív archivovaná mapa podle názvu nešla otevřít vůbec). Číslo platí napříč oběma stavy.
function findProject(app, auth, ref) {
  const id = String(ref || "").trim();
  return require(`${__hooks}/helpers.js`).once("reference", auth.id + " " + id, () => lookForProject(app, auth, id));
}
function lookForProject(app, auth, id) {
  const { mapRows, mapAccessLevel, readableRow } = require(`${__hooks}/helpers.js`);
  const cislo = projectNumber(id);
  let numbered = null; // the project of that number under another title
  if (cislo) {
    // číslo je unikátní (částečný index) → jeden dotaz bez stropu zaznamyMap; práva se ověří jako u id.
    // Když takové číslo není nebo mapa není vidět, pokračuje se podle NÁZVU — mapa se smí jmenovat „2027“.
    const rec = mapRows(app, "project_number = {:n} AND kind != 'org'", { n: cislo.number }, 1)[0];
    if (rec && mapAccessLevel(app, rec, auth.id, auth.email())) {
      if (cislo.fits(rec.getString("title"))) return { id: rec.id, candidates: [] };
      numbered = { id: rec.id, title: rec.getString("title"), number: cislo.number, archived: rec.getBool("archived"), updated: rec.getString("updated").slice(0, 10) };
    }
  }
  if (readableRow(app, id, auth)) return { id: id, candidates: [] };
  if (cislo && cislo.title) {
    const f = numberAgainstTitle(id, cislo, numbered, [].concat(mapyUzivatele(app, auth, false), mapyUzivatele(app, auth, true)));
    return { id: f.rec ? f.rec.id : "", candidates: f.candidates, why: f.why };
  }
  let candidates = [];
  for (const archived of [false, true]) {
    let rows = [];
    try { rows = mapyUzivatele(app, auth, archived); } catch (err) { rows = []; }
    const f = NAMES().findByName(rows, id, (m) => m.title);
    // an archived one that only resembles the name does not decide between several active ones
    if (f.rec && (f.exact || !candidates.length)) return { id: f.rec.id, candidates: [] };
    if (f.exact || !candidates.length) candidates = f.candidates;
    if (f.exact) break;
  }
  return { id: "", candidates: candidates };
}
function mapaId(app, auth, ref) { return findProject(app, auth, ref).id; }
// "#12", "12" or "#12 Web" → { number, title, fits(title) } or null; the title next to the number has to agree with it
function projectNumber(ref) {
  const m = /^(?:#?(\d{1,9})|#(\d{1,9})\s+(\S.*))$/.exec(String(ref || "").trim());
  return m ? { number: Number(m[1] || m[2]), title: m[3] || "", fits: (title) => !m[3] || sameTitle(m[3], title) } : null;
}
const sameTitle = (a, b) => klicKroku(ocisti(a, Infinity)) === klicKroku(ocisti(b, Infinity));
// "#3 Campaign" once #3 is called otherwise: the number says one project, the title maybe another. Neither is picked — the
// title alone used to decide, and a renamed "#3 Campaign" led to "#4 Campaign" (23 Dec 2026). `numbered` = the project of that
// number as it is called now (null = there is none), rows = the projects to look through → { rec, candidates, why }
function numberAgainstTitle(ref, cislo, numbered, rows) {
  const called = (name) => rows.filter((m) => sameTitle(m.title, name));
  const whole = called(ref); // a project may really be called "#3 Campaign"
  if (whole.length === 1) return { rec: whole[0], candidates: [] };
  const others = called(cislo.title).filter((m) => !numbered || m.id !== numbered.id);
  return { rec: null, candidates: (numbered ? [numbered] : []).concat(others), why: `does not say which project — none has both the number ${cislo.number} and this title; these have one of the two` };
}
// why a reference gives no project; `otherwise` = the sentence for one that is not there at all
function mapError(app, auth, ref, otherwise) {
  const f = findProject(app, auth, ref);
  if (f.id) return null;
  return f.candidates.length ? severalProjects(ref, f.candidates, f.why) : otherwise || `Error: map "${String(ref || "")}" not found or not accessible (use list_maps; pass the id or the exact title).`;
}
// rows = { id, title, number, … }; a project without a number goes by its id. why = what is wrong with the reference when it is
// not that more projects are called so.
function severalProjects(ref, rows, why) {
  const { ambiguous, listed, option } = NAMES();
  return (why ? (line) => listed(ref, why, rows, line) : (line) => ambiguous(ref, "projects", rows, line))((m) => option(m.number ? `#${m.number} ${m.title}` : m.id, [!m.number && m.title, m.access && `access: ${m.access}`, m.updated && `updated ${m.updated}`, m.archived && "archived"]));
}

// název mapy / uzlu pro texty mimo popisAkce (tam jsou lokální nazevMapy/nazevUzlu)
function titulMapy(app, auth, ref) {
  try { const row = require(`${__hooks}/helpers.js`).readableRow(app, mapaId(app, auth, ref) || String(ref || ""), auth); return row ? row.getString("title") : String(ref || "?"); } catch (err) { return String(ref || "?"); }
}
// the steps of a project ready for looking up (names.js steps): of a record at hand, or of a project the user can read
function stepsOf(map) {
  const { once, nodesOf, edgesOf } = require(`${__hooks}/helpers.js`);
  return map ? once("steps", map, () => NAMES().steps(nodesOf(map), () => edgesOf(map), map.getString("title"))) : NAMES().steps([], []);
}
function mapSteps(app, auth, mapId) {
  const r = mapId ? require(`${__hooks}/helpers.js`).v1ReadableMap(app, mapId, auth) : null;
  return stepsOf(r ? r.map : null);
}
// The project and its step a tool points at → { mid, nid, node } or { error } = the sentence for the model.
// o: key = the argument with the step, word = how the tool calls it, optional = the tool works without a step (nid "").
function projectStep(app, auth, a, o) {
  const { key, word, optional } = Object.assign({ key: "node_id", word: "node" }, o);
  const mid = mapaId(app, auth, a.map_id);
  if (!mid) return { error: mapError(app, auth, a.map_id) };
  if (!a[key]) return optional ? { mid: mid, nid: "", node: null } : { error: `Error: ${key} is required.` };
  const steps = mapSteps(app, auth, mid);
  const node = steps.find(a[key]).rec;
  return node ? { mid: mid, nid: node.id, node: node } : { error: steps.error(a[key], `Error: ${word} "${String(a[key])}" not found in the map (use get_map; pass the node id or its exact title).`) };
}
// a step for a card or a sentence, with its parent when the title alone does not decide; null = there is no such step
function stepName(app, auth, mapRef, ref) {
  const m = mapSteps(app, auth, mapaId(app, auth, mapRef));
  const n = m.find(ref).rec;
  return n ? m.label(n) : null;
}
function titulUzlu(app, auth, mapRef, ref) {
  try { return stepName(app, auth, mapRef, ref) || String(ref || "?"); } catch (err) { return String(ref || "?"); }
}
// pravidlo mapy podle id nebo názvu → id nebo ""; šablona z knihovny podle id nebo názvu → záznam DTO nebo null
function pravidloId(app, mapId, ref) { return (findRule(app, mapId, ref).rec || {}).id || ""; }
function findRule(app, mapId, ref) {
  const R = require(`${__hooks}/rules-api.js`);
  const rules = ((R.listRules(app, { id: String(mapId || "-") }) || {}).body || {}).rules || [];
  const id = String(ref || "").trim();
  const podleId = rules.find((r) => r.id === id);
  return podleId ? { rec: podleId, candidates: [] } : NAMES().findByName(rules, id, (x) => x.name);
}
function findTemplate(app, ref) {
  const R = require(`${__hooks}/rules-api.js`);
  const tpl = ((R.listRuleTemplates(app) || {}).body || {}).templates || [];
  const id = String(ref || "").trim();
  const podleId = tpl.find((t) => t.id === id);
  return podleId ? { rec: podleId, candidates: [] } : NAMES().findByName(tpl, id, (x) => x.name);
}
function sablonaDto(app, ref) { return findTemplate(app, ref).rec; }
// připomínky uživatele k uzlu (DTO z events-api)
function pripominkyUzlu(app, auth, mapId, nodeId) {
  const E = require(`${__hooks}/events-api.js`);
  return ((E.listNodeReminders(app, auth, mapId, nodeId) || {}).body || {}).reminders || [];
}
// uzel mapy podle id nebo názvu → id uzlu nebo ""; „apex“ = cíl projektu
function uzelId(app, auth, mapId, ref) { return (mapSteps(app, auth, mapId).find(ref).rec || {}).id || ""; }
// An idea on its way into a project, as an item for v1. An idea that had a plan or a deadline becomes a step of the
// person who inserts it and stays in their My day; one without both has no assignee (the owner's decision, Dec 2026,
// F2-05 — the app does the same: frontend/src/lib/mapNodes.js, stepFromIdea). v1 refuses the WHOLE write for a date
// that is not a day of the calendar or a plan outside its window, so only what it takes is sent; a plan that has
// passed is no plan any more. The texts go whole: the idea is deleted afterwards, so what is cut here is lost for good.
function napadNaPolozku(rec, email) {
  const { isRealDay, validatePlannedOn } = require(`${__hooks}/helpers.js`);
  const it = { title: ocisti(rec.getString("title"), Infinity) };
  const ik = ikonaPodleNazvu(it.title); if (ik) it.icon = ik; // nápad ze zásobníku ikonu nemá → podle názvu
  const d = ocisti(rec.getString("description"), Infinity);
  if (d) it.description = d;
  const color = rec.getString("color"), deadline = rec.getString("deadline"), plan = rec.getString("planned_on");
  if (color) it.color = color;
  if (isRealDay(deadline)) it.deadline = deadline;
  if (plan >= dnes() && !validatePlannedOn(plan).error) it.planned_on = plan;
  if (deadline || plan) it.owner = email;
  return it;
}
// Modelu se id map, uzlů a nápadů NEUKAZUJÍ. Porovnání 13. 9. 2026: qwen3.8
// i gemma4:26b v textu správně řekly „pod Obchod a marketing", ale do nástroje
// přepsaly id uzlu ručně — a protože id jsou `node-<čas>-<pořadí>`, trefily
// existující, ale JINÝ uzel. Bez id zbývají jen názvy, které drží
// (names.js). Id pravidel zůstávají (set_rule_enabled je potřebuje).
function bezId(text) {
  return String(text || "")
    .replace(/\(id: [^,)]*, /g, "(")
    .replace(/\(id: [^,)]*\)/g, "")
    .replace(/, id: [^,)]*/g, "")
    .replace(/ \(\)/g, "")
    .replace(/[ \t]+\n/g, "\n");
}
// Práva se ověří PŘED kartou: řešitel (work) / čtenář (read) smí přes API jen stav
// VLASTNÍHO uzlu (zrcadlo v1 a aplikace) — plán, vkládání, pravidla chtějí edit.
// Since 17 Dec 2026 (Richard) a collaborator (work) also plans their own work and adds tasks for themselves,
// without a due date — the same as the routes and the v1 API.
// Bez toho uživatel potvrdil kartu a teprve pak viděl 403 (tengo 13. 9. 2026).
function pravaMapy(app, auth, mapRef) { return require(`${__hooks}/helpers.js`).v1ReadableMap(app, mapaId(app, auth, mapRef), auth); }
function chybaPrav(app, auth, name, a) {
  const p = pravaMapy(app, auth, a.map_id);
  if (!p || p.level === "edit") return null;
  const work = p.level === "work";
  const vMape = `in the map "${p.map.getString("title")}" the user has only "${p.level}" access`;
  if (name === "update_node") {
    const jen = Object.keys(a).filter((k) => !["map_id", "node_id", "note"].includes(k) && a[k] !== undefined);
    const { nodeIsMine, stepAddedBy } = require(`${__hooks}/helpers.js`);
    const n = stepsOf(p.map).find(a.node_id).rec;
    // a collaborator also renames a task they added themselves (Richard 23 Dec 2026 — the same as the routes)
    const added = work && !!n && stepAddedBy(n, auth.email());
    const smi = work ? (added ? ["status", "planned_on", "title"] : ["status", "planned_on"]) : ["status"];
    const co = work ? (added ? "the status, the plan (planned_on) and the title" : "the status and the plan (planned_on)") : "the status";
    if (jen.length && jen.every((k) => smi.includes(k))) {
      if (n && nodeIsMine(n, auth.email())) return null;
      return `Error: ${vMape} — ${co} can be changed only on the user's OWN node (this node is not theirs). Do not offer other changes there.`;
    }
    const titulek = work && !added && jen.includes("title") ? " (the title only on a task the user added themselves)" : "";
    return `Error: ${vMape} — only ${co} of their own node can be changed there${titulek}, not ${jen.join("/")}. Tell the user plainly and do not offer it again.`;
  }
  // a collaborator deletes a task they added themselves, still theirs and without subtasks (Richard 23 Dec 2026)
  if (work && name === "delete_node") {
    const { nodeIsMine, stepAddedBy, hasChildSteps, nodesOf, edgesOf } = require(`${__hooks}/helpers.js`);
    const n = stepsOf(p.map).find(a.node_id).rec;
    if (n && stepAddedBy(n, auth.email()) && nodeIsMine(n, auth.email())) {
      if (!hasChildSteps(nodesOf(p.map), edgesOf(p.map), n.id)) return null;
      return `Error: ${vMape} — the task has subtasks, so only the map owner or an editor can delete it. Tell the user plainly and do not offer it again.`;
    }
    return `Error: ${vMape} — they can delete only a task they added themselves that is still theirs. Tell the user plainly and do not offer it again.`;
  }
  // a collaborator adds tasks — each one their own (owner = the user), without a deadline. The owners are
  // checked on a copy (resolveTreeOwners rewrites); an unknown one is told by chybaPredKartou.
  // an idea brings its colour and deadline into the task (napadNaPolozku) and a collaborator's task has neither: the
  // v1 add refuses it (workTreeItemsOff) — said here, before the card, not after the Yes (checkup 24 Dec 2026)
  // and under the goal or under their own step only (helpers.workParentAllowed, Richard 24 Dec 2026) — before the card
  if (work && (name === "add_idea_to_map" || name === "add_nodes")) {
    const H = require(`${__hooks}/helpers.js`);
    // resolved the way the run resolves it (projectStep → mapSteps: "apex" = the goal node); left out, the API puts the
    // tasks under the goal node or, in a project without one, at the top — under nobody, nothing to check
    const ref = String(a.parent_id || "").trim();
    const pid = ref ? uzelId(app, auth, p.map.id, ref) : "";
    if (pid && !H.workParentAllowed(app, p.map, pid, auth.email(), H.nodesOf(p.map))) {
      return `Error: ${vMape} — they add tasks only under the project's goal (parent_id "apex") or under a task of their own, not under someone else's task. Offer to add it under the goal or under one of the user's own tasks; under that task only the map owner or an editor can add it. Nothing was written.`;
    }
  }
  if (work && name === "add_idea_to_map") {
    const rec = napadZaznam(app, auth, a.idea_id);
    if (!rec) return null; // the run tells a missing idea
    const off = require(`${__hooks}/helpers.js`).workTreeItemsOff([napadNaPolozku(rec, auth.email())], auth.email());
    if (!off) return null;
    return `Error: ${vMape} — they add only their own tasks without a deadline or a colour; the idea "${off.item}" has: ${off.keys.join(", ")}. Tell the user plainly: the map owner or an editor can put it there as it is, or the user removes that from the idea first. Do not offer it again.`;
  }
  if (work && name === "add_nodes") {
    const H = require(`${__hooks}/helpers.js`);
    const kopie = JSON.parse(JSON.stringify(Array.isArray(a.items) ? a.items : []));
    if (H.resolveTreeOwners(app, kopie, auth.id, "en")) return null;
    const off = H.workTreeItemsOff(kopie, auth.email());
    if (!off) return null;
    return `Error: ${vMape} — they can add tasks only for themselves (owner = the user or empty) and without a deadline; the step "${off.item}" has: ${off.keys.join(", ")}. Offer the steps without it (a planned_on is fine), or the map owner can do it. Nothing was written.`;
  }
  return `Error: ${vMape} — ${work ? "moving nodes, changing icons and rules need" : "adding nodes, ideas or rules needs"} edit rights (the map owner can grant them). Tell the user plainly and do not offer it again.`;
}
// krátké datum pro kartu: cs „21. 9.“, en „21 Sep“ (do 19. 9. 2026 šlo v EN ISO — nález Richarda 17. 9.)
const MESICE_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
// uvozovky podle jazyka karty: cs „…“, en "…" (dluh ze 17. 9. 2026 — en karty měly české)
const uvoz = (text, L) => (L === "en" ? `"${text}"` : `„${text}“`);
function datumKratce(d, L) {
  const m = String(d || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(d || "");
  return L === "en" ? `${Number(m[3])} ${MESICE_EN[Number(m[2]) - 1] || m[2]}` : `${Number(m[3])}. ${Number(m[2])}.`;
}
// ⚠️ toLocaleDateString("en-CA") v goja vrací „09/17/2026“, ne ISO → data přes fmtDateLocal/addDaysStr
// z helpers.js, podle kterých se pravidla spouštějí (jedna pravda)
const ymdLocal = (d) => require(`${__hooks}/helpers.js`).fmtDateLocal(d);
function posunDatum(ymd, dni) {
  const m = String(ymd).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "";
  return require(`${__hooks}/helpers.js`).addDaysStr(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])), dni);
}

// a member of the instance by e-mail, nickname or full name (never by a part of it) → { rec, candidates }
function findMember(app, ref) {
  let rows = [];
  try { rows = require(`${__hooks}/helpers.js`).memberRows(app); } catch (err) { rows = []; }
  const { findByName } = NAMES();
  const podleMailu = findByName(rows, ref, (m) => m.email, { exact: true });
  return podleMailu.rec ? podleMailu : findByName(rows, ref, (m) => [m.name, m.full_name], { exact: true });
}
// two people of one name → their e-mails; otherwise the sentence of the tool that asks
function memberError(app, ref, otherwise) {
  const { ambiguous, option } = NAMES();
  const same = findMember(app, ref).candidates;
  return same.length ? ambiguous(ref, "people", same, (m) => option(m.email, [m.full_name || m.name])) : otherwise;
}

// Kontroly před kartou (dřív uzávěry v overZapisZaklad) — jedna definice pro chat.js i moduly skupin.
function kontrolyZapisu(app, auth) {
  const chybaMapy = (ref) => mapError(app, auth, ref);
  const chybaUzlu = (mapRef, ref, word) => projectStep(app, auth, { map_id: mapRef, node_id: ref }, { word: word || "node", optional: true }).error || null;
  const chybaNapadu = (ref) => {
    const f = findIdea(app, auth, ref);
    if (f.rec) return null;
    if (!f.candidates.length) return `Error: idea "${String(ref || "")}" not found in the user's buffer (use list_ideas; pass the id or the exact title).`;
    const { ambiguous, option } = NAMES();
    return ambiguous(ref, "ideas", f.candidates, (r) => option(r.id, [r.getString("title"), `added ${r.getString("created").slice(0, 10)}`, r.getString("deadline") && `deadline ${r.getString("deadline")}`, r.getString("description").slice(0, 120)]));
  };
  return { chybaMapy, chybaUzlu, chybaNapadu };
}

// Pojmenování pro popisy karet (dřív uzávěry v popisAkce). Every name goes between quotation marks → quotedName.
function pojmenovani(app, auth) {
  // with its number when the user can see another project of the same title — a card must say which one it changes
  const nazevMapy = (id) => {
    try {
      const { readableRow, prefixProjectNumber, mapRows, mapAccessLevel } = require(`${__hooks}/helpers.js`);
      const row = readableRow(app, mapaId(app, auth, id) || String(id || ""), auth);
      if (!row) return quotedName(id || "?");
      const title = row.getString("title");
      const same = mapRows(app, "title = {:t} AND id != {:id} AND kind != 'org'", { t: title, id: row.id }, 20);
      return (same.some((m) => mapAccessLevel(app, m, auth.id, auth.email())) ? prefixProjectNumber(row.get("project_number")) : "") + quotedName(title);
    } catch (err) { return quotedName(id || "?"); }
  };
  const nazevNapadu = (ref) => { const r = napadZaznam(app, auth, ref); return r ? quotedName(r.getString("title")) : `?${quotedName(ref || "")}`; };
  const uzelData = (mapRef, ref) => {
    try { return (mapSteps(app, auth, mapaId(app, auth, mapRef)).find(ref).rec || {}).data || {}; } catch (err) { return {}; }
  };
  const nazevUzlu = (mapRef, ref) => {
    try { const t = stepName(app, auth, mapRef, ref); return t === null ? `?${quotedName(ref || "")}` : quotedName(t); } catch (err) { return quotedName(ref || "?"); }
  };
  return { nazevMapy, nazevNapadu, uzelData, nazevUzlu };
}

// The project under the sentence of a card that does not name it: "Mark "Texts" as done" could be a task of any of them
// (24 Dec 2026; until then only for two projects of one title).
function whichProject(app, auth, L, a, sentence) {
  if (!a || !a.map_id) return "";
  const { nazevMapy, nazevUzlu } = pojmenovani(app, auth);
  const project = nazevMapy(a.map_id);
  const rest = a.node_id ? sentence.split(uvoz(nazevUzlu(a.map_id, a.node_id), L)).join("") : sentence; // a task called like its project
  return [uvoz(project, L), `(${project})`].some((x) => rest.includes(x)) ? "" : (L === "en" ? "project " : "projekt ") + uvoz(project, L);
}

// ---------- who a write lets into the project (the cards of steps, projects and rules) ----------
// e-maily řešitelů v osnově (vč. vnořených), bez duplicit — na kartu potvrzení
function vlastniciStromu(items, out) {
  out = out || [];
  for (const i of (Array.isArray(items) ? items : [])) { if (i && i.owner && !out.includes(String(i.owner))) out.push(String(i.owner)); vlastniciStromu(i && i.children, out); }
  return out;
}
// Komu přidělení kroku otevře projekt: zápis přes v1 volá autoShareAssignees (přístup „work“ pro řešitele, který
// k mapě ještě nemá edit/work, není vlastník ani autor a není externí kontakt; jen když autor smí sdílet).
// Karta to musí říct předem (fáze D plánu AI funkcí: „přidělení kolegovi v soukromém projektu ho nasdílí“).
// mapRef prázdný = nová mapa (create_project) — tu dostanou všichni přiřazení kromě autora.
function sdiliSePridelenim(app, auth, mapRef) { // → the project a new assignee is let into, or null
  try {
    const { map } = require(`${__hooks}/helpers.js`).v1ReadableMap(app, mapaId(app, auth, mapRef), auth);
    // týmovou mapu členové vidí už teď — řádek sdílení, který autoShareAssignees přidá, přístup nemění
    return map.getString("team_access") === "" && require(`${__hooks}/helpers.js`).mapShareAdminAccess(app, map, auth) ? map : null;
  } catch (err) { return null; }
}
function komuSeNasdili(app, auth, mapRef, emails) {
  const H = require(`${__hooks}/helpers.js`);
  const ja = auth.email();
  const lide = [];
  for (const e of emails || []) { const x = String(e || "").trim(); if (x.includes("@") && x !== ja && !H.isExternalOwner(x) && lide.indexOf(x) < 0) lide.push(x); }
  if (!lide.length || !mapRef) return lide;
  try {
    const map = sdiliSePridelenim(app, auth, mapRef);
    if (!map) return [];
    let vlastnik = map.getString("owner_email");
    if (!vlastnik) { try { vlastnik = app.findRecordById("users", map.getString("owner")).getString("email"); } catch (err) { vlastnik = ""; } }
    const edit = H.jsonList(map, "shared_with_edit"); const work = H.jsonList(map, "shared_with_work");
    return lide.filter((x) => x !== vlastnik && edit.indexOf(x) < 0 && work.indexOf(x) < 0);
  } catch (err) { return []; }
}
// A person on a card by name, as the people list shows them (name, then full name — lib/memberLabel.js); an external
// contact by its name from the directory when the caller may see it. The e-mail only for someone without a name or
// outside the instance. The card said "assigned: lucie@…, eva@…, petr@…" while the user had said Lucie, Eva, Petr
// (18. 12. 2026). One member list per resolver; make one per card or turn.
//   jm(x)          the name — with the e-mail when the name alone would not say who (two members share it, or it looks
//                  like an e-mail itself)
//   jm.bare(x)     the name and nothing else: right before a sentence that gives the e-mail
//   jm.sEmailem(x) always both: where somebody gets ACCESS to a private project
//   jm.mailFirst(x) "e-mail (name)": where the Czech sentence needs another case than the nominative
function jmenaLidi(app, auth) {
  const H = require(`${__hooks}/helpers.js`);
  let clenove = null;
  const sameName = {}; // how many members go by the name
  const ext = {};
  const bare = (x) => {
    const e = String(x || "").trim();
    if (!e.includes("@")) return e;
    const k = e.toLowerCase();
    if (H.isExternalOwner(k)) {
      if (ext[k] === undefined) {
        let n = "";
        try {
          const c = app.findRecordById("external_contacts", H.extContactId(k));
          if (!c.getBool("private") || c.getString("owner") === auth.id) n = ocisti(c.getString("name"), 120);
        } catch (err) { n = ""; }
        ext[k] = n || e;
      }
      return ext[k];
    }
    if (!clenove) {
      clenove = {};
      try {
        for (const m of H.memberRows(app)) {
          if (!m.email) continue;
          const name = clenove[String(m.email).toLowerCase()] = ocisti(m.name || m.full_name, 120);
          sameName[norm(name)] = (sameName[norm(name)] || 0) + 1;
        }
      } catch (err) { /* names are a bonus */ }
    }
    return clenove[k] || e;
  };
  const both = (x, put) => { const e = String(x || "").trim(); const n = bare(e); return n === e || H.isExternalOwner(e) ? n : put(n, e); };
  const jm = (x) => both(x, (n, e) => (sameName[norm(n)] > 1 || n.includes("@") ? `${n} (${e})` : n));
  jm.bare = bare;
  jm.sEmailem = (x) => both(x, (n, e) => `${n} (${e})`);
  jm.mailFirst = (x) => both(x, (n, e) => `${e} (${n})`);
  return jm;
}
const vetaNasdileni = (cs, kdo) => (!kdo.length ? "" : cs
  ? ` (${kdo.join(", ")} tím ${kdo.length === 1 ? "dostane" : "dostanou"} přístup k projektu)`
  : ` (this gives ${kdo.join(", ")} access to the project)`);

function bajtu(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1; else if (c < 0x800) n += 2; else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++; } else n += 3;
  }
  return n;
}
// The proposals that wait for a Yes have 20 kB together (ai_chats.pending); a rewrite longer than this would take the message of
// the user down with it. The card is asked for by what the whole conversation has read, so a new message in it does not help.
// instead = what the model can do about it
const tooLongForCard = (args, instead) => (bajtu(JSON.stringify(args)) > 12000 ? `Error: this rewrite is too long for a confirmation card, and this conversation needs one (there is an attachment in it, or something other people can write). Nothing was changed. ${instead} or tell the user to ask for the rewrite in a new conversation.` : "");

module.exports = { quotedName, bajtu, tooLongForCard, numberAgainstTitle, emojiZNazvu, klicKroku, MAX_ZN, RE_CISLO_PROJEKTU, MAX_MAP_ZAZNAMU, V1_BASE, ocisti, cleanArgs, jmenaLidi, sdiliSePridelenim, komuSeNasdili, vetaNasdileni, vlastniciStromu, dnes, dosad, TREE_ITEM, bezDiakritiky, zaznamyMap, mapyUzivatele, projectNodes, napadyUzivatele, sDocasnymKlicem, chybaV1, norm, findRule, findTemplate, findMember, memberError, projectNumber, mapError, severalProjects, stepsOf, mapSteps, projectStep, findIdea, napadPodleId, napadyProSmazani, napadZaznam, mapaId, titulMapy, titulUzlu, pravidloId, sablonaDto, pripominkyUzlu, uzelId, napadNaPolozku, bezId, pravaMapy, chybaPrav, MESICE_EN, uvoz, datumKratce, ymdLocal, posunDatum, kontrolyZapisu, pojmenovani, whichProject, ikonaPodleNazvu, doplnIkony };
