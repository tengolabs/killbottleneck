// Dokumenty asistenta (30. 9. 2026) — poznámky, koncepty e-mailů a sumáře v panelu
// vedle chatu (jako plán/artefakt v Claude). Rozhodnutí Richarda 30. 9.:
//  · SOUKROMÉ: dokument vidí a mění jen jeho vlastník (cizí id = 404, ne 403).
//  · E-mail je jen koncept (Kopírovat / Otevřít v poště) — nic se neodesílá.
//  · Uživatel upravuje v panelu; asistent přepíše na požádání (update_document).
//  · Každá změna si nechá předchozí verzi (`predchozi`) → „Vrátit předchozí verzi“.
// Zakládá je JEN asistent (draft_text v chat.js); panel (routy /chat/dokument*) je upravuje,
// vrací a maže (Richard 1. 10. 2026: ruční poznámky by se tloukly se zásobníkem nápadů).
// Samostatný modul, ať chat.js nebobtná a routy i nástroje mají jedny stropy a jednu
// kontrolu vlastníka.
//
// ⚠️ PocketBase JSVM: require() uvnitř funkcí (moduly se nevidí navzájem).

const MAX_TEXT = 20000;
const MAX_TITLE = 200;
const MAX_TO = 500;
const MAX_SUBJECT = 300;
// na uživatele; nad strop se nic tiše nemaže — model i uživatel dostanou hlášku. Strop = kolik
// panel ukáže a asistent dohledá podle názvu (checkup 1. 10.: 500 slibovalo víc, než šlo vidět)
const MAX_DOKUMENTU = 200;
const MAX_SEZNAM = MAX_DOKUMENTU;
const NAHLED = 160;
// kancelář (14. 10. 2026): presentation = osnova snímků (# titul, ## snímek, - odrážky, > poznámky řečníka),
// card = přání / pozvánka / plakát / diplom; co je mimo text (šablona, barva, datum, místo, odkaz…), nese `meta`
const DRUHY = ["note", "email", "summary", "meeting", "call", "other", "presentation", "card"];
const MAX_META = 4000;
const SABLONY = ["greeting", "invitation", "poster", "certificate"];
const META_RADKY = { template: 20, color: 7, subtitle: 200, date: 60, place: 200, link: 300, signature: 120, audience: 120, lang: 2, author: 120 };
// filtr v panelu: Poznámky = vše kromě e-mailů a sumářů (body k poradě/telefonátu jsou poznámky)
const SKUPINY = {
  poznamky: ["note", "meeting", "call", "other"],
  emaily: ["email"],
  sumare: ["summary"],
  kancelar: ["presentation", "card"],
};

function chybaS(status, klic, params) {
  const e = new Error(klic);
  e.status = status;
  e.klic = klic;
  e.params = params || {};
  return e;
}
function ocisti(s, max) {
  return String(s == null ? "" : s).replace(/\u0000/g, "").slice(0, max);
}
// jednořádková pole (název, adresát, předmět): bez CR/LF — jdou do mailto a do hlaviček pošty
function radek(s, max) {
  return ocisti(s, max * 2).replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
function norm(s) { return require(`${__hooks}/helpers.js`).normText(s); }
// `meta` od modelu i z panelu: jen známé klíče, jednořádkové, se stropy; šablona z whitelistu, barva #rrggbb,
// odkaz jen http(s) (jde do QR kódu a na tlačítko — javascript: apod. nesmí projít). Vrací {} nebo objekt.
function ocistiMeta(m) {
  if (!m || typeof m !== "object" || Array.isArray(m)) return {};
  const out = {};
  for (const k of Object.keys(META_RADKY)) {
    if (m[k] == null || m[k] === "") continue;
    let v = radek(m[k], META_RADKY[k]);
    if (k === "template" && !SABLONY.includes(v)) continue;
    if (k === "color" && !/^#[0-9a-fA-F]{6}$/.test(v)) continue;
    if (k === "link" && !/^https?:\/\/\S+$/i.test(v)) continue;
    if (k === "lang" && v !== "cs" && v !== "en") continue;
    if (v) out[k] = v;
  }
  if (m.logo === false) out.logo = false; // výchozí = s logem organizace; jen výslovné vypnutí se ukládá
  // obrázky Kanceláře (3. 11. 2026): [{slot, id}] — slot "" = titulní / jediný obrázek, jinak nadpis snímku; vlastníka hlídá uloz
  if (Array.isArray(m.images)) {
    const imgs = [];
    for (const x of m.images) {
      if (imgs.length >= require(`${__hooks}/obrazky.js`).MAX_OBRAZKU_DOKUMENTU || !x || typeof x !== "object") continue;
      const id = String(x.id || ""), slot = radek(x.slot, MAX_TITLE);
      if (/^[a-z0-9]{15}$/.test(id) && !imgs.some((i) => i.slot === slot)) imgs.push({ slot: slot, id: id });
    }
    if (imgs.length) out.images = imgs;
  }
  return JSON.stringify(out).length > MAX_META ? {} : out;
}
function jsonPole(rec, pole) {
  const { jsonVal } = require(`${__hooks}/helpers.js`);
  return jsonVal(rec, pole, null);
}

// Název, když ho model ani uživatel nedal: první neprázdný řádek textu.
function nazevZTextu(text) {
  const r = String(text || "").split("\n").map((x) => x.replace(/^[#\s\-–•*]+/, "").trim()).find(Boolean) || "";
  return r.slice(0, 80);
}

// E-mail od modelu často nese „Předmět: …“ na prvním řádku textu (dřívější prompt to tak chtěl).
// Když předmět nepřišel zvlášť, vytáhnout ho — do pošty jde předmět i tělo odděleně.
function rozdelPredmet(text) {
  const m = String(text || "").match(/^\s*(?:předmět|predmet|subject)\s*:\s*(.+)\n+/i);
  if (!m) return { subject: "", text: String(text || "") };
  return { subject: m[1].trim(), text: String(text).slice(m[0].length) };
}

function dto(rec, cely) {
  const text = rec.getString("text");
  const out = {
    id: rec.id,
    kind: rec.getString("kind"),
    title: rec.getString("title"),
    email_to: rec.getString("email_to"),
    email_subject: rec.getString("email_subject"),
    map: rec.getString("map"),
    chat: rec.getString("chat"),
    ma_predchozi: !!jsonPole(rec, "predchozi"),
    meta: jsonPole(rec, "meta", null) || {},
    created: rec.getString("created"),
    updated: rec.getString("updated"),
  };
  if (cely && out.meta.images) out.obrazky = require(`${__hooks}/obrazky.js`).obrazkyDokumentu($app, rec.getString("user"), out.meta.images);
  if (cely) out.text = text;
  else out.nahled = text.replace(/\s+/g, " ").trim().slice(0, NAHLED);
  return out;
}

// Zástupný text místo obsahu („placeholder“, „…“, „TODO“, „[text]“) — celý text je jen tohle.
const ZASTUPNY = /^[\[(<{"„]?\s*(placeholder|todo|tbd|tba|lorem ipsum.*|x{3,}|\.{2,}|…|text|zde text|sem text|text here|your text|obsah|content|draft|koncept)\s*[\])>}"“]?[.!]?$/i;
function jeZastupny(text) {
  const t = String(text || "").trim();
  return !t || ZASTUPNY.test(t);
}

// Název projektu, ke kterému dokument patří (pole `map`) — pro odkaz „Otevřít projekt“ v panelu
// (Richard 1. 10. 2026: ze sumáře kliknout na mapu jako v asistentovi). Jen mapy, které uživatel
// pořád VIDÍ: smazaná nebo odebraná mapa = bez odkazu (a bez prozrazení názvu). Jedno čtení na mapu.
function sProjekty(app, auth, dtos) {
  const { v1ReadableMap } = require(`${__hooks}/helpers.js`);
  const nazvy = {};
  for (const d of dtos) {
    if (!d.map || d.map in nazvy) continue;
    const r = v1ReadableMap(app, d.map, auth);
    nazvy[d.map] = r ? r.map.getString("title") : "";
  }
  for (const d of dtos) {
    d.map_title = d.map ? nazvy[d.map] || "" : "";
    if (d.map && !d.map_title) d.map = ""; // nedostupná mapa → žádný odkaz
  }
  return dtos;
}

// Projects the user's documents belong to, for the panel's project filter (23 Nov 2026):
// { projects: [{ id, title, count }] sorted by title, none: count without a project }.
// Only maps the user can still read are offered — like sProjekty, an unreadable map is not revealed
// (its documents stay visible under "All projects", without a project link).
// `current` = the project the panel filters by: offered even with no documents yet (opened inside a fresh project),
// if the user can read it.
function projects(app, auth, current) {
  const { v1ReadableMap } = require(`${__hooks}/helpers.js`);
  let rows = [];
  try { rows = app.findRecordsByFilter("ai_documents", "user = {:u}", "-updated", MAX_SEZNAM, 0, { u: auth.id }); } catch (err) { rows = []; }
  const counts = {};
  let none = 0;
  for (const r of rows) {
    const m = r.getString("map");
    if (!m) { none++; continue; }
    counts[m] = (counts[m] || 0) + 1;
  }
  const out = [];
  for (const id of Object.keys(counts)) {
    const r = v1ReadableMap(app, id, auth);
    if (r) out.push({ id: id, title: r.map.getString("title"), count: counts[id] });
  }
  const cur = String(current || "");
  if (cur && cur !== "-" && !counts[cur] && /^[a-z0-9]{1,40}$/.test(cur)) {
    const r = v1ReadableMap(app, cur, auth);
    if (r) out.push({ id: cur, title: r.map.getString("title"), count: 0 });
  }
  out.sort((a, b) => String(a.title).localeCompare(String(b.title)));
  return { projects: out, none: none };
}

// dokument uživatele podle id; cizí nebo neexistující → null
function najdi(app, userId, id) {
  if (!id) return null;
  let rec;
  try { rec = app.findRecordById("ai_documents", String(id)); } catch (err) { return null; }
  return rec.getString("user") === userId ? rec : null;
}

function seznam(app, userId, opt) {
  const o = opt || {};
  const params = { u: userId };
  let filtr = "user = {:u}";
  const druhy = SKUPINY[o.skupina] || null;
  if (druhy) {
    filtr += " && (" + druhy.map((d, i) => { params["k" + i] = d; return `kind = {:k${i}}`; }).join(" || ") + ")";
  }
  const q = String(o.q || "").trim().slice(0, 100);
  if (q) { params.q = q; filtr += " && (title ~ {:q} || text ~ {:q} || email_to ~ {:q} || email_subject ~ {:q})"; }
  // project filter (23 Nov 2026): "" = all, "-" = documents without a project, otherwise a map id.
  // A malformed id matches nothing (an empty list, not every document).
  const map = String(o.map || "").trim();
  if (map === "-") filtr += " && map = ''";
  else if (map) {
    if (!/^[a-z0-9]{1,40}$/.test(map)) return [];
    params.m = map; filtr += " && map = {:m}";
  }
  const limit = Math.max(1, Math.min(MAX_SEZNAM, parseInt(o.limit, 10) || MAX_SEZNAM));
  try {
    return app.findRecordsByFilter("ai_documents", filtr, "-updated", limit, 0, params);
  } catch (err) { return []; }
}

// Odkaz od modelu: id NEBO název (modely si id pletou — viz chat.js bezId); nejednoznačné → null a chybaOdkazu je vypíše
// `presne` = jen id nebo přesný název (bez ohledu na velikost písmen a diakritiku) — pro PŘEPIS:
// podřetězec by mohl potichu trefit jiný dokument (checkup 1. 10.: karta ukazovala jiný název)
const JMENA = () => require(`${__hooks}/names.js`);
const startOf = (rec) => rec.getString("text");
const podleOdkazu = (app, userId, ref, presne) => JMENA().findText({ najdi, seznam }, app, userId, ref, presne).rec;
const chybaOdkazu = (app, userId, ref, presne) => JMENA().textError({ najdi, seznam, startOf }, "documents", app, userId, ref, presne); // why there is none: a sentence for the model

function snimek(rec) {
  return { title: rec.getString("title"), text: rec.getString("text"), email_to: rec.getString("email_to"), email_subject: rec.getString("email_subject"), meta: jsonPole(rec, "meta", null) || {} };
}

// What the assistant hears for a text that does not fit: it is refused, never cut ("" = it fits).
const textTooLong = (text) => (text.length > MAX_TEXT ? `Error: a document holds at most ${MAX_TEXT} characters and this text has ${text.length} — nothing was saved. Shorten it, or write it as two documents.` : "");

// Nový dokument nebo změna existujícího. `data` = {kind, title, text, email_to, email_subject, map, meta};
// u změny se mění jen pole, která přišla (undefined = beze změny). Vrací záznam.
function uloz(app, userId, data, opt) {
  const o = opt || {};
  const d = data || {};
  for (const [k, max] of [["text", MAX_TEXT], ["title", MAX_TITLE], ["email_to", MAX_TO], ["email_subject", MAX_SUBJECT]]) {
    if (d[k] != null && String(d[k]).length > max) throw chybaS(400, "err.docTooLong", { max: max });
  }
  let rec = null;
  if (o.id) {
    rec = najdi(app, userId, o.id);
    if (!rec) throw chybaS(404, "err.docNotFound");
  }
  if (!rec) {
    const text = ocisti(d.text, MAX_TEXT);
    if (!text.trim() && !String(d.title || "").trim()) throw chybaS(400, "err.docEmpty");
    let pocet = 0;
    try { pocet = app.countRecords("ai_documents", $dbx.hashExp({ user: userId })); } catch (err) { pocet = 0; }
    if (pocet >= MAX_DOKUMENTU) throw chybaS(400, "err.docLimit", { max: MAX_DOKUMENTU });
    rec = new Record(app.findCollectionByNameOrId("ai_documents"));
    rec.set("user", userId);
    rec.set("kind", DRUHY.includes(d.kind) ? d.kind : "note");
    rec.set("title", radek(d.title, MAX_TITLE) || nazevZTextu(text) || "—");
    rec.set("text", text);
    rec.set("email_to", radek(d.email_to, MAX_TO));
    rec.set("email_subject", radek(d.email_subject, MAX_SUBJECT));
    rec.set("map", ocisti(d.map, 40));
    rec.set("chat", ocisti(o.chat, 40));
    rec.set("meta", metaVlastnika(app, userId, ocistiMeta(d.meta)));
    app.save(rec);
    return rec;
  }
  const pred = snimek(rec);
  const nove = {
    title: d.title != null ? (radek(d.title, MAX_TITLE) || pred.title) : pred.title,
    text: d.text != null ? ocisti(d.text, MAX_TEXT) : pred.text,
    email_to: d.email_to != null ? radek(d.email_to, MAX_TO) : pred.email_to,
    email_subject: d.email_subject != null ? radek(d.email_subject, MAX_SUBJECT) : pred.email_subject,
    // meta se mění CELÁ (panel i model posílají celý objekt), ne po klíčích — jinak by nešlo šablonu či odkaz zrušit
    meta: d.meta != null ? metaVlastnika(app, userId, ocistiMeta(d.meta)) : pred.meta,
  };
  // meta bez klíče images (update_document od modelu, starý klient) obrázky NEmaže — maže je jen výslovné pole z panelu
  if (d.meta != null && !Array.isArray(d.meta.images) && pred.meta && pred.meta.images) nove.meta = { ...nove.meta, images: pred.meta.images };
  if (!nove.text.trim() && !nove.title.trim()) throw chybaS(400, "err.docEmpty");
  const zmena = Object.keys(nove).some((k) => (k === "meta" ? JSON.stringify(nove.meta) !== JSON.stringify(pred.meta) : nove[k] !== pred[k]));
  if (!zmena) return rec; // uložení beze změny nesmí přepsat předchozí verzi sama sebou
  // o.predchozi: "zachovat" = druhá změna v TÉMŽ tahu asistenta nepřepíše verzi ze začátku tahu
  // (checkup 1. 10.: dvojí přepis vloženým pokynem by originál smazal nevratně);
  // "smazat" = dvojník konceptu v tahu (první verzi model sám nahradil, nemá co vracet)
  if (o.predchozi === "smazat") rec.set("predchozi", null);
  else if (o.predchozi !== "zachovat") rec.set("predchozi", pred);
  for (const k of Object.keys(nove)) rec.set(k, nove[k]);
  if (d.kind != null && DRUHY.includes(d.kind)) rec.set("kind", d.kind);
  if (o.mapa) rec.set("map", ocisti(d.map, 40)); // jen asistent (draft_text dvojník), routa map nepřijímá
  app.save(rec);
  return rec;
}

// „Vrátit předchozí verzi“: prohodí aktuální a předchozí → druhé kliknutí vrátí zpět
function vratit(app, userId, id) {
  const rec = najdi(app, userId, id);
  if (!rec) throw chybaS(404, "err.docNotFound");
  const pred = jsonPole(rec, "predchozi");
  if (!pred || typeof pred !== "object") throw chybaS(400, "err.docNoPrevious");
  const ted = snimek(rec);
  for (const k of ["title", "text", "email_to", "email_subject"]) rec.set(k, String(pred[k] == null ? "" : pred[k]));
  rec.set("meta", ocistiMeta(pred.meta)); // starší verze bez meta → {}
  rec.set("predchozi", ted);
  app.save(rec);
  return rec;
}

function smazat(app, userId, id) {
  const rec = najdi(app, userId, id);
  if (!rec) throw chybaS(404, "err.docNotFound");
  const pred = jsonPole(rec, "predchozi");
  const ids = obrazkyIds(jsonPole(rec, "meta")).concat(obrazkyIds(pred && pred.meta));
  app.delete(rec);
  if (ids.length) require(`${__hooks}/obrazky.js`).smazObrazky(app, userId, ids); // obrázky Kanceláře patří jen dokumentu
}
// Panel Dokumentů (3. 11. 2026): uživatel přidá nebo vymění obrázek prezentace / přání svým popisem (i česky).
// Vrací { rec, obrazek } — obrázek je jen zadaný (stav „ceka“); nakreslí ho panel přes /chat/obrazek/vytvorit
// (tam brzda, kredity a log jako u každého obrázku). Předchozí verze dokumentu si nechá i původní obrázek.
function pridejObrazek(app, userId, id, slot, prompt) {
  const O = require(`${__hooks}/obrazky.js`);
  const rec = najdi(app, userId, id);
  if (!rec) throw chybaS(404, "err.docNotFound");
  if (!O.dostupne(app)) throw chybaS(404, "err.imagesOff");
  const meta = jsonPole(rec, "meta") || {};
  const kind = rec.getString("kind");
  if ((kind !== "presentation" && kind !== "card") || O.BEZ_OBRAZKU.includes(meta.template)) throw chybaS(400, "err.docImageKind");
  let s = "";
  if (kind === "presentation" && slot) {
    const { overOsnovu } = require(`${__hooks}/chat-kancelar.js`);
    const os = overOsnovu(rec.getString("text"));
    s = ((os.snimky || []).find((x) => norm(x.nadpis) === norm(slot)) || {}).nadpis || "";
    if (!s) throw chybaS(400, "err.docImageSlot");
  }
  const imgs = (Array.isArray(meta.images) ? meta.images : []).filter((x) => x && x.slot !== s);
  if (imgs.length >= O.MAX_OBRAZKU_DOKUMENTU) throw chybaS(400, "err.docImageMax", { max: O.MAX_OBRAZKU_DOKUMENTU });
  const obr = O.zalozProDokument(app, userId, { prompt: prompt, title: s || rec.getString("title"), kind: kind, template: meta.template || "" }, { chat: rec.getString("chat") });
  const nova = s ? imgs.concat([{ slot: s, id: obr.id }]) : [{ slot: "", id: obr.id }].concat(imgs);
  return { rec: uloz(app, userId, { meta: { ...meta, images: nova } }, { id: id }), obrazek: obr };
}
function obrazkyIds(meta) { return meta && Array.isArray(meta.images) ? meta.images.map((x) => x && x.id).filter(Boolean) : []; }
// meta.images jen s obrázky vlastníka (cizí id z panelu nebo od modelu vypadne)
function metaVlastnika(app, userId, meta) {
  if (!meta.images) return meta;
  const imgs = require(`${__hooks}/obrazky.js`).vlastniObrazky(app, userId, meta.images);
  const out = { ...meta };
  if (imgs.length) out.images = imgs; else delete out.images;
  return out;
}

// dokumenty vzniklé v novém rozhovoru dřív, než měl rozhovor id (chatRun ukládá až na konci)
function doplnChat(app, ids, chatId) {
  for (const id of ids || []) {
    try {
      const rec = app.findRecordById("ai_documents", id);
      if (!rec.getString("chat")) { rec.set("chat", chatId); app.save(rec); }
    } catch (err) { /* smazaný mezitím — nevadí */ }
  }
}

// The second model failed and the first one repeats the turn → what the second one did to documents is put back,
// otherwise the first one would found the same draft again (two same documents).
function vratitTah(app, zmeny) {
  for (const z of (zmeny || []).slice().reverse()) {
    try {
      const rec = app.findRecordById("ai_documents", z.id);
      if (z.novy) { app.delete(rec); continue; }
      for (const k of ["title", "text", "email_to", "email_subject"]) rec.set(k, z.pred[k]);
      if (z.pred.meta != null) rec.set("meta", ocistiMeta(z.pred.meta));
      rec.set("predchozi", z.predPredchozi);
      app.save(rec);
    } catch (err) { /* nic k vrácení */ }
  }
}

// chyba z uloz/vratit/smazat → JSON odpověď v jazyce uživatele; cizí výjimka letí dál (500)
function odpovedChyby(e, err) {
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  if (err && err.klic) return e.json(err.status || 400, { error: t(userLang(e.auth), err.klic, err.params || {}) });
  throw err;
}

// ---------- nástroje asistenta ----------
const DRUH_TEXT = { note: "note", email: "e-mail", summary: "summary", meeting: "meeting points", call: "call points", other: "text", presentation: "presentation outline", card: "greeting card / invitation" };

function nastrojSeznam(app, userId) {
  const rows = seznam(app, userId, { limit: 30 });
  if (!rows.length) return "The user has no documents yet.";
  const which = JMENA().tellApart({ startOf }, rows);
  return rows.map((r) => `• ${r.getString("title")} (${DRUH_TEXT[r.getString("kind")] || "text"}, updated ${r.getString("updated").slice(0, 10)}${which(r)})`).join("\n");
}
function nastrojCteni(app, userId, ref) {
  const rec = podleOdkazu(app, userId, ref);
  if (!rec) return chybaOdkazu(app, userId, ref);
  const hlavicka = [`Title: ${rec.getString("title")}`, `Kind: ${DRUH_TEXT[rec.getString("kind")] || "text"}`];
  if (rec.getString("email_to")) hlavicka.push(`To: ${rec.getString("email_to")}`);
  if (rec.getString("email_subject")) hlavicka.push(`Subject: ${rec.getString("email_subject")}`);
  const meta = jsonPole(rec, "meta", null) || {};
  for (const k of ["template", "subtitle", "audience", "date", "place", "link", "signature"]) if (meta[k]) hlavicka.push(`${k[0].toUpperCase() + k.slice(1)}: ${meta[k]}`);
  return hlavicka.join("\n") + "\n\n" + rec.getString("text");
}

module.exports = {
  textTooLong, MAX_TEXT, MAX_TITLE, MAX_DOKUMENTU, MAX_META, DRUHY, SKUPINY, SABLONY, ocistiMeta,
  dto, sProjekty, projects, najdi, seznam, startOf, podleOdkazu, chybaOdkazu, uloz, vratit, smazat, pridejObrazek, doplnChat, vratitTah, snimek,
  rozdelPredmet, nazevZTextu, odpovedChyby, jeZastupny, norm, radek, nastrojSeznam, nastrojCteni,
};
