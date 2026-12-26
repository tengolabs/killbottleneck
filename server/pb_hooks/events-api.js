// Jádro UDÁLOSTÍ (events) a PŘIPOMÍNEK K UZLŮM (node_reminders) — JEDNO pro
// session routy (/events*, /node-reminders*), v1 API (/v1/events*,
// /v1/maps/{id}/nodes/{nodeId}/reminders*) i asistenta (přes v1 dočasným klíčem).
// Vzor rules-api.js: každá funkce vrací { status, body } — routa jen
// `e.json(r.status, r.body)`. Autentizaci řeší volající, sem přijde hotový
// uživatel (Record z users — session e.auth nebo vlastník API klíče).
//
// Model (19. 9. 2026, migrace 1789820000): událost = osobní položka kalendáře
// s časem, NENÍ úkol a nikdy se nesype do mapy. Připomínka k uzlu je per-user,
// RELATIVNÍ k termínu (offset_days + time) a termín NIKDY nemění.
// Čas = lokální čas instance (env TZ), řetězce YYYY-MM-DD + HH:MM.
//
// ⚠️ PocketBase JSVM: soubor se načítá přes require() uvnitř handlerů.

//
// TÝMOVÝ KALENDÁŘ (14. 10. 2026, migrace 1792001003): událost může ležet ve
// SDÍLENÉM kalendáři (`calendar`: firemní / zasedačka / nepřítomnosti) — pak ji
// vidí každý člen instance. Konec (`end_day`, `end_time`) dává dovolené rozsah dní
// a rezervaci místnosti délku. Práva drží JEDINÁ funkce pravaUdalosti: osobní
// událost mění jen autor; sdílenou autor + správce/manažer; nepřítomnost i ten,
// koho se týká. Zdroj (resource) odmítá překryv (najdiKolizi → 409 + next_free).

const EVENT_FIELDS = ["title", "day", "time", "note", "participants", "remind", "remind_before_min", "calendar", "end_day", "end_time", "place"];
const CALENDAR_FIELDS = ["name", "kind", "color", "description", "write_access", "needs_approval", "archived", "visibility", "members"];
const CALENDAR_KINDS = ["shared", "resource", "absence"];
const NODE_REMINDER_FIELDS = ["offset_days", "time"];
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const MAX_PARTICIPANTS = 50;
const MAX_REMIND_MIN = 10080; // týden
const DEFAULT_REMIND_MIN = 30;
const DEFAULT_RESOURCE_MIN = 60; // rezervace bez konce = hodina
const MAX_OFFSET_DAYS = 30;
const MAX_CALENDARS = 100;
// strop výpisu událostí v okně (dřív 1000: zasedačka 3×/den + firemní + nepřítomnosti by za rok tiše schovaly nejbližší budoucí)
const MAX_EVENTS_LIST = 3000;
const RESOURCE_DAY_END = "20:00"; // do kdy hledat náhradní volný čas téhož dne
// více událostí najednou (z pozvánky / rozpisu, 22. 10. 2026): „každé úterý celé pololetí“ = ~20 výskytů
const MAX_EVENTS_BATCH = 30;

// platný kalendářní den (regex pustí 2026-13-45)
function validDay(s) {
  if (!DAY_RE.test(String(s || ""))) return false;
  const [y, m, d] = String(s).split("-").map(Number);
  const x = new Date(Date.UTC(y, m - 1, d)); // UTC: local midnight is missing on the day DST starts at 00:00 (Chile, Cuba…) and the day came out "invalid"
  return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d;
}

// den + n dní (záporné = zpět)
function dayPlusDays(day, n) {
  return require(`${__hooks}/helpers.js`).dayMinusDays(day, -Number(n || 0));
}
// rozdíl dnů b − a pro řetězce YYYY-MM-DD
function dayDiff(a, b) {
  const p = (s) => { const [y, m, d] = String(s).split("-").map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((p(b) - p(a)) / 86400000);
}

// ---------- sdílené kalendáře ----------

// Who sees a calendar (Richard, 15 Oct 2026: "like our projects"): all = the whole team; members = only the chosen people
// and the creator — like a private project, not even an administrator who is not one of them.
// user = the user's Record; without it = no filter (the server itself).
function kalendarViditelny(user, cal) {
  if (!cal) return true;
  if (!user) return true;
  if (cal.getString("visibility") !== "members") return true;
  if (cal.getString("created_by") === user.id) return true;
  return (cal.get("members") || []).indexOf(user.id) >= 0;
}

// všechny kalendáře instance jedním dotazem: mapa id → záznam (max 100 na instanci);
// s `user` jen ty, které smí vidět
function kalendareMapa(app, user) {
  const out = {};
  let rows = [];
  try { rows = app.findRecordsByFilter("calendars", "id != ''", "name", MAX_CALENDARS + 1, 0); } catch (err) { rows = []; }
  for (const r of rows) if (!user || kalendarViditelny(user, r)) out[r.id] = r;
  return out;
}

// kalendář podle id NEBO názvu (names.js) — asistent i MCP posílají název.
// opts.jenId = jen přesné id (routa save); opts.user = jen kalendáře, které uživatel vidí. Nic/nejednoznačné = null.
function kalendarZaznam(app, ref, opts) {
  const id = String(ref || "").trim();
  if (!id) return null;
  const user = opts && opts.user;
  try { const r = app.findRecordById("calendars", id); if (r) return kalendarViditelny(user, r) ? r : null; } catch (err) { /* není id */ }
  if (opts && opts.jenId) return null;
  return require(`${__hooks}/names.js`).findByName(Object.values(kalendareMapa(app, user)), id, (r) => r.getString("name"), { exact: !!(opts && opts.presne) }).rec;
}

function jeSpravce(user) {
  return require(`${__hooks}/helpers.js`).jeAdminNeboManazer(user);
}

// archivovaný kalendář je jen pro čtení: nové události (smiZapisovat) i úprava a smazání existujících
// (saveEvent, deleteEvent, deleteSeries — do 4. 11. 2026 podle id procházely, S5-09) → 400; odarchivace to vrátí
function chybaArchivu(cal, lang) {
  const { t } = require(`${__hooks}/i18n.js`);
  return { status: 400, body: { error: t(lang, "err.calendarArchived", { name: cal.getString("name") }) } };
}

// smí uživatel do kalendáře ZAPISOVAT nové události? ({ ok } nebo { error: {status, body} })
function smiZapisovat(user, cal, lang) {
  const { t } = require(`${__hooks}/i18n.js`);
  const name = cal.getString("name");
  if (cal.getBool("archived")) return { error: chybaArchivu(cal, lang) };
  if (cal.getString("write_access") === "admins" && !jeSpravce(user)) return { error: { status: 403, body: { error: t(lang, "err.calendarWriteDenied", { name: name }) } } };
  return { ok: true };
}

// JEDINÝ zdroj práv k události. cal = záznam kalendáře nebo null (osobní).
//   vidi: autor, účastník, nebo kdokoli u události ve sdíleném kalendáři (jako RLS)
//   meni: autor; u sdíleného kalendáře i správce/manažer; u nepřítomnosti i ten, koho se týká
function pravaUdalosti(user, rec, cal) {
  const parts = rec.get("participants") || [];
  const autor = rec.getString("owner") === user.id;
  const ucastnik = parts.indexOf(user.id) >= 0;
  const vidi = autor || ucastnik || (!!cal && kalendarViditelny(user, cal));
  let meni = autor;
  if (cal && jeSpravce(user)) meni = true;
  if (cal && cal.getString("kind") === "absence" && ucastnik) meni = true;
  // kdo událost nevidí (skrytý kalendář), ji ani nemění — i kdyby ji někdo načetl mimo findEvent
  meni = meni && vidi;
  return { vidi: vidi, meni: meni, autor: autor, ucastnik: ucastnik };
}

function calendarDto(rec, user, app) {
  const archived = rec.getBool("archived");
  const admins = rec.getString("write_access") === "admins";
  const clenove = rec.get("members") || [];
  return {
    id: rec.id,
    name: rec.getString("name"),
    kind: rec.getString("kind"),
    color: rec.getString("color"),
    description: rec.getString("description"),
    visibility: rec.getString("visibility") === "members" ? "members" : "all",
    members: app && clenove.length ? usersByIds(app, clenove).map((u) => u.getString("email")) : [],
    write_access: admins ? "admins" : "all",
    needs_approval: rec.getBool("needs_approval"),
    archived: archived,
    can_write: !archived && (!admins || jeSpravce(user)),
    can_manage: jeSpravce(user),
    events_count: app ? pocetUdalostiKalendare(app, rec.id) : undefined,
    created: rec.getString("created"),
    updated: rec.getString("updated"),
  };
}

function listCalendars(app, user) {
  const rows = Object.values(kalendareMapa(app, user));
  rows.sort((a, b) => a.getString("name").localeCompare(b.getString("name")));
  return { status: 200, body: { calendars: rows.map((r) => calendarDto(r, user, app)) } };
}

// založení (rec = null) nebo úprava — jen admin/manager. Druh se po založení nemění.
function saveCalendar(app, user, rec, info, ctx) {
  const { t } = require(`${__hooks}/i18n.js`);
  const { normText } = require(`${__hooks}/helpers.js`);
  const lang = ctx.lang;
  if (!jeSpravce(user)) return { status: 403, body: { error: t(lang, "err.calendarAdminOnly") } };
  // manažer bez členství kalendář „jen pro vybrané“ nevidí → ani nemění (jako soukromý projekt)
  if (rec && !kalendarViditelny(user, rec)) return { status: 404, body: { error: t(lang, "err.calendarNotFound", { name: rec.getString("name") }) } };
  const creating = !rec;
  const data = {};
  let memberIds = null;
  if (info.visibility !== undefined) {
    const v = String(info.visibility || "all");
    if (v !== "all" && v !== "members") return { status: 400, body: { error: t(lang, "err.calendarVisibility") } };
    data.visibility = v;
  }
  if (info.members !== undefined) {
    if (!Array.isArray(info.members)) return { status: 400, body: { error: t(lang, "err.participantsArray") } };
    if (info.members.length > 200) return { status: 400, body: { error: t(lang, "err.participantsMany", { max: 200 }) } };
    const p = resolveParticipants(app, info.members, user.id, lang, { keepOwner: true });
    if (p.error) return { status: 400, body: { error: p.error } };
    memberIds = p.ids;
    // kdo kalendář zužuje na vybrané, v něm zůstane — správce, který není zakladatel, by si ho jinak sám schoval
    const zakladatel = rec ? rec.getString("created_by") : user.id;
    if (zakladatel !== user.id && memberIds.indexOf(user.id) < 0) memberIds.push(user.id);
  }
  if (info.name !== undefined || creating) {
    const name = String(info.name || "").trim();
    if (!name) return { status: 400, body: { error: t(lang, "err.calendarNameRequired") } };
    if (name.length > 80) return { status: 400, body: { error: t(lang, "err.calendarNameLong") } };
    const n = normText(name);
    const stejny = Object.values(kalendareMapa(app)).find((r) => (!rec || r.id !== rec.id) && normText(r.getString("name")) === n);
    if (stejny) return { status: 400, body: { error: t(lang, "err.calendarNameTaken", { name: stejny.getString("name") }) } };
    data.name = name;
  }
  if (creating) {
    const kind = String(info.kind || "").trim();
    if (CALENDAR_KINDS.indexOf(kind) < 0) return { status: 400, body: { error: t(lang, "err.calendarKind") } };
    data.kind = kind;
  } else if (info.kind !== undefined && String(info.kind) !== rec.getString("kind")) {
    return { status: 400, body: { error: t(lang, "err.calendarKindFixed") } };
  }
  if (info.color !== undefined) {
    const color = String(info.color || "").trim();
    if (color && !COLOR_RE.test(color)) return { status: 400, body: { error: t(lang, "err.calendarColor") } };
    data.color = color;
  }
  if (info.description !== undefined) {
    const d = String(info.description || "");
    if (d.length > 500) return { status: 400, body: { error: t(lang, "err.calendarDescriptionLong") } };
    data.description = d;
  }
  if (info.write_access !== undefined) {
    const w = String(info.write_access || "all");
    if (w !== "all" && w !== "admins") return { status: 400, body: { error: t(lang, "err.calendarWriteAccess") } };
    data.write_access = w;
  }
  if (info.needs_approval !== undefined) data.needs_approval = !!info.needs_approval;
  if (info.archived !== undefined) data.archived = !!info.archived;
  if (creating) {
    if (Object.keys(kalendareMapa(app)).length >= MAX_CALENDARS) return { status: 400, body: { error: t(lang, "err.calendarLimit", { max: MAX_CALENDARS }) } };
    rec = new Record(app.findCollectionByNameOrId("calendars"));
    rec.set("created_by", user.id);
    rec.set("write_access", "all");
    rec.set("color", "");
    rec.set("description", "");
    rec.set("visibility", "all");
  }
  for (const k of Object.keys(data)) rec.set(k, data[k]);
  if (memberIds) rec.set("members", memberIds);
  app.save(rec);
  return { status: 200, body: { calendar: calendarDto(rec, user, app) } };
}

// Smazání kalendáře (Richard 15. 10. 2026: „už ho neumím smazat“): správce/manažer, jen viditelný;
// smaže i VŠECHNY jeho události (dialog počet ukáže a chce potvrzení). Archivace zůstává jako měkká cesta.
function deleteCalendar(app, user, rec, lang) {
  const { t } = require(`${__hooks}/i18n.js`);
  if (!jeSpravce(user)) return { status: 403, body: { error: t(lang, "err.calendarAdminOnly") } };
  if (!kalendarViditelny(user, rec)) return { status: 404, body: { error: t(lang, "err.calendarNotFound", { name: rec.getString("name") }) } };
  // All of its events or nothing (KB-10, external review 14. 12. 2026): at most 5 000 were read, failed deletes were
  // swallowed and the rest — the relation has no cascade — quietly moved into the owner's personal calendar. Now one
  // transaction deletes in batches until none is left, then the calendar; any failure rolls everything back.
  let smazano = 0;
  try {
    app.runInTransaction((tx) => {
      for (;;) {
        const davka = tx.findRecordsByFilter("events", "calendar = {:c}", "", 500, 0, { c: rec.id });
        if (!davka.length) break;
        for (const ev of davka) { tx.delete(ev); smazano++; }
      }
      tx.delete(tx.findRecordById("calendars", rec.id));
    });
  } catch (err) {
    try { app.logger().warn("calendars: delete failed, nothing deleted", "calendar", rec.id, "error", String(err)); } catch (e2) { /* the log is a bonus */ }
    return { status: 409, body: { error: t(lang, "err.calendarDeleteFailed", { name: rec.getString("name") }) } };
  }
  return { status: 200, body: { success: true, events_deleted: smazano } };
}

// Výchozí sdílené kalendáře nové instance (Richard 15. 10. 2026: „když se založí nová
// firma, je nějaký kalendář defaultně?“ → ano): první správce dostane „Firemní“ (shared)
// a „Nepřítomnosti“ (absence) v jazyce své registrace — zasedačku ne, tu každá firma nemá
// (zůstává předvolbou ve Správě organizace). Celý tým vidí, zapisuje každý, schvalování
// vypnuté. Kdo je nechce, archivuje/smaže jedním klikem. Idempotentní: zakládá se jen
// do prázdné kolekce (obnova ze zálohy ani další registrace nic nezdvojí). Vypíná
// KB_UVODNI_MAPA=0 (= „nový účet začíná prázdný“, používají i testy, které zakládají
// „Firemní“ ručně).
const VYCHOZI_KALENDARE = [
  { kind: "shared", color: "#6366f1", name: { cs: "Firemní", en: "Company" } },
  { kind: "absence", color: "#14b8a6", name: { cs: "Nepřítomnosti", en: "Time off" } },
];
function zalozVychoziKalendare(app, user) {
  const { env } = require(`${__hooks}/helpers.js`);
  if ((env("UVODNI_MAPA") || "").trim() === "0") return [];
  if (!user || (user.getString("role") || "") !== "admin") return [];
  if (Object.keys(kalendareMapa(app)).length > 0) return [];
  const { userLang } = require(`${__hooks}/i18n.js`);
  const lang = userLang(user);
  const col = app.findCollectionByNameOrId("calendars");
  const out = [];
  for (const def of VYCHOZI_KALENDARE) {
    const rec = new Record(col);
    rec.set("name", def.name[lang] || def.name.cs);
    rec.set("kind", def.kind);
    rec.set("color", def.color);
    rec.set("write_access", "all");
    rec.set("visibility", "all");
    rec.set("needs_approval", false);
    rec.set("archived", false);
    rec.set("created_by", user.id);
    app.save(rec);
    out.push(rec);
  }
  return out;
}

// kolik událostí kalendář má (pro potvrzení smazání)
function pocetUdalostiKalendare(app, calId) {
  try { return app.countRecords("events", $dbx.hashExp({ calendar: calId })); } catch (err) { return 0; }
}

// kdo je pryč v okně dní (nepřítomnosti, které nečekají na schválení a nebyly
// zamítnuty). Jeden řádek na člověka a událost; řazeno od začátku.
// waiting = the other half: time off that was asked for and nobody has decided yet
function whoIsAway(app, from, to, user, waiting) {
  const kal = kalendareMapa(app, user);
  const absence = Object.keys(kal).filter((id) => kal[id].getString("kind") === "absence" && !kal[id].getBool("archived"));
  if (!absence.length) return [];
  let rows = [];
  // jen kalendáře nepřítomností už v dotazu — rušná zasedačka by jinak do stropu vytlačila dovolené
  const params = { from: from, to: to };
  const kalFiltr = absence.map((id, i) => { params["c" + i] = id; return "calendar = {:c" + i + "}"; }).join(" || ");
  try {
    rows = app.findRecordsByFilter("events",
      "(" + kalFiltr + ') && day <= {:to} && (end_day >= {:from} || day >= {:from})',
      "day,time", MAX_EVENTS_LIST, 0, params);
  } catch (err) { rows = []; }
  rows = rows.filter((r) => (waiting ? r.getString("status") === "requested" : r.getString("status") !== "requested" && r.getString("status") !== "rejected"));
  const ids = new Set();
  for (const r of rows) { ids.add(r.getString("owner")); for (const p of r.get("participants") || []) ids.add(p); }
  const emaily = {};
  const jmenaLidi = {};
  for (const u of usersByIds(app, Array.from(ids))) { emaily[u.id] = u.getString("email"); jmenaLidi[u.id] = String(u.getString("name") || u.getString("full_name") || "").trim(); }
  const out = [];
  for (const r of rows) {
    const away = (r.get("participants") || []).length ? r.get("participants") : [r.getString("owner")];
    for (const uid of away) {
      if (!emaily[uid]) continue;
      out.push({ email: emaily[uid], name: jmenaLidi[uid] || "", from: r.getString("day"), to: r.getString("end_day") || r.getString("day"),
        title: r.getString("title"), calendar: kal[r.getString("calendar")].getString("name"), event_id: r.id });
    }
  }
  out.sort((a, b) => (a.from + a.email).localeCompare(b.from + b.email));
  return out;
}

function listAway(app, q, user) {
  const { addDaysStr } = require(`${__hooks}/helpers.js`);
  const now = new Date();
  const from = validDay(q && q.from) ? String(q.from) : addDaysStr(now, 0);
  const to = validDay(q && q.to) ? String(q.to) : addDaysStr(now, 14);
  return { status: 200, body: { away: whoIsAway(app, from, to, user), from: from, to: to } };
}

// ---------- události ----------

// Validace vstupu (create: rec = null → title+day povinné; update: jen co přišlo).
// Vrací { data } (jen pole, která se mají zapsat) nebo { error }.
// `calendar` projde syrově (id/název), rozřeší ho saveEvent; vztah začátek/konec
// kontroluje checkEventRange nad SLOUČENÝMI hodnotami (update může přijít jen s end_day).
function validateEvent(info, lang, rec) {
  const { t } = require(`${__hooks}/i18n.js`);
  const data = {};
  const creating = !rec;
  if (info.title !== undefined || creating) {
    const title = String(info.title || "").trim();
    if (!title) return { error: t(lang, "err.eventTitleRequired") };
    if (title.length > 200) return { error: t(lang, "err.eventTitleLong") };
    data.title = title;
  }
  if (info.day !== undefined || creating) {
    const day = String(info.day || "").trim();
    if (!validDay(day)) return { error: t(lang, "err.badDay", { value: day.slice(0, 40) }) };
    data.day = day;
  }
  if (info.time !== undefined) {
    const time = String(info.time || "").trim();
    if (time && !TIME_RE.test(time)) return { error: t(lang, "err.badTime", { value: time.slice(0, 40) }) };
    data.time = time;
  }
  if (info.note !== undefined) {
    const note = String(info.note || "");
    if (note.length > 2000) return { error: t(lang, "err.eventNoteLong") };
    data.note = note;
  }
  if (info.place !== undefined) {
    const place = String(info.place || "").trim();
    if (place.length > 200) return { error: t(lang, "err.eventPlaceLong") };
    data.place = place;
  }
  if (info.remind !== undefined) data.remind = !!info.remind;
  if (info.remind_before_min !== undefined) {
    const n = Number(info.remind_before_min);
    if (!Number.isInteger(n) || n < 0 || n > MAX_REMIND_MIN) return { error: t(lang, "err.badRemindMin", { max: MAX_REMIND_MIN }) };
    data.remind_before_min = n;
    // „30 min předem" bez výslovného remind = připomínku chci
    if (info.remind === undefined && creating) data.remind = true;
  }
  // zapnutí připomínky bez předstihu = výchozích 30 min (i při úpravě, ne jen při založení)
  if (data.remind && data.remind_before_min === undefined && (creating || !(rec && rec.getBool("remind")))) data.remind_before_min = DEFAULT_REMIND_MIN;
  if (info.participants !== undefined) {
    if (!Array.isArray(info.participants)) return { error: t(lang, "err.participantsArray") };
    if (info.participants.length > MAX_PARTICIPANTS) return { error: t(lang, "err.participantsMany", { max: MAX_PARTICIPANTS }) };
    data.participants = info.participants.map((p) => String(p || "").trim()).filter(Boolean);
  }
  if (info.end_day !== undefined) {
    const ed = String(info.end_day || "").trim();
    if (ed && !validDay(ed)) return { error: t(lang, "err.badEndDay", { value: ed.slice(0, 40) }) };
    data.end_day = ed;
  }
  if (info.end_time !== undefined) {
    const et = String(info.end_time || "").trim();
    if (et && !TIME_RE.test(et)) return { error: t(lang, "err.badTime", { value: et.slice(0, 40) }) };
    data.end_time = et;
  }
  if (info.calendar !== undefined) data.calendar = String(info.calendar || "").trim();
  return { data: data };
}

// Vztah začátek × konec nad SLOUČENÝMI hodnotami { day, time, end_day, end_time }
// + pravidla druhu kalendáře (zdroj = s časem; bez konce = +60 min).
// Vrací { data: doplněné hodnoty } nebo { error }.
function checkEventRange(eff, cal, lang) {
  const { t } = require(`${__hooks}/i18n.js`);
  const H = require(`${__hooks}/helpers.js`);
  const out = { day: eff.day, time: eff.time || "", end_day: eff.end_day || "", end_time: eff.end_time || "" };
  const kind = cal ? cal.getString("kind") : "";
  if (kind === "resource") {
    if (!out.time) return { error: t(lang, "err.resourceNeedsTime", { name: cal.getString("name") }) };
    if (!out.end_time) {
      const konec = H.minusMinutes(out.day, out.time, -DEFAULT_RESOURCE_MIN).split(" ");
      if (konec[0] !== out.day) out.end_day = konec[0];
      out.end_time = konec[1];
    }
  }
  if (out.end_time && !out.time) return { error: t(lang, "err.endTimeNeedsTime") };
  if (out.end_day && out.end_day === out.day) out.end_day = ""; // konec v týž den = bez end_day
  if (out.end_day && out.end_day < out.day) return { error: t(lang, "err.endBeforeStart", { start: out.day, end: out.end_day }) };
  if (!out.end_day && out.end_time && out.end_time <= out.time) return { error: t(lang, "err.endBeforeStart", { start: out.time, end: out.end_time }) };
  return { data: out };
}

// "YYYY-MM-DD HH:MM" začátku a konce události (celodenní = 00:00 … 23:59 posledního dne)
function rozsahUdalosti(r) {
  const day = r.day !== undefined ? r.day : r.getString("day");
  const time = r.time !== undefined ? r.time : r.getString("time");
  const endDay = (r.end_day !== undefined ? r.end_day : r.getString("end_day")) || day;
  const endTime = r.end_time !== undefined ? r.end_time : r.getString("end_time");
  return { od: day + " " + (time || "00:00"), do: endDay + " " + (endTime || (time ? time : "23:59")) };
}

// překryv s jinou událostí TÉHOŽ kalendáře (zdroj). Vrací kolidující záznam nebo null
// + návrh prvního volného času téhož dne (next_free) — řetězcové porovnání jako cron.
function najdiKolizi(app, calId, eff, selfId) {
  const H = require(`${__hooks}/helpers.js`);
  const ja = rozsahUdalosti(eff);
  let rows = [];
  try {
    rows = app.findRecordsByFilter("events",
      "calendar = {:c} && day <= {:to} && (end_day >= {:from} || day >= {:from}) && id != {:self}",
      "day,time", 200, 0, { c: calId, from: eff.day, to: eff.end_day || eff.day, self: String(selfId || "-") });
  } catch (err) { rows = []; }
  const obsazene = rows.map((r) => ({ rec: r, r: rozsahUdalosti(r) })).filter((x) => x.r.od < ja.do && ja.od < x.r.do);
  if (!obsazene.length) return null;
  obsazene.sort((a, b) => a.r.od.localeCompare(b.r.od));
  // next_free: první mezera téhož dne po požadovaném začátku, do RESOURCE_DAY_END
  let nextFree = null;
  if (eff.time && eff.end_time && !eff.end_day) {
    const delka = Math.round((Date.parse("2000-01-01T" + eff.end_time + ":00Z") - Date.parse("2000-01-01T" + eff.time + ":00Z")) / 60000);
    const dnes = rows.map(rozsahUdalosti).filter((x) => x.od.slice(0, 10) <= eff.day && x.do.slice(0, 10) >= eff.day)
      .map((x) => ({ od: x.od.slice(0, 10) < eff.day ? "00:00" : x.od.slice(11), do: x.do.slice(0, 10) > eff.day ? "23:59" : x.do.slice(11) }))
      .sort((a, b) => a.od.localeCompare(b.od));
    let start = eff.time;
    for (let i = 0; i < 50 && !nextFree; i++) {
      const konec = H.minusMinutes(eff.day, start, -delka).split(" ");
      if (konec[0] !== eff.day || konec[1] > RESOURCE_DAY_END) break;
      const blok = dnes.find((x) => x.od < konec[1] && start < x.do);
      if (!blok) nextFree = { day: eff.day, time: start, end_time: konec[1] };
      else start = blok.do;
    }
  }
  return { rec: obsazene[0].rec, next_free: nextFree };
}

// E-maily účastníků → id uživatelů. Jen EXISTUJÍCÍ účty instance (relace to vynucuje);
// externí kontakty ani neregistrovaní ne — pozvánka ven je synchronizace kalendáře,
// ne fáze 1. Shoda jako resolveOwner: nejdřív PŘESNĚ (Dup@x.cz ≠ dup@x.cz mohou být
// dva účty), pak bez ohledu na velikost písmen, víc shod = nejednoznačné.
// Vlastník se z účastníků tiše vyřadí (opts.keepOwner = ne — u nepřítomnosti
// znamenají účastníci „kdo je pryč“ a autor tam patřit může). Vrací { ids, emails } nebo { error }.
function resolveParticipants(app, emails, ownerId, lang, opts) {
  const keepOwner = !!(opts && opts.keepOwner);
  const { t } = require(`${__hooks}/i18n.js`);
  const { isExternalOwner, emailsByName } = require(`${__hooks}/helpers.js`);
  const ids = [];
  const out = [];
  let all = null;
  for (const raw of emails || []) {
    const v = String(raw || "").trim();
    if (!v) continue;
    if (isExternalOwner(v)) return { error: t(lang, "err.participantExternal", { email: v.slice(0, 120) }) };
    let u = null;
    try { u = app.findFirstRecordByFilter("users", "email = {:e}", { e: v }); } catch (err) { u = null; }
    if (!u) {
      if (!all) {
        try { all = app.findRecordsByFilter("users", "id != ''", "email", 500, 0); } catch (err) { all = []; }
      }
      const lower = v.toLowerCase();
      const shody = all.filter((x) => x.getString("email").toLowerCase() === lower);
      if (shody.length > 1) return { error: t(lang, "err.ownerAmbiguous", { owner: v.slice(0, 120), list: shody.map((x) => x.getString("email")).join(", ") }) };
      if (shody.length === 1) u = shody[0];
    }
    if (!u) {
      const named = emailsByName(app, v);
      if (named.length > 1) return { error: t(lang, "err.nameShared", { name: v.slice(0, 120), list: named.slice(0, 8).join(", ") }) };
      return { error: t(lang, "err.participantUnknown", { email: v.slice(0, 120), hint: named.length ? t(lang, "err.ownerHintSimilar", { list: named[0] }) : t(lang, "err.ownerHintList") }) };
    }
    if ((u.id === ownerId && !keepOwner) || ids.indexOf(u.id) >= 0) continue;
    ids.push(u.id);
    out.push(u.getString("email"));
  }
  return { ids: ids, emails: out };
}

function usersByIds(app, ids) {
  if (!ids || !ids.length) return [];
  try { return app.findRecordsByIds("users", ids); } catch (err) { return []; }
}

// u = Record uživatele (práva → can_edit) nebo jen jeho id (export, starší volající → can_edit = autor).
// emaily = volitelná mapa id → e-mail (listEvents ji předpočítá jedním dotazem, jinak N+1);
// kal = volitelná mapa id → kalendář (jinak jeden dotaz).
function eventDto(app, rec, u, emaily, kal) {
  const user = typeof u === "string" ? null : u;
  const userId = user ? user.id : String(u || "");
  const ids = rec.get("participants") || [];
  const parts = emaily ? ids.map((id) => emaily[id]).filter(Boolean) : usersByIds(app, ids).map((x) => x.getString("email"));
  let ownerEmail = emaily ? (emaily[rec.getString("owner")] || "") : "";
  if (!ownerEmail) { try { ownerEmail = app.findRecordById("users", rec.getString("owner")).getString("email"); } catch (err) { /* smazaný účet */ } }
  const calId = rec.getString("calendar");
  let cal = null;
  if (calId) {
    if (kal) cal = kal[calId] || null;
    else { try { cal = app.findRecordById("calendars", calId); } catch (err) { cal = null; } }
  }
  const kind = cal ? cal.getString("kind") : "";
  const mine = rec.getString("owner") === userId;
  const prava = user ? pravaUdalosti(user, rec, cal) : { meni: mine };
  const out = {
    id: rec.id,
    title: rec.getString("title"),
    day: rec.getString("day"),
    time: rec.getString("time"),
    end_day: rec.getString("end_day"),
    end_time: rec.getString("end_time"),
    note: rec.getString("note"),
    place: rec.getString("place"),
    series: rec.getString("series"),
    owner_email: ownerEmail,
    // the author's account was deleted (the event stays — decision 11 Nov 2026); the client shows "former member"
    owner_former: !ownerEmail,
    participants: parts,
    remind: rec.getBool("remind"),
    remind_before_min: Number(rec.get("remind_before_min")) || 0,
    calendar: calId,
    calendar_name: cal ? cal.getString("name") : "",
    kind: kind,
    mine: mine,
    can_edit: !!prava.meni,
    created: rec.getString("created"),
    updated: rec.getString("updated"),
  };
  if (kind === "absence") {
    // kdo je pryč: účastníci, jinak autor
    out.away = parts.length ? parts : (ownerEmail ? [ownerEmail] : []);
    out.status = rec.getString("status");
    // poznámka k rozhodnutí je mezi žadatelem, dotyčným a správcem — ne pro celý tým
    out.decision_note = (mine || !!prava.ucastnik || (user && jeSpravce(user))) ? rec.getString("decision_note") : "";
  }
  return out;
}

function kalendarUdalosti(app, rec) {
  const calId = rec.getString("calendar");
  if (!calId) return null;
  try { return app.findRecordById("calendars", calId); } catch (err) { return null; }
}

// událost, kterou uživatel VIDÍ (autor, účastník, nebo ve sdíleném kalendáři); cizí = 404 (neprozrazovat)
function findEvent(app, id, user, lang) {
  const { t } = require(`${__hooks}/i18n.js`);
  let rec;
  try { rec = app.findRecordById("events", String(id || "")); } catch (err) { rec = null; }
  if (rec) {
    const cal = kalendarUdalosti(app, rec);
    if (pravaUdalosti(user, rec, cal).vidi) return { rec: rec, cal: cal };
  }
  return { error: { status: 404, body: { error: t(lang, "err.eventNotFound") } } };
}

// založení (rec = null) nebo úprava (rec) — práva viz pravaUdalosti. ctx = { lang, tise }
// (tise = bez notifikací, import). Zdroj: kolize → 409 { error, collision, next_free }.
// kdo je u nepřítomnosti pryč (účastníci, jinak autor) — pro porovnání „změnila se osoba?“
function prycIds(ids, rec) { return (ids.length ? ids.slice() : [rec.getString("owner")]).sort(); }

function saveEvent(app, user, rec, info, ctx) {
  const { t } = require(`${__hooks}/i18n.js`);
  const { notify, meetingWordPart } = require(`${__hooks}/helpers.js`);
  const lang = ctx.lang;
  let cal = rec ? kalendarUdalosti(app, rec) : null;
  if (rec && !pravaUdalosti(user, rec, cal).meni) return { status: 403, body: { error: t(lang, "err.eventNotEditable") } };
  if (rec && cal && cal.getBool("archived")) return chybaArchivu(cal, lang);
  const v = validateEvent(info, lang, rec);
  if (v.error) return { status: 400, body: { error: v.error } };
  const d = v.data;
  // kalendář: "" = osobní; jinak id/název, musí existovat, nebýt archivovaný a pustit zápis
  if (d.calendar !== undefined) {
    if (!d.calendar) {
      cal = null;
    } else {
      const c = kalendarZaznam(app, d.calendar, { user: user });
      if (!c) return { status: 404, body: { error: t(lang, "err.calendarNotFound", { name: d.calendar.slice(0, 80) }) } };
      if (!rec || c.id !== rec.getString("calendar")) {
        const w = smiZapisovat(user, c, lang);
        if (w.error) return w.error;
      }
      cal = c;
    }
    d.calendar = cal ? cal.id : "";
  }
  const absence = !!cal && cal.getString("kind") === "absence";
  let participantIds = null;
  if (d.participants !== undefined) {
    // the event's OWNER is left out of the invited (or kept, for time off) — not whoever edits it: an invited
    // admin editing a colleague's meeting used to drop out of it (KB-06, external review 14. 12. 2026)
    const p = resolveParticipants(app, d.participants, rec ? rec.getString("owner") : user.id, lang, { keepOwner: absence });
    if (p.error) return { status: 400, body: { error: p.error } };
    participantIds = p.ids;
  }
  // Time off FOR A COLLEAGUE is written only by an administrator or a manager — a member would otherwise send anybody
  // "on holiday" (My day, who is away) without an approval (panel 15 Oct 2026). Moving a finished event into the time-off
  // calendar counts too, even when the request says nothing about the invited (S5-07).
  const movedIn = absence && !!rec && rec.getString("calendar") !== cal.id;
  const away = participantIds || (movedIn ? rec.get("participants") || [] : []);
  if (absence && !jeSpravce(user) && away.some((id) => id !== user.id)) {
    return { status: 403, body: { error: t(lang, "err.absenceForOtherAdminOnly") } };
  }
  // vztah začátek × konec nad sloučenými hodnotami + pravidla druhu (zdroj = s časem)
  const eff = {
    day: d.day !== undefined ? d.day : rec.getString("day"),
    time: d.time !== undefined ? d.time : (rec ? rec.getString("time") : ""),
    end_day: d.end_day !== undefined ? d.end_day : (rec ? rec.getString("end_day") : ""),
    end_time: d.end_time !== undefined ? d.end_time : (rec ? rec.getString("end_time") : ""),
  };
  // přesun dne bez výslovného konce = vícedenní událost drží délku (tažení v kalendáři)
  if (rec && d.day !== undefined && d.end_day === undefined && rec.getString("end_day")) {
    eff.end_day = dayPlusDays(d.day, dayDiff(rec.getString("day"), rec.getString("end_day")));
  }
  const cr = checkEventRange(eff, cal, lang);
  if (cr.error) return { status: 400, body: { error: cr.error } };
  for (const k of ["day", "time", "end_day", "end_time"]) {
    if (d[k] !== undefined || (rec ? rec.getString(k) : "") !== cr.data[k]) d[k] = cr.data[k];
  }
  const resource = !!cal && cal.getString("kind") === "resource";
  const selfId = rec ? rec.id : "";
  const collisionAnswer = (kolize) => {
    const kr = rozsahUdalosti(kolize.rec);
    return { status: 409, body: {
      error: t(lang, "err.eventCollision", { name: cal.getString("name"), title: kolize.rec.getString("title"), from: kr.od.slice(11), to: kr.do.slice(11) }),
      collision: eventDto(app, kolize.rec, user),
      next_free: kolize.next_free,
    } };
  };
  if (resource) {
    const kolize = najdiKolizi(app, cal.id, cr.data, selfId);
    if (kolize) return collisionAnswer(kolize);
  }
  const before = rec ? (rec.get("participants") || []).slice() : [];
  const whenBefore = rec ? { day: rec.getString("day"), time: rec.getString("time"), title: rec.getString("title") } : null;
  const creating = !rec;
  const statusPred = rec ? rec.getString("status") : "";
  if (!rec) {
    const { MAX_EVENTS_PER_USER } = require(`${__hooks}/helpers.js`);
    let pocet = 0;
    // jen spočítat (dávka volá saveEvent až 30× uvnitř transakce — načítat 2001 záznamů na položku brzdilo zápis)
    try { pocet = app.countRecords("events", $dbx.hashExp({ owner: user.id })); } catch (err) { pocet = 0; }
    if (pocet >= MAX_EVENTS_PER_USER) return { status: 400, body: { error: t(lang, "err.eventLimit", { max: MAX_EVENTS_PER_USER }) } };
    rec = new Record(app.findCollectionByNameOrId("events"));
    rec.set("owner", user.id);
    rec.set("time", "");
    rec.set("note", "");
    rec.set("remind", false);
    rec.set("remind_before_min", 0);
    rec.set("reminded_at", "");
    rec.set("calendar", "");
    rec.set("end_day", "");
    rec.set("end_time", "");
    rec.set("place", "");
    // série = události založené najednou z jedné pozvánky (createEventsBatch); jinak prázdná
    rec.set("series", String(ctx.series || ""));
    // nepřítomnost v kalendáři se schvalováním čeká na správce/manažera (výchozí vypnuto)
    rec.set("status", absence && cal.getBool("needs_approval") ? "requested" : "");
  }
  // změna dne/času/připomínky = připomínka znovu platí (cron ji pošle podle nového času)
  const resetKeys = ["day", "time", "remind", "remind_before_min"];
  let reset = false;
  for (const k of Object.keys(d)) {
    if (k === "participants") continue;
    if (resetKeys.indexOf(k) >= 0 && String(rec.get(k)) !== String(d[k])) reset = true;
    rec.set(k, d[k]);
  }
  if (participantIds) rec.set("participants", participantIds);
  // Schvalování drží i při ÚPRAVĚ (panel 15. 10. 2026): přesun události do kalendáře se
  // schvalováním, změna termínu/osoby u schválené či zamítnuté nepřítomnosti = nová žádost
  // (rozhodnutí se vynuluje, správci dostanou znovu). Přesun ven z nepřítomností = bez stavu.
  if (!creating) {
    const schvalovani = absence && cal.getBool("needs_approval");
    const zmenaRozsahu = ["day", "end_day", "time", "end_time", "calendar"].some((k) => d[k] !== undefined && String(d[k]) !== String(rec.original().get(k)))
      || (participantIds !== null && prycIds(participantIds, rec).join(",") !== prycIds(before, rec).join(","));
    if (!schvalovani) {
      if (rec.getString("status")) { rec.set("status", ""); rec.set("decided_by", ""); rec.set("decision_note", ""); }
    } else if (zmenaRozsahu || !rec.getString("status")) {
      rec.set("status", "requested"); rec.set("decided_by", ""); rec.set("decision_note", "");
    }
  }
  if (reset) rec.set("reminded_at", "");
  // připomínka do MINULOSTI (událost zapsaná zpětně, „zubař dnes ráno“) se tiše
  // označí jako vyřízená — cron by ji jinak poslal hned (panel 19. 9. 2026)
  if (rec.getBool("remind") && !rec.getString("reminded_at")) {
    const H = require(`${__hooks}/helpers.js`);
    const fireAt = H.eventFireAt(rec.getString("day"), rec.getString("time"), rec.get("remind_before_min"));
    if (fireAt <= H.nowLocalMinute()) rec.set("reminded_at", H.nowLocalMinute());
  }
  if (resource) {
    // The check above and this save are two steps: two bookings of the same slot sent at
    // the same moment both passed the check and both were saved (finding S5-01). Write
    // transactions run one at a time, so the check is repeated inside the one that saves;
    // inside a batch `app` already is that transaction and this only joins it.
    let late = null;
    app.runInTransaction((tx) => {
      late = najdiKolizi(tx, cal.id, cr.data, selfId);
      if (!late) tx.save(rec);
    });
    if (late) return collisionAnswer(late);
  } else {
    app.save(rec);
  }

  // nová (nebo znovu otevřená) nepřítomnost ke schválení → správcům a manažerům, kteří
  // kalendář VIDÍ (skrytý kalendář nesmí prosáknout textem notifikace); žadatel = aktér, notify ho vynechá
  if (rec.getString("status") === "requested" && (creating || statusPred !== "requested") && !ctx.tise) {
    const dto = eventDto(app, rec, user);
    let spravci = [];
    try { spravci = app.findRecordsByFilter("users", 'role = "admin" || role = "manager"', "", 200, 0); } catch (err) { spravci = []; }
    spravci = spravci.filter((s) => kalendarViditelny(s, cal));
    for (const s of spravci) {
      try {
        notify(app, {
          email: s.getString("email"), actorEmail: user.email(), type: "absence_requested", eventId: rec.id,
          textKey: "notify.absenceRequested",
          params: { by: user.email(), who: (dto.away || []).join(", "), from: dto.day, to: dto.end_day || dto.day, title: dto.title },
        });
      } catch (err) { try { app.logger().warn("events: notifikace žádosti o nepřítomnost selhala", "error", String(err)); } catch (e2) { /* log je bonus */ } }
    }
  }
  // The invited learn about a MOVE and about being REMOVED as well, under the invitation switch
  // (analysis 5, c8-6) — time off has its own approval flow and stays out of it.
  if (!creating && !ctx.tise && !absence) {
    try { notifyEventChange(app, user, rec, before, whenBefore); } catch (err) {
      try { app.logger().warn("events: change notifications failed", "error", String(err)); } catch (e2) { /* the log is a bonus */ }
    }
  }
  // „pozván" jen NOVÝM účastníkům (vlastník je aktér → notify ho sám vynechá);
  // u nepřítomnosti zapsané za druhého (manažer → Jana) je to totéž: Jana ví, že je zapsaná
  if (participantIds && !ctx.tise) {
    const { retractPendingNotification } = require(`${__hooks}/helpers.js`);
    const novi = participantIds.filter((id) => before.indexOf(id) < 0);
    for (const u of usersByIds(app, novi)) {
      try {
        // invited again: a still unread "removed you" is no longer true — the invitation replaces it
        retractPendingNotification(app, u.getString("email"), { type: "event_invited", eventId: rec.id, kind: "removed" });
        notify(app, {
          email: u.getString("email"),
          actorEmail: user.email(),
          type: "event_invited",
          eventId: rec.id,
          textKey: "notify.eventInvited",
          params: { by: user.email(), title: rec.getString("title"), day: rec.getString("day"), time: rec.getString("time") ? " " + rec.getString("time") : "" },
          parts: { meeting: meetingWordPart(rec.getString("title"), "Acc") },
        });
      } catch (err) {
        try { app.logger().warn("events: notifikace pozvání selhala", "error", String(err)); } catch (e2) { /* log je bonus */ }
      }
    }
  }
  return { status: 200, body: { event: eventDto(app, rec, user) } };
}

// seznam viděných událostí v okně dní (default dnes −365 … +730), řazený den+čas.
// Vícedenní událost se počítá, pokud do okna zasahuje (začala před `from`, končí v něm).
// Sdílené kalendáře vidí každý; archivované se vynechají. q.calendar = jen jeden kalendář.
function listEvents(app, user, q) {
  const { addDaysStr } = require(`${__hooks}/helpers.js`);
  const now = new Date();
  const from = validDay(q && q.from) ? String(q.from) : addDaysStr(now, -365);
  const to = validDay(q && q.to) ? String(q.to) : addDaysStr(now, 730);
  const kal = kalendareMapa(app, user);
  let filtr = '(owner = {:u} || participants.id ?= {:u} || calendar != "") && day <= {:to} && (end_day >= {:from} || day >= {:from})';
  const params = { u: user.id, from: from, to: to };
  if (q && q.calendar) {
    const c = kalendarZaznam(app, q.calendar, { user: user });
    if (!c) return { status: 200, body: { events: [], from: from, to: to } };
    filtr += " && calendar = {:c}";
    params.c = c.id;
  }
  let rows = [];
  try { rows = app.findRecordsByFilter("events", filtr, "day,time,created", MAX_EVENTS_LIST, 0, params); } catch (err) { rows = []; }
  const truncated = rows.length >= MAX_EVENTS_LIST;
  // kalendář skrytý (jen pro vybrané) nebo archivovaný = událost se nevypisuje (RLS totéž pro realtime)
  rows = rows.filter((r) => { const c = r.getString("calendar"); return !c || (kal[c] && !kal[c].getBool("archived")); });
  // zamítnutá nepřítomnost zůstává žadateli, dotyčnému a správci/manažerovi (může rozhodnutí změnit) — ostatním by v kalendáři lhala
  const spravce = jeSpravce(user);
  rows = rows.filter((r) => r.getString("status") !== "rejected" || spravce || r.getString("owner") === user.id || (r.get("participants") || []).indexOf(user.id) >= 0);
  // e-maily vlastníků a účastníků jedním dotazem (dřív 2 dotazy na každou událost)
  const ids = new Set();
  for (const r of rows) { ids.add(r.getString("owner")); for (const p of r.get("participants") || []) ids.add(p); }
  const emaily = {};
  for (const u of usersByIds(app, Array.from(ids))) emaily[u.id] = u.getString("email");
  return { status: 200, body: { events: rows.map((r) => eventDto(app, r, user, emaily, kal)), from: from, to: to, truncated: truncated } };
}

// Rozhodnutí o nepřítomnosti (schvalování zapnuté na kalendáři): jen správce/manažer;
// approved / rejected + poznámka; žadatel i dotyčný dostanou notifikaci. Rozhodnutí jde změnit.
function decideAbsence(app, user, rec, info, ctx) {
  const { t } = require(`${__hooks}/i18n.js`);
  const { notify, meetingWordPart } = require(`${__hooks}/helpers.js`);
  const lang = ctx.lang;
  const cal = kalendarUdalosti(app, rec);
  if (!cal || cal.getString("kind") !== "absence") return { status: 400, body: { error: t(lang, "err.absenceNotAbsence") } };
  if (!jeSpravce(user)) return { status: 403, body: { error: t(lang, "err.absenceDecideAdminOnly") } };
  if (!rec.getString("status")) return { status: 400, body: { error: t(lang, "err.absenceNotPending") } };
  const decision = String((info && info.decision) || "").trim();
  if (decision !== "approved" && decision !== "rejected") return { status: 400, body: { error: t(lang, "err.absenceDecision") } };
  const note = String((info && info.note) || "").trim();
  if (note.length > 500) return { status: 400, body: { error: t(lang, "err.absenceNoteLong") } };
  rec.set("status", decision);
  rec.set("decided_by", user.id);
  rec.set("decision_note", note);
  app.save(rec);
  const dto = eventDto(app, rec, user);
  const prijemci = new Set([rec.getString("owner")].concat(rec.get("participants") || []));
  if (!ctx.tise) {
    for (const u of usersByIds(app, Array.from(prijemci))) {
      try {
        notify(app, {
          email: u.getString("email"), actorEmail: user.email(), type: "absence_decided", eventId: rec.id,
          textKey: decision === "approved" ? "notify.absenceApproved" : "notify.absenceRejected",
          params: { by: user.email(), from: dto.day, to: dto.end_day || dto.day, title: dto.title, note: note ? " — " + note : "" },
        });
      } catch (err) { try { app.logger().warn("events: notifikace rozhodnutí selhala", "error", String(err)); } catch (e2) { /* log je bonus */ } }
    }
  }
  return { status: 200, body: { event: dto } };
}

// pozvaný se z události ODEBERE sám (Richard 19. 9. 2026): vyřadí se z participants,
// událost mu zmizí z kalendáře i Můj den; vlastník to uvidí v seznamu účastníků.
// Vlastník tudy nejde (má smazat), nezvaný = 404 přes findEvent.
function leaveEvent(app, user, rec, lang) {
  const { t } = require(`${__hooks}/i18n.js`);
  // Participants of time off mean "who is away" and an empty list means the author: leaving would hand
  // the (already approved) time off over to whoever wrote it down. Time off is edited or deleted instead.
  const cal = kalendarUdalosti(app, rec);
  if (cal && cal.getString("kind") === "absence") return { status: 400, body: { error: t(lang, "err.absenceCannotLeave") } };
  if (rec.getString("owner") === user.id) return { status: 400, body: { error: t(lang, "err.eventOwnerCannotLeave") } };
  // kdo není účastník (firemní akci jen vidí), nemá co opouštět — jinak „odešel“ a událost mu zůstala
  if ((rec.get("participants") || []).indexOf(user.id) < 0) return { status: 400, body: { error: t(lang, "err.eventNotParticipant") } };
  const parts = (rec.get("participants") || []).filter((id) => id !== user.id);
  rec.set("participants", parts);
  app.save(rec);
  return { status: 200, body: { success: true } };
}

// ---------- the invited learn about a move, a removal and a cancellation (analysis 5, c8-6) ----------
// All under "event_invited" (extra.kind = moved / removed / cancelled), no new type. Events in the
// past are left alone (tidying up the calendar is no news). One row, never two: a removal or a
// cancellation REPLACES what is still unread about the event from the coalescing window (the
// invitation, the move) — the person may have glimpsed it in the bell, so the end is always
// told. Invited again = the invitation replaces an unread "removed"; moved back = no row at all.

const eventWhen = (day, time) => ({ day: day, time: time ? " " + time : "" });
const eventIsPast = (rec) => {
  const { instanceDay } = require(`${__hooks}/helpers.js`);
  return (rec.getString("end_day") || rec.getString("day")) < instanceDay();
};
// who has the event in their calendar besides the one acting: the invited and its author
const eventPeople = (app, rec, ids) => usersByIds(app, Array.from(new Set((ids || []).concat([rec.getString("owner")]))));

function notifyEventChange(app, user, rec, participantsBefore, whenBefore) {
  const { notify, retractPendingNotification, meetingWordPart } = require(`${__hooks}/helpers.js`);
  const now = rec.get("participants") || [];
  const by = user.email();
  const when = eventWhen(rec.getString("day"), rec.getString("time"));
  const removed = participantsBefore.filter((id) => now.indexOf(id) < 0);
  if (!eventIsPast(rec)) {
    for (const u of usersByIds(app, removed)) {
      const email = u.getString("email");
      retractPendingNotification(app, email, { type: "event_invited", eventId: rec.id });
      retractPendingNotification(app, email, { type: "event_invited", eventId: rec.id, kind: "moved" });
      // the removed person hears the name and the time they KNEW — a rename or a move made in
      // the same save is no longer theirs to follow
      const knownTitle = whenBefore && whenBefore.title ? whenBefore.title : rec.getString("title");
      const knownWhen = whenBefore ? eventWhen(whenBefore.day, whenBefore.time) : when;
      const spec = { textKey: "notify.eventRemoved", params: Object.assign({ by: by, title: knownTitle }, knownWhen), parts: { meeting: meetingWordPart(knownTitle, "Loc") } };
      notify(app, Object.assign({}, spec, { email: email, actorEmail: by, type: "event_invited", eventId: rec.id, kind: "removed", onMerge: () => spec }));
    }
  }
  const moved = whenBefore && (whenBefore.day !== rec.getString("day") || whenBefore.time !== rec.getString("time"));
  if (!moved) return;
  const today = require(`${__hooks}/helpers.js`).instanceDay();
  if (whenBefore.day < today && rec.getString("day") < today) return;
  const stamp = (w) => w.day + " " + w.time;
  for (const u of eventPeople(app, rec, now.filter((id) => participantsBefore.indexOf(id) >= 0))) {
    const text = (from) => ({
      textKey: "notify.eventMoved",
      params: Object.assign({ by: by, title: rec.getString("title"), from: from.day, fromTime: from.time ? " " + from.time : "" }, when),
      parts: { meeting: meetingWordPart(rec.getString("title"), "Nom") },
    });
    notify(app, Object.assign({}, text(whenBefore), {
      email: u.getString("email"), actorEmail: by, type: "event_invited", eventId: rec.id, kind: "moved",
      extra: { from: { day: whenBefore.day, time: whenBefore.time } },
      // "from" stays the time the person last knew; back at that time = nothing happened
      onMerge: (prev, ex) => {
        const from = ex.from && ex.from.day ? { day: String(ex.from.day), time: String(ex.from.time || "") } : whenBefore;
        if (stamp(from) === stamp({ day: rec.getString("day"), time: rec.getString("time") })) return { drop: true };
        return Object.assign(text(from), { extra: { from: from } });
      },
    }));
  }
}

// `rows` = the events of one cancellation (one event, or a whole series), already deleted
function notifyEventsCancelled(app, user, rows) {
  const { notify, retractPendingNotification, meetingWordPart } = require(`${__hooks}/helpers.js`);
  const live = rows.filter((r) => {
    const cal = kalendarUdalosti(app, r);
    return !eventIsPast(r) && !(cal && cal.getString("kind") === "absence");
  }).sort((a, b) => (a.getString("day") + a.getString("time")).localeCompare(b.getString("day") + b.getString("time")));
  if (!live.length) return;
  const by = user.email();
  const perPerson = {}; // e-mail → the events this person was in
  for (const r of live) {
    for (const u of eventPeople(app, r, r.get("participants") || [])) {
      (perPerson[u.getString("email")] = perPerson[u.getString("email")] || []).push(r);
    }
  }
  for (const email of Object.keys(perPerson)) {
    if (email === by) continue;
    // what is still unread about these events is no longer true — the cancellation replaces it
    for (const r of perPerson[email]) {
      retractPendingNotification(app, email, { type: "event_invited", eventId: r.id });
      retractPendingNotification(app, email, { type: "event_invited", eventId: r.id, kind: "moved" });
    }
    const first = perPerson[email][0];
    const count = perPerson[email].length;
    notify(app, {
      email: email, actorEmail: by, type: "event_invited", eventId: first.id, kind: "cancelled",
      textKey: count > 1 ? "notify.eventsCancelled" : "notify.eventCancelled",
      params: Object.assign({ by: by, title: first.getString("title"), count: count }, eventWhen(first.getString("day"), first.getString("time"))),
      parts: { meeting: meetingWordPart(first.getString("title"), "Nom") },
    });
  }
}

function deleteEvent(app, user, rec, lang) {
  const { t } = require(`${__hooks}/i18n.js`);
  const cal = kalendarUdalosti(app, rec);
  if (!pravaUdalosti(user, rec, cal).meni) return { status: 403, body: { error: t(lang, "err.eventNotEditable") } };
  if (cal && cal.getBool("archived")) return chybaArchivu(cal, lang);
  app.delete(rec);
  // after the delete went through (the record in memory still carries what the text needs)
  try { notifyEventsCancelled(app, user, [rec]); } catch (err) {
    try { app.logger().warn("events: cancellation notifications failed", "error", String(err)); } catch (e2) { /* the log is a bonus */ }
  }
  return { status: 200, body: { success: true } };
}

// ---------- více událostí najednou (z pozvánky / rozpisu, 22. 10. 2026) ----------

// stejná událost už v kalendáři je = stejný název (bez velikosti písmen a diakritiky), den a čas
// v TÉMŽE cílovém kalendáři (osobní = bez kalendáře) a uživatel ji vidí — pozvánka poslaná podruhé
// nic nezdvojí; kolegova akce ve sdíleném kalendáři ani archiv osobní zápis nepřeskočí (/checkup 2. 11.)
function najdiDuplicitu(app, user, item, kal, calId) {
  const { normText } = require(`${__hooks}/helpers.js`);
  let rows = [];
  try {
    rows = app.findRecordsByFilter("events", '(owner = {:u} || participants.id ?= {:u} || calendar != "") && day = {:d}', "time", 200, 0, { u: user.id, d: item.day });
  } catch (err) { rows = []; }
  const n = normText(item.title);
  return rows.find((r) => {
    const c = r.getString("calendar");
    if (c !== String(calId || "")) return false;
    const k = c ? kal[c] || null : null;
    if (c && (!k || k.getBool("archived"))) return false;
    return normText(r.getString("title")) === n && r.getString("time") === String(item.time || "") && pravaUdalosti(user, r, k).vidi;
  }) || null;
}

// časový překryv s jinou viditelnou událostí téhož dne (jen UPOZORNĚNÍ — osobní kalendář nic neblokuje;
// zdroj blokuje najdiKolizi). Celodenní se nepočítají (dovolená kolegy není kolize pro trénink dětí).
function prekryvUdalosti(app, user, item, kal) {
  if (!item.time) return null;
  // termín jen se začátkem (u pozvánek nejčastější) = výchozí délka, jinak by měl nulovou délku a nikdy nic nepřekryl
  const sDelkou = (x) => {
    if (x.od < x.do) return x;
    const H = require(`${__hooks}/helpers.js`);
    return { od: x.od, do: H.minusMinutes(x.od.slice(0, 10), x.od.slice(11), -DEFAULT_RESOURCE_MIN) };
  };
  const ja = sDelkou(rozsahUdalosti({ day: item.day, time: item.time, end_day: item.end_day || "", end_time: item.end_time || "" }));
  let rows = [];
  try {
    rows = app.findRecordsByFilter("events", '(owner = {:u} || participants.id ?= {:u} || calendar != "") && day <= {:d} && (end_day >= {:d} || day >= {:d}) && time != ""',
      "time", 200, 0, { u: user.id, d: item.day });
  } catch (err) { rows = []; }
  return rows.find((r) => {
    const c = kal[r.getString("calendar")] || null;
    if (r.getString("calendar") && (!c || c.getBool("archived") || c.getString("kind") === "absence")) return false;
    if (!pravaUdalosti(user, r, c).vidi) return false;
    const x = sDelkou(rozsahUdalosti(r));
    return x.od < ja.do && ja.od < x.do;
  }) || null;
}

// Rozbor dávky BEZ zápisu (asistent ho volá před kartou, createEventsBatch před transakcí):
// společné hodnoty (calendar, participants, remind_before_min) + items[]. Vrací { error } nebo
// { polozky: [{ body, duplicita, prekryv }], cal } — duplicita = už v kalendáři (nezaloží se),
// prekryv = jiná událost v tu dobu (jen upozornění).
function rozborDavky(app, user, info, lang) {
  const { t } = require(`${__hooks}/i18n.js`);
  const items = Array.isArray(info && info.items) ? info.items : null;
  if (!items || !items.length || items.length > MAX_EVENTS_BATCH) return { error: { status: 400, body: { error: t(lang, "err.eventsBatchCount", { max: MAX_EVENTS_BATCH }) } } };
  const spolecne = {};
  for (const k of ["calendar", "participants", "remind_before_min"]) if (info[k] !== undefined) spolecne[k] = info[k];
  const vs = validateEvent(spolecne, lang, {
    // úprava „bez záznamu“: společné hodnoty se validují samostatně (title/day jsou až v položkách)
    getBool: () => false, getString: () => "", get: () => null,
  });
  if (vs.error) return { error: { status: 400, body: { error: vs.error } } };
  let cal = null;
  if (vs.data.calendar) {
    cal = kalendarZaznam(app, vs.data.calendar, { user: user });
    if (!cal) return { error: { status: 404, body: { error: t(lang, "err.calendarNotFound", { name: vs.data.calendar.slice(0, 80) }) } } };
    if (cal.getString("kind") === "absence") return { error: { status: 400, body: { error: t(lang, "err.eventsBatchAbsence") } } };
    const w = smiZapisovat(user, cal, lang);
    if (w.error) return { error: w.error };
  }
  if (vs.data.participants && vs.data.participants.length) {
    const p = resolveParticipants(app, vs.data.participants, user.id, lang);
    if (p.error) return { error: { status: 400, body: { error: p.error } } };
  }
  const kal = kalendareMapa(app, user);
  const { normText } = require(`${__hooks}/helpers.js`);
  const polozky = [];
  const videne = {};
  for (let i = 0; i < items.length; i++) {
    const it = items[i] || {};
    const chyba = (msg) => ({ error: { status: 400, body: { error: t(lang, "err.eventsBatchItem", { n: i + 1, title: String(it.title || "").slice(0, 80), error: msg }) } } });
    const body = {};
    for (const k of ["title", "day", "time", "end_day", "end_time", "note", "place"]) if (it[k] !== undefined) body[k] = it[k];
    const v = validateEvent(body, lang, null);
    if (v.error) return chyba(v.error);
    const cr = checkEventRange({ day: v.data.day, time: v.data.time || "", end_day: v.data.end_day || "", end_time: v.data.end_time || "" }, cal, lang);
    if (cr.error) return chyba(cr.error);
    const eff = Object.assign({}, v.data, cr.data);
    // duplicita PŘED kolizí zdroje: rozpis poslaný podruhé do Učebny se přeskočí, ne „obsazeno“ (/checkup 2. 11.)
    const klic = normText(eff.title) + "|" + eff.day + "|" + (eff.time || "");
    const dup = videne[klic] ? { title: eff.title, id: "" } : (() => { const r = najdiDuplicitu(app, user, eff, kal, cal ? cal.id : ""); return r ? { title: r.getString("title"), id: r.id } : null; })();
    videne[klic] = true;
    // zdroj: překryv s rezervací v kalendáři i s dřívější položkou TÉŽE dávky
    if (!dup && cal && cal.getString("kind") === "resource") {
      const k = najdiKolizi(app, cal.id, cr.data, "");
      const ja = rozsahUdalosti(cr.data);
      const vDavce = polozky.find((p) => !p.duplicita && (() => { const x = rozsahUdalosti(p.eff); return x.od < ja.do && ja.od < x.do; })());
      if (k) { const kr = rozsahUdalosti(k.rec); return chyba(t(lang, "err.eventCollision", { name: cal.getString("name"), title: k.rec.getString("title"), from: kr.od.slice(11), to: kr.do.slice(11) })); }
      if (vDavce) { const kr = rozsahUdalosti(vDavce.eff); return chyba(t(lang, "err.eventCollision", { name: cal.getString("name"), title: vDavce.eff.title, from: kr.od.slice(11), to: kr.do.slice(11) })); }
    }
    const pr = dup ? null : prekryvUdalosti(app, user, eff, kal);
    polozky.push({ n: i + 1, body: Object.assign({}, vs.data, body, cal ? { calendar: cal.id } : {}), eff: eff, duplicita: dup,
      prekryv: pr ? { title: pr.getString("title"), time: pr.getString("time"), end_time: pr.getString("end_time") } : null });
  }
  return { polozky: polozky, cal: cal };
}

// Založí víc událostí NAJEDNOU (všechno, nebo nic): stejná validace i práva jako saveEvent,
// společné `series`, duplicity se přeskočí. Pozvaní dostanou JEDNU notifikaci za celou dávku.
function createEventsBatch(app, user, info, ctx) {
  const { notify, meetingWordPart } = require(`${__hooks}/helpers.js`);
  const lang = ctx.lang;
  const r = rozborDavky(app, user, info, lang);
  if (r.error) return r.error;
  // chronologicky: odpověď i notifikace „od {day}“ začínají nejdřívějším termínem, ať model poslal pořadí jakékoli
  const nove = r.polozky.filter((p) => !p.duplicita)
    .sort((a, b) => (a.eff.day + " " + (a.eff.time || "")).localeCompare(b.eff.day + " " + (b.eff.time || "")));
  const series = nove.length > 1 ? $security.randomString(15) : "";
  const vytvorene = [];
  let selhani = null;
  if (nove.length) {
    try {
      app.runInTransaction((tx) => {
        for (const p of nove) {
          const x = saveEvent(tx, user, null, p.body, { lang: lang, tise: true, series: series });
          if (x.status !== 200) {
            // chyba až při zápisu (strop událostí, souběžná rezervace) — i tady říct, KTERÁ položka
            const { t } = require(`${__hooks}/i18n.js`);
            selhani = { status: x.status, body: Object.assign({}, x.body, { error: t(lang, "err.eventsBatchItem", { n: p.n, title: String(p.eff.title || "").slice(0, 80), error: x.body.error }) }) };
            throw new Error("davka");
          }
          vytvorene.push(x.body.event);
        }
      });
    } catch (err) {
      if (selhani) return selhani;
      throw err;
    }
  }
  // pozvaní: jedna notifikace za dávku (dřív by 20 tréninků = 20 zvonečků)
  const prvni = vytvorene[0];
  if (prvni && !ctx.tise) {
    let ids = [];
    try { ids = (app.findRecordById("events", prvni.id).get("participants") || []); } catch (err) { ids = []; }
    for (const u of usersByIds(app, ids)) {
      try {
        notify(app, {
          email: u.getString("email"), actorEmail: user.email(), type: "event_invited", eventId: prvni.id,
          textKey: vytvorene.length > 1 ? "notify.eventsInvited" : "notify.eventInvited",
          params: { by: user.email(), title: prvni.title, day: prvni.day, time: prvni.time ? " " + prvni.time : "", count: vytvorene.length },
          parts: { meeting: meetingWordPart(prvni.title, "Acc") },
        });
      } catch (err) { try { app.logger().warn("events: notifikace pozvání (dávka) selhala", "error", String(err)); } catch (e2) { /* log je bonus */ } }
    }
  }
  return { status: 200, body: {
    events: vytvorene,
    skipped: r.polozky.filter((p) => p.duplicita).map((p) => ({ title: p.eff.title, day: p.eff.day, time: p.eff.time || "", existing_id: p.duplicita.id })),
    series: series,
  } };
}

// smazání celé série: jen události, které uživatel SMÍ MĚNIT (pozvaný z cizí série nic nesmaže)
function deleteSeries(app, user, series, lang) {
  const { t } = require(`${__hooks}/i18n.js`);
  const s = String(series || "").trim();
  let rows = [];
  if (s) { try { rows = app.findRecordsByFilter("events", "series = {:s}", "day,time", MAX_EVENTS_BATCH * 4, 0, { s: s }); } catch (err) { rows = []; } }
  const kal = kalendareMapa(app, user);
  const kalendar = (r) => kal[r.getString("calendar")] || null;
  rows = rows.filter((r) => pravaUdalosti(user, r, kalendar(r)).meni);
  // archivovaný kalendář: když série leží JEN v něm, řekni „archivovaný“ (400) místo matoucího „série nenalezena“
  const vArchivu = rows.filter((r) => kalendar(r) && kalendar(r).getBool("archived"));
  rows = rows.filter((r) => !(kalendar(r) && kalendar(r).getBool("archived")));
  if (!rows.length && vArchivu.length) return chybaArchivu(kalendar(vArchivu[0]), lang);
  if (!rows.length) return { status: 404, body: { error: t(lang, "err.seriesNotFound") } };
  app.runInTransaction((tx) => { for (const r of rows) tx.delete(r); });
  try { notifyEventsCancelled(app, user, rows); } catch (err) {
    try { app.logger().warn("events: series cancellation notifications failed", "error", String(err)); } catch (e2) { /* the log is a bonus */ }
  }
  return { status: 200, body: { success: true, events_deleted: rows.length } };
}

// ---------- připomínky k uzlům ----------

function nodeReminderDto(rec) {
  return {
    id: rec.id,
    map_id: rec.getString("map"),
    node_id: rec.getString("node_id"),
    offset_days: Number(rec.get("offset_days")) || 0,
    time: rec.getString("time"),
    day: rec.getString("day"),
    fires_at: rec.getString("day") ? rec.getString("day") + " " + rec.getString("time") : "",
    fired: !!rec.getString("fired_at"),
  };
}

// uzel mapy s platným termínem, jinak { error }
function nodeWithDeadline(app, map, nodeId, lang) {
  const { t } = require(`${__hooks}/i18n.js`);
  const { jsonVal } = require(`${__hooks}/helpers.js`);
  const node = (jsonVal(map, "nodes", []) || []).find((n) => n && n.id === nodeId);
  if (!node || node.type === "note") return { error: { status: 404, body: { error: t(lang, "err.nodeNotFound") } } };
  const d = (node.data || {});
  // hotový uzel / archivovaná mapa: cron by připomínku tiše smazal → říct to rovnou
  if (map.getBool("archived") || d.status === "done") return { error: { status: 400, body: { error: t(lang, "err.reminderNodeDone") } } };
  if (!validDay(d.deadline)) return { error: { status: 400, body: { error: t(lang, "err.reminderNeedsDeadline") } } };
  return { node: node, deadline: String(d.deadline) };
}

// upsert připomínky k uzlu (jedna na člověka a uzel). Mapa: kdokoli, kdo ji vidí
// (připomínka je soukromá, nic v mapě nemění). ctx = { lang }
function saveNodeReminder(app, user, mapId, nodeId, info, ctx) {
  const { t } = require(`${__hooks}/i18n.js`);
  const H = require(`${__hooks}/helpers.js`);
  const lang = ctx.lang;
  const r = H.v1ReadableMap(app, mapId, user);
  if (!r) return { status: 404, body: { error: t(lang, "err.mapNotFound") } };
  const nd = nodeWithDeadline(app, r.map, String(nodeId || ""), lang);
  if (nd.error) return { status: nd.error.status, body: nd.error.body };
  const offset = info.offset_days === undefined ? 0 : Number(info.offset_days);
  if (!Number.isInteger(offset) || offset < 0 || offset > MAX_OFFSET_DAYS) return { status: 400, body: { error: t(lang, "err.badOffsetDays", { max: MAX_OFFSET_DAYS }) } };
  const time = String(info.time || "").trim();
  if (!TIME_RE.test(time)) return { status: 400, body: { error: t(lang, "err.badTime", { value: time.slice(0, 40) }) } };
  const day = H.dayMinusDays(nd.deadline, offset);
  if (day + " " + time <= H.nowLocalMinute()) return { status: 400, body: { error: t(lang, "err.reminderInPast", { at: day + " " + time }) } };
  let rec = null;
  try {
    rec = app.findFirstRecordByFilter("node_reminders", "owner = {:u} && map = {:m} && node_id = {:n}",
      { u: user.id, m: r.map.id, n: String(nodeId) });
  } catch (err) { rec = null; }
  if (!rec) {
    rec = new Record(app.findCollectionByNameOrId("node_reminders"));
    rec.set("owner", user.id);
    rec.set("map", r.map.id);
    rec.set("node_id", String(nodeId));
  }
  rec.set("offset_days", offset);
  rec.set("time", time);
  rec.set("day", day);
  rec.set("fired_at", "");
  app.save(rec);
  return { status: 200, body: { reminder: nodeReminderDto(rec), node_title: String((nd.node.data || {}).title || ""), deadline: nd.deadline } };
}

function listNodeReminders(app, user, mapId, nodeId) {
  let filter = "owner = {:u}";
  const params = { u: user.id };
  if (mapId) { filter += " && map = {:m}"; params.m = String(mapId); }
  if (nodeId) { filter += " && node_id = {:n}"; params.n = String(nodeId); }
  let rows = [];
  try { rows = app.findRecordsByFilter("node_reminders", filter, "day,time", 500, 0, params); } catch (err) { rows = []; }
  return { status: 200, body: { reminders: rows.map(nodeReminderDto) } };
}

// Every reminder of one person, soonest first, with the names a reader needs — only in the projects they still see.
// For agents: GET /v1/reminders and the MCP tool list_reminders (code analysis 6, S4-10).
function listMyReminders(app, user, mapId, lang) {
  const { t } = require(`${__hooks}/i18n.js`);
  const H = require(`${__hooks}/helpers.js`);
  if (mapId && !H.v1ReadableMap(app, mapId, user)) return { status: 404, body: { error: t(lang, "err.mapNotFound") } };
  const maps = {};
  const rows = [];
  for (const r of listNodeReminders(app, user, mapId, "").body.reminders) {
    if (maps[r.map_id] === undefined) {
      const found = H.v1ReadableMap(app, r.map_id, user);
      maps[r.map_id] = found && { title: found.map.getString("title"), names: {} };
      for (const n of (found ? H.jsonVal(found.map, "nodes", []) : []) || []) {
        if (n && n.id) maps[r.map_id].names[n.id] = String((n.data || {}).title || (n.data || {}).apexText || "");
      }
    }
    const m = maps[r.map_id];
    if (m && m.names[r.node_id] !== undefined) rows.push(Object.assign({}, r, { map_title: m.title, node_title: m.names[r.node_id] }));
  }
  return { status: 200, body: { reminders: rows } };
}

function deleteNodeReminder(app, user, id, lang) {
  const { t } = require(`${__hooks}/i18n.js`);
  let rec;
  try { rec = app.findRecordById("node_reminders", String(id || "")); } catch (err) { rec = null; }
  if (!rec || rec.getString("owner") !== user.id) return { status: 404, body: { error: t(lang, "err.reminderNotFound") } };
  app.delete(rec);
  return { status: 200, body: { success: true } };
}

module.exports = {
  EVENT_FIELDS, CALENDAR_FIELDS, CALENDAR_KINDS, NODE_REMINDER_FIELDS, TIME_RE, DAY_RE, MAX_PARTICIPANTS, MAX_REMIND_MIN, MAX_OFFSET_DAYS,
  MAX_EVENTS_BATCH, rozborDavky, createEventsBatch, deleteSeries,
  validDay, dayDiff, validateEvent, checkEventRange, resolveParticipants, eventDto, findEvent, saveEvent, listEvents, deleteEvent, leaveEvent,
  kalendareMapa, kalendarZaznam, kalendarUdalosti, kalendarViditelny, calendarDto, listCalendars, saveCalendar, smiZapisovat, pravaUdalosti,
  najdiKolizi, najdiDuplicitu, rozsahUdalosti, whoIsAway, listAway, decideAbsence, deleteCalendar, zalozVychoziKalendare, MAX_EVENTS_LIST,
  nodeReminderDto, saveNodeReminder, listNodeReminders, listMyReminders, deleteNodeReminder,
};
