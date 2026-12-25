// Content of the colourful mails — morning summary, daily digest, weekly overview. Built 1:1 from the mock-ups
// Richard approved on 9 Dec 2026 (kb-barevne-maily/faze0/vzor.js): the same blocks in the same order, real data.
// The blocks themselves live in mailTemplate.js (renderBlocks), the numbers in mailStats.js.
//
// Picture of the day (moodArt): one picture per day and mood, SHARED BY ALL FIRMS (Richard 9 Dec 2026) — drawn
// by our AI gateway (mode=mail_art) and served from it, 0 credits, also for firms without image generation.
// An instance whose AI does not go through our gateway (self-host) draws its own picture of the mood once a day
// when it has an image service; otherwise the mail goes without a picture.
// ⚠️ PocketBase JSVM: require() inside functions.

const MOOD_EMOJI = { celebrate: "🎉", catchup: "💪", monday: "🚀", busy: "⚡", calm: "☀️" };
const MAX_ITEMS = 8;          // task rows in the morning summary (as before: nobody reads more in a mail)
const MAX_DIGEST_ROWS = 10;   // the same as the classic digest (MAX_LINES)
const MAX_AHEAD = 5;
const MONTHS_CS_GEN = ["ledna", "února", "března", "dubna", "května", "června", "července", "srpna", "září", "října", "listopadu", "prosince"];
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// ---------- pictures ----------

// = gateway/app.py mail_art_prompt (the approved phase-0 prompts; winter identical, other seasons swap the phrase)
const ART_STYLE = "3D render, soft clay style, rounded shapes, warm studio lighting";
const ART_TAIL = "subject small and centered, calm space on the sides, no text, no letters, no numbers";
const ART_SEASONS = {
  winter: ["a calm winter morning with soft snowy light outside the window", "winter morning with soft snow", "a snowy hilltop"],
  spring: ["a fresh spring morning with blossoming branches outside the window", "spring morning with fresh green grass", "a green spring hilltop"],
  summer: ["a bright summer morning with warm sunlight through the window", "summer morning with warm sunlight", "a sunny summer hilltop"],
  autumn: ["a cozy autumn morning with golden leaves outside the window", "autumn morning with golden leaves", "an autumn hilltop with golden trees"],
};
function artPrompt(day, mood) {
  const m = Number(String(day).slice(5, 7));
  const season = [12, 1, 2].includes(m) ? "winter" : m <= 5 ? "spring" : m <= 8 ? "summer" : "autumn";
  const [win, out, hill] = ART_SEASONS[season];
  const scene = {
    celebrate: `a tidy desk with a cup of coffee, colorful confetti and streamers, a small golden trophy and a few balloons, a joyful celebration of finished work, ${win}`,
    calm: `a quiet tidy desk with a cup of tea, an open planner and a small plant, a peaceful light day ahead, ${win}`,
    busy: `a lively desk with a big mug of coffee, neat stacks of colorful folders and sticky notes, a busy but well organized day, energetic mood, ${win}`,
    catchup: `a winding mountain trail at sunrise with a small backpack and walking boots on the path, the summit in the distance, encouraging steady climb, ${out}`,
    monday: `an open window at sunrise, a fresh new planner with a ribbon, a cup of coffee and fresh flowers, a hopeful fresh start of the week, ${win}`,
    weekly: `a view from ${hill} over a winding road travelled behind, a small flag planted on the hill, feeling of a great week accomplished, golden sunrise`,
  }[mood];
  return scene ? `wide e-mail header picture: ${scene}, ${ART_STYLE}, ${ART_TAIL}` : "";
}

// the instance's own picture of the mood (self-host with its own image service): once per day and mood
function ownArt(app, o) {
  const O = require(`${__hooks}/obrazky.js`);
  const base = String(app.settings().meta.appURL || "").replace(/\/+$/, "");
  if (!base) return "";
  const title = "sumar:" + o.day + ":" + o.mood;
  try {
    // recognised by the server-only `banner` flag, NOT by the title — anybody may name a picture (checkup 5 Nov 2026)
    const done = app.findFirstRecordByFilter("ai_images", "banner = true && title = {:t} && stav = 'hotovo'", { t: title });
    if (done) return base + O.dto(done).url;
  } catch (err) { /* not drawn yet */ }
  if (o.draw && o.owner && O.dostupne(app)) {
    try {
      const rec = O.zaloz(app, o.owner.id, { prompt: artPrompt(o.day, o.mood), title: title, preset: "banner" }, { banner: true });
      const r = O.nakresli(app, o.owner, rec, O.konfigurace(app), o.L || "en", false, { system: true }); // 0 credits to the recipient
      if (r.status === 200) return base + r.body.obrazek.url;
      try { app.delete(rec); } catch (err) { /* nothing to clean */ }
    } catch (err) {
      try { app.logger().warn("mail art: own picture failed", "error", String(err).slice(0, 200)); } catch (e2) { /* the log is a bonus */ }
    }
  }
  const alt = artFallback(app, o.day, o.mood);
  return alt ? base + O.dto(alt).url : "";
}

// Some picture when the one of (day, mood) is missing and cannot be drawn (Richard 14 Dec 2026: "a picture should
// always go, even during an image outage — something drawn before"). Same order as the gateway (mail_art_fallback):
// another mood of the same day, the newest earlier picture of the same mood, the newest earlier one of any mood.
function artFallback(app, day, mood) {
  let rows = [];
  try { rows = app.findRecordsByFilter("ai_images", "banner = true && stav = 'hotovo'", "-created", 400, 0); } catch (err) { rows = []; }
  const list = [];
  for (const r of rows) {
    const m = String(r.getString("title") || "").match(/^sumar:(\d{4}-\d{2}-\d{2}):([a-z]+)$/);
    if (m && m[1] <= day) list.push({ rec: r, day: m[1], mood: m[2] });
  }
  list.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
  const pick = list.find((x) => x.day === day && x.mood !== mood)
    || list.find((x) => x.day < day && x.mood === mood)
    || list.find((x) => x.day < day);
  return pick ? pick.rec : null;
}

// absolute address of the picture of the day for (day, mood) or "" — o: { day, mood, draw, owner, L, cache }
function moodArt(app, o) {
  const key = o.day + "|" + o.mood + "|" + (o.draw ? 1 : 0);
  if (o.cache && Object.prototype.hasOwnProperty.call(o.cache, key)) return o.cache[key];
  let url = "";
  const H = require(`${__hooks}/helpers.js`);
  let c = null;
  try { c = H.aiConfig(app); } catch (err) { c = null; }
  let viaGateway = false;
  if (c && c.provider === "api" && c.url && !(c.source === "db" && H.aiHostBlocked(c.url))) {
    let res = null;
    try {
      res = $http.send({ url: c.url, method: "POST", timeout: 90,
        body: JSON.stringify({ mode: "mail_art", day: o.day, mood: o.mood, draw: !!o.draw }),
        headers: { "Content-Type": "application/json", "X-KB-Token": c.token || "" } });
    } catch (err) { res = null; }
    if (res && res.statusCode === 200 && res.json && /^https:\/\/[^\s"'<>]+\.jpg$/.test(String(res.json.url || ""))) url = String(res.json.url);
    // 400 = an AI service that does not know pictures of the day (not our gateway) → the instance draws its own;
    // anything else (not drawn yet, busy, down) = no picture today — our gateway is the one that draws
    viaGateway = !(res && res.statusCode === 400);
  }
  if (!url && !viaGateway) url = ownArt(app, o);
  if (o.cache) o.cache[key] = url;
  return url;
}

// ---------- small helpers ----------

// Czech vocative of a first name for the greeting ("Dobré ráno, Jano!"). Regular endings plus the common
// exceptions; a name it does not know stays as written (never worse than the nominative).
const VOC_EXCEPT = { pavel: "Pavle", karel: "Karle", zdeněk: "Zdeňku", přemysl: "Přemysle", hugo: "Hugo", ota: "Oto" };
const VOC_KEEP = ["dagmar", "ester", "miriam", "ingrid", "carmen", "karin", "ivet", "nikol", "ráchel", "rút", "ruth", "beatrix",
  "agnes", "edit", "judit", "kristin", "lilian", "vivien", "jasmin", "margit", "doris", "iris", "anet", "mariet", "elen"];
function vocative(name) {
  const n = String(name || "").trim();
  if (!/^[A-Za-zÁČĎÉĚÍŇÓŘŠŤÚŮÝŽáčďéěíňóřšťúůýž]{2,}$/.test(n)) return n;
  if (n === n.toUpperCase()) return n;                                     // JAN, JP: no lower-case ending on capitals
  const lo = n.toLowerCase();
  if (VOC_EXCEPT[lo]) return VOC_EXCEPT[lo];
  if (VOC_KEEP.includes(lo)) return n;
  if (/a$/.test(lo)) return n.slice(0, -1) + "o";                          // Jana → Jano, Nikola → Nikolo
  if (/[eiíoyýuůé]$/.test(lo)) return n;                                   // Lucie, Jiří, Ondřej handled below
  if (/ek$/.test(lo)) return n.slice(0, -2) + "ku";                        // Marek → Marku, Radek → Radku
  if (/[^aeiouyáéíóúůýě]r$/.test(lo)) return n.slice(0, -1) + "ře";        // Petr → Petře, Alexandr → Alexandře
  if (/(š|ž|č|ř|c|j|x)$/.test(lo)) return n + "i";                         // Tomáš → Tomáši, Ondřej → Ondřeji
  if (/(k|h|g)$/.test(lo)) return n + "u";                                 // Vojtěch → Vojtěchu, Patrik → Patriku
  if (/el$/.test(lo)) return n + "i";                                      // Daniel → Danieli, Michael → Michaeli
  return n + "e";                                                          // Jan → Jane, Richard → Richarde
}
// first name from the account name without the titles in front ("Ing. arch. Jan Novák"); an e-mail-like or empty name
// and a lone initial ("J. Novák") greet without a name
function firstName(u) {
  let n = "";
  // full_name is what the app shows and the profile edits (UserMenu, helpers userLabel); name is the older field
  try { n = String(u.getString("full_name") || u.getString("name") || "").trim().replace(/^(?:[^\s.]{2,}\.\s+)+/, "").split(/\s+/)[0] || ""; } catch (err) { n = ""; }
  if (/[@\d.]/.test(n) || n.length > 30) return "";
  return n.charAt(0).toUpperCase() + n.slice(1); // "jana" typed in lower case still greets "Jano"
}
// short day: cs "5. 12.", en "5 Dec"
function shortDay(L, ymd) {
  const m = String(ymd || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "";
  return L === "en" ? `${Number(m[3])} ${MONTHS_EN[Number(m[2]) - 1].slice(0, 3)}` : `${Number(m[3])}. ${Number(m[2])}.`;
}
// a week: short "1.–7. 12." / "1–7 Dec", long "1.–7. prosince" / "1–7 December"; across months both ends in full
function weekRange(L, from, to, long) {
  const [, m1, d1] = from.split("-").map(Number), [, m2, d2] = to.split("-").map(Number);
  if (L === "en") {
    const mon = (m) => (long ? MONTHS_EN[m - 1] : MONTHS_EN[m - 1].slice(0, 3));
    return m1 === m2 ? `${d1}–${d2} ${mon(m2)}` : `${d1} ${mon(m1)} – ${d2} ${mon(m2)}`;
  }
  const mon = (m) => (long ? " " + MONTHS_CS_GEN[m - 1] : ` ${m}.`);
  return m1 === m2 ? `${d1}.–${d2}.${mon(m2)}` : `${d1}.${mon(m1)} – ${d2}.${mon(m2)}`;
}
// a sentence from a pool cheer.<pool>.<i> — the same person gets the same one all day
function cheer(L, pool, seed, params) {
  const { t, STRINGS } = require(`${__hooks}/i18n.js`);
  let n = 0;
  while (STRINGS["cheer." + pool + "." + n]) n++;
  if (!n) return "";
  return t(L, "cheer." + pool + "." + require(`${__hooks}/mailStats.js`).pickIndex(n, seed), params);
}
// where a My day item opens: a step in its map (with its window); My day itself is on the home page
function itemUrl(base, it) {
  if (!base) return "";
  if (it.mapId) return base + "/map/" + it.mapId + "?node=" + encodeURIComponent(it.nodeId || it.id) + "&open=1";
  return base + "/";
}
const oneLine = (s, max) => String(s || "").replace(/\s+/g, " ").trim().slice(0, max);
const appBase = (app) => String(app.settings().meta.appURL || "").replace(/\/+$/, "");
function footer(app, L, offKey) {
  const { t } = require(`${__hooks}/i18n.js`);
  const { patickaRadky } = require(`${__hooks}/mailTemplate.js`);
  return [t(L, offKey)].concat(patickaRadky(t, L));
}

// ---------- morning summary ----------

// { stats, mood } of one person — first, because the picture depends on the mood
function dailyStatsOf(app, u, L, now) {
  const { t } = require(`${__hooks}/i18n.js`);
  const { buildMyDay } = require(`${__hooks}/helpers.js`);
  const my = buildMyDay(app, u.id, u.email(), { untitled: t(L, "sumar.untitled") });
  const s = require(`${__hooks}/mailStats.js`).dailyStats(app, u, my, now);
  return { my: my, s: s };
}

function dailyMail(app, u, sumar, L, now, ds, art) {
  const { t, plural, fmtDay } = require(`${__hooks}/i18n.js`);
  const { predmetOrg, nazevOrganizace } = require(`${__hooks}/mailTemplate.js`);
  const MS = require(`${__hooks}/mailStats.js`);
  const s = ds.s, sec = (ds.my && ds.my.sections) || {};
  const base = appBase(app);
  const seed = s.today + "|" + u.id;
  const name = firstName(u);
  const fact = {
    celebrate: s.record
      ? t(L, "mood.fact.record", { n: s.done, taskWord: plural(L, s.done, "task") })
      : t(L, "mood.fact.streak", { n: s.streak, dayWord: plural(L, s.streak, "dayRow") }),
    catchup: t(L, "mood.fact.catchup"), monday: t(L, "mood.fact.monday"),
    busy: t(L, "mood.fact.busy", { n: s.dueToday, taskWord: plural(L, s.dueToday, "task") }), calm: "",
  }[s.mood];
  const blocks = [{
    type: "hero", mood: s.mood, emoji: MOOD_EMOJI[s.mood],
    title: name ? t(L, "sumar.greet", { name: L === "cs" ? vocative(name) : name }) : t(L, "sumar.greetNoName"),
    sub: [fact, cheer(L, s.mood, seed)].filter(Boolean).join(" "),
  }];
  const ai = String(sumar.getString("text") || "").split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean).slice(0, 6);
  if (ai.length) blocks.push({ type: "quote", title: t(L, "sumar.aiTitle"), paragraphs: ai });
  blocks.push({ type: "stats", items: [
    { emoji: "⏰", value: s.overdue, label: t(L, "sumar.st.overdue"), tone: s.overdue ? "overdue" : "done" },
    { emoji: "📌", value: s.dueToday, label: t(L, "sumar.st.today"), tone: "today" },
    { emoji: "🗓️", value: s.week, label: t(L, "sumar.st.week"), tone: "week" },
    { emoji: "✅", value: s.done, label: t(L, "sumar.st.done"), tone: "done" },
  ] });
  if (s.streak > 0) {
    const max = s.streakNext || s.streak;
    blocks.push({ type: "progress", tone: "streak", on: "🔥", off: "⚪", value: s.streak, max: max,
      label: t(L, "sumar.streak", { n: s.streak, dayWord: plural(L, s.streak, "dayRow") }),
      note: s.streakNext
        ? t(L, "sumar.streakNext", { n: s.streakNext - s.streak, dayWord: plural(L, s.streakNext - s.streak, "dayRow"), badge: t(L, "badge.name" + s.streakNext) })
        : t(L, "sumar.streakTop") });
  }
  // a week without anything done gets no chart: seven zeros only discourage (not in the approved mock-ups, 9 Dec 2026)
  if (s.week7.some((x) => x.value > 0)) {
    blocks.push({ type: "chart", title: t(L, "sumar.chart"), note: s.record ? t(L, "sumar.chartNote") : "",
      bars: s.week7.map((x, i) => ({ value: x.value, label: t(L, "day.short." + MS.weekday(x.day)), highlight: i === s.week7.length - 1 })) });
  }
  if (s.badges.length) {
    blocks.push({ type: "badges", title: t(L, "sumar.badgesTitle"),
      items: s.badges.map((b) => ({ emoji: b.emoji, label: t(L, "badge." + b.id, b.params), isNew: b.isNew })) });
  }
  // the work: blocking → overdue → today; one item once, at most MAX_ITEMS rows, the count says how many in total
  const noIdeas = (a) => (a || []).filter((i) => i.kind !== "idea");
  const shown = {};
  let left = MAX_ITEMS;
  const groups = [];
  for (const [key, tone, list] of [["blocking", "overdue", noIdeas(sec.blocking)], ["overdue", "overdue", noIdeas(sec.overdue)], ["today", "today", noIdeas(sec.today)]]) {
    const fresh = list.filter((it) => !shown[it.kind + ":" + it.mapId + ":" + it.id]);
    if (!fresh.length) continue;
    const items = [];
    for (const it of fresh) {
      shown[it.kind + ":" + it.mapId + ":" + it.id] = true;
      if (left <= 0) continue;
      left--;
      const meta = key === "blocking" && it.blocks ? t(L, "sumar.waiting", { goal: oneLine(it.blocks, 60) })
        : [oneLine(it.mapTitle, 60), key === "overdue" ? shortDay(L, it.deadline) : ""].filter(Boolean).join(" · ");
      items.push({ text: oneLine(it.title, 120), meta: meta, url: itemUrl(base, it), urlText: t(L, "fun.open") });
    }
    groups.push({ title: t(L, "sumar.sec." + key), tone: tone, count: fresh.length, items: items });
  }
  const visible = groups.filter((g) => g.items.length);
  if (visible.length) blocks.push({ type: "sections", items: visible });
  if (base) blocks.push({ type: "button", text: t(L, "sumar.funButton"), url: base + "/" });
  return {
    subject: predmetOrg(app, t(L, "sumar.funSubject", { weekday: t(L, "day.full." + MS.weekday(s.today)), date: fmtDay(L, s.today) })),
    content: {
      blocks: blocks,
      obrazek: art ? { url: art, alt: t(L, "sumar.bannerAlt"), width: 1200, height: 400 } : null,
      paticka: footer(app, L, "sumar.mailOff"),
      org: nazevOrganizace(app),
    },
  };
}

// ---------- daily digest ----------

// which box of the digest a notification goes to
function digestGroup(type, extra) {
  const kind = String((extra && extra.kind) || "");
  if (type === "node_comment") return "comments";
  if (type === "node_assigned" && kind === "done") return "done";
  if (type === "node_assigned" && (kind === "" || kind === "delegated")) return "assigned";
  if (type === "deadline" || type.indexOf("deadline_request") === 0) return "due";
  return "other";
}

// rows = the person's current notifications of the window (newest first); art = picture address or ""
function digestMail(app, u, rows, L, art) {
  const { t, plural } = require(`${__hooks}/i18n.js`);
  const { predmetOrg, nazevOrganizace } = require(`${__hooks}/mailTemplate.js`);
  const { notifyTargetUrl, jsonVal } = require(`${__hooks}/helpers.js`);
  const base = appBase(app);
  const n = rows.length;
  const groups = { comments: [], assigned: [], due: [], done: [], other: [] };
  const maps = {}, mapTitle = {};
  for (const r of rows) {
    const extra = jsonVal(r, "extra", {}) || {};
    groups[digestGroup(r.getString("type"), extra)].push(r);
    const mid = r.getString("map");
    if (mid) maps[mid] = true;
  }
  const titleOf = (mid) => {
    if (!mid) return "";
    if (!(mid in mapTitle)) { try { mapTitle[mid] = app.findRecordById("goalmaps", mid).getString("title"); } catch (err) { mapTitle[mid] = ""; } }
    return mapTitle[mid];
  };
  const m = Object.keys(maps).length;
  const blocks = [{
    type: "hero", mood: "digest", emoji: "📬",
    title: t(L, n >= 5 ? "digest.heroBusy" : "digest.heroFew"),
    sub: m ? t(L, "digest.heroSub", { n: n, updateWord: plural(L, n, "update"), m: m, mapWord: plural(L, m, "mapIn") })
      : t(L, "digest.heroSubNoMap", { n: n, updateWord: plural(L, n, "update") }),
  }, { type: "stats", items: [
    { emoji: "💬", value: groups.comments.length, label: t(L, "digest.st.comments"), tone: "week" },
    { emoji: "👤", value: groups.assigned.length, label: t(L, "digest.st.assigned"), tone: "streak" },
    { emoji: "⏰", value: groups.due.length, label: t(L, "digest.st.due"), tone: "today" },
    { emoji: "✅", value: groups.done.length, label: t(L, "digest.st.done"), tone: "done" },
  ] }];
  let left = MAX_DIGEST_ROWS;
  const sections = [];
  for (const [key, tone] of [["comments", "week"], ["assigned", "streak"], ["due", "today"], ["done", "done"], ["other", "week"]]) {
    if (!groups[key].length) continue;
    const items = [];
    for (const r of groups[key]) {
      if (left <= 0) break;
      left--;
      const url = notifyTargetUrl(app, { type: r.getString("type"), mapId: r.getString("map"), nodeId: r.getString("node_id"),
        eventId: r.getString("event_id"), extra: jsonVal(r, "extra", {}) || {} });
      // the project after the row — unless the notification's own text already names it
      const text = oneLine(r.getString("text"), 200), project = oneLine(titleOf(r.getString("map")), 60);
      items.push({ text: text + (key === "done" ? " 🎉" : ""), meta: project && text.indexOf(project) < 0 ? project : "",
        url: url, urlText: url ? t(L, "fun.open") : "" });
    }
    if (items.length) sections.push({ title: t(L, "digest.sec." + key), tone: tone, count: groups[key].length, items: items });
  }
  if (sections.length) blocks.push({ type: "sections", items: sections });
  const done = groups.done.length;
  blocks.push({ type: "quote", paragraphs: [done
    ? t(L, "digest.quoteDone", { verb: plural(L, done, "finishedVerb"), n: done, taskWord: plural(L, done, "task") })
    : cheer(L, "digest", u.id + "|" + n)] });
  if (base) blocks.push({ type: "button", text: t(L, "digest.funButton"), url: base + "/notifications" });
  return {
    subject: predmetOrg(app, t(L, "digest.funSubject", { n: n, updateWord: plural(L, n, "update") })),
    content: {
      blocks: blocks,
      obrazek: art ? { url: art, alt: t(L, "sumar.bannerAlt"), width: 1200, height: 400 } : null,
      paticka: footer(app, L, "digest.funOff"),
      org: nazevOrganizace(app),
    },
  };
}

// ---------- weekly overview ----------

// null = nothing to say (no activity last week and nothing open) → no mail
function weeklyMail(app, u, L, now, artFor) {
  const { t, plural } = require(`${__hooks}/i18n.js`);
  const { buildMyDay } = require(`${__hooks}/helpers.js`);
  const { predmetOrg, nazevOrganizace } = require(`${__hooks}/mailTemplate.js`);
  const MS = require(`${__hooks}/mailStats.js`);
  const my = buildMyDay(app, u.id, u.email(), { untitled: t(L, "sumar.untitled") });
  const w = MS.weeklyStats(app, u, my, now);
  if (!w.total && !w.lastTotal && !w.ahead.length && !w.overdue) return null;
  const base = appBase(app);
  const seed = w.today + "|" + u.id;
  const rangeShort = weekRange(L, w.monday, w.sunday, false), rangeLong = weekRange(L, w.monday, w.sunday, true);
  const pct = w.lastTotal ? Math.round(((w.total - w.lastTotal) / w.lastTotal) * 100) : 0;
  let sub;
  if (!w.total) sub = t(L, "weekly.subZero", { range: rangeLong });
  else if (!w.lastTotal) sub = t(L, "weekly.subFirst", { range: rangeLong });
  else if (w.total > w.lastTotal) sub = t(L, "weekly.subMore", { range: rangeLong, pct: pct });
  else if (w.total < w.lastTotal) sub = t(L, "weekly.subLess", { range: rangeLong, last: w.lastTotal });
  else sub = t(L, "weekly.subSame", { range: rangeLong });
  const vs = w.lastTotal ? (pct > 0 ? "+" : pct < 0 ? "−" : "±") + Math.abs(pct) + " %" : (w.total ? "+" + w.total : "—");
  const blocks = [
    { type: "hero", mood: "weekly", emoji: w.total ? "🏆" : "🌱", title: w.total ? t(L, "weekly.heroTitle", { n: w.total }) : t(L, "weekly.heroTitleZero"), sub: sub },
    { type: "stats", items: [
      { emoji: "✅", value: w.total, label: t(L, "weekly.st.done"), tone: "done" },
      { emoji: "📈", value: vs, label: t(L, "weekly.st.vs"), tone: "week" },
      { emoji: "🔥", value: w.streak, label: t(L, "weekly.st.streak"), tone: "streak" },
      { emoji: "⏱️", value: w.onTime === null ? "—" : w.onTime + " %", label: t(L, "weekly.st.ontime"), tone: "today" },
    ] },
  ];
  let note = "";
  if (w.total) {
    const best = w.days.reduce((b, x) => (x.value > b.value ? x : b), w.days[0]);
    note = t(L, "day.best." + MS.weekday(best.day));
    if (!w.days[5].value && !w.days[6].value) note += " " + t(L, "weekly.weekendRest");
  }
  if (w.total) { // seven zeros only discourage — the zero week says it in words (hero)
    blocks.push({ type: "chart", title: t(L, "weekly.chart"), note: note,
      bars: w.days.map((x) => ({ value: x.value, label: t(L, "day.short." + MS.weekday(x.day)) })) });
  }
  if (w.badges.length) {
    blocks.push({ type: "badges", title: t(L, "weekly.badgesTitle"),
      items: w.badges.map((b) => ({ emoji: b.emoji, label: t(L, "badge." + b.id, b.params), isNew: b.isNew })) });
  }
  if (w.top.length) {
    blocks.push({ type: "heading", text: t(L, "weekly.topTitle") });
    blocks.push({ type: "sections", items: [{ title: "", tone: "done", items: w.top.map((m, i) => {
      const full = m.all ? Math.round((m.done / m.all) * 10) : 0;
      return { text: ["🥇", "🥈", "🥉"][i] + " " + oneLine(m.title, 60), meta: `${m.done}/${m.all}`, bar: "🟩".repeat(full) + "⬜".repeat(10 - full) };
    }) }] });
  }
  if (w.brain) {
    blocks.push({ type: "progress", tone: "streak", on: "🧠", off: "⚪", value: w.brain.count, max: w.brain.total,
      label: t(L, "weekly.brain", { n: w.brain.count, total: w.brain.total }),
      note: w.brain.count < w.brain.total
        ? t(L, "weekly.brainNext", { n: w.brain.total - w.brain.count, gameWord: plural(L, w.brain.total - w.brain.count, "game") })
        : t(L, "weekly.brainFull") });
  }
  if (w.ahead.length) {
    blocks.push({ type: "sections", items: [{ title: t(L, "weekly.aheadTitle"), tone: "week", count: w.ahead.length,
      items: w.ahead.slice(0, MAX_AHEAD).map((it) => ({ text: oneLine(it.title, 120),
        meta: /^\d{4}-\d{2}-\d{2}/.test(String(it.deadline || "")) ? t(L, "day.short." + MS.weekday(String(it.deadline).slice(0, 10))) : "",
        url: itemUrl(base, it), urlText: "→" })) }] });
  }
  blocks.push({ type: "quote", title: t(L, "weekly.quoteTitle"), paragraphs: [cheer(L, w.total ? "weekly" : "weeklyZero", seed, { n: w.total })] });
  if (base) blocks.push({ type: "button", text: t(L, "weekly.button"), url: base });
  const art = artFor ? artFor() : "";
  return {
    subject: predmetOrg(app, w.total ? t(L, "weekly.subject", { range: rangeShort, n: w.total }) : t(L, "weekly.subjectZero", { range: rangeShort })),
    week: w,
    content: {
      blocks: blocks,
      obrazek: art ? { url: art, alt: t(L, "weekly.artAlt"), width: 1200, height: 400 } : null,
      paticka: footer(app, L, "weekly.off"),
      org: nazevOrganizace(app),
    },
  };
}

module.exports = { artPrompt, moodArt, ownArt, artFallback, vocative, firstName, shortDay, weekRange, cheer, itemUrl, digestGroup,
  dailyStatsOf, dailyMail, digestMail, weeklyMail, MOOD_EMOJI };
