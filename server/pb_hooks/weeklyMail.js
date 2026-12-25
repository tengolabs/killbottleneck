// Weekly overview e-mail (new 9 Dec 2026, approved mock-up "tyden"): every Monday morning what the person
// finished last week — the count, last week vs the week before, the streak, on time, a chart by day, badges,
// the maps where it went best, brain training, what is coming up this week — with the picture of the week.
//
// Decisions (Richard 9 Dec 2026):
//  · ON for everybody with e-mails enabled; the owner turns it off in Settings → Notifications
//    (users.weekly_email_off); notify_email_mode = "none" silences it like every other e-mail
//  · KB_WEEKLY_EMAIL_MAX mails per instance and week (default 100; hosted instances 20, tenant-add.sh) —
//    Brevo has 300 mails a day for the whole fleet
//  · an empty week (nothing done in the last two weeks and nothing open) sends nothing
// Whoever signed up this week was not here in the reported one and starts with the next overview (S5-04).
// Never twice: one mail_budget row per person and week (`weekly:<Monday>`, unique with the user) is written
// BEFORE sending; a failed send removes it so the next run tries again.
// When: Monday from the morning summary's time + 30 min (summaryHour/summaryMinute), KB_WEEKLY_HOUR moves the hour.
// ⚠️ PocketBase JSVM: require() inside functions.

function cap() {
  const { env } = require(`${__hooks}/helpers.js`);
  const n = parseInt(env("WEEKLY_EMAIL_MAX"), 10);
  return n >= 0 ? n : 100;
}

// [hour, minute] of the weekly run on this instance
function startTime(app) {
  const H = require(`${__hooks}/helpers.js`);
  const h = parseInt(H.env("WEEKLY_HOUR"), 10);
  const minute = H.summaryMinute(app);
  if (h >= 0 && h <= 23) return [h, minute];
  const at = H.summaryHour() * 60 + minute + 30;
  return [Math.min(23, Math.floor(at / 60)), at >= 24 * 60 ? 59 : at % 60];
}

// should the every-minute cron run a batch now? Monday only, then the same rhythm as the summaries
function due(app, now) {
  if (now.getDay() !== 1) return false;
  const H = require(`${__hooks}/helpers.js`);
  const [h, m] = startTime(app);
  return H.summaryCronDue(now, h, m);
}

// Sends the overview of last week. Returns the number of mails sent; never throws (one person must not stop the batch).
function send(app, opts) {
  if (!app.settings().smtp.enabled) return 0;
  const H = require(`${__hooks}/helpers.js`);
  if (H.pracovatSeNesmi()) return 0; // a locked instance is read-only: nobody could tick the work off, nor turn the overview off
  const { userLang } = require(`${__hooks}/i18n.js`);
  const { mailHtml, mailText } = require(`${__hooks}/mailTemplate.js`);
  const C = require(`${__hooks}/mailContent.js`);
  const MS = require(`${__hooks}/mailStats.js`);
  const now = (opts && opts.now) || new Date();
  const today = H.instanceDay(now);
  const monday = MS.mondayOf(today);
  const marker = "weekly:" + monday;
  const artDay = H.instanceDay(new Date()); // the picture is always today's (opts.now only moves the reported week, for tests)
  let people = [];
  try { people = app.findRecordsByFilter("users", "weekly_email_off = false && notify_email_mode != 'none'", "", 2000, 0); } catch (err) { return 0; }
  if (!people.length) return 0;
  let sentBefore = 0;
  try { sentBefore = app.findRecordsByFilter("mail_budget", "day = {:d} && sent > 0", "", 5000, 0, { d: marker }).length; } catch (err) { sentBefore = 0; }
  let left = cap() - sentBefore;
  const pictures = {};
  let sent = 0;
  for (const u of people) {
    if (left <= 0) { try { app.logger().warn("weekly_email: the weekly cap is used up", "max", cap()); } catch (e2) { /* the log is a bonus */ } break; }
    let row = null;
    try {
      if (H.instanceDay(new Date(u.getString("created").replace(" ", "T"))) >= monday) continue;
      try { if (app.findFirstRecordByFilter("mail_budget", "user = {:u} && day = {:d}", { u: u.id, d: marker })) continue; } catch (err) { /* not yet this week */ }
      const L = userLang(u);
      const m = C.weeklyMail(app, u, L, now, () => C.moodArt(app, { day: artDay, mood: "weekly", draw: true, owner: u, L: L, cache: pictures }));
      if (!m) continue; // an empty week: nothing to say
      row = new Record(app.findCollectionByNameOrId("mail_budget"));
      row.set("user", u.id); row.set("day", marker); row.set("sent", -1);
      app.save(row); // the unique (user, day) index stops a parallel run here
      app.newMailClient().send(new MailerMessage({
        from: { address: app.settings().meta.senderAddress, name: app.settings().meta.senderName },
        to: [{ address: u.email() }],
        subject: m.subject,
        html: mailHtml(m.content),
        text: mailText(m.content),
      }));
      row.set("sent", 1);
      app.save(row);
      sent++; left--;
    } catch (err) {
      if (row && row.getInt("sent") !== 1) { try { app.delete(row); } catch (e2) { /* stays: no second mail this week */ } }
      try { app.logger().warn("weekly_email: a person failed", "user", u.id, "error", String(err).slice(0, 200)); } catch (e2) { /* the log is a bonus */ }
    }
  }
  return sent;
}

module.exports = { send, due, cap, startTime };
