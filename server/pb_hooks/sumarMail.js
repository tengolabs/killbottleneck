// Denní sumář e-mailem s ilustrací (fáze 5 obrázků, 29. 10. 2026). Dřív sumář žil jen v aplikaci (Můj den).
// Volitelné: users.sumar_email zapne uživatel sám (Nastavení notifikací); režim e-mailů „Nic“ ho přebíjí.
// Odchází hned po ranním generování sumářů (runDailySummaries) — jeden mail na den a sumář (daily_summaries.odeslano).
// Picture 1200×400: one per day and MOOD, shared by all firms (see below). Without it the mail goes without a picture.
// ⚠️ Brevo má strop 300 mailů/den na všechny instance → KB_SUMAR_EMAIL_MAX (výchozí 100) mailů na instanci a den.
// ⚠️ PocketBase JSVM: require() uvnitř funkcí.


function strop() {
  const { env } = require(`${__hooks}/helpers.js`);
  const n = parseInt(env("SUMAR_EMAIL_MAX"), 10);
  return n >= 0 ? n : 100;
}

// The look (9 Dec 2026, approved mock-ups): a colourful mail with a picture that matches the person's day —
// the picture is drawn once per day and mood for ALL firms by our AI gateway (mailContent.moodArt), the mail
// itself is composed by mailContent.dailyMail (hero, AI text, tiles, streak, week chart, badges, tasks, button).
// Until 9 Dec 2026 one painted banner per instance and day (title sumar:<day>) and plain paragraphs.

// Pošle dnešní sumáře těm, kdo o ně stojí. Vrací počet odeslaných mailů. Nikdy nehází (pád jednoho nezastaví dávku).
// opts.withoutText: an instance without AI — the mail goes out without the AI paragraph.
function odesli(app, opts) {
  if (!app.settings().smtp.enabled) return 0;
  const { instanceDay } = require(`${__hooks}/helpers.js`);
  const { userLang } = require(`${__hooks}/i18n.js`);
  const { mailHtml, mailText } = require(`${__hooks}/mailTemplate.js`);
  const C = require(`${__hooks}/mailContent.js`);
  const now = new Date();
  const den = instanceDay(now);
  let lide = [];
  try { lide = app.findRecordsByFilter("users", "sumar_email = true && notify_email_mode != 'none'", "", 1000, 0); } catch (err) { return 0; }
  if (!lide.length) return 0;
  let uz = 0;
  try { uz = app.findRecordsByFilter("daily_summaries", "date = {:d} && odeslano = true", "", 5000, 0, { d: den }).length; } catch (err) { uz = 0; }
  let zbyva = strop() - uz;
  const obrazky = {}; // picture of each mood asked for once per run
  let poslano = 0;
  for (const u of lide) {
    if (zbyva <= 0) { try { app.logger().warn("sumar_email: denní strop mailů vyčerpán", "max", strop()); } catch (e2) { /* log je bonus */ } break; }
    try {
      let sumar = null;
      try { sumar = app.findFirstRecordByFilter("daily_summaries", "user = {:u} && date = {:d}", { u: u.id, d: den }); } catch (err) { sumar = null; }
      if (!sumar || sumar.getBool("odeslano")) continue; // bez sumáře (nic otevřeného) = žádný mail
      if (!sumar.getString("text") && !(opts && opts.withoutText)) continue; // emptied after an archive (clearSummariesForMap) — the next run of the batch writes it again (runDailySummaries) and sends it then
      const L = userLang(u);
      const ds = C.dailyStatsOf(app, u, L, now);
      const art = C.moodArt(app, { day: den, mood: ds.s.mood, draw: true, owner: u, L: L, cache: obrazky });
      const m = C.dailyMail(app, u, sumar, L, now, ds, art);
      app.newMailClient().send(new MailerMessage({
        from: { address: app.settings().meta.senderAddress, name: app.settings().meta.senderName },
        to: [{ address: u.email() }],
        subject: m.subject,
        html: mailHtml(m.content),
        text: mailText(m.content),
      }));
      sumar.set("odeslano", true);
      app.save(sumar);
      poslano++; zbyva--;
    } catch (err) {
      try { app.logger().warn("sumar_email: uživatel selhal", "user", u.id, "error", String(err).slice(0, 200)); } catch (e2) { /* log je bonus */ }
    }
  }
  return poslano;
}

module.exports = { odesli, strop };
