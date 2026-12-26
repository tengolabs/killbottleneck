// Události v kalendáři a připomínky kroků přes asistenta: schémata, vykonání, kontroly před kartou a popisy karet.
// Vzniklo rozdělením chat.js po skupinách nástrojů (5. 10. 2026, bod 2 prověrky asistenta): kód přesunut DOSLOVA, chování beze změny.
// Sdílené resolvery (mapaId, uzelId, sDocasnymKlicem, …) jsou v chat-spolecne.js; chat.js skládá seznam nástrojů v PŮVODNÍM pořadí
// (PORADI_NASTROJU — pořadí schémat je součást prefixu promptu, cache musí držet) a podle `modul` u nástroje sem deleguje
// vykonej / overZapis / popisAkce. ⚠️ PocketBase JSVM: require() uvnitř funkcí (líné přístupové funkce níže).
const HOOKS = typeof __hooks !== "undefined" ? __hooks : __dirname; // mimo PocketBase (testy v node) složka souboru
const SPOL = () => require(`${HOOKS}/chat-spolecne.js`);
const { shorten } = require(`${HOOKS}/chat-cards.js`);

// Událost podle id, nebo podle názvu (přesně, pak jednoznačná částečná shoda; `day` zúží, když se název
// opakuje) → { rec, candidates }. Bez iPozvane jen události, které uživatel SMÍ MĚNIT (vlastní, ve sdíleném
// kalendáři jako správce/manažer, vlastní nepřítomnost — pravaUdalosti); s iPozvane vše, co vidí.
function udalostZaznam(app, auth, ref, day, iPozvane) { return findEvent(app, auth, ref, day, iPozvane).rec; }
function findEvent(app, auth, ref, day, iPozvane) {
  const id = String(ref || "").trim();
  if (!id) return { rec: null, candidates: [] };
  const E = require(`${HOOKS}/events-api.js`);
  const kal = E.kalendareMapa(app, auth);
  const smi = (r) => { const p = E.pravaUdalosti(auth, r, kal[r.getString("calendar")] || null); return iPozvane ? p.vidi : p.meni; };
  // id napřímo (starší událost by se do výpisu 1000 nejnovějších nevešla)
  try { const r = app.findRecordById("events", id); if (r && smi(r)) return { rec: r, candidates: [] }; } catch (err) { /* není id */ }
  let rows = [];
  try { rows = app.findRecordsByFilter("events", 'owner = {:u} || participants.id ?= {:u} || calendar != ""', "-day,-time", 1000, 0, { u: auth.id }); } catch (err) { rows = []; }
  rows = rows.filter(smi);
  const kand = day ? rows.filter((r) => r.getString("day") === String(day)) : rows;
  return require(`${HOOKS}/names.js`).findByName(kand, id, (r) => r.getString("title"));
}
// more events of that name → their ids with the date, the nearest coming ones first; otherwise the sentence of the tool
function eventError(app, auth, ref, day, iPozvane, otherwise) {
  const { ambiguous, option } = require(`${HOOKS}/names.js`);
  const same = findEvent(app, auth, ref, day, iPozvane).candidates;
  if (!same.length) return otherwise;
  const today = SPOL().dnes(); const kdy = (r) => `${r.getString("day")} ${r.getString("time")}`.trim();
  const ahead = same.filter((r) => r.getString("day") >= today).sort((a, b) => (kdy(a) < kdy(b) ? -1 : 1));
  return ambiguous(ref, "events", ahead.concat(same.filter((r) => !ahead.includes(r))), (r) => option(r.id, [r.getString("title"), kdy(r), r.getString("place")]));
}

// who sees a calendar, in words for the model (cal = its DTO; the rule itself: events-api kalendarViditelny)
function audience(cal) {
  if (cal.visibility !== "members") return "the whole team sees it";
  return cal.members.length ? `only its creator and the chosen people see it (${cal.members.join(", ")}), not the whole team` : "only its creator sees it, nobody else";
}
function inCalendar(app, auth, ev) {
  if (!ev || !ev.calendar) return "";
  const E = require(`${__hooks}/events-api.js`);
  const cal = E.kalendarZaznam(app, ev.calendar, { user: auth, jenId: true });
  return cal ? ` In the shared calendar "${ev.calendar_name}" — ${audience(E.calendarDto(cal, auth, app))}.` : "";
}

// tělo události pro v1 z argumentů modelu: `person` (nepřítomnost „Jana má dovolenou“) = participants
const TELO_UDALOSTI = ["time", "end_day", "end_time", "note", "place", "participants", "remind_before_min", "calendar"];
function teloUdalosti(a, klice) {
  const body = {};
  for (const k of klice) if (a[k] !== undefined) body[k] = a[k];
  if (a.person !== undefined && body.participants === undefined) body.participants = String(a.person || "").trim() ? [String(a.person).trim()] : [];
  return body;
}

// the people of an event as they are going to be saved
const invited = (a) => teloUdalosti(a, ["participants"]).participants;

// položka dávky jen s poli, která server bere (model občas přidá participants/calendar do položky — ty jsou společné)
function polozkaDavky(x) {
  const out = {};
  for (const k of ["title", "day", "time", "end_day", "end_time", "note", "place"]) if (x && x[k] !== undefined) out[k] = x[k];
  return out;
}

// „út 4. 11.“ / „Tue 4 Nov“
const DNY_CS = ["ne", "po", "út", "st", "čt", "pá", "so"];
const DNY_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function denTydne(day, L) {
  const m = String(day || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "";
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getDay();
  return (L === "en" ? DNY_EN : DNY_CS)[d] || "";
}

// Řádky karty create_events (všechny termíny, ať si uživatel všimne špatně přečteného data DŘÍV, než se uloží):
// [{ kdy, title, place, note, stav: ""|"dup"|"prekryv"|"minulost", info }] — stav počítá stejný rozbor jako server
function udalostiKarty(app, auth, L, a) {
  const E = require(`${__hooks}/events-api.js`);
  const H = require(`${__hooks}/helpers.js`);
  const body = { items: (Array.isArray(a.items) ? a.items : []).map(polozkaDavky) };
  for (const k of ["calendar", "participants", "remind_before_min"]) if (a[k] !== undefined) body[k] = a[k];
  const r = E.rozborDavky(app, auth, body, L === "en" ? "en" : "cs");
  if (r.error) return [];
  const dnes = H.nowLocalMinute().slice(0, 10);
  return r.polozky.map((p) => {
    const e = p.eff;
    const kdy = `${denTydne(e.day, L)} ${kdyUdalosti(e.day, e.time, e.end_day, e.end_time, L, true)}`.trim();
    let stav = "";
    let info = "";
    if (p.duplicita) stav = "dup";
    else if (e.day < dnes) stav = "minulost";
    else if (p.prekryv) { stav = "prekryv"; info = `${p.prekryv.title}${p.prekryv.time ? " " + p.prekryv.time + (p.prekryv.end_time ? "–" + p.prekryv.end_time : "") : ""}`; }
    return { kdy: kdy, title: shorten(e.title, 200), place: shorten(e.place, 200), note: shorten(e.note, 2000) || undefined, stav: stav, info: shorten(info, 240) };
  });
}

// kolize zdroje (409) pro model: kolidující rezervace + první volný čas téhož dne
function textKolize(j) {
  const nf = j && j.next_free;
  return `Error 409: ${(j && j.error) || "the room is already booked then"}${nf ? ` Next free slot that day: ${nf.time}–${nf.end_time} — offer it to the user (ask_user) instead of giving up.` : " No free slot that day — ask the user for another day."}`;
}

// názvy sdílených kalendářů pro chybová hlášení modelu
function seznamKalendaru(app, auth) {
  const E = require(`${HOOKS}/events-api.js`);
  const n = Object.values(E.kalendareMapa(app, auth)).filter((c) => !c.getBool("archived")).map((c) => `"${c.getString("name")}" (${c.getString("kind")})`);
  return n.length ? n.join(", ") : "none yet";
}

const NASTROJE = [
  { name: "list_reminders", skupina: "udalosti", kind: "read", description: "The user's timed reminders on map steps (id, step, when it fires); optional map_id / node_id filter.",
    parameters: { type: "object", properties: { map_id: { type: "string" }, node_id: { type: "string" } }, required: [], additionalProperties: false } },
  { name: "delete_reminder", skupina: "udalosti", kind: "write", description: "Remove a timed reminder from a map step (the deadline stays). reminder_id from list_reminders; when the step has exactly one reminder of the user it may be omitted. The user confirms first.",
    parameters: { type: "object", properties: { map_id: { type: "string" }, node_id: { type: "string" }, reminder_id: { type: "string" } }, required: ["map_id", "node_id"], additionalProperties: false } },
  // události a časové připomínky (19. 9. 2026) — skupina `udalosti`, zápis přes v1 dočasným klíčem
  // + týmový kalendář (14. 10. 2026): sdílené kalendáře (firemní / zasedačka / nepřítomnosti), konec události, kdo je pryč
  { name: "create_event", skupina: "udalosti", kind: "write", description: "Create a calendar EVENT with a time (meeting, call, dentist, video conference…) — NOT a task and not part of any map. Personal by default; `calendar` (a shared calendar name from list_calendars) makes it a company event (kind shared), a room/car booking (kind resource — needs time, end_time defaults to +60 min, an overlapping booking is refused and the error names the next free slot) or time off (kind absence — all-day, end_day for a range, `person` = who is away, default the user). Optional participants (e-mails of instance members from list_people — each sees it in their calendar) and a reminder N minutes before (in-app + e-mail). The user confirms first.",
    parameters: { type: "object", properties: { title: { type: "string" }, day: { type: "string", description: "YYYY-MM-DD" }, time: { type: "string", description: "HH:MM (24h); omit for an all-day event" }, end_day: { type: "string", description: "YYYY-MM-DD; last day of a multi-day event (vacation)" }, end_time: { type: "string", description: "HH:MM (24h); end of a timed event (room booking, meeting length)" }, note: { type: "string" }, place: { type: "string", description: "where it takes place (room 214, address, pitch); a room to BOOK is a shared calendar instead" }, participants: { type: "array", items: { type: "string" }, description: "e-mails of instance members (from list_people)" }, person: { type: "string", description: "absence only: e-mail of the person who is away (omit = the user)" }, remind_before_min: { type: "integer", description: "reminder N minutes before start (0 = at start); omit for no reminder" }, calendar: { type: "string", description: "name of a shared calendar (list_calendars); omit for a personal event" } }, required: ["title", "day"], additionalProperties: false } },
  // z pozvánky / rozpisu (22. 10. 2026): víc termínů na JEDNÉ kartě, zápis vše nebo nic, duplicity se přeskočí
  { name: "create_events", skupina: "udalosti", kind: "write", description: "Create SEVERAL calendar events at once on ONE card — every date of an invitation, a lecture or seminar schedule, kids' trainings or a class (a photo, PDF or pasted e-mail). Expand repetition (\"every Tuesday until January\") into single days; at most 30. Same title for the whole series. calendar / participants / remind_before_min apply to all items. An event already in the calendar (same title, day and time) is skipped. Time off goes one by one via create_event. The user confirms first.",
    parameters: { type: "object", properties: { items: { type: "array", minItems: 1, maxItems: 30, items: { type: "object", properties: { title: { type: "string" }, day: { type: "string", description: "YYYY-MM-DD" }, time: { type: "string", description: "HH:MM (24h); omit for all-day" }, end_day: { type: "string", description: "YYYY-MM-DD; only for a multi-day item" }, end_time: { type: "string", description: "HH:MM (24h)" }, place: { type: "string", description: "where it takes place" }, note: { type: "string", description: "short: lecturer, what to bring, price" } }, required: ["title", "day"], additionalProperties: false } }, calendar: { type: "string", description: "name of a shared calendar (list_calendars); omit for personal" }, participants: { type: "array", items: { type: "string" }, description: "e-mails of instance members invited to every item" }, remind_before_min: { type: "integer", description: "reminder N minutes before each start; omit for none" } }, required: ["items"], additionalProperties: false } },
  { name: "list_events", skupina: "udalosti", kind: "read", description: "The calendar events the user sees — own, invited and every event of the shared calendars (company events, room bookings, time off) — in a day range; default today−365 … +730. Optional calendar = one shared calendar only.",
    parameters: { type: "object", properties: { from: { type: "string", description: "YYYY-MM-DD" }, to: { type: "string", description: "YYYY-MM-DD" }, calendar: { type: "string", description: "name of a shared calendar" } }, required: [], additionalProperties: false } },
  { name: "update_event", skupina: "udalosti", kind: "write", description: "Change an EXISTING calendar event: move it (new_day/time), set its end (end_day/end_time), rename it, edit the note or participants, move it between calendars (calendar; \"\" = personal), or set/change/remove its reminder (\"remind me an hour before\" on an event already created = update_event with remind_before_min 60; remind false removes it). event_id = the id from list_events or the create result, or the exact title (add day when the title repeats). The user may change their own events, events in shared calendars as admin/manager, and their own time off. Moving the day of a multi-day event keeps its length. The user confirms first.",
    parameters: { type: "object", properties: { event_id: { type: "string" }, day: { type: "string", description: "YYYY-MM-DD, only to find the event by title when several share it; combine with new_day to move it" }, title: { type: "string" }, new_day: { type: "string", description: "YYYY-MM-DD" }, time: { type: "string", description: "HH:MM (24h); empty string = all-day" }, end_day: { type: "string", description: "YYYY-MM-DD; empty string = single day" }, end_time: { type: "string", description: "HH:MM (24h); empty string = no end time" }, note: { type: "string" }, place: { type: "string", description: "where it takes place; empty string = clear" }, participants: { type: "array", items: { type: "string" }, description: "the FULL new list of participant e-mails" }, remind: { type: "boolean", description: "false = remove the reminder" }, remind_before_min: { type: "integer", description: "reminder N minutes before start (0 = at start)" }, calendar: { type: "string", description: "shared calendar name; empty string = personal" } }, required: ["event_id"], additionalProperties: false } },
  { name: "delete_event", skupina: "udalosti", kind: "write", description: "Delete a calendar event (own; in a shared calendar as admin/manager; invitees lose it too). If the user was only invited, they leave the event instead. event_id = id from list_events or the exact title. Cannot be undone. The user confirms first.",
    parameters: { type: "object", properties: { event_id: { type: "string" }, day: { type: "string", description: "YYYY-MM-DD, only to find the event by title" } }, required: ["event_id"], additionalProperties: false } },
  { name: "list_calendars", skupina: "udalosti", kind: "read", description: "The shared calendars of the team — company events (shared), rooms and other bookable things (resource), vacations and time off (absence) — with who may add entries and whether time off needs approval. Use the names in create_event / update_event `calendar`.",
    parameters: { type: "object", properties: {}, required: [], additionalProperties: false } },
  { name: "who_is_away", skupina: "udalosti", kind: "read", description: "Who is away (vacation, time off from absence calendars) in a day range; default today … +14. One line per person and absence.",
    parameters: { type: "object", properties: { from: { type: "string", description: "YYYY-MM-DD" }, to: { type: "string", description: "YYYY-MM-DD" } }, required: [], additionalProperties: false } },
  { name: "create_calendar", skupina: "udalosti", kind: "write", description: "Create a SHARED calendar — only an admin or manager may (for a member: tell them to ask an admin). kind shared = company events; resource = a room, car or other bookable thing (overlapping bookings are refused); absence = vacations and time off (needs_approval true = new entries wait for an admin/manager decision; default false). visibility all = the whole team sees it (default); members = only the listed members (e-mails from list_people) + the creator, like a project shared with chosen people — an admin who is not listed does not see it. write_access admins = only admins/managers add entries (default all). The user confirms first.",
    parameters: { type: "object", properties: { name: { type: "string" }, kind: { type: "string", enum: ["shared", "resource", "absence"] }, color: { type: "string", description: "#RRGGBB" }, description: { type: "string" }, write_access: { type: "string", enum: ["all", "admins"] }, needs_approval: { type: "boolean" }, visibility: { type: "string", enum: ["all", "members"] }, members: { type: "array", items: { type: "string" }, description: "member e-mails who see the calendar (visibility members)" } }, required: ["name", "kind"], additionalProperties: false } },
  { name: "delete_calendar", skupina: "udalosti", kind: "write", description: "Delete a SHARED calendar (by name from list_calendars) together with ALL its events — admin or manager only, cannot be undone. The user confirms first.",
    parameters: { type: "object", properties: { calendar: { type: "string" } }, required: ["calendar"], additionalProperties: false } },
  { name: "decide_absence", skupina: "udalosti", kind: "write", description: "Approve or decline a TIME-OFF request (an absence waiting for approval) — admin or manager only. event_id from list_events / the request; note = reason or condition (shown to the requester). The user confirms first.",
    parameters: { type: "object", properties: { event_id: { type: "string" }, decision: { type: "string", enum: ["approved", "rejected"] }, note: { type: "string" } }, required: ["event_id", "decision"], additionalProperties: false } },
  { name: "create_reminder", skupina: "udalosti", kind: "write", description: "Set a TIMED reminder for a map node relative to its deadline: offset_days before the deadline (0 = on the deadline day, 1 = the day before) at time HH:MM. Does NOT change the deadline; the node must already have one (set it with update_node first, the user confirms, then call this). One reminder per node (calling again replaces it). The user confirms first.",
    parameters: { type: "object", properties: { map_id: { type: "string", description: "the exact map title" }, node_id: { type: "string", description: "the exact node title (from get_map)" }, offset_days: { type: "integer", description: "0 = on the deadline day, 1 = the day before, …" }, time: { type: "string", description: "HH:MM (24h)" } }, required: ["map_id", "node_id", "time"], additionalProperties: false } },
];

function vykonej(app, auth, L, name, args, ktx) {
  const M = require(`${__hooks}/mcp-tools.js`);
  const a = args || {};
  switch (name) {
    case "list_reminders": {
      const { mid, nid, error } = a.map_id ? SPOL().projectStep(app, auth, a, { optional: true }) : { mid: "", nid: "" };
      if (error) return { text: error };
      const rem = SPOL().pripominkyUzlu(app, auth, mid, nid);
      if (!rem.length) return { text: "No timed reminders." };
      const { jsonVal } = require(`${__hooks}/helpers.js`);
      const nazvy = {};
      const radky = rem.map((r) => {
        if (!nazvy[r.map_id]) { try { const m = app.findRecordById("goalmaps", r.map_id); nazvy[r.map_id] = { t: m.getString("title"), n: jsonVal(m, "nodes", []) }; } catch (err) { nazvy[r.map_id] = { t: "?", n: [] }; } }
        const uz = nazvy[r.map_id].n.find((x) => x.id === r.node_id);
        return `• ${r.fires_at} — "${uz ? ((uz.data || {}).title || (uz.data || {}).apexText || r.node_id) : r.node_id}" in "${nazvy[r.map_id].t}" (id: ${r.id}${r.fired ? ", already fired" : ""})`;
      });
      return { text: radky.join("\n") };
    }
    case "delete_reminder": {
      const { mid, nid, error } = SPOL().projectStep(app, auth, a);
      if (error) return { text: error };
      const rem = SPOL().pripominkyUzlu(app, auth, mid, nid);
      const r0 = a.reminder_id ? rem.find((r) => r.id === String(a.reminder_id)) : rem[0];
      if (!r0) return { text: "Error: reminder not found." };
      return SPOL().sDocasnymKlicem(app, auth, (v1) => {
        const r = v1("POST", `/v1/maps/${encodeURIComponent(mid)}/nodes/${encodeURIComponent(nid)}/reminders/${encodeURIComponent(r0.id)}/delete`, {});
        if (r.status !== 200) return { text: SPOL().chybaV1(r) };
        return { text: `Reminder removed (was ${r0.fires_at}); the deadline is unchanged.` };
      });
    }
    // ---------- události a časové připomínky (19. 9. 2026) ----------
    case "list_events": {
      const E = require(`${__hooks}/events-api.js`);
      const r = E.listEvents(app, auth, { from: a.from, to: a.to, calendar: a.calendar });
      const ev = (r.body && r.body.events) || [];
      if (!ev.length) return { text: `No events between ${r.body.from} and ${r.body.to}${a.calendar ? ` in calendar "${a.calendar}"` : ""}.` };
      return { text: M.DATA_FENCE + "\n\n" + ev.map((x) => `• ${M.renderEvent(x)}`).join("\n") };
    }
    case "list_calendars": {
      const E = require(`${__hooks}/events-api.js`);
      const r = E.listCalendars(app, auth);
      const c = ((r.body && r.body.calendars) || []).filter((x) => !x.archived);
      if (!c.length) return { text: "No shared calendars yet. An admin or manager can create them (create_calendar): e.g. company events, a meeting room, time off." };
      return { text: M.DATA_FENCE + "\n\n" + c.map((x) => `• ${M.renderCalendar(x)}`).join("\n") };
    }
    case "who_is_away": {
      const E = require(`${__hooks}/events-api.js`);
      const r = E.listAway(app, { from: a.from, to: a.to }, auth);
      const w = (r.body && r.body.away) || [];
      const asked = E.whoIsAway(app, r.body.from, r.body.to, auth, true); // "nobody" with two requests on the table misled (25 Dec 2026)
      if (!w.length && !asked.length) return { text: `Nobody is away between ${r.body.from} and ${r.body.to}.` };
      const list = (rows) => rows.map((x) => `• ${M.renderAway(x)}`).join("\n");
      return { text: M.DATA_FENCE + "\n\n" + (w.length ? list(w) : "Nobody has approved time off in this range.") + (asked.length ? `\n\nRequested, waiting for approval (mention them, they are not decided yet):\n${list(asked)}` : "") };
    }
    case "create_calendar": {
      return SPOL().sDocasnymKlicem(app, auth, (v1) => {
        const body = { name: a.name, kind: a.kind };
        for (const k of ["color", "description", "write_access", "needs_approval", "visibility", "members"]) if (a[k] !== undefined) body[k] = a[k];
        const r = v1("POST", "/v1/calendars", body);
        if (r.status !== 200) return { text: SPOL().chybaV1(r) };
        return { text: `Calendar created: ${M.renderCalendar(r.json.calendar)}. Who sees it: ${audience(r.json.calendar)}. Events go in via create_event with calendar "${r.json.calendar.name}". Tell the user only this.` };
      });
    }
    case "create_event": {
      return SPOL().sDocasnymKlicem(app, auth, (v1) => {
        const body = Object.assign({ title: a.title, day: a.day }, teloUdalosti(a, TELO_UDALOSTI));
        const r = v1("POST", "/v1/events", body);
        if (r.status === 409) return { text: textKolize(r.json) };
        if (r.status !== 200) return { text: SPOL().chybaV1(r) };
        const ev = r.json.event || {};
        const kdy = ev.remind ? ` Reminder fires ${ev.remind_before_min} min before start (in-app + e-mail if enabled), instance local time.` : "";
        const kal = inCalendar(app, auth, ev);
        return { text: `Event created: ${M.renderEvent(ev)}.${kal}${kdy} Tell the user only this.`, karta: { type: "vysledek", udalost_id: ev.id, udalost_den: ev.day } };
      });
    }
    case "create_events": {
      return SPOL().sDocasnymKlicem(app, auth, (v1) => {
        const body = { items: (Array.isArray(a.items) ? a.items : []).map(polozkaDavky) };
        for (const k of ["calendar", "participants", "remind_before_min"]) if (a[k] !== undefined) body[k] = a[k];
        const r = v1("POST", "/v1/events/batch", body);
        if (r.status !== 200) return { text: SPOL().chybaV1(r) };
        const ev = r.json.events || [];
        const sk = r.json.skipped || [];
        const preskoceno = sk.length ? ` Skipped ${sk.length} already in the calendar: ${sk.map((x) => `${x.day}${x.time ? " " + x.time : ""} ${x.title}`).join("; ")}.` : "";
        const kal = inCalendar(app, auth, ev[0]);
        return { text: `Created ${ev.length} event(s)${ev.length ? `: ${ev.map((x) => `${x.day}${x.time ? " " + x.time : ""}`).join(", ")}` : ""}.${kal}${preskoceno} Tell the user only this.`,
          pozvanka: { vytvoreno: ev.length, preskoceno: sk.length },
          karta: ev.length ? { type: "vysledek", udalost_id: ev[0].id, udalost_den: ev[0].day, serie: ev.length > 1 } : undefined };
      });
    }
    case "update_event": {
      const ev = udalostZaznam(app, auth, a.event_id, a.day);
      if (!ev) return { text: "Error: event not found." };
      return SPOL().sDocasnymKlicem(app, auth, (v1) => {
        const body = teloUdalosti(a, ["title", "time", "end_day", "end_time", "note", "place", "participants", "remind", "remind_before_min", "calendar"]);
        if (a.new_day !== undefined) body.day = a.new_day;
        if (body.remind_before_min !== undefined && body.remind === undefined) body.remind = true;
        const r = v1("POST", `/v1/events/${encodeURIComponent(ev.id)}`, body);
        if (r.status === 409) return { text: textKolize(r.json) };
        if (r.status !== 200) return { text: SPOL().chybaV1(r) };
        const e2 = r.json.event || {};
        const kdy = e2.remind ? ` Reminder fires ${e2.remind_before_min} min before start (in-app + e-mail if enabled), instance local time.` : " No reminder.";
        return { text: `Event updated: ${M.renderEvent(e2)}.${inCalendar(app, auth, e2)}${kdy} Tell the user only this.`, karta: { type: "vysledek", udalost_id: e2.id, udalost_den: e2.day } };
      });
    }
    case "delete_event": {
      const ev = udalostZaznam(app, auth, a.event_id, a.day, true);
      if (!ev) return { text: "Error: event not found." };
      const E = require(`${__hooks}/events-api.js`);
      const prava = E.pravaUdalosti(auth, ev, E.kalendarUdalosti(app, ev));
      const pozvany = !prava.meni; // kdo nesmí měnit, událost opouští (pozvaný) — jako v kalendáři
      if (pozvany && !prava.ucastnik) return { text: `Error: the user is not invited to "${ev.getString("title")}" and cannot change it — only its creator, or an admin or manager for a shared calendar. Tell the user.` };
      return SPOL().sDocasnymKlicem(app, auth, (v1) => {
        const r = v1("POST", `/v1/events/${encodeURIComponent(ev.id)}/${pozvany ? "leave" : "delete"}`, {});
        if (r.status !== 200) return { text: SPOL().chybaV1(r) };
        const kdy = `${ev.getString("day")}${ev.getString("time") ? " " + ev.getString("time") : ""}`;
        return { text: pozvany ? `The user left the event "${ev.getString("title")}" (${kdy}); it stays in the organizer's calendar.` : `Event "${ev.getString("title")}" (${kdy}) deleted.` };
      });
    }
    case "delete_calendar": {
      const E = require(`${__hooks}/events-api.js`);
      const c = E.kalendarZaznam(app, a.calendar, { user: auth });
      if (!c) return { text: `Error: calendar "${String(a.calendar || "")}" not found (list_calendars).` };
      return SPOL().sDocasnymKlicem(app, auth, (v1) => {
        const r = v1("POST", `/v1/calendars/${encodeURIComponent(c.id)}/delete`, {});
        if (r.status !== 200) return { text: SPOL().chybaV1(r) };
        return { text: `Calendar "${c.getString("name")}" deleted with ${r.json.events_deleted} event(s). Tell the user only this.` };
      });
    }
    case "decide_absence": {
      const ev = udalostZaznam(app, auth, a.event_id, "", true);
      if (!ev) return { text: "Error: event not found." };
      return SPOL().sDocasnymKlicem(app, auth, (v1) => {
        const r = v1("POST", `/v1/events/${encodeURIComponent(ev.id)}/decide`, { decision: a.decision, note: a.note || "" });
        if (r.status !== 200) return { text: SPOL().chybaV1(r) };
        const M2 = require(`${__hooks}/mcp-tools.js`);
        return { text: `Time off ${a.decision}: ${M2.renderEvent(r.json.event)}. The requester and the person away were notified. Tell the user only this.`, karta: { type: "vysledek", udalost_id: ev.id, udalost_den: ev.getString("day") } };
      });
    }
    case "create_reminder": {
      const { mid, nid, error } = SPOL().projectStep(app, auth, a);
      if (error) return { text: error };
      return SPOL().sDocasnymKlicem(app, auth, (v1) => {
        const r = v1("POST", `/v1/maps/${encodeURIComponent(mid)}/nodes/${encodeURIComponent(nid)}/reminders`,
          { offset_days: a.offset_days === undefined ? 0 : a.offset_days, time: a.time });
        if (r.status !== 200) return { text: SPOL().chybaV1(r) };
        const m = v1("GET", `/v1/maps/${encodeURIComponent(mid)}`);
        return { text: `Reminder set for "${r.json.node_title}" (deadline ${r.json.deadline}): fires on ${r.json.reminder.fires_at} instance local time (in-app + e-mail if enabled). The deadline is unchanged. Tell the user only this.`,
          // připomínka žije v kalendáři → odkaz karty vede tam, ne do mapy (klik-test Richarda 5. 10. 2026)
          karta: { type: "vysledek", map_id: mid, map_title: m.status === 200 ? m.json.title : "", node_id: nid, pripominka: true, den: r.json.deadline } };
      });
    }
    default: return { text: "Error: unknown tool " + name };
  }
}

function overZapis(app, auth, name, a) {
  switch (name) {
    case "delete_reminder": {
      const { mid, nid, error } = SPOL().projectStep(app, auth, a);
      if (error) return error;
      const rem = SPOL().pripominkyUzlu(app, auth, mid, nid);
      if (!rem.length) return `Error: the user has no timed reminder on "${SPOL().titulUzlu(app, auth, a.map_id, a.node_id)}" (list_reminders).`;
      if (a.reminder_id && !rem.some((r) => r.id === String(a.reminder_id))) return `Error: reminder "${String(a.reminder_id)}" not found on this node (list_reminders).`;
      if (!a.reminder_id && rem.length > 1) return `Error: the node has ${rem.length} reminders — pass reminder_id (list_reminders): ${rem.map((r) => `${r.id} (${r.fires_at})`).join(", ")}.`;
      return null;
    }
    // událost: tvar i účastníci se ověří PŘED kartou — model dostane chybu hned (neznámý
    // e-mail, špatný čas), uživatel nepotvrzuje něco, co server stejně odmítne
    case "create_event": {
      const E = require(`${__hooks}/events-api.js`);
      const body = Object.assign({ title: a.title, day: a.day }, teloUdalosti(a, TELO_UDALOSTI));
      const v = E.validateEvent(body, "en", null);
      if (v.error) return `Error: ${v.error}`;
      // sdílený kalendář: existuje, není archivovaný, uživatel do něj smí; zdroj = kolize ještě PŘED kartou
      let cal = null;
      if (v.data.calendar) {
        cal = E.kalendarZaznam(app, v.data.calendar, { user: auth });
        if (!cal) return `Error: calendar "${String(v.data.calendar)}" not found. Shared calendars: ${seznamKalendaru(app, auth)}. Omit calendar for a personal event.`;
        const w = E.smiZapisovat(auth, cal, "en");
        if (w.error) return `Error: ${w.error.body.error}`;
      }
      if (v.data.participants && v.data.participants.length) {
        const p = E.resolveParticipants(app, v.data.participants, auth.id, "en", { keepOwner: !!cal && cal.getString("kind") === "absence" });
        if (p.error) return `Error: ${p.error} Use list_people for valid e-mails.`;
      }
      const cr = E.checkEventRange({ day: v.data.day, time: v.data.time || "", end_day: v.data.end_day || "", end_time: v.data.end_time || "" }, cal, "en");
      if (cr.error) return `Error: ${cr.error}`;
      if (cal && cal.getString("kind") === "resource") {
        const k = E.najdiKolizi(app, cal.id, cr.data, "");
        if (k) { const kr = E.rozsahUdalosti(k.rec); return textKolize({ error: `"${cal.getString("name")}" is already booked then: "${k.rec.getString("title")}" ${kr.od.slice(11)}–${kr.do.slice(11)}.`, next_free: k.next_free }); }
      }
      return null;
    }
    // víc událostí: celá dávka se ověří PŘED kartou stejnou funkcí, kterou pak volá server (rozborDavky)
    case "create_events": {
      const E = require(`${__hooks}/events-api.js`);
      const body = { items: (Array.isArray(a.items) ? a.items : []).map(polozkaDavky) };
      for (const k of ["calendar", "participants", "remind_before_min"]) if (a[k] !== undefined) body[k] = a[k];
      const r = E.rozborDavky(app, auth, body, "en");
      if (r.error) {
        const msg = r.error.body.error;
        if (/calendar/i.test(msg) && body.calendar && r.error.status === 404) return `Error: ${msg} Shared calendars: ${seznamKalendaru(app, auth)}. Omit calendar for personal events.`;
        return `Error: ${msg}${/participant|member|e-mail/i.test(msg) ? " Use list_people for valid e-mails." : ""} Nothing was written — fix the item and call create_events again with ALL items.`;
      }
      if (r.polozky.every((p) => p.duplicita)) return "Error: all these events are already in the calendar (same title, day and time) — nothing to add. Tell the user.";
      return null;
    }
    case "create_calendar": {
      const E = require(`${__hooks}/events-api.js`);
      const { jeAdminNeboManazer, normText } = require(`${__hooks}/helpers.js`);
      if (!jeAdminNeboManazer(auth)) return "Error: only an admin or manager can create shared calendars. Tell the user to ask an admin (or an admin can do it in Organization settings).";
      const name = String(a.name || "").trim();
      if (!name) return "Error: name is required.";
      if (E.CALENDAR_KINDS.indexOf(String(a.kind || "")) < 0) return `Error: kind must be one of ${E.CALENDAR_KINDS.join(", ")}.`;
      const n = normText(name);
      if (Object.values(E.kalendareMapa(app)).some((c) => normText(c.getString("name")) === n)) return `Error: a calendar named "${name}" already exists (list_calendars).`;
      if (a.members !== undefined) {
        if (!Array.isArray(a.members)) return "Error: members must be an array of member e-mails.";
        // the list alone would be saved and mean nothing — the whole team would see the calendar
        if (a.members.length && a.visibility !== "members") return "Error: a list of members works only with visibility \"members\". Call create_calendar again with visibility \"members\" (only they and the user see the calendar), or without members (the whole team sees it).";
        const p = E.resolveParticipants(app, a.members, auth.id, "en", { keepOwner: true });
        if (p.error) return `Error: ${p.error} Use list_people for valid e-mails.`;
      }
      return null;
    }
    // úprava/smazání události: existuje, uživatel ji smí měnit (pozvaný ji jen opouští), změna je validní — chyba modelu
    // hned, ne po potvrzení (klik-test 4. 10.: „přidat připomínku“ k hotové události dřív nešlo vůbec)
    case "update_event": case "delete_event": {
      const E = require(`${__hooks}/events-api.js`);
      const ev = udalostZaznam(app, auth, a.event_id, a.day, name === "delete_event");
      if (!ev) return eventError(app, auth, a.event_id, a.day, name === "delete_event", `Error: event "${String(a.event_id || "")}" not found among the user's ${name === "delete_event" ? "" : "own "}events${name === "delete_event" ? "" : " (nor among shared-calendar events the user may change)"} (use list_events and pass the id${name === "delete_event" ? "" : "; an invited event can only be left — delete_event removes it from the user's calendar"}).`);
      // archivovaný kalendář je jen pro čtení i pro existující události (v1 by vrátilo 400 — model to má vědět hned);
      // pozvaný, který událost jen opouští, archivem omezený není
      const kalArch = E.kalendarUdalosti(app, ev);
      if (kalArch && kalArch.getBool("archived") && (name === "update_event" || E.pravaUdalosti(auth, ev, kalArch).meni)) {
        return `Error: the calendar "${kalArch.getString("name")}" is archived — its events are read-only. An admin can unarchive it first.`;
      }
      if (name === "delete_event") return null;
      const zmeny = teloUdalosti(a, ["title", "time", "end_day", "end_time", "note", "place", "participants", "remind", "remind_before_min", "calendar"]);
      if (a.new_day !== undefined) zmeny.day = a.new_day;
      if (!Object.keys(zmeny).length) return "Error: pass at least one change (title, new_day, time, end_day, end_time, note, place, participants, calendar, remind or remind_before_min).";
      if (zmeny.remind_before_min !== undefined && zmeny.remind === undefined) zmeny.remind = true;
      const v = E.validateEvent(zmeny, "en", ev);
      if (v.error) return `Error: ${v.error}`;
      let cal = E.kalendarUdalosti(app, ev);
      if (v.data.calendar !== undefined) {
        if (!v.data.calendar) cal = null;
        else {
          const c = E.kalendarZaznam(app, v.data.calendar, { user: auth });
          if (!c) return `Error: calendar "${String(v.data.calendar)}" not found. Shared calendars: ${seznamKalendaru(app, auth)}.`;
          if (c.id !== ev.getString("calendar")) { const w = E.smiZapisovat(auth, c, "en"); if (w.error) return `Error: ${w.error.body.error}`; }
          cal = c;
        }
      }
      if (v.data.participants && v.data.participants.length) {
        const p = E.resolveParticipants(app, v.data.participants, auth.id, "en", { keepOwner: !!cal && cal.getString("kind") === "absence" });
        if (p.error) return `Error: ${p.error} Use list_people for valid e-mails.`;
      }
      const eff = {
        day: v.data.day !== undefined ? v.data.day : ev.getString("day"),
        time: v.data.time !== undefined ? v.data.time : ev.getString("time"),
        end_day: v.data.end_day !== undefined ? v.data.end_day : ev.getString("end_day"),
        end_time: v.data.end_time !== undefined ? v.data.end_time : ev.getString("end_time"),
      };
      const cr = E.checkEventRange(eff, cal, "en");
      if (cr.error) return `Error: ${cr.error}`;
      if (cal && cal.getString("kind") === "resource") {
        const k = E.najdiKolizi(app, cal.id, cr.data, ev.id);
        if (k) { const kr = E.rozsahUdalosti(k.rec); return textKolize({ error: `"${cal.getString("name")}" is already booked then: "${k.rec.getString("title")}" ${kr.od.slice(11)}–${kr.do.slice(11)}.`, next_free: k.next_free }); }
      }
      return null;
    }
    case "delete_calendar": {
      const E = require(`${__hooks}/events-api.js`);
      const { jeAdminNeboManazer } = require(`${__hooks}/helpers.js`);
      if (!jeAdminNeboManazer(auth)) return "Error: only an admin or manager can delete shared calendars.";
      if (!E.kalendarZaznam(app, a.calendar, { user: auth })) return `Error: calendar "${String(a.calendar || "")}" not found. Shared calendars: ${seznamKalendaru(app, auth)}.`;
      return null;
    }
    case "decide_absence": {
      const E = require(`${__hooks}/events-api.js`);
      const { jeAdminNeboManazer } = require(`${__hooks}/helpers.js`);
      if (!jeAdminNeboManazer(auth)) return "Error: only an admin or manager can approve time off.";
      const ev = udalostZaznam(app, auth, a.event_id, "", true);
      if (!ev) return eventError(app, auth, a.event_id, "", true, `Error: event "${String(a.event_id || "")}" not found (use list_events and pass the id).`);
      const cal = E.kalendarUdalosti(app, ev);
      if (!cal || cal.getString("kind") !== "absence") return "Error: this event is not time off (absence calendar).";
      if (!ev.getString("status")) return "Error: this time off needs no approval (the calendar has approval switched off).";
      if (a.decision !== "approved" && a.decision !== "rejected") return "Error: decision must be approved or rejected.";
      if (String(a.note || "").length > 500) return "Error: note is too long (max 500 characters).";
      return null;
    }
    // připomínka: uzel musí mít termín a čas nesmí být v minulosti — jinak by karta
    // slíbila připomenutí, které nepřijde (stejný důvod jako u chybaTerminovehoPravidla)
    case "create_reminder": {
      const { node, error } = SPOL().projectStep(app, auth, a);
      if (error) return error;
      const E = require(`${__hooks}/events-api.js`);
      const { dayMinusDays, nowLocalMinute } = require(`${__hooks}/helpers.js`);
      const d = node.data || {};
      if (!E.validDay(d.deadline)) return `Error: the node "${d.title || a.node_id}" has no deadline — a reminder is tied to the deadline. First set the deadline with update_node (the user confirms), then call create_reminder.`;
      if (!E.TIME_RE.test(String(a.time || ""))) return `Error: time must be HH:MM (24h), got "${String(a.time || "")}".`;
      const off = a.offset_days === undefined ? 0 : Number(a.offset_days);
      if (!Number.isInteger(off) || off < 0 || off > E.MAX_OFFSET_DAYS) return `Error: offset_days must be an integer 0–${E.MAX_OFFSET_DAYS}.`;
      const kdy = dayMinusDays(String(d.deadline), off) + " " + a.time;
      if (kdy <= nowLocalMinute()) return `Error: the reminder would fire on ${kdy}, which has already passed (deadline ${d.deadline}). Choose a later time or a smaller offset.`;
      return null;
    }
    default: return null;
  }
}

// „20. 10. 14:00–15:00“ · „20. 10.–24. 10. (celý den)“ · „20. 10. (celý den)“; bezCelyDen = u původního času vynechat „(celý den)“
function kdyUdalosti(day, time, endDay, endTime, L, bezCelyDen) {
  const cs = L !== "en";
  const d1 = SPOL().datumKratce(day, L);
  const d2 = endDay && endDay !== day ? SPOL().datumKratce(endDay, L) : "";
  if (time) {
    if (d2) return `${d1} ${time} → ${d2}${endTime ? " " + endTime : ""}`;
    return `${d1} ${time}${endTime ? "–" + endTime : ""}`;
  }
  const dny = d2 ? `${d1}–${d2}` : d1;
  return bezCelyDen ? dny : `${dny} ${cs ? "(celý den)" : "(all day)"}`;
}

function popisAkce(app, auth, L, name, a) {
  const cs = L !== "en";
  const { nazevMapy, uzelData, nazevUzlu } = SPOL().pojmenovani(app, auth);
  // always with the e-mail (an invitation lets the person see the event, and anybody may call themselves "Jan Novák"); the user
  // knows who they are
  const people = (list) => { const who = SPOL().jmenaLidi(app, auth); return (Array.isArray(list) ? list : []).map((p) => (p === auth.email() ? who(p) : who.sEmailem(shorten(p, 254)))).filter(Boolean).join(", "); };
  // names stand between quotation marks, and some of them were written by somebody else
  const nm = (text, max) => shorten(SPOL().quotedName(text), max || 200);
  const calName = (c) => nm(c.getString("name"));
  switch (name) {
    case "delete_reminder": {
      const rem = SPOL().pripominkyUzlu(app, auth, SPOL().mapaId(app, auth, a.map_id), SPOL().uzelId(app, auth, SPOL().mapaId(app, auth, a.map_id), a.node_id));
      const r0 = a.reminder_id ? rem.find((r) => r.id === String(a.reminder_id)) : rem[0];
      const [den, cas] = String((r0 && r0.fires_at) || "").split(" "); // empty when the task has lost its deadline
      const kdy = cas ? ` (${SPOL().datumKratce(den, L)} ${cs ? "v" : "at"} ${cas})` : "";
      return cs ? `Zrušit připomínku k úkolu „${nazevUzlu(a.map_id, a.node_id)}“${kdy} — termín zůstává` : `Remove the reminder on "${nazevUzlu(a.map_id, a.node_id)}"${kdy} — the deadline stays`;
    }
    case "create_event": {
      const E = require(`${__hooks}/events-api.js`);
      const cal = a.calendar ? E.kalendarZaznam(app, a.calendar, { user: auth }) : null;
      const kind = cal ? cal.getString("kind") : "";
      // zdroj bez konce = +60 min (stejně jako server) — karta ukáže skutečný rozsah rezervace
      const cr = E.checkEventRange({ day: a.day, time: a.time || "", end_day: a.end_day || "", end_time: a.end_time || "" }, cal, "en");
      const rozsah = cr.data || { day: a.day, time: a.time, end_day: a.end_day, end_time: a.end_time };
      const kdy = kdyUdalosti(rozsah.day, rozsah.time, rozsah.end_day, rozsah.end_time, L);
      const casti = [];
      if (kind === "absence") {
        const kdo = people(invited(a)) || (cs ? "vy" : "you");
        casti.push(cs ? `Zapsat nepřítomnost: ${kdo} ${kdy} („${nm(a.title)}“)` : `Record time off: ${kdo} ${kdy} ("${nm(a.title)}")`);
      } else if (kind === "resource") {
        casti.push(cs ? `Rezervovat „${calName(cal)}“ ${kdy} — „${nm(a.title)}“` : `Book "${calName(cal)}" ${kdy} — "${nm(a.title)}"`);
      } else {
        casti.push(cs ? `Založit událost „${nm(a.title)}“ ${kdy}` : `Create the event "${nm(a.title)}" ${kdy}`);
      }
      if (cal && kind !== "resource") casti.push(cs ? `do kalendáře „${calName(cal)}“` : `in the calendar "${calName(cal)}"`);
      if (a.place) casti.push(cs ? `místo „${nm(a.place)}“` : `place "${nm(a.place)}"`);
      if (a.remind_before_min !== undefined) casti.push(cs ? `připomenout ${Number(a.remind_before_min) === 0 ? "v čas začátku" : `${a.remind_before_min} min předem`}` : `remind ${Number(a.remind_before_min) === 0 ? "at start" : `${a.remind_before_min} min before`}`);
      const lide = kind === "absence" ? "" : people(a.participants);
      if (lide) casti.push((cs ? "pozvat: " : "invite: ") + lide);
      return casti.join(" · ");
    }
    case "create_events": {
      const E = require(`${__hooks}/events-api.js`);
      const items = (Array.isArray(a.items) ? a.items : []).filter((x) => x && x.day);
      const dny = items.map((x) => String(x.day)).sort();
      const nazvy = items.map((x) => nm(x.title)).filter((x, i, arr) => x && arr.indexOf(x) === i);
      const nazev = nazvy.length === 1 ? (cs ? `„${nazvy[0]}“` : `"${nazvy[0]}"`) : "";
      const rozsah = dny.length ? (dny[0] === dny[dny.length - 1] ? SPOL().datumKratce(dny[0], L) : `${SPOL().datumKratce(dny[0], L)}–${SPOL().datumKratce(dny[dny.length - 1], L)}`) : "";
      const n = items.length;
      const slovo = cs ? (n === 1 ? "událost" : n >= 2 && n <= 4 ? "události" : "událostí") : (n === 1 ? "event" : "events");
      const casti = [cs ? `Přidat do kalendáře ${n} ${slovo}${nazev ? " " + nazev : ""} (${rozsah})` : `Add ${n} ${slovo}${nazev ? " " + nazev : ""} to the calendar (${rozsah})`];
      const cal = a.calendar ? E.kalendarZaznam(app, a.calendar, { user: auth }) : null;
      if (cal) casti.push(cs ? `do kalendáře „${calName(cal)}“` : `in the calendar "${calName(cal)}"`);
      if (a.remind_before_min !== undefined) casti.push(cs ? `připomenout ${Number(a.remind_before_min) === 0 ? "v čas začátku" : `${a.remind_before_min} min předem`}` : `remind ${Number(a.remind_before_min) === 0 ? "at start" : `${a.remind_before_min} min before`}`);
      const lide = people(a.participants);
      if (lide) casti.push((cs ? "pozvat: " : "invite: ") + lide);
      return casti.join(" · ");
    }
    case "create_calendar": {
      const druh = { shared: cs ? "společné akce" : "company events", resource: cs ? "místnost / zdroj, rezervace se nepřekrývají" : "room / resource, no overlapping bookings", absence: cs ? "nepřítomnosti" : "time off" }[String(a.kind)] || String(a.kind || "");
      const z = [cs ? `Založit sdílený kalendář „${nm(a.name, 80)}“ (${druh})` : `Create the shared calendar "${nm(a.name, 80)}" (${druh})`];
      const chosen = people((Array.isArray(a.members) ? a.members : []).filter((p) => String(p).trim().toLowerCase() !== auth.getString("email").toLowerCase()));
      if (a.visibility !== "members") z.push(cs ? "uvidí ho celý tým" : "the whole team will see it");
      else if (chosen) z.push(`${cs ? "uvidí ho jen: vy" : "only these people will see it: you"}, ${chosen}`);
      else z.push(cs ? "uvidíte ho jen vy" : "only you will see it");
      if (a.write_access === "admins") z.push(cs ? "zapisuje jen správce a manažer" : "only admins and managers add entries");
      if (a.needs_approval) z.push(cs ? "nepřítomnosti se schvalují" : "time off needs approval");
      return z.join(" · ");
    }
    case "update_event": case "delete_event": {
      const E = require(`${__hooks}/events-api.js`);
      const ev = udalostZaznam(app, auth, a.event_id, a.day, name === "delete_event");
      const nazev = ev ? ev.getString("title") : String(a.event_id || "");
      const kdyPuv = ev ? kdyUdalosti(ev.getString("day"), ev.getString("time"), ev.getString("end_day"), ev.getString("end_time"), L, true) : "";
      const calPuv = ev ? E.kalendarUdalosti(app, ev) : null;
      if (name === "delete_event") {
        if (ev && !E.pravaUdalosti(auth, ev, calPuv).meni) return cs ? `Odhlásit se z události „${nm(nazev)}“ ${kdyPuv} (pořadateli zůstane)` : `Leave the event "${nm(nazev)}" ${kdyPuv} (the organizer keeps it)`;
        const kde = calPuv ? (cs ? ` z kalendáře „${calName(calPuv)}“` : ` from the calendar "${calName(calPuv)}"`) : "";
        return cs ? `Smazat událost „${nm(nazev)}“ ${kdyPuv}${kde} — nejde vrátit, zmizí i ${calPuv ? "ostatním" : "pozvaným"}` : `Delete the event "${nm(nazev)}" ${kdyPuv}${kde} — cannot be undone, ${calPuv ? "others" : "invitees"} lose it too`;
      }
      const z = [];
      if (a.title !== undefined) z.push(cs ? `název „${nm(a.title)}“` : `title "${nm(a.title)}"`);
      if (a.new_day !== undefined || a.time !== undefined || a.end_day !== undefined || a.end_time !== undefined) {
        const den = a.new_day !== undefined ? a.new_day : (ev ? ev.getString("day") : "");
        const cas = a.time !== undefined ? a.time : (ev ? ev.getString("time") : "");
        let konecDen = a.end_day !== undefined ? a.end_day : (ev ? ev.getString("end_day") : "");
        if (a.new_day !== undefined && a.end_day === undefined && ev && ev.getString("end_day")) konecDen = ""; // délku dopočítá server
        const konecCas = a.end_time !== undefined ? a.end_time : (ev ? ev.getString("end_time") : "");
        z.push((cs ? "přesunout na " : "move to ") + kdyUdalosti(den, cas, konecDen, konecCas, L, true));
      }
      if (a.calendar !== undefined) {
        const c = a.calendar ? E.kalendarZaznam(app, a.calendar, { user: auth }) : null;
        z.push(a.calendar ? (cs ? `do kalendáře „${c ? calName(c) : nm(a.calendar, 80)}“` : `into the calendar "${c ? calName(c) : nm(a.calendar, 80)}"`) : (cs ? "jako osobní událost" : "as a personal event"));
      }
      if (a.remind === false) z.push(cs ? "zrušit připomínku" : "remove the reminder");
      else if (a.remind_before_min !== undefined) z.push(cs ? `připomenout ${Number(a.remind_before_min) === 0 ? "v čas začátku" : `${a.remind_before_min} min předem`}` : `remind ${Number(a.remind_before_min) === 0 ? "at start" : `${a.remind_before_min} min before`}`);
      else if (a.remind === true) z.push(cs ? "zapnout připomínku" : "turn the reminder on");
      if (a.participants !== undefined || a.person !== undefined) {
        const lide = people(invited(a));
        const absence = calPuv && calPuv.getString("kind") === "absence";
        z.push((absence ? (cs ? "kdo je pryč: " : "who is away: ") : (cs ? "pozvaní: " : "invitees: ")) + (lide || (cs ? "nikdo" : "nobody")));
      }
      if (a.place !== undefined) {
        const byl = ev ? nm(ev.getString("place")) : "";
        if (!a.place) z.push(cs ? `bez místa${byl ? ` (bylo „${byl}“)` : ""}` : `no place${byl ? ` (was "${byl}")` : ""}`);
        else z.push(cs ? `místo ${byl ? `„${byl}“ → ` : ""}„${nm(a.place)}“` : `place ${byl ? `"${byl}" → ` : ""}"${nm(a.place)}"`);
      }
      if (a.note !== undefined) z.push(a.note ? (cs ? "nová poznámka" : "new note") : (cs ? "bez poznámky" : "no note")); // its lines are in the box below
      return (cs ? `Změnit událost „${nm(nazev)}“ (${kdyPuv}): ` : `Change the event "${nm(nazev)}" (${kdyPuv}): `) + z.join(" · ");
    }
    case "delete_calendar": {
      const E = require(`${__hooks}/events-api.js`);
      const c = E.kalendarZaznam(app, a.calendar, { user: auth });
      const n = c ? E.calendarDto(c, auth, app).events_count : 0;
      const nazev = nm(c ? c.getString("name") : a.calendar, 80);
      return cs ? `Smazat sdílený kalendář „${nazev}“ i s ${n} ${n === 1 ? "událostí" : n >= 2 && n <= 4 ? "událostmi" : "událostmi"} — nejde vrátit` : `Delete the shared calendar "${nazev}" with its ${n} event(s) — cannot be undone`;
    }
    case "decide_absence": {
      const E = require(`${__hooks}/events-api.js`);
      const ev = udalostZaznam(app, auth, a.event_id, "", true);
      const d = ev ? E.eventDto(app, ev, auth) : null;
      const kdo = d ? people(d.away) : String(a.event_id || "");
      const kdy = d ? kdyUdalosti(d.day, "", d.end_day, "", L, true) : "";
      const nazev = d ? ` („${nm(d.title)}“)` : "";
      const pozn = a.note ? ` — ${shorten(a.note, 500)}` : "";
      if (a.decision === "rejected") return cs ? `Zamítnout nepřítomnost: ${kdo} ${kdy}${nazev}${pozn}` : `Decline the time off: ${kdo} ${kdy}${nazev.replace(/[„“]/g, '"')}${pozn}`;
      return cs ? `Schválit nepřítomnost: ${kdo} ${kdy}${nazev}${pozn}` : `Approve the time off: ${kdo} ${kdy}${nazev.replace(/[„“]/g, '"')}${pozn}`;
    }
    case "create_reminder": {
      const uzel = nazevUzlu(a.map_id, a.node_id);
      const termin = uzelData(a.map_id, a.node_id).deadline || "";
      const off = a.offset_days === undefined ? 0 : Number(a.offset_days);
      let den = "";
      try { const { dayMinusDays } = require(`${__hooks}/helpers.js`); if (/^\d{4}-\d{2}-\d{2}$/.test(termin)) den = dayMinusDays(termin, off); } catch (err) { /* bez dne */ }
      const kdy = cs
        ? (off === 0 ? "v den termínu" : off === 1 ? "den před termínem" : `${off} ${off <= 4 ? "dny" : "dní"} před termínem`) + (den ? ` (${SPOL().datumKratce(den, L)})` : "") + ` v ${a.time}`
        : (off === 0 ? "on the deadline day" : off === 1 ? "the day before the deadline" : `${off} days before the deadline`) + (den ? ` (${SPOL().datumKratce(den, L)})` : "") + ` at ${a.time}`;
      return cs ? `Připomenout „${uzel}“ (projekt „${nazevMapy(a.map_id)}“) ${kdy} — termín se nemění` : `Remind about "${uzel}" (project "${nazevMapy(a.map_id)}") ${kdy} — deadline unchanged`;
    }
    default: return "";
  }
}

// the second line of the card: the text that is going to be saved
function detailAkce(app, auth, L, name, a) {
  if (name === "create_event") return shorten(a.note, 2000);
  if (name === "create_calendar") return shorten(a.description, 500);
  return undefined;
}
// a note that is rewritten: [the text that is there now, the text that will be] (chat.js rewrittenText)
function rewrittenText(app, auth, name, a) {
  const ev = name === "update_event" && a.note !== undefined ? udalostZaznam(app, auth, a.event_id, a.day) : null;
  return ev ? [ev.getString("note"), a.note] : null;
}

// chat.js onlyChanges: what a Yes would only write again
function storedAs(app, auth, name, a) {
  const ev = name === "update_event" ? udalostZaznam(app, auth, a.event_id, a.day) : null;
  if (!ev) return [];
  const E = require(`${__hooks}/events-api.js`);
  const now = (k) => ev.getString(k);
  const same = (k) => String(a[k] || "").trim() === now(k).trim();
  const stays = (k, field) => a[k] === undefined || String(a[k] || "").trim() === now(field || k);
  const lasts = () => stays("end_day") || (!now("end_day") && a.end_day === now("day")); // the end on the same day is stored as none
  const reminds = () => ((a.remind === undefined ? a.remind_before_min !== undefined : !!a.remind)
    ? ev.getBool("remind") && (a.remind_before_min === undefined || Number(a.remind_before_min) === Number(ev.get("remind_before_min"))) : !ev.getBool("remind"));
  const comes = () => {
    const cal = E.kalendarUdalosti(app, ev);
    const away = !!cal && cal.getString("kind") === "absence";
    const { ids } = E.resolveParticipants(app, invited(a), now("owner"), "en", { keepOwner: away });
    const who = (list) => (away && !list.length ? [now("owner")] : list.slice()).sort().join(",");
    return !!ids && who(ids) === who(ev.get("participants") || []);
  };
  return ["title", "note", "place"].map((k) => [[k], () => same(k)]).concat([
    [["new_day", "time", "end_day", "end_time"], () => stays("new_day", "day") && stays("time") && lasts() && stays("end_time")],
    [["remind", "remind_before_min"], reminds],
    [["participants"], comes],
    [["calendar"], () => (a.calendar ? (E.kalendarZaznam(app, a.calendar, { user: auth }) || {}).id : "") === now("calendar")],
  ]);
}
// The absence a card asks to approve: approved are the days and the person it showed, not whatever they are later — and nobody
// else has decided about it since.
function seenNow(app, auth, name, a) {
  const ev = name === "decide_absence" ? udalostZaznam(app, auth, a.event_id, "", true) : null;
  return ev ? JSON.stringify(["title", "day", "end_day", "owner", "calendar", "status"].map((k) => ev.getString(k)).concat((ev.get("participants") || []).slice().sort())) : "";
}

module.exports = { NASTROJE, vykonej, overZapis, storedAs, seenNow, popisAkce, detailAkce, rewrittenText, udalostZaznam, udalostiKarty };
