/// <reference path="../pb_data/types.d.ts" />
// killBottleneck — serverová logika (náhrada Base44 funkcí advisor/shareMap/getPublicMap
// a service-role chování). Kontrakt AI poradce drží 1:1 n8n webhook kb-advisor.

// ---------- systémové e-maily (ověření adresy, reset hesla, změna adresy, OTP) ----------
// PocketBase má pro tyhle zprávy JEDNU sadu šablon pro všechny uživatele, takže
// by Čech dostal anglický mail (Richardův nález 4. 8. 2026 — „Verify your
// killBottleneck email" v české instanci). Přepisujeme je do jazyka příjemce
// (`users.language`) a do jednotného vzhledu — obojí řeší mailTemplate.js.
//
// ⚠️ Tělo handleru si funkci MUSÍ načíst přes require: handlery běží izolovaně
// a nevidí nic z okolního souboru. Sdílená funkce vedle nich = tichý pád hooku
// a NEODESLANÝ mail (naraženo při stavbě 4. 8. 2026).

onMailerRecordVerificationSend((e) => {
  const { prepisSystemovyMail } = require(`${__hooks}/mailTemplate.js`);
  prepisSystemovyMail(e, {
    subject: "sysmail.verifySubject", heading: "sysmail.verifyHeading",
    body: "sysmail.verifyBody", button: "sysmail.verifyButton", ignore: "sysmail.verifyIgnore",
  });
  e.next();
}, "users");

onMailerRecordPasswordResetSend((e) => {
  const { prepisSystemovyMail, instanceInfo } = require(`${__hooks}/mailTemplate.js`);
  // POZVANÝ účet, který se ještě nikdy nepřihlásil, nedostává „obnovení
  // hesla" — „někdo vám mění heslo" pozvaného kolegu vyděsí (Richard 6. 8.
  // 2026). Rozhoduje značka invited_by z /invite: heuristika „nikdy
  // nepřihlášen" nestačí, samoregistrovaný účet žádající reset hned po
  // registraci musí dostat reset (chytila to sada maily-jazyk). Jakmile se
  // pozvaný jednou přihlásí (last_login), i jemu chodí normální reset.
  const pozvankaCeka = !!e.record.getString("invited_by") && !e.record.getString("last_login");
  // Richardův nález z klik-testu 8. 8.: pozvánka musí říct, KDO zve — jinak
  // příjemce neví, jestli jí věřit. invited_by nese e-mail zvoucího; jméno
  // dohledáme, ale mail nesmí spadnout, když zvoucí mezitím zmizel.
  let uvod = null;
  let zvouciEmail = "";
  if (pozvankaCeka) {
    zvouciEmail = e.record.getString("invited_by");
    let kdo = zvouciEmail;
    try {
      const zvouci = e.app.findFirstRecordByData("users", "email", zvouciEmail);
      const jmeno = String(zvouci.getString("full_name") || zvouci.getString("name") || "").trim();
      if (jmeno) kdo = jmeno + " (" + zvouciEmail + ")";
    } catch (err) { /* zvoucí už neexistuje → stačí e-mail */ }
    // Pozvánka vzniklá SDÍLENÍM projektu řekne, o jaký projekt jde — jinak
    // příjemce dostane „kolega vás zve do týmu" a netuší, proč (14. 10. 2026).
    const { vyzvedniProjektPozvanky } = require(`${__hooks}/pozvaniDoOrganizace.js`);
    const projekt = vyzvedniProjektPozvanky(e.app, e.record.getString("email"));
    uvod = projekt
      ? { key: "sysmail.inviteFromProject", params: { inviter: kdo, project: projekt } }
      : { key: "sysmail.inviteFrom", params: { inviter: kdo } };
  }
  // Nález z ostrého provozu 8. 8. 2026: pozvaná kolegyně vypadla z aplikace
  // (tlačítko zpět) a zpátky netrefila — mail uměl JEN znovu nastavit heslo.
  // Pozvánka proto říká, do JAKÉ organizace zve, a nese trvalou adresu.
  // Jméno organizace = subdoména (`tengo`), protože přesně tohle slovo se zadává
  // v rozcestníku na killbottleneck.com; self-host ho nemá a dostane jen adresu.
  let klicePozvanky = null;
  if (pozvankaCeka) {
    const info = instanceInfo(e.app, "");
    const p = { org: info.org, url: info.base, login: info.base ? info.base + "/login" : "", inviter: zvouciEmail };
    // Předmět začíná ADRESOU ZVOUCÍHO (Richard 17. 8. 2026) — lidé pozvánku od
    // neznámého odesílatele hlásili jako spam. Bez značky invited_by (nemělo by
    // u pozvánky nastat) spadneme na starý neosobní předmět, ať mail odejde vždy.
    // organizaci předřadí prepisSystemovyMail (predmetOrg) — „Tengo: … vás zve do killBottlenecku"
    const zPredmet = zvouciEmail ? "sysmail.inviteSubjectFrom" : "sysmail.inviteSubject";
    klicePozvanky = {
      subject: { key: zPredmet, params: p },
      heading: info.org ? { key: "sysmail.inviteHeadingOrg", params: p } : "sysmail.inviteHeading",
      body: "sysmail.inviteBody", button: "sysmail.inviteButton", ignore: "sysmail.inviteIgnore",
      cesta: "/reset-password", uvod: uvod,
      replyTo: zvouciEmail,
    };
    // bez známé adresy instance nemá smysl slibovat návrat — raději nic než lež
    if (info.base) {
      klicePozvanky.karta = {
        ikona: "📌",
        nadpis: "sysmail.boxTitle",
        radky: [
          { label: "sysmail.boxOrg", hodnota: info.org },
          { label: "sysmail.boxUrl", hodnota: info.base },
          { label: "sysmail.boxLogin", hodnota: e.record.getString("email") },
        ],
        poznamka: { key: info.org ? "sysmail.inviteReturnOrg" : "sysmail.inviteReturn", params: p },
      };
    }
  }
  // A reset done BY AN ADMINISTRATOR (route /reset-user-password) is a different message: the old password
  // is already gone, the person is signed out everywhere and their API keys are cancelled. The generic text
  // ("someone, most likely you, asked… your current password stays valid") was false in every sentence
  // (whole-app analysis 5, c12-1). The route leaves the administrator's address in the app store for the
  // moment of sending — hooks do not share variables with routes.
  let resetBy = "";
  try { resetBy = String(e.app.store().get("admin-reset-mail:" + e.record.id) || ""); } catch (err) { resetBy = ""; }
  prepisSystemovyMail(e, pozvankaCeka ? klicePozvanky : resetBy ? {
    subject: "sysmail.resetSubject", heading: "sysmail.resetHeading",
    body: { key: "sysmail.resetBodyByAdmin", params: { admin: resetBy } }, button: "sysmail.resetButton", ignore: "sysmail.resetIgnoreByAdmin",
    cesta: "/reset-password",
  } : {
    subject: "sysmail.resetSubject", heading: "sysmail.resetHeading",
    body: "sysmail.resetBody", button: "sysmail.resetButton", ignore: "sysmail.resetIgnore",
    cesta: "/reset-password",  // vlastní lokalizovaná stránka místo admin konzole
  });
  e.next();
}, "users");

onMailerRecordEmailChangeSend((e) => {
  const { prepisSystemovyMail } = require(`${__hooks}/mailTemplate.js`);
  prepisSystemovyMail(e, {
    subject: "sysmail.changeSubject", heading: "sysmail.changeHeading",
    body: "sysmail.changeBody", button: "sysmail.changeButton", ignore: "sysmail.changeIgnore",
  });
  e.next();
}, "users");

onMailerRecordOTPSend((e) => {
  const { prepisSystemovyMail } = require(`${__hooks}/mailTemplate.js`);
  prepisSystemovyMail(e, {
    subject: "sysmail.otpSubject", heading: "sysmail.otpHeading",
    body: "sysmail.otpBody", kod: true,
  });
  e.next();
}, "users");

// Přihlášení z nového zařízení/místa (PocketBase authAlert). Richardův nález
// 24. 10. 2026: jako JEDINÝ systémový mail chodil anglicky („Login from a new
// location") a bez názvu organizace, protože tenhle hook chyběl. Původní zpráva
// nemá odkaz ani kód — jen čas/IP/prohlížeč v <em>, z nich prepisSystemovyMail
// složí kartičku; tlačítko vede na /forgot-password (nové heslo = odhlášení všude).
onMailerRecordAuthAlertSend((e) => {
  const { prepisSystemovyMail } = require(`${__hooks}/mailTemplate.js`);
  prepisSystemovyMail(e, {
    subject: "sysmail.alertSubject", heading: "sysmail.alertHeading",
    body: "sysmail.alertBody", ignore: "sysmail.alertIgnore",
    button: "sysmail.alertButton", tlacitkoCesta: "/forgot-password",
    bezOdkazu: true,
    udalost: { nadpis: "sysmail.alertBoxTitle", kdy: "sysmail.alertBoxWhen", odkud: "sysmail.alertBoxFrom", cim: "sysmail.alertBoxAgent" },
  });
  e.next();
}, "users");

// ---------- record hooky ----------

// první registrovaný uživatel = admin; ostatní vždy "user" (role nejde podstrčit při registraci)
onRecordCreateRequest((e) => {
  // Pseudo-adresa externího kontaktu (ext-<id>@kontakt.invalid) nesmí získat účet:
  // pojistka „externímu nikdy nic nechodí" stojí na tom, že notify() takový e-mail
  // v users NENAJDE. Účet s touto adresou by ji obešel. Platí pro obě cesty do
  // users — druhá (routa /invite přes $app.save) má týž guard u sebe.
  // ⚠️ Import je na úrovni handleru, ne v bloku `{}`: do 27. 9. 2026 byl `jeAdmin`
  // importován uvnitř bloku a použit až za ním → `ReferenceError` a generické 400
  // pro každý POST s tokenem admina (analýza kódu 2, S4-01).
  const { isExternalOwner, jeAdmin, env, startLevel, markLevelRules } = require(`${__hooks}/helpers.js`);
  // E-mail VŽDY malými písmeny (Richard 27. 8. 2026, dluh 1 po v0.46): PocketBase
  // unikát je case-sensitive, takže `Dup@x.cz` a `dup@x.cz` byly dva účty, sdílení
  // (ukládané lowercase) mixed-case účtu nikdy nedoručilo. Platí pro registraci
  // i Google OAuth (týž hook); /invite lowercasuje už od dřív. Existující účty
  // srovnává migrace users_email_lowercase (vč. všech míst, kde je e-mail uložený).
  const mailLower = e.record.getString("email").trim().toLowerCase();
  if (mailLower && mailLower !== e.record.getString("email")) e.record.set("email", mailLower);
  if (isExternalOwner(e.record.getString("email"))) {
    const { t, requestLang } = require(`${__hooks}/i18n.js`);
    throw new BadRequestError(t(requestLang(e), "err.extEmailReserved"));
  }
  // sumář e-mailem je opt-in VLASTNÍKA (jako update): při založení účtu ho nikdo jiný než superuživatel nezapne (checkup 5. 11.)
  if (!e.hasSuperuserAuth()) e.record.set("sumar_email", false);
  // the weekly overview starts ON for every new account (Richard 9 Dec 2026); only the owner turns it off later
  if (!e.hasSuperuserAuth()) e.record.set("weekly_email_off", false);
  // Server-only fields (finding S4-05, 11 Nov 2026): a client that set `invited_by` at
  // sign-up produced a fake "X invites you" e-mail and a fake "X accepted the invitation"
  // bell for anybody. The real invitation (/invite) goes through $app.save, not this hook.
  if (!e.hasSuperuserAuth()) {
    e.record.set("invited_by", "");
    e.record.set("last_login", "");
    e.record.set("welcome_sent", false);
  }
  const total = arrayOf(new DynamicModel({ c: 0 }));
  e.app.db().newQuery("SELECT COUNT(*) as c FROM users").all(total);
  const isFirst = total[0].c === 0;
  const byAdmin = e.hasSuperuserAuth() || (e.auth && jeAdmin(e.auth));
  if (!byAdmin) {
    // Registrační klíč instance (cloud): je-li KB_SETUP_CODE nastaven, chce ho
    // KAŽDÁ self-registrace — doména hostované instance je veřejná (CT logy), takže
    // jednorázový kód by po zabrání nechal registraci otevřenou komukoli z internetu.
    // Pozvánky adminem jdou přes $app.save (routa /invite) — tenhle hook je nechytí.
    const { env } = require(`${__hooks}/helpers.js`);
    const setupCode = env("SETUP_CODE");
    // FAIL-CLOSED (Richard 11. 8.): hostovaná instance BEZ registračního klíče
    // = špatně vyprovisionovaný box (orchestrátor má kód generovat vždy, ale
    // resume větev umí sáhnout do evidence s prázdnem). Nezabraný box
    // s uhodnutelnou subdoménou by jinak KOHOKOLI zval „staňte se správcem".
    // Registrace tu proto nejde vůbec — dokud box neprojde naším formulářem
    // (a nedostane kód), na self-hostu (bez KB_HOSTED) se nemění nic.
    if (env("HOSTED") === "1" && !setupCode) {
      const { t, requestLang } = require(`${__hooks}/i18n.js`);
      throw new BadRequestError(t(requestLang(e), "err.registrationClosed"));
    }
    if (setupCode) {
      const given = String((e.requestInfo().body || {}).setup_code || "");
      // registration runs BEFORE auth → no user language yet → the browser's Accept-Language decides
      const { t, requestLang } = require(`${__hooks}/i18n.js`);
      const L = requestLang(e);
      // Brzda na hádání klíče: doména hostované instance je veřejná (CT logy),
      // takže tenhle kód je jediné, co dělí internet od cizí organizace. Sám je
      // dost dlouhý na to, aby se neuhádl, ale bez brzdy by šlo zkoušet bez konce
      // a v logu by po tom nic nezůstalo. Počítáme JEN nepovedené pokusy, aby
      // sdílená IP kanceláře neodstřihla poctivé kolegy. Stejný levný vzor jako
      // brzda v /my-day — fixní okno ve sdíleném store, bez atomicity.
      const store = $app.store();
      let ip = "?";
      try { ip = e.realIP(); } catch (err) { /* bez IP počítáme společně */ }
      const bucket = Math.floor(Date.now() / 600000); // 10minutové okno
      const rlKey = "scrl:" + ip;
      const prev = String(store.get(rlKey) || "").split(":");
      const used = Number(prev[0]) === bucket ? Number(prev[1]) || 0 : 0;
      if (used >= 10) throw new BadRequestError(t(L, "err.tooManyRequests"));
      if (given !== setupCode) {
        store.set(rlKey, bucket + ":" + (used + 1));
        throw new BadRequestError(t(L, isFirst ? "err.setupCodeActivation" : "err.setupCodeOrg"));
      }
    }
    e.record.set("role", isFirst ? "admin" : "user");
  } else if (!e.record.getString("role")) {
    e.record.set("role", "user");
  }
  if (!byAdmin) {
    // správcovství AI agentů se nedá získat self-registrací (uděluje ho admin)
    e.record.set("is_ai_manager", false);
    // totéž pro správce organizační struktury — jinak by si právo kreslit strom
    // pozic celé firmy udělil kdokoli při registraci
    e.record.set("is_org_manager", false);
    // zástupce také nastavuje jen admin (vzor is_ai_manager)
    e.record.set("deputy", "");
    // stav návratových e-mailů píše jen server (navratMaily.js)
    e.record.set("navrat", null);
  } else if (e.record.getString("deputy")) {
    // i adminem zakládaný účet: zástupce jen platný člen a ne-sebe — překlep
    // při pozvání by se jinak tiše uložil a nikdy nerozřešil (nález panelu 15. 8.)
    const { deputyValueError } = require(`${__hooks}/helpers.js`);
    const { userLang } = require(`${__hooks}/i18n.js`);
    const bad = deputyValueError(e.app, e.record.getString("email"), e.record.getString("deputy"), userLang(e.auth));
    if (bad) throw new BadRequestError(bad);
  }
  // strop křesel (KB_MAX_USERS) — platí i pro admina, jinak by ho obešel sám sobě
  const { userLimitReached } = require(`${__hooks}/helpers.js`);
  if (userLimitReached(e.app)) {
    const { t, userLang } = require(`${__hooks}/i18n.js`);
    return e.json(403, { error: t(userLang(e.auth), "err.userLimitReached") });
  }
  // skin i fokus i při registraci jen validní (create nesmí být volné úložiště)
  const { sanitizeUserSkin, sanitizeUserFocus } = require(`${__hooks}/helpers.js`);
  sanitizeUserSkin(e.record);
  sanitizeUserFocus(e.record);
  // three levels (Dec 2026): where a new account starts (helpers.js startLevel; '' = the old start). The first
  // account decides whether the instance follows the rules at all (helpers.js markLevelRules) and gets its level
  // from the purpose questionnaire (/purpose) — without the questionnaire right here, as the administrator of a
  // team. An administrator creating an account may choose its level.
  if (isFirst) markLevelRules(e.app);
  const askPurposeLater = isFirst && (env("PURPOSE_ASK") || "").trim() !== "0" && (env("UVODNI_MAPA") || "").trim() !== "0";
  if (!askPurposeLater && !(byAdmin && e.record.getString("ui_level"))) {
    const level = startLevel(e.app, e.record.getString("role"));
    if (level) e.record.set("ui_level", level);
  }
  e.record.set("emailVisibility", true);
  e.next();

  // Úvodní mapu dostane KAŽDÝ nový uživatel (Richard 6. 8. 2026), obsah podle
  // role. Musí to být AŽ po e.next(), jinak účet ještě neexistuje a mapa by
  // neměla majitele.
  try {
    const { zalozUvodniMapu } = require(`${__hooks}/helpers.js`);
    zalozUvodniMapu(e.app, e.record);
  } catch (err) {
    try { e.app.logger().warn("uvodni_mapa: hook selhal", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
  // První správce instance dostane výchozí sdílené kalendáře (Firemní, Nepřítomnosti),
  // aby tým i asistent („zapiš mi dovolenou“) měli kam psát hned; detail events-api.js.
  if (isFirst) {
    try {
      const E = require(`${__hooks}/events-api.js`);
      E.zalozVychoziKalendare(e.app, e.record);
    } catch (err) {
      try { e.app.logger().warn("vychozi_kalendare: hook selhal", "error", String(err)); } catch (e2) { /* log je bonus */ }
    }
  }
}, "users");

// E-mail malými písmeny i při KAŽDÉ ZMĚNĚ účtu (kontrolní panel 31. 8. 2026):
// registrace lowercasuje v create hooku výš, ale změna e-mailu ho obcházela —
// hlavně PocketBase flow „potvrzení změny e-mailu": confirm-email-change routa
// zapisuje `record.setEmail(newEmail)` + `app.save(record)` (apis/
// record_auth_email_change_confirm.go, e-mail v tokenu nese velikost písmen,
// jak ji uživatel napsal do žádosti). App.save prochází modelovým hookem
// onRecordUpdate, stejně jako PATCH users (superuser i vlastní účet) — jedno
// místo tedy chytá obě cesty. Normalizace běží PŘED validací v e.next(), takže
// kolize s existujícím účtem (liší se jen velikostí písmen) skončí standardní
// PB chybou unikátu, ne druhým účtem-dvojčetem.
onRecordUpdate((e) => {
  const mailLower = e.record.getString("email").trim().toLowerCase();
  if (mailLower && mailLower !== e.record.getString("email")) e.record.set("email", mailLower);
  let before = "";
  try { before = e.record.original().getString("email"); } catch (err) { before = ""; }
  if (!before || !mailLower || before === mailLower) { e.next(); return; }
  // The address changed → sharing, project ownership and the people on steps follow it; the old
  // address must not keep any access for whoever registers it next (code analysis 4, S4-04).
  // ONE transaction with the save (as the create hook below): when the rewrite fails, the address
  // does not change and the request answers with an error — a half-rewritten state is the very
  // thing this is here to prevent. `e.app` is switched to the transaction for the rest of the chain.
  const outer = e.app;
  try {
    outer.runInTransaction((tx) => {
      e.app = tx;
      e.next();
      const { renameEmailEverywhere } = require(`${__hooks}/helpers.js`);
      renameEmailEverywhere(tx, before, mailLower);
    });
  } finally {
    e.app = outer;
  }
  try { outer.logger().info("users: e-mail changed, references rewritten", "user", e.record.id); } catch (err) { /* the log is a bonus */ }
}, "users");

// S7 (audit 14. 10. 2026): změní-li uživatel heslo (vlastní PATCH s `password`),
// zruš mu API klíče — jinak útočníkův klíč po kompromitaci účtu přežije reset hesla.
// Ruší se VŠECHNY řádky api_keys vč. OAuth klientů napojených agentů (rozhodnutí
// Richarda 2. 11. 2026: po změně hesla se agent připojí znovu, bezpečnější).
// Admin reset jde přes routu /reset-user-password, která klíče ruší zvlášť; reset
// e-mailem („Zapomenuté heslo“) přes PB routu confirm-password-reset má hook níže.
onRecordUpdateRequest((e) => {
  let menilHeslo = false;
  try { menilHeslo = !!((e.requestInfo().body || {}).password); } catch (err) { menilHeslo = false; }
  e.next();
  if (menilHeslo) {
    try {
      const { zrusApiKlice } = require(`${__hooks}/helpers.js`);
      zrusApiKlice(e.app, e.record.id);
    } catch (err) {
      try { e.app.logger().warn("S7: úklid API klíčů po změně hesla selhal", "error", String(err)); } catch (e2) { /* log je bonus */ }
    }
  }
}, "users");

// S7 (checkup 2. 11. 2026): reset přes e-mail jde PB routou confirm-password-reset,
// která onRecordUpdateRequest NEVOLÁ (ukládá přímo) → bez tohoto hooku klíč útočníka
// přežil přesně ten reset, kterým se oběť „čistí“. Sada audit-vlna0 (S7b).
onRecordConfirmPasswordResetRequest((e) => {
  e.next();
  try {
    const { zrusApiKlice } = require(`${__hooks}/helpers.js`);
    zrusApiKlice(e.app, e.record.id);
  } catch (err) {
    try { e.app.logger().warn("S7: úklid API klíčů po resetu hesla e-mailem selhal", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
}, "users");

// A NEW ACCOUNT never inherits a share just because of its address (finding S4-02,
// 11 Nov 2026). Model hook = every path into `users`: self-registration, Google OAuth,
// /invite, a superuser. Anything still sitting in a share mirror under this address
// becomes a pending share; it turns real only on proof (see /share-invite/claim).
// The parking runs in ONE transaction with the insert: when it fails, the account is not
// created (the registration answers with an error and can be repeated). It used to run after
// the insert and only log a failure — the next share sync then handed the share over.
// `e.app` is switched to the transaction for the rest of the chain, as in the delete below.
onRecordCreate((e) => {
  const outer = e.app;
  try {
    outer.runInTransaction((tx) => {
      e.app = tx;
      const H = require(`${__hooks}/helpers.js`);
      const email = e.record.getString("email");
      // an address that already has an account keeps its shares (this insert fails as a duplicate)
      if (email && !H.emailHasAccount(tx, email)) H.parkUnclaimedShares(tx, email);
      e.next();
    });
  } finally {
    e.app = outer;
  }
}, "users");

// THE LAST ADMINISTRATOR can be neither demoted nor deleted (decision 11 Nov 2026,
// finding S4-03). Two layers: the request hooks answer in the caller's language; the
// model hooks below them are the backstop for every other path ($app.save / $app.delete
// from a route, the assistant, a cron, a superuser in the admin UI) — whoever does it,
// the instance must not end up without an administrator.
onRecordUpdate((e) => {
  const orig = e.record.original();
  if (orig && orig.getString("role") === "admin" && e.record.getString("role") !== "admin") {
    const { jePosledniAdmin } = require(`${__hooks}/helpers.js`);
    if (jePosledniAdmin(e.app, e.record.id)) {
      // no caller here (a route, a cron, the admin UI): the language of the account it is about
      const { t, userLang } = require(`${__hooks}/i18n.js`);
      throw new BadRequestError(t(userLang(e.record), "err.lastAdminDemote"));
    }
  }
  e.next();
}, "users");

// DELETE of an account = ONE transaction opened here, around the whole delete (security
// review 11 Nov 2026). Inside it, in this order: the last-administrator check (writes are
// serialized, so two administrators deleting each other at the same moment cannot both
// pass — the second one already sees the first delete), the cleanup of the PRIVATE
// leftovers (helpers.cleanupBeforeUserDelete, decision M1-01, migration 1794393800) and
// the delete itself with its cascades. Anything that fails rolls everything back: an
// account that stays must not lose its private things.
// `e.app` is switched to the transaction for the rest of the chain — the same pattern
// PocketBase itself uses for the cascade — and restored afterwards.
onRecordDelete((e) => {
  const outer = e.app;
  try {
    outer.runInTransaction((tx) => {
      e.app = tx;
      const H = require(`${__hooks}/helpers.js`);
      if (e.record.getString("role") === "admin" && H.jePosledniAdmin(tx, e.record.id)) {
        const { t, userLang } = require(`${__hooks}/i18n.js`);
        throw new BadRequestError(t(userLang(e.record), "err.lastAdminDelete"));
      }
      // Who deletes: stamped on the record by the request hook below (not a schema field,
      // never stored). Without it (superuser, a delete from code) the shared projects
      // without a co-admin go to the longest-standing other administrator.
      let actor = null;
      const actorId = String(e.record.get("kb_deleted_by") || "");
      if (actorId) { try { actor = tx.findRecordById("users", actorId); } catch (err) { actor = null; } }
      const handedOver = H.cleanupBeforeUserDelete(tx, e.record, actor && H.jeAdmin(actor) ? actor : null);
      e.record.set("kb_handed_over", JSON.stringify(handedOver || []));
      e.next();
    });
  } finally {
    e.app = outer;
  }
}, "users");

// CONCURRENCY of a demotion (security review 11 Nov 2026): the request hook reads first
// and writes later, so two administrators demoting each other at the same moment both
// passed. After the write the administrators are counted again; when none is left, this
// very write is taken back (the role returns) and the request fails. Whatever the
// interleaving, at least one of the concurrent writes sees the zero and reverts.
onRecordUpdateExecute((e) => {
  const orig = e.record.original();
  const demoting = !!orig && orig.getString("role") === "admin" && e.record.getString("role") !== "admin";
  e.next();
  if (!demoting) return;
  const rows = arrayOf(new DynamicModel({ c: 0 }));
  e.app.db().newQuery("SELECT COUNT(*) as c FROM users WHERE role = 'admin'").all(rows);
  if (rows[0].c > 0) return;
  e.app.db().newQuery("UPDATE users SET role = 'admin' WHERE id = {:id}").bind({ id: e.record.id }).execute();
  e.record.set("role", "admin");
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  throw new BadRequestError(t(userLang(e.record), "err.lastAdminDemote"));
}, "users");


onRecordDeleteRequest((e) => {
  if (e.record.getString("role") === "admin") {
    const { jePosledniAdmin } = require(`${__hooks}/helpers.js`);
    if (jePosledniAdmin(e.app, e.record.id)) {
      const { t, userLang } = require(`${__hooks}/i18n.js`);
      throw new BadRequestError(t(userLang(e.auth), "err.lastAdminDelete"));
    }
  }
  // the model hook (transaction) has no request: tell it who deletes — the shared projects
  // without a co-admin go to this administrator. Always overwritten here, so a client
  // cannot plant the value.
  e.record.set("kb_deleted_by", e.auth ? e.auth.id : "");
  // `?reassign_to=<e-mail>`: the open steps of the deleted member pass to this member
  // (decision 15 Nov 2026). Checked BEFORE the delete — a wrong target must not end in a
  // deleted account with the steps left behind. Always overwritten, like kb_deleted_by.
  let reassignTo = "";
  const wanted = String((e.requestInfo().query || {}).reassign_to || "").trim().toLowerCase(); // accounts are lower-case
  if (wanted) {
    const { t, userLang } = require(`${__hooks}/i18n.js`);
    let target = null;
    try { target = e.app.findFirstRecordByData("users", "email", wanted); } catch (err) { target = null; }
    if (!target || target.getString("kind") === "guest" || target.id === e.record.id) {
      throw new BadRequestError(t(userLang(e.auth), "err.reassignTargetNotMember"));
    }
    reassignTo = target.id;
  }
  e.record.set("kb_reassign_to", reassignTo);
  e.next();
}, "users");

// roli smí měnit jen admin
onRecordUpdateRequest((e) => {
  const { NOTIFY_TYPES, NOTIFY_ALWAYS, jeAdmin, jePosledniAdmin } = require(`${__hooks}/helpers.js`);
  const byAdmin = e.hasSuperuserAuth() || (e.auth && jeAdmin(e.auth));
  if (byAdmin && e.record.original().getString("role") === "admin" && e.record.getString("role") !== "admin"
    && jePosledniAdmin(e.app, e.record.id)) {
    const { t, userLang } = require(`${__hooks}/i18n.js`);
    throw new BadRequestError(t(userLang(e.auth), "err.lastAdminDemote"));
  }
  // ⚠️ Zástupce zapisuje správce struktury VÝHRADNĚ routou /member-deputy.
  // Tady žádná výjimka být nesmí: `users.updateRule` pouští ne-adminovi jen
  // JEHO VLASTNÍ účet, takže by výjimka nedovolila zapsat zástupce kolegům
  // (na to je ta routa), ale dovolila by správci nastavit zástupce SÁM SOBĚ —
  // přesně to, co komentář níž zakazuje. (Nález panelu 17. 8.)
  if (!byAdmin) {
    e.record.set("role", e.record.original().getString("role"));
    // stejný vzor jako role: správcovství AI agentů si nikdo nenastaví sám
    e.record.set("is_ai_manager", e.record.original().getBool("is_ai_manager"));
    // ani správcovství organizační struktury
    e.record.set("is_org_manager", e.record.original().getBool("is_org_manager"));
    // zástupce určuje admin — člen si ho nevybírá (ani sobě, ani jiným)
    e.record.set("deputy", e.record.original().getString("deputy"));
  }
  // server-only fields — never from a client, not even from an administrator (finding S4-05)
  if (!e.hasSuperuserAuth()) {
    e.record.set("invited_by", e.record.original().getString("invited_by"));
    e.record.set("welcome_sent", e.record.original().getBool("welcome_sent"));
  }
  // sumář e-mailem (29. 10. 2026) je opt-in VLASTNÍKA účtu: správce ho členovi nezapne (posílal by mu maily bez souhlasu)
  if (!e.hasSuperuserAuth() && !(e.auth && e.auth.id === e.record.id)) {
    e.record.set("sumar_email", e.record.original().getBool("sumar_email"));
    // the weekly overview (9 Dec 2026) is the owner's choice too — an administrator neither stops nor restarts it
    e.record.set("weekly_email_off", e.record.original().getBool("weekly_email_off"));
  }
  if (byAdmin) {
    // admin zapisuje zástupce: jen e-mail JINÉHO existujícího člena, nebo prázdno.
    // Překlep by jinak tiše znamenal „zástupce se nikdy nerozřeší".
    const deputy = String(e.record.getString("deputy") || "").trim();
    if (deputy !== e.record.original().getString("deputy")) {
      const { deputyValueError } = require(`${__hooks}/helpers.js`);
      const { userLang } = require(`${__hooks}/i18n.js`);
      const bad = deputyValueError(e.app, e.record.getString("email"), deputy, userLang(e.auth));
      if (bad) throw new BadRequestError(bad);
      e.record.set("deputy", deputy);
    }
  }
  // `last_login` je SERVEROVÉ pole (píše ho hook nad loginlogs) — klient ho neposílá
  // vědomě, ale PocketBase ukládá celý záznam, takže PATCH z prohlížeče vezme hodnotu
  // načtenou při startu requestu a klidně přepíše novější zápis serveru. Přesně tak
  // 9. 8. 2026 mizelo první `last_login` (souběh s hookem loginlogs) a zvoucí dostával
  // zprávu o vstupu pozvaného dvakrát. Bereme proto ČERSTVOU hodnotu z DB, ne
  // `original()` — ta je stará jako celý request.
  // ⚠️ Okno souběhu to zmenšuje, neuzavírá: správnost oznámení stojí na `dedupKey`
  // v hooku loginlogs, ne na tomhle.
  if (!e.hasSuperuserAuth()) {
    try {
      e.record.set("last_login", e.app.findRecordById("users", e.record.id).getString("last_login"));
    } catch (err) {
      e.record.set("last_login", e.record.original().getString("last_login"));
    }
  }
  // `navrat` (stav návratových e-mailů, navratMaily.js) píše JEN server — stejná
  // past jako u last_login: PATCH z prohlížeče by cronem zapsaný stupeň přepsal
  // hodnotou načtenou při startu requestu. Z klienta se přebírá JEDINĚ volba
  // `odhlaseno` (přepínač v Nastavení notifikací), zbytek vždy čerstvý z DB.
  if (!e.hasSuperuserAuth()) {
    const { jsonVal } = require(`${__hooks}/helpers.js`);
    let cerstve = null;
    try { cerstve = jsonVal(e.app.findRecordById("users", e.record.id), "navrat", null); } catch (err) { cerstve = jsonVal(e.record.original(), "navrat", null); }
    const poslane = jsonVal(e.record, "navrat", null);
    if (poslane && typeof poslane === "object" && !Array.isArray(poslane) && typeof poslane.odhlaseno === "boolean") {
      cerstve = Object.assign({}, (cerstve && typeof cerstve === "object" && !Array.isArray(cerstve)) ? cerstve : {}, { odhlaseno: poslane.odhlaseno });
    }
    e.record.set("navrat", cerstve);
  }
  // notify_prefs si uživatel mění sám, ale jen ve tvaru { "<známý typ>": {in_app, email} }
  // — pole je jinak volný 4kB JSON v users a nesmí posloužit jako úložiště čehokoli.
  // Neznámé klíče i nebooleovské hodnoty zahazujeme tiše (starý klient s novým serverem).
  let raw = {};
  try {
    raw = JSON.parse(e.record.getString("notify_prefs") || "{}");
  } catch (err) { /* poškozený vstup = prázdné preference */ }
  const clean = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const type of NOTIFY_TYPES) {
      // bezpečnostní poplachy (password_reset) se vypnout nedají — klíč se ani
      // neuloží, aby ho nešlo podstrčit PATCHem mimo UI
      if (NOTIFY_ALWAYS.includes(type)) continue;
      const v = raw[type];
      if (!v || typeof v !== "object") continue;
      clean[type] = { in_app: v.in_app !== false, email: v.email === true };
    }
  }
  e.record.set("notify_prefs", clean);
  // skin + denní fokus: sdílená sanitizace — běží i v create hooku
  const { sanitizeUserSkin, sanitizeUserFocus } = require(`${__hooks}/helpers.js`);
  sanitizeUserSkin(e.record);
  sanitizeUserFocus(e.record);
  e.next();

  // SDÍLENÍ ORG MAPY podle práv. Kdo smí strukturu editovat (admin NEBO správce
  // struktury), musí na mapu dosáhnout i přes RLS — routy samy nestačí, editor
  // by mu ji ukázal jen ke čtení. A kdo právo ZTRATÍ (degradace admina nebo
  // vypnutí příznaku), musí o edit přijít: /org-map ho totiž jen PŘIDÁVÁ, takže
  // bez tohohle úklidu by si bývalý správce kreslení struktury podržel přes
  // map_shares (obrana do hloubky ke stráži v goalmaps update hooku;
  // nález panelu 15. 8., rozšířeno o správce struktury 17. 8.).
  try {
    const { findOrgMapAnyState, jsonList, syncShares } = require(`${__hooks}/helpers.js`);
    const smiTeď = jeAdmin(e.record) || e.record.getBool("is_org_manager") === true;
    const smělDřív = jeAdmin(e.record.original()) || e.record.original().getBool("is_org_manager") === true;
    if (smiTeď !== smělDřív) {
      const om = findOrgMapAnyState(e.app);
      const em = e.record.getString("email");
      // vlastníka mapy neřešíme — ten má práva z vlastnictví, ne ze sdílení
      if (om && em && om.getString("owner_email") !== em) {
        const edit = jsonList(om, "shared_with_edit");
        const videt = jsonList(om, "shared_with");
        if (smiTeď && !edit.includes(em)) {
          om.set("shared_with_edit", edit.concat([em]));
          om.set("shared_with", videt.includes(em) ? videt : videt.concat([em]));
          e.app.save(om);
          syncShares(e.app, om); // JSON je zrcadlo — autorizaci drží map_shares
        } else if (!smiTeď && edit.includes(em)) {
          om.set("shared_with_edit", edit.filter((x) => x !== em));
          om.set("shared_with", videt.filter((x) => x !== em));
          e.app.save(om);
          syncShares(e.app, om);
        }
      }
    }
  } catch (err) {
    try { e.app.logger().warn("users: srovnání org sdílení selhalo", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }

  // JMENOVÁNÍ SPRÁVCEM STRUKTURY se člověk musí dozvědět (Richard 17. 8.:
  // „čekal bych, že dostane notifikaci na zvonek"). Bez toho dostane tiše
  // pravomoc, o které neví, a nikdo mu neřekne, kde ji má použít — proto text
  // rovnou navádí pod panáčka. Posílá se JEN při zapnutí příznaku, ne při
  // každém uložení účtu, a záměrně mimo blok sdílení výš: přijít musí i tehdy,
  // když org mapa ještě neexistuje.
  try {
    const { notify } = require(`${__hooks}/helpers.js`);
    if (e.record.getBool("is_org_manager") === true && e.record.original().getBool("is_org_manager") !== true) {
      notify(e.app, {
        email: e.record.getString("email"),
        actorEmail: e.auth ? e.auth.getString("email") : "",
        type: "org_notice",
        textKey: "notify.orgManagerGranted",
        // ⚠️ BEZ dedupKey: index je UNIQUE (user, dedup_key) natrvalo, takže
        // s pevným klíčem by druhé jmenování (po odebrání a vrácení příznaku)
        // proběhlo TIŠE — přesně to, čemu má oznámení bránit.

      });
    }
  } catch (err) {
    try { e.app.logger().warn("users: oznámení o jmenování správcem struktury selhalo", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
}, "users");

// SMAZÁNÍ ČLENA: uklidit visící reference zastupování (users.deputy ostatních
// + holder/deputy pozic v org mapě) a říct adminům, že se pozice uvolnily.
// Bez úklidu by pravidla dál přiřazovala práci mrtvému e-mailu a selecty ve
// Správě organizace by ukazovaly jiný stav, než jaký platí (panel 15. 8.).
onRecordAfterDeleteSuccess((e) => {
  try {
    const em = e.record.getString("email");
    if (!em) { e.next(); return; }
    const { findOrgMapAnyState, jsonVal, v1SaveMapData, notify } = require(`${__hooks}/helpers.js`);
    // osobní zástupci ostatních členů
    try {
      const rows = e.app.findRecordsByFilter("users", "deputy = {:e}", "", 500, 0, { e: em });
      for (const u of rows) {
        try { u.set("deputy", ""); e.app.save(u); } catch (e2) { /* jeden záznam nesmí shodit úklid */ }
      }
    } catch (err) { /* nikdo ho neměl za zástupce */ }
    // pozice v org mapě (i archivované — data visí tak jako tak)
    // a refused write (the structure changed meanwhile, S3-01) is repeated on a fresh load
    let om = null;
    for (let pokus = 0; pokus < 4; pokus++) {
    om = findOrgMapAnyState(e.app);
    if (om) {
      const nodes = jsonVal(om, "nodes", []);
      const uvolnene = [];
      let changed = false;
      for (const n of nodes) {
        if (!n || n.type !== "goalNode") continue;
        const d = n.data || {};
        if (d.holder === em) { n.data = Object.assign({}, n.data, { holder: "" }); uvolnene.push(d.title || n.id); changed = true; }
        if ((n.data || {}).deputy === em) { n.data = Object.assign({}, n.data, { deputy: "" }); changed = true; }
      }
      if (changed) {
        const saved = v1SaveMapData(e.app, om, nodes, jsonVal(om, "edges", []), null, false, "", { isOwner: true, orgAllowed: true });
        if (saved.conflict) continue;
        if (!saved.error && uvolnene.length) {
          try {
            // Uvolněné pozice hlásíme adminům I SPRÁVCŮM STRUKTURY — „jmenujte
            // nové obsazení" je přesně jejich práce, takže by se personalista
            // o díře ve struktuře jinak nedozvěděl (nález panelu 17. 8.).
            const { orgManagerEmails } = require(`${__hooks}/helpers.js`);
            for (const komu of orgManagerEmails(e.app)) {
              notify(e.app, {
                email: komu, actorEmail: "", type: "org_notice", mapId: om.id,
                textKey: "notify.orgVacated",
                params: { member: em, positions: uvolnene.join(", ").slice(0, 200) },
                dedupKey: "orgvac:" + em + ":" + komu,
              });
            }
          } catch (err) { /* oznámení je bonus, úklid už proběhl */ }
        }
      }
    }
    break;
    }
  } catch (err) {
    try { e.app.logger().warn("users delete: úklid zastupování selhal", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }

  // New owners of the handed-over projects learn about it — only now, the delete is done.
  try {
    const { notifyMapHandover } = require(`${__hooks}/helpers.js`);
    let items = [];
    try { items = JSON.parse(String(e.record.get("kb_handed_over") || "[]")) || []; } catch (err) { items = []; }
    let actorEmail = "";
    const actorId = String(e.record.get("kb_deleted_by") || "");
    if (actorId) { try { actorEmail = e.app.findRecordById("users", actorId).getString("email"); } catch (err) { actorEmail = ""; } }
    notifyMapHandover(e.app, items, e.record.getString("email"), actorEmail);
  } catch (err) {
    try { e.app.logger().warn("users delete: handover notifications failed", "error", String(err)); } catch (e2) { /* log is a bonus */ }
  }
  // Smazaný člověk musí zmizet i ze SDÍLENÍ — org mapy i všech ostatních. Bez toho
  // po něm zůstane e-mail v `shared_with_edit` i v `map_shares` — a jakmile se tatáž
  // adresa znovu zaregistruje (nebo ji admin znovu pozve), přístup jí ožije (nález
  // panelu 17. 8. pro org mapu; 7 Nov 2026 generalised to every map after the
  // ownership transfer before account deletion made the stale rows systematic).
  try {
    const { removeEmailFromAllShares } = require(`${__hooks}/helpers.js`);
    removeEmailFromAllShares(e.app, e.record.getString("email"));
  } catch (err) {
    try { e.app.logger().warn("users delete: share cleanup failed", "error", String(err)); } catch (e2) { /* log is a bonus */ }
  }
  // Open steps of the deleted member pass to the member the administrator chose — last,
  // when the handover and the share cleanup are done (the access of the new assignee is
  // judged on the final state). Never fails the delete: what does not pass stays marked.
  try {
    const targetId = String(e.record.get("kb_reassign_to") || "");
    if (targetId) {
      const { reassignMemberSteps } = require(`${__hooks}/helpers.js`);
      let target = null;
      try { target = e.app.findRecordById("users", targetId); } catch (err) { target = null; }
      let actorEmail = "";
      const actorId = String(e.record.get("kb_deleted_by") || "");
      if (actorId) { try { actorEmail = e.app.findRecordById("users", actorId).getString("email"); } catch (err) { actorEmail = ""; } }
      if (target) reassignMemberSteps(e.app, e.record.getString("email"), target, actorEmail);
    }
  } catch (err) {
    try { e.app.logger().warn("users delete: reassignment of open steps failed", "error", String(err)); } catch (e2) { /* log is a bonus */ }
  }
  e.next();
}, "users");

// org mapu smaže jen ADMIN (RLS pouští vlastníka — degradovaný admin-vlastník
// by jinak mohl strukturu celé instance zrušit)
onRecordDeleteRequest((e) => {
  const { jeAdmin } = require(`${__hooks}/helpers.js`);
  if (e.record.getString("kind") === "org" && !e.hasSuperuserAuth()
    && (!e.auth || !jeAdmin(e.auth))) {
    const { t, userLang } = require(`${__hooks}/i18n.js`);
    throw new BadRequestError(t(userLang(e.auth), "err.orgAdminOnly"));
  }
  e.next();
}, "goalmaps");

// org_settings: (pře)jmenování organizace se propíše do org mapy (titulek
// vrcholu). After-success hooky chytí všechny zápisové cesty (klient píše přímo
// do kolekce) — a MUSÍ viset i na CREATE: první pojmenování org_settings ZAKLÁDÁ
// (nález panelu 15. 8.: org mapa založená dřív by zůstala s výchozím názvem).
const propsatNazevOrgMapy = (e) => {
  try {
    const { findOrgMap, jsonVal, isMapConflict } = require(`${__hooks}/helpers.js`);
    const name = String(e.record.getString("name") || "").trim();
    if (!name) { e.next(); return; }
    // a refused write (the structure changed meanwhile, S3-01) is repeated on a fresh load
    for (let pokus = 0; pokus < 4; pokus++) {
      const map = findOrgMap(e.app);
      if (!map) break;
      const nodes = jsonVal(map, "nodes", []);
      let changed = false;
      for (const n of nodes) {
        if (n && n.type === "apexNode") {
          const d = n.data || {};
          if (d.apexText !== name || d.title !== name) { n.data = Object.assign({}, d, { apexText: name, title: name }); changed = true; }
        }
      }
      if (!changed) break;
      map.set("nodes", nodes);
      try { e.app.save(map); break; } catch (err) { if (!isMapConflict(err) || pokus === 3) throw err; }
    }
  } catch (err) {
    try { e.app.logger().warn("org_settings: propsání názvu do org mapy selhalo", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
  e.next();
};
onRecordAfterUpdateSuccess(propsatNazevOrgMapy, "org_settings");

onRecordAfterCreateSuccess(propsatNazevOrgMapy, "org_settings");

// EVERY save of a map (REST, $app.save, v1, rules, the assistant) = one write transaction:
// re-read the stored row, keep the columns this writer did not touch, refuse a write whose
// graph changed underneath it, then the update itself (finding S3-01, see
// helpers.mergeConcurrentMapWrite). `e.app` is switched to the transaction for the rest of
// the chain and restored afterwards — the same pattern as the users delete above. Nothing
// else runs inside (no notifications, no webhooks): the success hooks fire after the commit.
onRecordUpdate((e) => {
  const outer = e.app;
  try {
    outer.runInTransaction((tx) => {
      e.app = tx;
      const H = require(`${__hooks}/helpers.js`);
      const stored = H.mergeConcurrentMapWrite(tx, e.record);
      e.next();
      H.bumpMapVersion(tx, e.record, stored);
      // What this record object now holds IS the stored row: make it the baseline for its
      // next save (a save does not refresh `original()` by itself; a rule writing right
      // after the save that triggered it would otherwise be compared with the state from
      // before that save).
      e.record.postScan();
    });
  } finally {
    e.app = outer;
  }
}, "goalmaps");

// Archiving or restoring a project changes what My day lists, but the morning sentence was written before → the
// people of the map get their latest summary cleared and the client writes it again (helpers.clearSummariesForMap).
// A model hook: archive in the editor, on the Archive page, by the assistant (archive_project) — every path saves here.
// The model hook only NOTES the change (a transient field, like kb_graph_merged — not a column, not stored); the
// clearing runs after the commit: inside, it held the map's write transaction for up to 200 account look-ups and the
// summary saves — against the rule of the transaction hook above (code review 16. 12. 2026).
onRecordUpdate((e) => {
  let changed = false;
  try { const orig = e.record.original(); changed = !!orig && orig.getBool("archived") !== e.record.getBool("archived"); } catch (err) { changed = false; }
  e.record.set("kb_archive_toggled", changed);
  e.next();
}, "goalmaps");
onRecordAfterUpdateSuccess((e) => {
  if (e.record.get("kb_archive_toggled") === true) {
    e.record.set("kb_archive_toggled", false);
    try { require(`${__hooks}/helpers.js`).clearSummariesForMap(e.app, e.record); }
    catch (err) { try { e.app.logger().warn("daily_summaries: clearing after an archive failed", "error", String(err)); } catch (e2) { /* the log is a bonus */ } }
  }
  e.next();
}, "goalmaps");

// Připomínky k uzlům sledují termín: po KAŽDÉM uložení mapy (session PATCH, v1,
// pravidla, asistent — model hook chytá i $app.save) se přepočítá jejich den.
onRecordAfterUpdateSuccess((e) => {
  try {
    const { syncNodeReminders } = require(`${__hooks}/helpers.js`);
    syncNodeReminders(e.app, e.record);
  } catch (err) {
    try { e.app.logger().warn("reminders: sync po uložení mapy selhal", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
  e.next();
}, "goalmaps");

// Undo of "Repair" (finding A31, Richard's decision "4A" of 22 Dec 2026): a line remembered as detached may come
// back only while it has not been back in the stored map since. After EVERY committed save of a map (REST, v1/MCP,
// rules, the assistant — a model hook, so $app.save too) the remembered lines that are among the saved lines are
// forgotten, whoever remembered them, and their damage families keep no more units than lines
// (helpers.forgetRepairLines). A map with nothing remembered costs one read of the app store.
onRecordAfterUpdateSuccess((e) => {
  try {
    require(`${__hooks}/helpers.js`).forgetRepairLines(e.app, e.record);
  } catch (err) {
    try { e.app.logger().warn("goalmaps: forgetting the remembered lines that are back failed", "map", e.record.id, "error", String(err)); } catch (e2) { /* the log is a bonus */ }
  }
  e.next();
}, "goalmaps");
// …and a deleted map takes its remembered lines with it: a new map created under the same id (a client may choose
// the id) never held them, so they must not come back into it as an Undo (helpers.forgetRepairMap).
onRecordAfterDeleteSuccess((e) => {
  try {
    require(`${__hooks}/helpers.js`).forgetRepairMap(e.app, e.record.id);
  } catch (err) {
    try { e.app.logger().warn("goalmaps: forgetting the remembered lines of a deleted map failed", "map", e.record.id, "error", String(err)); } catch (e2) { /* the log is a bonus */ }
  }
  e.next();
}, "goalmaps");

// goalmaps: číslo projektu (#12) přiděluje MODEL hook — chytá i $app.save, tedy
// všech ~9 cest vzniku mapy (REST, v1 API/MCP/asistent, cron šablon, úvodní mapy,
// import, org mapa), ne jen REST create. Request hooky níž číslo jen nulují (obrana
// v hloubce, klient si ho nevybírá). Logika v helpers.assignProjectNumber.
onRecordCreate((e) => {
  const { assignProjectNumber } = require(`${__hooks}/helpers.js`);
  assignProjectNumber(e.app, e.record);
  e.next();
  // the stored row is now the baseline of this record object for its next save (the same
  // reason as in the update hook above)
  e.record.postScan();
}, "goalmaps");

// goalmaps: owner se bere z přihlášení, ne z requestu
// ⚠️ Nové server-spravované pole goalmaps? Zkontroluj i POST /api/flowmap/v1/maps
// (v1 API replikuje tenhle hook ručně — request hooky se u $app.save nespustí;
// výjimka = project_number, ten řeší model hook výš).
onRecordCreateRequest((e) => {
  const { syncShares, jsonList, jsonVal, notify, validateMapData, strukturaZhorsena, assignSeriesNumber, notifyAssignedFromNodes, notifyAutomationRequests, stampAutomationRequesters, normalizeNodeShapes } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  e.record.set("owner", e.auth.id);
  e.record.set("owner_email", e.auth.email());
  // the owner is never in the share lists of their own project (a copy of a project shared WITH them
  // carried their address and they got a share row for themselves — finding M1-04)
  for (const f of ["shared_with", "shared_with_edit", "shared_with_work"]) {
    const list = jsonVal(e.record, f, []);
    if (Array.isArray(list) && list.indexOf(e.auth.email()) >= 0) e.record.set(f, list.filter((x) => x !== e.auth.email()));
  }
  const bad = validateMapData(jsonVal(e.record, "nodes", []), jsonVal(e.record, "edges", []), L);
  if (bad) throw new BadRequestError(t(L, "err.invalidMapData", { reason: bad }));
  const nerealnyNovy = require(`${__hooks}/helpers.js`).novyNeskutecnyDen([], jsonVal(e.record, "nodes", []));
  if (nerealnyNovy) throw new BadRequestError(t(L, "err.dateNotRealItem", nerealnyNovy));
  // Mapa je STROM: nová mapa se s ničím neporovnává, takže plná přísnost. Kryje
  // i AI generování mapy a zakládání ze šablony, které jdou tudy.
  const krivaNova = strukturaZhorsena([], [], jsonVal(e.record, "nodes", []), jsonVal(e.record, "edges", []), L);
  if (krivaNova) throw new BadRequestError(t(L, "err.invalidMapData", { reason: krivaNova }));
  // kdo o automatizaci požádal, plní VÝHRADNĚ server (klient by si mohl podstrčit
  // cizí jméno) — u nové mapy je autorem všech požadavků ten, kdo ji zakládá.
  // Kanonický tvar + ořez délek (normalizeNodeShapes) běžel dosud jen při
  // UPDATE (ř. ~279) a ve v1 API — create pouštěl libovolně dlouhé texty do
  // 5MB json pole, a AI náhled nově zakládá mapu ROVNOU s obsahem.
  try {
    const { stampAssignedBy, stampAddedBy } = require(`${__hooks}/helpers.js`);
    const shaped = normalizeNodeShapes(jsonVal(e.record, "nodes", []));
    // zadavatel úkolů nové mapy = zakladatel (uzly s termínem hned od založení); who added every step = the creator
    e.record.set("nodes", stampAddedBy([], stampAssignedBy([], stampAutomationRequesters([], shaped, e.auth.email()), e.auth.email()), e.auth.email()));
  } catch (err) { /* razítko/ořez nesmí shodit založení mapy */ }
  // Číslovaná série: klient posílá jen `series` = id šablony; číslo, snapshot názvu
  // šablony i finální title skládá server (jediné autoritativní místo). Čítač se
  // rezervuje PŘED uložením mapy — při pádu uložení vznikne max. díra, nikdy duplicita.
  e.record.set("series_number", 0);
  e.record.set("series_title", "");
  e.record.set("series_year", 0);
  e.record.set("project_number", 0); // přidělí model hook onRecordCreate, klient ho neposílá
  e.record.set("archived", false); // archivace i razítko jen přes update (owner-only)
  e.record.set("archived_at", "");
  // typ mapy: "org" zakládá jen /api/kb/org-map; "process" (styl Proces) si
  // zakladatel volí sám — každá jiná hodnota z requestu se zahodí
  e.record.set("kind", e.record.getString("kind") === "process" ? "process" : "");
  const seriesTplId = e.record.getString("series");
  if (seriesTplId) {
    try {
      const tpl = e.app.findRecordById("templates", seriesTplId);
      // findRecordById obchází RLS — cizí osobní šablonu nesmí kdokoli „točit"
      // (bump čítače + únik názvu/formátu přes series_title a {nazev})
      const canUse = tpl.getString("owner") === ""
        || tpl.getString("visibility") !== "personal"
        || (e.auth && tpl.getString("owner") === e.auth.id);
      // číslo + název skládá sdílený helper (identická logika jako cron auto_templates)
      if (!canUse || !assignSeriesNumber(e.app, e.record, tpl)) {
        e.record.set("series", ""); // bez oprávnění / šablona bez číslování → mapa bez série
      }
    } catch (err) {
      e.record.set("series", ""); // šablona nenalezena → mapa bez série
    }
  }
  e.next();
  try {
    syncShares(e.app, e.record); // duplikace mapy může nést shared_with
  } catch (err) {
    // mapa už je uložená — chyba by klientovi vrátila 400/500 a druhý klik
    // by založil duplicitní mapu (nález S6-03)
    try { e.app.logger().warn("goalmaps create: synchronizace sdílení selhala", "map", e.record.id, "error", String(err)); } catch (e2) { /* log je bonus */ }
  }

  // uzly s přiřazenou osobou (typicky projekt z procesní šablony) → jedna
  // souhrnná notifikace per osoba: počet uzlů + nejbližší termín (sdílené s cronem)
  notifyAssignedFromNodes(e.app, e.record, e.auth.email());
  // požadavky na automatizaci → správcům AI agentů (mapa je nová, orig = prázdno)
  try {
    notifyAutomationRequests(e.app, [], e.record, e.auth.email());
  } catch (err) {
    try { e.app.logger().warn("goalmaps create: notifikace požadavku na automatizaci selhala", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
}, "goalmaps");

// goalmaps: pole sdílení smí měnit jen vlastník (sdílený editor edituje jen obsah)
onRecordUpdateRequest((e) => {
  const { jsonVal, validateMapData, strukturaZhorsena, repairUndoAllowed, noteRepairLines, satisfyAutomationRequests, stampAutomationRequesters, normalizeNodeShapes, logMapChanges, apexRemoved, deadlineChangeDenied, nodeDeleteDenied, stampAssignedBy, stampAddedBy, stampDeadlineRequesters, satisfyDeadlineRequests, jeAdmin, transferMapOwnership, transferTargetError, recordMapTransfer, syncShares, afterMapSave, dispatchQueued } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const orig = e.record.original();
  const isOwner = e.hasSuperuserAuth() || (e.auth && e.auth.id === orig.getString("owner"));
  const archivedChangedByNonOwner = !isOwner && e.record.getBool("archived") !== orig.getBool("archived");
  if (!isOwner) {
    for (const f of ["shared_with", "shared_with_edit", "shared_with_work", "is_public", "team_access", "owner", "owner_email", "archived", "archived_at", "client"]) {
      e.record.set(f, orig.get(f));
    }
  }
  // An owner change via PATCH (owner or superuser) takes the same path as the
  // /maps/{id}/transfer route: owner_email is derived, the new owner leaves the share
  // lists, the previous one stays a co-admin. A bare PATCH of `owner` used to keep the
  // old owner_email and a share row for the owner.
  // The share lists on the project are a MIRROR; access is decided by map_shares rows. An owner who
  // writes the lists straight through the API (the app uses the /share route) must end with the same
  // rows the route would make — before, the lists and the rows drifted apart (finding M1-04).
  const shareMirror = (rec) => JSON.stringify(["shared_with", "shared_with_edit", "shared_with_work"].map((f) => jsonVal(rec, f, [])));
  if (isOwner && shareMirror(e.record) !== shareMirror(orig)) {
    const ownerEmail = orig.getString("owner_email");
    for (const f of ["shared_with", "shared_with_edit", "shared_with_work"]) {
      const list = jsonVal(e.record, f, []);
      if (Array.isArray(list) && list.indexOf(ownerEmail) >= 0) e.record.set(f, list.filter((x) => x !== ownerEmail));
    }
  }
  const mirrorChanged = isOwner && shareMirror(e.record) !== shareMirror(orig);
  let ownerTransferred = false;
  if (isOwner && e.record.getString("owner") !== orig.getString("owner")) {
    let newOwner = null;
    try { newOwner = e.app.findRecordById("users", e.record.getString("owner")); } catch (err) { newOwner = null; }
    const bad = transferTargetError(e.app, orig, newOwner, L);
    if (bad) throw new BadRequestError(bad);
    transferMapOwnership(e.app, e.record, newOwner, { save: false, previousEmail: orig.getString("owner_email") });
    ownerTransferred = true;
  }
  // pole série a číslo projektu spravuje výhradně server (create hook) — nejde přepsat ani vlastníkem
  for (const f of ["series", "series_number", "series_title", "series_year", "project_number"]) {
    e.record.set(f, orig.get(f));
  }
  // typ mapy (org struktura) drží server — běžná mapa se nesmí „prohlásit" za org.
  // Styl Projekt ↔ Proces přepíná JEN vlastník a jen "" ↔ "process" (Richard
  // 21. 10. 2026: kdykoliv, oběma směry); org mapa ani do/z org nikdy.
  const kindNew = e.record.getString("kind");
  const kindOld = orig.getString("kind");
  if (!(isOwner && kindOld !== "org" && (kindNew === "" || kindNew === "process"))) {
    e.record.set("kind", orig.get("kind"));
  }
  if (orig.getString("kind") === "org") {
    // org strukturu edituje JEN admin nebo správce struktury — edit sdílení
    // (map_shares) tu nestačí: degradovaný admin by si ho jinak podržel a dál
    // řídil, komu pravidla přiřazují práci (nález panelu 15. 8.)
    const { smiEditovatOrgStrukturu } = require(`${__hooks}/helpers.js`);
    const byAdmin = e.hasSuperuserAuth() || (e.auth && jeAdmin(e.auth));
    if (!e.hasSuperuserAuth() && !smiEditovatOrgStrukturu(e.auth)) {
      throw new BadRequestError(t(L, "err.orgManagerOnly"));
    }
    // ⚠️ SPRÁVA mapy (ne obsah) zůstává adminovi, i kdyby byl správce struktury
    // jejím vlastníkem. ARCHIVACE má prakticky stejný účinek jako smazání —
    // findOrgMap archivovanou mapu nevrací, takže zmizí tabulka i cíle pravidel
    // — a admin by ji nevrátil, protože tahle pole smí měnit jen vlastník.
    // Ověřeno živě 17. 8.: správce strukturu archivoval a admin ji neodarchivoval.
    // Zákaz mazání (delete hook) by bez tohohle šel obejít archivací.
    if (!byAdmin) {
      for (const f of ["archived", "archived_at", "is_public", "team_access", "owner", "owner_email",
        "shared_with", "shared_with_edit", "shared_with_work"]) {
        e.record.set(f, orig.get(f));
      }
    }
    // změněné holder/deputy validovat i na přímém PATCHi — /assign není jediná brána
    const { orgAssignmentInvalid } = require(`${__hooks}/helpers.js`);
    const badOrg = orgAssignmentInvalid(e.app, jsonVal(orig, "nodes", []), jsonVal(e.record, "nodes", []), L);
    if (badOrg) throw new BadRequestError(badOrg);
  }
  // vrchol nejde odstranit ani přímým PATCHem (UI zákaz je jen půlka pravdy)
  if (apexRemoved(jsonVal(orig, "nodes", []), jsonVal(e.record, "nodes", []))) {
    throw new BadRequestError(t(L, "err.apexRequired"));
  }
  // Zadavatelský model termínů (viz helpers.js): existující termín mění a uzel
  // s termínem odstraňuje jen zadavatel (data.assignedBy) nebo vlastník mapy.
  // UI zámek je opět jen půlka pravdy — autosave i REST posílají celé nodes.
  const actorEmail = e.auth ? e.auth.email() : "";
  // The guards read the nodes in the shape they will be STORED in, not as sent: a deadline sent as an array
  // (["2026-12-13"]) reads the same as the stored string, so the guard let it through, and the normalization
  // below then stored it as "" — an editor who is not the assigner cleared the deadline and its assignedBy
  // stamp and with a second save set a deadline of their own (security review, 8 Dec 2026).
  let guardNodes = jsonVal(e.record, "nodes", []);
  try { guardNodes = normalizeNodeShapes(guardNodes); } catch (_) { /* a malformed list is refused by validateMapData below */ }
  const zasazeny = deadlineChangeDenied(jsonVal(orig, "nodes", []), guardNodes, actorEmail, isOwner);
  if (zasazeny) throw new BadRequestError(t(L, "err.deadlineOwnerOnly", { title: zasazeny }));
  const smazany = nodeDeleteDenied(jsonVal(orig, "nodes", []), guardNodes, actorEmail, isOwner);
  if (smazany) throw new BadRequestError(t(L, "err.nodeDeleteAssignerOnly", { title: smazany }));
  // archived_at nastavuje server při přechodu; formát drží PB DateField
  if (isOwner) {
    const wasArchived = orig.getBool("archived");
    const nowArchived = e.record.getBool("archived");
    if (!wasArchived && nowArchived) {
      const d = new Date();
      const p = (x) => (x < 10 ? "0" + x : "" + x);
      e.record.set("archived_at",
        d.getUTCFullYear() + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate()) +
        " " + p(d.getUTCHours()) + ":" + p(d.getUTCMinutes()) + ":" + p(d.getUTCSeconds()) + ".000Z");
    } else if (wasArchived && !nowArchived) {
      e.record.set("archived_at", "");
    } else {
      e.record.set("archived_at", orig.get("archived_at"));
    }
  }
  // B1: tolerantní validace obsahu mapy před uložením
  const bad = validateMapData(jsonVal(e.record, "nodes", []), jsonVal(e.record, "edges", []), L);
  if (bad) throw new BadRequestError(t(L, "err.invalidMapData", { reason: bad }));
  // a deadline or plan that is not a day of the calendar — only a newly written one (stored ones keep saving)
  const nerealny = require(`${__hooks}/helpers.js`).novyNeskutecnyDen(jsonVal(orig, "nodes", []), jsonVal(e.record, "nodes", []));
  if (nerealny) throw new BadRequestError(t(L, "err.dateNotRealItem", nerealny));
  // Mapa je STROM — ale odmítáme jen NOVÉ poškození (Richard 13. 8. 2026).
  // Mapu, která už kruh nebo druhého rodiče má, musí jít dál ukládat, jinak by
  // se z ní uživatel nedostal ven a shodil by mu i posun uzlu; opravit ji jde
  // tlačítkem v editoru. Zhoršit ji ale nelze.
  let kriva = strukturaZhorsena(
    jsonVal(orig, "nodes", []), jsonVal(orig, "edges", []),
    jsonVal(e.record, "nodes", []), jsonVal(e.record, "edges", []), L);
  // Undo of "Repair" (finding A31, Richard's decision "4A" of 22 Dec 2026): lines that an earlier save of
  // THIS person detached from the damage of the stored map may come back exactly as they were (both their steps
  // still in the map); counted per kind and node like the rule above, the save may carry no more damage than the
  // stored map plus the lines put back of each damage family, and no more than the damage this person's saves
  // took out of it (its units); no NEW line may damage the save, whichever line the rule above flags (a line on a
  // loop or one of two parent lines of a step must be stored, put back, or a line the family of a line put back
  // kept); no line another person remembers may come along; and no damage per step — a second parent, more parent
  // lines, a loop, a line to a step itself — that the map did not have right before this person's earliest
  // detaching save of the lines put back (helpers.repairUndoAllowed). Only a save refused above looks at that
  // memory, and a save that is still refused gets today's answer word for word (the reason found above).
  if (kriva && e.auth && repairUndoAllowed(e.app, e.record.id, e.auth.id,
    jsonVal(orig, "nodes", []), jsonVal(orig, "edges", []), jsonVal(e.record, "nodes", []), jsonVal(e.record, "edges", []))) {
    kriva = null;
  }
  if (kriva) throw new BadRequestError(t(L, "err.invalidMapData", { reason: kriva }));
  // B3: detekce konfliktu (last-write-wins). Když klient pošle base_updated a ten
  // neodpovídá aktuálnímu `updated`, mezitím mapu změnil někdo jiný → 409. Chybějící
  // base_updated se přeskočí (zpětná kompat.; share routa/rekurence jdou přes $app.save,
  // request hook je nechytá).
  const baseUpdated = String((e.requestInfo().body || {}).base_updated || "");
  if (baseUpdated && baseUpdated !== orig.getString("updated")) {
    throw new ApiError(409, t(L, "err.mapConflict"));
  }
  // Archiving/restoring is the owner's call. Until 5 Nov 2026 the field was silently
  // reset for non-owners and the client got 200 (feature analysis: a co-admin
  // "archived" and nothing happened) — refuse out loud so they know. After the 409
  // check: a stale client gets "modified elsewhere", not a misleading "owner only".
  if (archivedChangedByNonOwner) throw new BadRequestError(t(L, "err.archiveOwnerOnly"));
  // stav mapy PŘED uložením (kvůli detekci odblokování po e.next())
  let origNodes = jsonVal(orig, "nodes", []);
  let origEdges = jsonVal(orig, "edges", []);
  // Serverem spravovaná pole požadavku na automatizaci se musí srovnat JEŠTĚ PŘED
  // zápisem: doplnit autora nového požadavku a shodit požadavek, kterému správce
  // právě zapsal automatizaci. Notifikace až po úspěšném e.next().
  let satisfied = [];
  let deadlineResolved = [];
  try {
    // kanonický tvar node.data vynutit i tady: dosud ho držel JEN frontend, takže
    // klient si přes REST mohl do uzlu uložit libovolná pole a jakkoli dlouhé texty
    const shaped = normalizeNodeShapes(jsonVal(e.record, "nodes", []));
    const stamped = stampAutomationRequesters(origNodes, shaped, e.auth ? e.auth.email() : "");
    const res = satisfyAutomationRequests(origNodes, stamped);
    satisfied = res.pending;
    // razítko zadavatele (assignedBy) — po normalizaci, aby ho neořízl tvar
    // žádost o změnu termínu: razítko žadatele + implicitní schválení změnou termínu
    const withAssigner = stampDeadlineRequesters(origNodes, stampAddedBy(origNodes, stampAssignedBy(origNodes, res.nodes, actorEmail), actorEmail), actorEmail);
    const dlRes = satisfyDeadlineRequests(origNodes, withAssigner);
    deadlineResolved = dlRes.pending;
    // The normalized graph is written only when the request SENDS nodes. A PATCH of another
    // field (rename, colour, archive) must not rewrite the graph: on a map whose stored
    // graph is not in the normalized shape (older / imported data) it would count as a
    // change of the graph and a rename overlapping with somebody's tick got a false 409.
    if (Object.prototype.hasOwnProperty.call(e.requestInfo().body || {}, "nodes")) e.record.set("nodes", dlRes.nodes);
  } catch (err) {
    try { e.app.logger().warn("goalmaps update: srovnání požadavků na automatizaci selhalo", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
  // The write itself is checked against the stored row in the model hook (S3-01): a graph
  // changed by somebody else between the load of this request and its write = the same
  // 409 as a stale `base_updated`, also for overlapping requests and without the field.
  try { e.next(); } catch (err) {
    if (require(`${__hooks}/helpers.js`).isMapConflict(err)) throw new ApiError(409, t(L, "err.mapConflict"));
    throw err;
  }
  // finding A31: remember the lines this save took out of the damage of the stored map, per damage family with
  // its units and the lines it kept, and every other damaging line it removed with no family, together with the
  // damage per step of the map it was saved over (the snapshot an Undo of these lines is checked against) (helpers.js,
  // noteRepairLines; the lines it put back were forgotten by the goalmaps model hook
  // forgetRepairLines when the save was committed). A save that did not change the graph (merged below) detached
  // nothing.
  if (e.auth && e.record.get("kb_graph_merged") !== true) {
    try {
      noteRepairLines(e.app, e.record, orig, e.auth.id, origNodes, origEdges);
    } catch (err) {
      try { e.app.logger().warn("goalmaps update: remembering the detached lines failed", "map", e.record.id, "error", String(err)); } catch (e2) { /* the log is a bonus */ }
    }
  }
  // this request did not change the graph and took over the one stored meanwhile → what
  // differs from `orig` is somebody else's change: no change log, notifications or rules for it here
  if (e.record.get("kb_graph_merged") === true) {
    origNodes = jsonVal(e.record, "nodes", []);
    origEdges = jsonVal(e.record, "edges", []);
  }
  if (ownerTransferred) {
    try { syncShares(e.app, e.record); } catch (err) {
      try { e.app.logger().warn("goalmaps update: share sync failed", "map", e.record.id, "error", String(err)); } catch (e2) { /* log is a bonus */ }
    }
    recordMapTransfer(e.app, e.record, orig.getString("owner_email"), e.record.getString("owner_email"), e.auth ? e.auth.email() : "");
  } else if (mirrorChanged) {
    try { syncShares(e.app, e.record); } catch (err) {
      try { e.app.logger().warn("goalmaps update: share sync failed", "map", e.record.id, "error", String(err)); } catch (e2) { /* log is a bonus */ }
    }
  }
  // styl Projekt ↔ Proces: tvar opakovacích pravidel (obnova podkroků) sleduje styl — na serveru, ať platí pro
  // editor, asistenta, REST i budoucí v1/MCP stejně
  if (e.record.getString("kind") !== kindOld) {
    try {
      require(`${__hooks}/helpers.js`).prepniObnovuPodkroku(e.app, e.record.id, e.record.getString("kind") === "process");
    } catch (err) {
      try { e.app.logger().warn("goalmaps update: úprava pravidel po přepnutí stylu selhala", "error", String(err)); } catch (e2) { /* log je bonus */ }
    }
  }
  // A3: co se v mapě pohnulo → záznamník změn (uzly nemají vlastní razítko).
  // Rozdíl proti origNodes se tu stejně počítá kvůli notifikacím níž.
  try {
    logMapChanges(e.app, e.record.id, origNodes, jsonVal(e.record, "nodes", []), e.auth ? e.auth.email() : "", origEdges, jsonVal(e.record, "edges", []));
  } catch (err) {
    try { e.app.logger().warn("goalmaps update: zápis do záznamníku změn selhal", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
  // the project went to the archive (or back) → one row for everybody with open steps in it
  if (e.record.getBool("archived") !== orig.getBool("archived")) {
    try {
      require(`${__hooks}/helpers.js`).notifyMapArchived(e.app, e.record, actorEmail, e.record.getBool("archived"));
    } catch (err) {
      try { e.app.logger().warn("goalmaps update: archive notifications failed", "error", String(err)); } catch (e2) { /* the log is a bonus */ }
    }
  }
  // notifications, agents and rules — the list shared with every other way of saving a project
  const queued = [];
  afterMapSave(e.app, e.record, { origNodes: origNodes, origEdges: origEdges, author: actorEmail, satisfied: satisfied, deadlineResolved: deadlineResolved, queued: queued });
  dispatchQueued(e.app, queued);
}, "goalmaps");

// notifications: záznam vytváří výhradně server, uživatel na něm smí odškrtnout
// JEN `read`. Bez tohohle si šlo přepsat `dedup_key` a obsadit klíč, kterým se
// pak umlčel cizí termínový souhrn (cron narazil na kolizi a tiše mlčel).
onRecordUpdateRequest((e) => {
  const orig = e.record.original();
  // ⚠️ POVOLENO JEN `read`, ostatní pole se VŽDY vracejí na původní hodnotu.
  // Dřív tu byl výčet zakázaných polí a nová pole rozpočtu notifikací (count,
  // base_text, emailed) do něj nikdo nedoplnil → příjemce si mohl PATCHem
  // vynulovat `emailed` a tím obejít denní e-mailový strop, který se z něj
  // počítá. U sdílené poštovní kvóty všech instancí to znamená, že jeden účet
  // vyčerpá limit ostatním a přestanou chodit resety hesel. (audit 4. 8. 2026)
  const povoleno = { read: true };
  for (const f of e.record.collection().fields) {
    const jmeno = f.name;
    if (povoleno[jmeno] || jmeno === "id") continue;
    e.record.set(jmeno, orig.get(jmeno));
  }
  e.next();
}, "notifications");

// comments + loginlogs + uploads: autor se bere z přihlášení
onRecordCreateRequest((e) => {
  const { notify, jsonVal } = require(`${__hooks}/helpers.js`);
  e.record.set("author", e.auth.id);
  e.record.set("author_email", e.auth.email());
  // node_id is NOT checked against the saved project: the editor lets people comment on a step
  // the autosave has not written yet. Links built from it encode the id (notifyTargetPath).
  e.next();
  // komentář u uzlu mapy oznámit garantovi uzlu i vlastníkovi projektu (kromě autora)
  // — dosud notifikoval jen komentář u ÚKOLU (task_comments), u uzlu nic.
  try {
    const map = e.app.findRecordById("goalmaps", e.record.getString("goalmap"));
    const nodeId = e.record.getString("node_id");
    const node = jsonVal(map, "nodes", []).find((n) => n.id === nodeId);
    const d = (node && node.data) || {};
    const author = e.auth.email();
    const about = { title: d.title || d.apexText || "", project: map.getString("title") };
    const payload = {
      actorEmail: author,
      type: "node_comment",
      mapId: map.id,
      nodeId: nodeId,
      textKey: "notify.nodeComment",
      params: Object.assign({ actor: author }, about),
      extra: { actors: [author] },
      // A coalesced row keeps the names of ALL who wrote since the person last read: "(×2)" under
      // the first author's name alone hid that somebody else answered (analysis 5, c5-9).
      onMerge: (prev, ex) => {
        const actors = (Array.isArray(ex.actors) ? ex.actors : []).filter((x) => x !== author).concat([author]);
        const spec = actors.length > 1
          ? { textKey: "notify.nodeCommentMany", params: about, lists: { actors: { key: "names", items: actors } } }
          : { textKey: "notify.nodeComment", params: Object.assign({ actor: author }, about) };
        return Object.assign(spec, { counted: true, extra: Object.assign({}, ex, { actors: actors }) });
      },
    };
    const { mapAccessLevel } = require(`${__hooks}/helpers.js`);
    const targets = new Set([map.getString("owner_email")].filter(Boolean));
    // the solver of the step — while they still see the project (a step may stay theirs after the access was removed)
    if (d.owner) {
      try {
        const solver = e.app.findFirstRecordByFilter("users", "email = {:e}", { e: d.owner });
        if (mapAccessLevel(e.app, map, solver.id, d.owner) !== "") targets.add(d.owner);
      } catch (err2) { /* no such account (an external contact): nobody to tell */ }
    }
    // …and everybody who already wrote in this thread and still sees the project
    try {
      const thread = e.app.findRecordsByFilter("comments", "goalmap = {:m} && node_id = {:n}", "-created", 200, 0, { m: map.id, n: nodeId });
      const seen = {};
      for (const c of thread) {
        const writer = c.getString("author_email");
        if (!writer || seen[writer] || targets.has(writer)) continue;
        seen[writer] = true;
        try {
          if (mapAccessLevel(e.app, map, c.getString("author"), writer) !== "") targets.add(writer);
        } catch (err2) { /* a deleted account */ }
      }
    } catch (err) {
      try { e.app.logger().warn("comments: thread authors not loaded", "error", String(err)); } catch (e2) { /* the log is a bonus */ }
    }
    for (const email of targets) notify(e.app, Object.assign({ email: email }, payload));
  } catch (err) {
    try { e.app.logger().warn("comments: notifikace komentáře selhala", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
}, "comments");

// S6 (audit 14. 10. 2026): po vytvoření se nesmí měnit autor ani struktura komentáře.
// updateRule pouští jen autora (`author = @request.auth.id`), ale sám o sobě nebrání
// autorovi PATCHnout `author_email` (to UI zobrazuje → vydávání se za jiného) nebo
// `goalmap`/`node_id` (přesun komentáře do cizí mapy). Editovat jde jen `text`.
onRecordUpdateRequest((e) => {
  const o = e.record.original();
  for (const f of ["author", "author_email", "goalmap", "node_id"]) e.record.set(f, o.get(f));
  e.next();
}, "comments");
onRecordUpdateRequest((e) => {
  const o = e.record.original();
  for (const f of ["author", "author_email", "task"]) e.record.set(f, o.get(f));
  e.next();
}, "task_comments");

onRecordCreateRequest((e) => {
  e.record.set("user", e.auth.id);
  e.record.set("email", e.auth.email());
  e.next();
  // Trvalé last_login na uživateli: loginlogs mají 90denní retenci, tohle ne.
  // Řídí stav „pozvánka čeká" ve správě organizace a volbu pozvánkového mailu.
  try {
    const u = e.app.findRecordById("users", e.auth.id);
    const prvniPrihlaseni = !u.getString("last_login");
    u.set("last_login", new Date().toISOString());
    e.app.save(u);
    // První přihlášení POZVANÉHO oznámit tomu, kdo ho pozval (Richard 6. 8.
    // večer: „měl bych dostat notifikaci, že uživatel vstoupil do systému").
    // Jen jednou — druhé přihlášení už nikoho nebudí; preference a rozpočet
    // notifikací řeší notify() sám.
    //
    // ⚠️ `prvniPrihlaseni` je jen levná zkratka, NE záruka. Ostrý provoz 9. 8. 2026:
    // každý pozvaný poslal zvoucímu tuhle zprávu DVAKRÁT (jared, denisa, f.sus99 —
    // 3 ze 3). Příčina je souběh: frontend při prvním přihlášení posílá PATCH
    // /api/collections/users/… ve stejné milisekundě, v jaké tenhle hook zapisuje
    // `last_login` (16:40:18.481 POST loginlogs × 16:40:18.482 PATCH users), a PATCH
    // nese ještě prázdnou hodnotu → přepíše ji. Druhé přihlášení tedy vidí prázdno
    // znovu a zprávu pošle podruhé; teprve třetí mlčí.
    // Proto je jediná TVRDÁ závora `dedupKey` nad partial UNIQUE indexem — klíč je
    // bez data, takže platí NAVŽDY: jeden pozvaný = jedna zpráva zvoucímu.
    const zvouci = u.getString("invited_by");
    if (prvniPrihlaseni && zvouci && zvouci !== e.auth.email()) {
      const { notify } = require(`${__hooks}/helpers.js`);
      notify(e.app, {
        email: zvouci,
        actorEmail: e.auth.email(),
        type: "user_joined",
        textKey: "notify.userJoined",
        params: { user: e.auth.email() },
        dedupKey: "joined:" + e.auth.email(),
      });
    }
    // UVÍTACÍ MAIL pozvanému — až teď, když už účet funguje (Richard 17. 8. 2026).
    // Nese jméno organizace, adresu a radu uložit si ji hvězdičkou; pozvánkový
    // mail tuhle roli neutáhne, protože ve schránce vypadá jako „něco s heslem".
    // Samoregistrovaný uživatel ho NEDOSTÁVÁ (zakladatel zkušebky už má cloudový
    // „Vaše instance je připravená" a dva uvítací maily by si konkurovaly).
    //
    // ⚠️ Závorou je pole `welcome_sent`, NE `prvniPrihlaseni`: to je jen levná
    // zkratka a prokazatelně selhává (viz souběh s PATCHem výš — 3 ze 3 pozvaných
    // dostali zprávu o vstupu dvakrát). Příznak se zapisuje PŘED odesláním, ať
    // selhaná pošta nepustí druhý pokus při dalším přihlášení.
    if (zvouci && !u.getBool("welcome_sent") && e.app.settings().smtp.enabled) {
      try {
        u.set("welcome_sent", true);
        e.app.save(u);
        const { posliUvitaciMail } = require(`${__hooks}/uvitaciMail.js`);
        posliUvitaciMail(e.app, u);
      } catch (err) {
        try { e.app.logger().warn("uvitaci mail: odeslání selhalo", "error", String(err)); } catch (e2) { /* log je bonus */ }
      }
    }
  } catch (err) {
    try { e.app.logger().warn("loginlogs: zápis last_login selhal", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
}, "loginlogs");

onRecordCreateRequest((e) => {
  e.record.set("owner", e.auth.id);
  e.next();
}, "uploads");

// templates: autor z přihlášení (systémové seed šablony vznikají migrací bez hooku)
onRecordCreateRequest((e) => {
  e.record.set("owner", e.auth.id);
  e.record.set("owner_email", e.auth.email());
  if (!e.record.getString("visibility")) {
    e.record.set("visibility", "org"); // hodnoty hlídá SelectField
  }
  if (!e.hasSuperuserAuth()) {
    // čítač série a guard auto-spouštění spravuje jen server (superuser = admin oprava)
    e.record.set("next_number", 0);
    e.record.set("number_year", 0);
    e.record.set("auto_last", "");
    // EN varianty patří JEN systémovým šablonám (plní je migrace) — jinak by
    // org-viditelná osobní šablona mohla mít v EN jiný strom než v CZ (spoofing)
    for (const f of ["title_en", "description_en", "goal_en", "ai_nodes_en"]) e.record.set(f, null);
  }
  e.next();
}, "templates");

onRecordUpdateRequest((e) => {
  const orig = e.record.original();
  e.record.set("owner", orig.getString("owner")); // autorství nejde přepsat
  e.record.set("owner_email", orig.getString("owner_email"));
  if (!e.hasSuperuserAuth()) {
    // čítač série a guard auto-spouštění spravuje jen server (superuser = admin oprava)
    e.record.set("next_number", orig.getInt("next_number"));
    e.record.set("number_year", orig.getInt("number_year"));
    e.record.set("auto_last", orig.getString("auto_last"));
    // EN varianty spravuje jen migrace/superuser — viz create hook
    for (const f of ["title_en", "description_en", "goal_en", "ai_nodes_en"]) e.record.set(f, orig.get(f));
  }
  e.next();
}, "templates");

// One row of organization settings (code analysis 4, M1-07): the "single row" was kept only by the
// find-or-create pattern in the client; a double submit or two administrators at once made two rows
// and readers then took "the first one". The second create is refused; the client finds the row and updates it.
onRecordCreateRequest((e) => {
  let exists = false;
  try { exists = !!e.app.findFirstRecordByFilter("org_settings", "id != ''"); } catch (err) { exists = false; }
  if (exists) {
    const { t, requestLang } = require(`${__hooks}/i18n.js`);
    throw new BadRequestError(t(requestLang(e), "err.orgSettingsExist"));
  }
  e.next();
}, "org_settings");

// Ideas in the buffer (code analysis 4, M1-08): the deadline and the plan are text fields without a
// pattern — the REST API stored "pozitri" or "2099-99-99", and 4000 characters in the colour. Only a
// value that CHANGES is checked, so old rows with odd data can still be edited.
// (the check lives in helpers.js — a handler runs in its own runtime and does not see functions of this file)
onRecordCreateRequest((e) => { require(`${__hooks}/helpers.js`).checkBufferDates(e); e.next(); }, "buffer_nodes");
onRecordUpdateRequest((e) => { require(`${__hooks}/helpers.js`).checkBufferDates(e); e.next(); }, "buffer_nodes");

// tasks: vytváření ZAKÁZÁNO (slovník, Richard 17. 8. 2026): úkol = uzel
// s řešitelem nebo termínem, nová práce = nový uzel. Kolekce zůstává jen ke
// čtení a mazání zbytků — badge v UI je detektor chyby, ne funkce. Superuser
// projde (testovací fixtury detektoru, admin zásah), nastaví si pole sám.
onRecordCreateRequest((e) => {
  if (!e.hasSuperuserAuth()) {
    const { t, userLang } = require(`${__hooks}/i18n.js`);
    throw new ForbiddenError(t(userLang(e.auth), "err.taskCreateDisabled"));
  }
  e.next();
}, "tasks");

onRecordUpdateRequest((e) => {
  const { notify, logTaskChange, assertTaskNode, taskDeadlineDenied, userOwnsTaskMap } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const orig = e.record.original();
  const prevAssignee = orig.getString("assignee_email");
  e.record.set("owner", orig.getString("owner")); // owner pole neměnná
  e.record.set("owner_email", orig.getString("owner_email"));
  // Termín úkolu = dohoda se zadavatelem — existující termín smí změnit/smazat
  // jen zadavatel (owner) nebo vlastník projektu; řešitel/editor mapy ne
  // (updateRule je pouští na všechna pole). První nastavení zůstává volné.
  const canSetDeadline = e.hasSuperuserAuth()
    || (e.auth && (e.auth.id === orig.getString("owner") || userOwnsTaskMap(e.app, orig, e.auth.id)));
  if (taskDeadlineDenied(orig.getString("deadline"), e.record.getString("deadline"), canSetDeadline)) {
    throw new BadRequestError(t(L, "err.taskDeadlineOwnerOnly", { title: orig.getString("title") }));
  }
  // Projekt je taky NEMĚNNÝ. Bez tohohle šlo VLASTNÍ úkol PATCHem přesunout do
  // CIZÍ mapy (createRule to blokuje, update ne) a psát tím falešné řádky do
  // cizího „Co se změnilo" i posílat cizímu člověku notifikace — doloženo PoC
  // panelu 27. 7. 2026. Přesun mezi projekty by chtěl vlastní routu s kontrolou
  // práv k CÍLOVÉ mapě; do té doby se prostě nepřesouvá.
  e.record.set("map", orig.getString("map"));
  // ⚠️ BEZPEČNOST: PŘESUN NA JINÝ UZEL smí jen ZADAVATEL (owner) nebo vlastník
  // projektu — stejný okruh jako u termínu výš. Od chvíle, kdy „právo plyne
  // z práce" (20. 8. 2026), je `node_id` AUTORIZAČNÍ pole: /node-status podle
  // něj pouští změnu stavu uzlu. Řešitel si tudy jinak přepsal svůj úkol na
  // CIZÍ krok (updateRule ho pouští na všechna pole, `assertTaskNode` přesun
  // mezi existujícími uzly povoluje) a získal právo přepnout cizí krok —
  // změřeno panelem 20. 8. 2026, a fungovalo to i PŘED touhle vlnou (tehdy
  // úrovni „spolupracovník"). Vrací se tiše, stejně jako `map` a `owner` výš.
  const smiPresunout = e.hasSuperuserAuth()
    || (e.auth && (e.auth.id === orig.getString("owner") || userOwnsTaskMap(e.app, orig, e.auth.id)));
  if (!smiPresunout) e.record.set("node_id", orig.getString("node_id"));
  // Řešitele taky nepředává řešitel: `assignee_email` rozhoduje o právu ke kroku
  // a jeho změna posílá notifikaci jménem měnícího. Zadavatel a vlastník ano.
  if (!smiPresunout) e.record.set("assignee_email", orig.getString("assignee_email"));
  // Úkol drží KONKRÉTNÍ EXISTUJÍCÍ uzel i při každé úpravě — žádné odpojení,
  // žádný vrchol, žádné výjimky pro stará data (Richard 13. 8.: „prostě to
  // nepůjde"; existující hříšníky přesouvá migrace 1786640000). Jediné, co se
  // dědí, je PŮVODNÍ osiřelý uzel (smazaný po založení) — nový nevznikne.
  const chybaUzlu = assertTaskNode(e.app, e.record, orig.getString("node_id"));
  if (chybaUzlu) throw new BadRequestError(t(L, chybaUzlu));
  const parentId = e.record.getString("parent");
  if (parentId && parentId !== orig.getString("parent")) {
    if (parentId === e.record.id) {
      throw new BadRequestError(t(L, "err.taskOwnParent"));
    }
    const parent = e.app.findRecordById("tasks", parentId);
    if (parent.getString("parent")) {
      throw new BadRequestError(t(L, "err.subtaskNoChildren"));
    }
  }
  e.next();
  // A3: změna úkolu do záznamníku (orig = stav před uložením)
  try { logTaskChange(e.app, e.record, orig, e.auth ? e.auth.email() : ""); } catch (err) { /* historie je bonus */ }
  const assignee = e.record.getString("assignee_email");
  if (assignee && assignee !== prevAssignee) {
    notify(e.app, {
      email: assignee,
      actorEmail: e.auth.email(),
      type: "task_assigned",
      taskId: e.record.id,
      mapId: e.record.getString("map") || null,
      textKey: "notify.taskAssigned",
      params: { actor: e.auth.email(), title: e.record.getString("title") },
    });
  }

  // Opakování zrušeno se zákazem vytváření (17. 8. 2026) — dokončení
  // opakujícího zbytku už NESMÍ plodit další výskyt (spawnNextRecurrence pryč).
}, "tasks");

// Smazání úkolu do záznamníku změn — deleteRule pouští jen zadavatele a
// vlastníka projektu, ale i jejich mazání musí zanechat stopu v „Co se
// změnilo" (uzly ji mají, úkoly dosud ne).
onRecordDeleteRequest((e) => {
  const { logTaskDeleted } = require(`${__hooks}/helpers.js`);
  e.next(); // log až po úspěšném smazání; e.record drží hodnoty i po něm
  logTaskDeleted(e.app, e.record, e.auth ? e.auth.email() : "");
}, "tasks");

onRecordCreateRequest((e) => {
  const { notify, env } = require(`${__hooks}/helpers.js`);
  e.record.set("author", e.auth.id);
  e.record.set("author_email", e.auth.email());
  e.next();
  // komentář oznámit vlastníkovi úkolu i přiřazenému (kromě autora)
  try {
    const task = e.app.findRecordById("tasks", e.record.getString("task"));
    const payload = {
      actorEmail: e.auth.email(),
      type: "task_comment",
      taskId: task.id,
      mapId: task.getString("map") || null,
      textKey: "notify.taskComment",
      params: { actor: e.auth.email(), title: task.getString("title") },
    };
    const targets = new Set([task.getString("owner_email"), task.getString("assignee_email")].filter(Boolean));
    for (const email of targets) {
      notify(e.app, Object.assign({ email: email }, payload));
    }
  } catch (err) { /* notifikace nesmí shodit komentář */ }
}, "task_comments");

// node_files: autor + metadata z přihlášení a ze souboru; nahrání přílohy k uzlu
// s automatizací ji rovnou SPUSTÍ (Richard 26.7.: „místo formuláře nahraju soubor").
onRecordCreateRequest((e) => {
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const url = String(e.record.getString("url") || "").trim();
  // ⚠️ U nahrání přes formulář je v tuhle chvíli `record.file` JEŠTĚ PRÁZDNÉ —
  // soubor sedí v těle požadavku a do záznamu se propíše až při uložení.
  // Detekovat ho podle záznamu tedy nejde (chytlo se to testem: legitimní
  // nahrání končilo hláškou „musí být soubor, nebo odkaz").
  const maFile = !!(e.requestInfo().body || {}).file;
  if (!url && !maFile) throw new BadRequestError(t(L, "err.fileOrLink"));

  // přílohy na organizační strukturu nepatří (stejný důvod jako úkoly:
  // popisuje kdo je kdo, ne práci — Richard 14. 8. 2026)
  try {
    const mapa = $app.findRecordById("goalmaps", e.record.getString("map"));
    if (mapa.getString("kind") === "org") throw new BadRequestError(t(L, "err.taskOnOrgMap"));
  } catch (err) {
    if (err instanceof BadRequestError) throw err;
    // mapa nenalezena → řeší RLS/další validace
  }

  // POČET příloh se hlídá VŽDY, u souboru i u odkazu. Dřív byl strop schovaný
  // uvnitř větve pro nahraný soubor, takže odkazů šlo založit neomezeně —
  // a to je na sdíleném boxu tichá cesta k zaplnění disku (každý záznam ~2 kB),
  // což podle vlastního hlídače zastaví noční zálohy VŠEM. (Nález panelu.)
  try {
    const existing = $app.findRecordsByFilter("node_files", "map = {:m}", "", 1000, 0, { m: e.record.getString("map") });
    if (existing.length >= 200) throw new BadRequestError(t(L, "err.tooManyFiles"));
  } catch (err) {
    if (err instanceof BadRequestError) throw err;
    // počet nejde spočítat → radši pustit než blokovat práci
  }

  if (url) {
    // Odkaz smí být JEN web. `javascript:` a `data:` by z přílohy udělaly past
    // na kolegu (uloží jeden člen týmu, klikne druhý); `file://` a UNC cesty
    // prohlížeč z https stránky stejně neotevře — ty patří do popisu, ne sem.
    if (!/^https?:\/\/[^\s]+$/i.test(url)) throw new BadRequestError(t(L, "err.linkNotWeb"));
    if (url.length > 2000) throw new BadRequestError(t(L, "err.linkNotWeb"));
    e.record.set("size", 0);   // odkaz nezabírá místo, ať nepočítá do kvóty
  } else {
    // NAHRANÝ SOUBOR — v hostované verzi vypnutý. Cizí soubory jsou pro
    // provozovatele nejdražší část hostingu (místo, každá záloha, DPA,
    // odpovědnost za obsah), takže Cloud Start jede jen na odkazy. Self-host má
    // vlastní disk a vlastní starost → beze změny.
    //   KB_FILES_MB:  0 = nahrávání vypnuté | číslo = strop CELÉ instance v MB
    //                 | prázdné = bez omezení (výchozí, self-host)
    // PŘECHOD: dřívější KB/FLOWMAP_MAP_FILES_MB byla kvóta NA PROJEKT. Kdo ji
    // měl nastavenou, nesmí po aktualizaci zůstat úplně bez ochrany disku —
    // proto se použije i ona, když nová hodnota chybí.
    const { env } = require(`${__hooks}/helpers.js`);
    const raw = String(env("FILES_MB") || env("MAP_FILES_MB") || "").trim();
    if (raw === "0") throw new BadRequestError(t(L, "err.uploadsDisabled"));
    const capMb = parseInt(raw, 10);

    // ⚠️ `size` posílá KLIENT. Bez přepsání by stačilo poslat size=0 a strop
    // instance by neplatil — „server věří frontendu" přesně v místě, kde se
    // hlídá účtovaná hranice. Skutečnou velikost bere z těla požadavku.
    const nahravany = (e.requestInfo().body || {}).file;
    let skutecna = 0;
    try {
      skutecna = Number((nahravany && (nahravany.size || (nahravany.reader && nahravany.reader.header && nahravany.reader.header.size))) || 0);
    } catch (err) { /* neznámá velikost → spadne se na klientskou hodnotu */ }
    if (skutecna > 0) e.record.set("size", skutecna);

    if (capMb > 0) {
      try {
        // Strop je na CELOU INSTANCI, ne na projekt: kvóta na projekt se dá
        // obejít založením dalšího (50 projektů × 200 MB = 10 GB u jednoho
        // zákazníka), a platí se za box, ne za projekt.
        const soucet = arrayOf(new DynamicModel({ s: 0 }));
        $app.db().newQuery("SELECT COALESCE(SUM(size),0) as s FROM node_files").all(soucet);
        const used = (soucet[0] && soucet[0].s) || 0;
        if (used + (e.record.getInt("size") || 0) > capMb * 1024 * 1024) {
          throw new BadRequestError(t(L, "err.filesQuota", { mb: capMb }));
        }
      } catch (err) {
        if (err instanceof BadRequestError) throw err;
        // kvótu nejde spočítat → radši pustit než blokovat práci
      }
    }
  }
  e.record.set("owner", e.auth.id);
  e.record.set("owner_email", e.auth.email());
  e.next();
  try {
    const { jsonVal, queueAgentRun, dispatchQueued, normalizeExecutorKind, runAutomationRules } = require(`${__hooks}/helpers.js`);
    const queued = []; // like after saving a project: queue, let the rules work, send at the end
    const map = e.app.findRecordById("goalmaps", e.record.getString("map"));
    const node = jsonVal(map, "nodes", []).find((n) => n.id === e.record.getString("node_id"));
    const d = (node && node.data) || {};
    // Jen NAHRANÝ soubor spouští automatizaci. Přidání odkazu je poznámka —
    // tiše rozjet běh agenta, který stejně nedostane data, by bylo překvapení.
    if (!url && node && normalizeExecutorKind(d.executorKind) === "automation" && d.executorName && d.status !== "done") {
      // guard uvnitř queueAgentRun nepustí druhý běh, dokud ten první neskončí —
      // při nahrání několika souborů za sebou tedy poběží jeden běh a agent si
      // aktuální seznam příloh doptá přes /api/flowmap/agent-files
      const run = queueAgentRun(e.app, map, node, e.auth.email());
      if (run) queued.push(run);
    }
    // pravidla s triggerem „příloha nahrána" — stejná hranice jako výše:
    // jen skutečný soubor, odkaz je poznámka (žádný map-diff → triggerOverride)
    if (!url && node) {
      runAutomationRules(e.app, null, null, map, e.auth.email(), { rulesDepth: 0, triggerOverride: { type: "file_uploaded", nodeId: node.id }, queued: queued });
    }
    dispatchQueued(e.app, queued);
  } catch (err) {
    try { e.app.logger().warn("node_files: spuštění automatizace po nahrání selhalo", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
}, "node_files");

// clients: autor z přihlášení (stejný vzor jako uploads/tasks — bez hooku by
// klient z UI vznikl s prázdným owner a autor by si ho nemohl upravit)
// 29. 10. 2026: fakturační pole přes přímý REST (dialog Klienti) se ověřují i na serveru — měna 3 písmena, registrační číslo
// písmena/číslice/pomlčka (asistent jde přes klientUloz, tenhle hook kryje UI; dřív se „€€€“ tiše spolklo a při vystavení
// ignorovalo). ⚠️ Logika je v faktury.js (klientRestOver): obsluhy běží v odděleném VM, funkce z úrovně tohoto souboru tam nejsou.
onRecordCreateRequest((e) => {
  e.record.set("owner", e.auth.id);
  e.record.set("owner_email", e.auth.email());
  require(`${__hooks}/faktury.js`).klientRestOver(e);
  e.next();
}, "clients");

onRecordUpdateRequest((e) => {
  const orig = e.record.original();
  e.record.set("owner", orig.getString("owner")); // autorství nejde přepsat
  e.record.set("owner_email", orig.getString("owner_email"));
  require(`${__hooks}/faktury.js`).klientRestOver(e);
  e.next();
}, "clients");

// external_contacts: stejný vzor — autor z přihlášení, autorství nejde přepsat.
// Na owner navíc stojí RLS privátních kontaktů, takže ho NIKDY nesmí určit klient.
onRecordCreateRequest((e) => {
  e.record.set("owner", e.auth.id);
  e.record.set("owner_email", e.auth.email());
  e.next();
}, "external_contacts");

onRecordUpdateRequest((e) => {
  const orig = e.record.original();
  e.record.set("owner", orig.getString("owner"));
  e.record.set("owner_email", orig.getString("owner_email"));
  // soukromí přepíná JEN vlastník: admin smí veřejný kontakt upravit (jméno,
  // poznámku), ale přepnutím na private by ho „zneviditelnil" všem včetně
  // sebe — divný stav, který nikdo nechce (nález panelu 11. 8.)
  if (e.auth.id !== orig.getString("owner")) {
    e.record.set("private", orig.getBool("private"));
  }
  e.next();
}, "external_contacts");

// time_entries: owner z přihlášení; duration a jediný běžící timer drží server
onRecordCreateRequest((e) => {
  const { normalizeTimeEntry, stopRunningEntries, nowUtcString } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  e.record.set("owner", e.auth.id);
  e.record.set("owner_email", e.auth.email());
  if (!e.record.getString("started")) e.record.set("started", nowUtcString());
  const bad = normalizeTimeEntry(e.app, e.record, L);
  if (bad) throw new BadRequestError(t(L, "err.invalidTimeEntry", { reason: bad }));
  // start nového timeru (bez ended) zavře případný předchozí běžící záznam —
  // partial unique index (owner WHERE ended='') je závora proti souběhu
  if (!e.record.getString("ended")) {
    stopRunningEntries(e.app, e.auth.id);
  }
  e.next();
}, "time_entries");

onRecordUpdateRequest((e) => {
  const { normalizeTimeEntry, parsePbDate } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const orig = e.record.original();
  e.record.set("owner", orig.getString("owner")); // owner pole neměnná
  e.record.set("owner_email", orig.getString("owner_email"));
  // A finished entry cannot be finished again (finding F6-04). A tab that did not learn its
  // timer was closed elsewhere (a new timer started in another tab or on the phone closes
  // the old one; the 12 h auto-stop) kept ticking, and its Stop rewrote the end of the
  // closed entry — the same time was then counted twice. The end is written once; project,
  // client, node and note of a finished entry stay editable.
  const origEnded = orig.getString("ended");
  if (origEnded) {
    const was = parsePbDate(origEnded);
    const now = parsePbDate(e.record.getString("ended"));
    // One exception (Richard, 14 Nov 2026): an entry closed by the 12 h auto-stop tells its owner to correct it,
    // so its end may be moved EARLIER (the real end lies before started + 12 h). A later end stays refused —
    // that is exactly the Stop of a tab that kept ticking.
    // The marker is the text the cron appends to the note (runAutoStop in helpers.js). An owner could type it
    // into any note of theirs; that only lets them SHORTEN their own entry, which they can also delete and
    // enter again — the lock guards against counting time twice, and a shorter entry never does that.
    const autoStopped = orig.getString("note").indexOf("(auto-stop po 12 h)") >= 0;
    const st = parsePbDate(orig.getString("started"));
    const earlier = autoStopped && was && now && st && now.getTime() < was.getTime() && now.getTime() > st.getTime();
    if (!earlier && (!was || !now || was.getTime() !== now.getTime())) throw new ApiError(409, t(L, "err.timeEntryAlreadyEnded"));
  }
  const bad = normalizeTimeEntry(e.app, e.record, L);
  if (bad) throw new BadRequestError(t(L, "err.invalidTimeEntry", { reason: bad }));
  const justStopped = !orig.getString("ended") && !!e.record.getString("ended");
  e.next();
  // Inbox logika (Richard): PRÁVĚ zastavené měření bez přiřazení (projekt/úkol/
  // uzel) s poznámkou → nápad do zásobníku (title = poznámka, popis = od–do).
  // Cron auto-stop jde přes app.save → request hook se nespustí → z auto-stopů
  // nápady nevznikají.
  try {
    const note = e.record.getString("note").trim();
    if (justStopped && note
      && !e.record.getString("map") && !e.record.getString("task") && !e.record.getString("node_id")) {
      const fmt = (d) => (d ? String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0") : "?");
      const s = parsePbDate(e.record.getString("started"));
      const en = parsePbDate(e.record.getString("ended"));
      const col = e.app.findCollectionByNameOrId("buffer_nodes");
      const idea = new Record(col);
      idea.set("title", note.slice(0, 120));
      // in the language of the account (finding F6-06); the hours stay in the time zone of the server
      idea.set("description", t(L, "timer.ideaMeasured", { from: fmt(s), to: fmt(en), minutes: e.record.getInt("duration_min") }));
      idea.set("owner", e.record.getString("owner"));
      e.app.save(idea);
    }
  } catch (err) { /* nápad je bonus — nesmí shodit uložení záznamu */ }
}, "time_entries");

// ---------- Google OAuth (volitelné, konfigurace přes env) ----------
// Když jsou nastavené FLOWMAP_GOOGLE_CLIENT_ID + _SECRET, zapne se přihlášení přes
// Google na kolekci users; jinak zůstane vypnuté (tlačítko se ve frontendu neukáže).
// Credentials si dodá každá instance vlastní (Google Cloud OAuth client) — nic natvrdo.
onBootstrap((e) => {
  e.next();
  // stránky asistenta rozepsané při pádu/restartu → chyba s vysvětlením (zámky ve store nepřežily)
  try { const n = require(`${__hooks}/stranky.js`).poRestartu(e.app); if (n) e.app.logger().info("pages: unfinished pages marked failed after restart", "count", n); } catch (err) { /* bez kolekce (první start) */ }
  try { const n = require(`${__hooks}/obrazky.js`).poRestartu(e.app); if (n) e.app.logger().info("images: interrupted drawings settled after restart", "count", n); } catch (err) { /* bez kolekce (první start) */ }
  try {
    const { env } = require(`${__hooks}/helpers.js`);
    const cid = env("GOOGLE_CLIENT_ID");
    const secret = env("GOOGLE_CLIENT_SECRET");
    const users = e.app.findCollectionByNameOrId("users");
    // sahat jen na provider "google" — ručně nastavené jiné providery nechat být
    const others = (users.oauth2.providers || []).filter((p) => p.name !== "google");
    const hasGoogle = (users.oauth2.providers || []).length > others.length;
    if (cid && secret) {
      users.oauth2.enabled = true;
      users.oauth2.providers = others.concat([{ name: "google", clientId: cid, clientSecret: secret }]);
      e.app.save(users);
    } else if (hasGoogle) {
      // credentials odebrány → odebrat google; vypnout OAuth jen když nezbyl žádný provider
      users.oauth2.providers = others;
      if (!others.length) users.oauth2.enabled = false;
      e.app.save(users);
    }
  } catch (err) {
    // špatná konfigurace OAuth nesmí nikdy zabránit startu serveru
    $app.logger().warn("Google OAuth se nepodařilo nastavit: " + (err && err.message ? err.message : err));
  }
});

// Serverové brzdy + trustedProxy podle nasazení (audit 8. 10. 2026, B1-1/B1-2).
// JEDEN zdroj pravdy (ne migrace), aby šlo pro testy brzdy vypnout a aby se stav
// srovnal při každém startu.
//  · KB_RATE_LIMITS (default "1" = ZAPNUTO): PocketBase má rozumná výchozí pravidla
//    (*:create 20/5 s, /api/ 300/10 s), jen byla vypnutá → bez nich nic nebrzdilo
//    hádání hesla. Testy posílají "0" (z jedné IP rychle přihlašují víc uživatelů).
//    ⚠️ Výchozí *:auth 2/3 s je PER IP: produkční profil sad 2. 11. 2026 (kalendare,
//    ai-balicky) narazil na 429 při 3. přihlášení do 3 s z jedné adresy = ráno za
//    firemním NATem. Rozhodnutí Richarda 2. 11. 2026: *:auth 20 pokusů / 60 s —
//    kancelář se přihlásí, hádání hesla zůstane na desítkách pokusů za minutu.
//  · KB_TRUSTED_PROXY_HEADER: aby brzdy počítaly SKUTEČNOU IP klienta, ne IP proxy.
//    Za Caddy/Cloudflare bez toho `e.realIP()` vrací adresu proxy → všechny požadavky
//    sdílejí jeden kbelík. Cloud i self-host za Caddy/nginx: "X-Forwarded-For" (Caddy ji
//    od klienta nepřebírá a přepíše IP spojení; nginx: proxy_set_header X-Forwarded-For
//    $proxy_add_x_forwarded_for). ⚠️ NE Cf-Connecting-Ip: tenanti nejsou za Cloudflare
//    proxy (ověřeno 2. 11. 2026), hlavičku by poslal jen útočník a brzdu tím obešel.
//    PRÁZDNÉ = self-host bez proxy, kde je IP ze socketu správně a hlavičce klienta se
//    VĚŘIT NESMÍ. useLeftmostIP=false: pravý (= od naší proxy) výskyt.
onBootstrap((e) => {
  e.next();
  try {
    const { env } = require(`${__hooks}/helpers.js`);
    const s = e.app.settings();
    let zmena = false;

    const chtiBrzdy = (env("RATE_LIMITS") || "1").trim() !== "0";
    if (s.rateLimits.enabled !== chtiBrzdy) {
      s.rateLimits.enabled = chtiBrzdy;
      zmena = true;
    }
    // *:auth 20/60 s místo PB výchozích 2/3 s (viz hlavička). Ostatní pravidla PB nechat.
    const AUTH_MAX = 20, AUTH_SEK = 60;
    const pravidla = (s.rateLimits.rules || []).map((p) => ({ label: p.label, maxRequests: p.maxRequests, duration: p.duration, audience: p.audience || "" }));
    const auth = pravidla.find((p) => p.label === "*:auth");
    if (!auth) { pravidla.push({ label: "*:auth", maxRequests: AUTH_MAX, duration: AUTH_SEK, audience: "" }); zmena = true; }
    else if (auth.maxRequests !== AUTH_MAX || auth.duration !== AUTH_SEK) { auth.maxRequests = AUTH_MAX; auth.duration = AUTH_SEK; zmena = true; }
    if (zmena) s.rateLimits.rules = pravidla;

    const hdr = (env("TRUSTED_PROXY_HEADER") || "").trim();
    const cur = s.trustedProxy.headers || [];
    if (hdr) {
      if (cur.length !== 1 || cur[0] !== hdr || s.trustedProxy.useLeftmostIP) {
        s.trustedProxy.headers = [hdr];
        s.trustedProxy.useLeftmostIP = false;
        zmena = true;
      }
    } else if (cur.length) {
      s.trustedProxy.headers = [];
      zmena = true;
    }

    if (zmena) e.app.save(s);
    // Do logu, co platí — ručně vymazaná pravidla v admin UI by jinak tiše znamenala „nic nebrzdí“.
    const pocet = (s.rateLimits.rules || []).length;
    const zdrojIp = hdr ? ("IP z hlavičky " + hdr) : "IP ze socketu";
    if (chtiBrzdy && !pocet) e.app.logger().warn("brzdy: KB_RATE_LIMITS zapnuto, ale settings.rateLimits.rules je prázdné — nic nebrzdí (" + zdrojIp + ")");
    else e.app.logger().info("brzdy: " + (chtiBrzdy ? "ZAP, " + pocet + " pravidel" : "VYP") + ", " + zdrojIp);
  } catch (err) {
    // špatná konfigurace brzd/proxy nesmí nikdy zabránit startu serveru
    try { $app.logger().warn("rateLimits/trustedProxy se nepodařilo nastavit: " + (err && err.message ? err.message : err)); } catch (e2) { /* log je bonus */ }
  }
});

// Po aktualizaci dát lidem vědět do zvonečku, že je tu nová verze
// (Richard 18. 8. 2026). Běží při startu; že se pošle jednou, hlídá dedup klíč
// s verzí, ne stav uložený někde stranou.
onBootstrap((e) => {
  e.next();
  try {
    const { oznamNovouVerzi } = require(`${__hooks}/helpers.js`);
    const n = oznamNovouVerzi(e.app);
    if (n > 0) e.app.logger().info("nová verze oznámena", "prijemcu", n);
  } catch (err) {
    // oznámení je bonus — nikdy nesmí zabránit startu serveru
    try { $app.logger().warn("oznámení o nové verzi selhalo", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
});

// ⚠️ POJISTKA k onBootstrap výše: hook se pouští DŘÍV, než doběhnou migrace.
// Vydání, které samo přidává nový typ notifikace, tedy při prvním startu
// neoznámí nic (naraženo 18. 8. 2026 — zachránilo to až logování v notify).
// Cron to dožene do pěti minut; dvakrát se nic nepošle, hlídá dedup klíč
// a rychlá zkratka v oznamNovouVerzi.
cronAdd("nova_verze", "*/5 * * * *", () => {
  try {
    const { oznamNovouVerzi } = require(`${__hooks}/helpers.js`);
    const n = oznamNovouVerzi($app);
    if (n > 0) $app.logger().info("nová verze oznámena (cron)", "prijemcu", n);
  } catch (err) {
    try { $app.logger().warn("cron nova_verze selhal", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
});

// ---------- údržba ----------

// Retence logů přihlášení: mažou se záznamy starší 90 dní, aby tabulka loginlogs
// nerostla donekonečna (zapisuje se při každém přihlášení). Denně ve 3:30.
// Bez try/catch (27. 9. 2026, S4-04): PocketBase výjimku z cronu sám zaloguje
// (`ERROR [cronAdd] failed to execute cron job`) a server přežije — prázdný catch
// tu jen umlčoval log. Platí pro všechny prune_* crony níže.
cronAdd("prune_loginlogs", "30 3 * * *", () => {
  $app.db().newQuery("DELETE FROM loginlogs WHERE created < datetime('now','-90 days')").execute();
});

// Opakované šablony: cron běží HODINOVĚ; helpers.runAutoTemplates založí projekty
// ze šablon, které mají dnes „svůj den" (každé pondělí / N-tý den v měsíci), a to
// v cílovou hodinu LOKÁLNÍHO času kontejneru (FLOWMAP_AUTO_HOUR, default 5; TZ env,
// default UTC) — den i čas tak sedí na časovou zónu klienta. Guard proti dvojímu
// založení + catch-up, když server cílovou hodinu prospal.
cronAdd("auto_templates", "0 * * * *", () => {
  try {
    const { runAutoTemplates } = require(`${__hooks}/helpers.js`);
    const n = runAutoTemplates($app);
    if (n > 0) $app.logger().info("auto_templates: založeno projektů", "count", n);
  } catch (err) {
    try { $app.logger().warn("auto_templates: běh selhal", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
});

// Daily AI task summaries: helpers.runDailySummaries writes a summary for users with open
// work from the target hour (FLOWMAP_SUMMARY_HOUR, default 6, local TZ) — the guard is
// today's record (catch-up for free). 9 Nov 2026: the cron ticks every minute, but the batch
// runs only from <hour>:<instance minute 1–30>, then every 5 min in that hour and once an
// hour later (before, all instances ran at :15 at once) — see helpers.summaryMinute /
// summaryCronDue. Minute ≥ 1 = after auto_templates (:00).
cronAdd("daily_summaries", "* * * * *", () => {
  try {
    const { runDailySummaries, summaryCronDue, summaryHour, summaryMinute } = require(`${__hooks}/helpers.js`);
    if (!summaryCronDue(new Date(), summaryHour(), summaryMinute($app))) return;
    const n = runDailySummaries($app);
    if (n > 0) $app.logger().info("daily_summaries: vygenerováno sumářů", "count", n);
  } catch (err) {
    try { $app.logger().warn("daily_summaries: běh selhal", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
});

// Časové a termínové triggery automatizačních pravidel: cron HODINOVĚ (offset
// 20 min, volný slot mezi sumáři a termíny). helpers.runScheduledRules spouští
// schedule pravidla od jejich cílové hodiny (catch-up týž den) a
// deadline_approaching pravidla od FLOWMAP_DEADLINE_HOUR — idempotenci drží
// partial UNIQUE index nad rule_runs.dedup_key.
cronAdd("rule_schedule", "20 * * * *", () => {
  try {
    const { runScheduledRules } = require(`${__hooks}/helpers.js`);
    const n = runScheduledRules($app);
    if (n > 0) $app.logger().info("rule_schedule: spuštěno pravidel", "count", n);
  } catch (err) {
    try { $app.logger().warn("rule_schedule: běh selhal", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
});

// Termínová upozornění (uzly i úkoly): cron běží HODINOVĚ (offset 25 min, ať se
// nepotká s ostatními crony); helpers.runDeadlineNotices pošle od cílové hodiny
// (FLOWMAP_DEADLINE_HOUR, default 7, lokální TZ) nejvýš tři souhrny na osobu a den
// — po termínu / dnes / zítra. Catch-up po výpadku zdarma, idempotenci drží
// partial UNIQUE index nad notifications.dedup_key.
cronAdd("deadline_notices", "25 * * * *", () => {
  try {
    const { runDeadlineNotices } = require(`${__hooks}/helpers.js`);
    const n = runDeadlineNotices($app);
    if (n > 0) $app.logger().info("deadline_notices: odesláno upozornění", "count", n);
  } catch (err) {
    try { $app.logger().warn("deadline_notices: běh selhal", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
});

// Časové připomínky (události s časem + připomínky k uzlům): cron KAŽDOU MINUTU
// (vzor agent_run_dispatch) — jediná úloha s minutovou granularitou; oba dotazy
// jdou po indexu (remind, reminded_at, day) / (fired_at, day), typicky prázdné.
// Idempotenci drží razítka reminded_at/fired_at + notifications.dedup_key.
cronAdd("reminders", "* * * * *", () => {
  try {
    const { runReminders } = require(`${__hooks}/helpers.js`);
    const n = runReminders($app);
    if (n > 0) $app.logger().info("reminders: odesláno připomínek", "count", n);
  } catch (err) {
    try { $app.logger().warn("reminders: běh selhal", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
  // the same minute tick sends the notification e-mails: the new ones, those that waited for the final state of
  // their row, and those the mail server did not take the last time
  try {
    const { runDeferredNotifyMails } = require(`${__hooks}/helpers.js`);
    const m = runDeferredNotifyMails($app);
    if (m > 0) $app.logger().info("reminders: deferred notification e-mails sent", "count", m);
  } catch (err) {
    try { $app.logger().warn("reminders: deferred notification e-mails failed", "error", String(err)); } catch (e2) { /* the log is a bonus */ }
  }
});

// Weekly overview e-mail (9 Dec 2026): ticks every minute, sends on Monday from the summary time + 30 min
// (weeklyMail.due — the same rhythm as the summaries: every 5 min in that hour, then hourly).
cronAdd("weekly_emails", "* * * * *", () => {
  try {
    const W = require(`${__hooks}/weeklyMail.js`);
    if (!W.due($app, new Date())) return;
    const n = W.send($app);
    if (n > 0) $app.logger().info("weekly_emails: sent", "count", n);
  } catch (err) {
    try { $app.logger().warn("weekly_emails: the run failed", "error", String(err).slice(0, 300)); } catch (e2) { /* the log is a bonus */ }
  }
});

// B1: denní e-mailový souhrn (notify_email_mode='digest'): cron HODINOVĚ
// (offset 35 min za deadline_notices), helpers.runEmailDigests pošle od cílové
// hodiny (NOTIFY_DIGEST_HOUR, default 8) jeden e-mail na osobu a den.
cronAdd("email_digests", "35 * * * *", () => {
  try {
    const { runEmailDigests } = require(`${__hooks}/helpers.js`);
    const n = runEmailDigests($app);
    if (n > 0) $app.logger().info("email_digests: odesláno souhrnů", "count", n);
  } catch (err) {
    try { $app.logger().warn("email_digests: běh selhal", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
});

// Návratové e-maily (kdo se 3/7/14/30 dní nepřihlásil): cron HODINOVĚ (offset 40 min),
// navratMaily.runNavratMaily pošle od cílové hodiny (KB_NAVRAT_HODINA, default 9)
// nejvýš jeden mail na osobu a stupeň žebříku; strop KB_NAVRAT_MAX_DENNE na instanci a den.
cronAdd("navrat_maily", "40 * * * *", () => {
  try {
    const { runNavratMaily } = require(`${__hooks}/navratMaily.js`);
    const n = runNavratMaily($app);
    if (n > 0) $app.logger().info("navrat_maily: odesláno návratových e-mailů", "count", n);
  } catch (err) {
    try { $app.logger().warn("navrat_maily: běh selhal", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
});

// Retence notifikací: přečtené starší 30 dní a cokoli staršího 180 dní. Bez tohohle
// tabulka roste donekonečna (vzor prune_loginlogs). Denně ve 3:40.
// ⚠️ Řádky `verze:<v>` zůstávají: jsou JEDINOU závorou oznamNovouVerzi (helpers.js) — po jejich
// smazání by cron nova_verze do 5 minut poslal všem „nová verze“ znovu (S7-01, 4. 11. 2026).
// Nerostou: nejvýš jeden na uživatele a vydání.
cronAdd("prune_notifications", "40 3 * * *", () => {
  $app.db().newQuery("DELETE FROM notifications WHERE read = true AND created < datetime('now','-30 days') AND dedup_key NOT LIKE 'verze:%'").execute();
  $app.db().newQuery("DELETE FROM notifications WHERE created < datetime('now','-180 days') AND dedup_key NOT LIKE 'verze:%'").execute();
  // účetnictví e-mailového stropu drží jen pár týdnů zpět (denní řádky)
  // `created` exists since migration 1794524200 (before it this statement failed every
  // night, M1-02). The share-invitation gate `ps:<map>:<address>` stays: it means "this
  // address was already invited to this project" for good, as it did while nothing was deleted.
  $app.db().newQuery("DELETE FROM mail_budget WHERE created != '' AND created < datetime('now','-40 days') AND day NOT LIKE 'ps:%' AND day NOT LIKE 'verze:%'").execute();
});

// Hlášení chyb a nápadů: 30 dnů. Richard 19. 8. 2026: „chybu odstraníme hned
// a nedává smysl to držet dlouho." Sedí to k tomu, že hlášení je anonymní a
// slouží k opravě programu, ne k vedení spisu o zákazníkovi. Do v0.38-beta
// byla `reports` jediná kolekce v aplikaci bez úklidu.
// ⚠️ Doba je uvedená i v zásadách soukromí (docs/…/soukromi.md, čl. 3) a
// v dokumentaci funkce — při změně upravit obojí, jinak si budou odporovat.
cronAdd("prune_reports", "20 3 * * *", () => {
  // ⚠️ Mazat PŘES ZÁZNAMY, ne surovým SQL: hlášení může nést soubor (snímek
  // obrazovky) a DELETE FROM by ho nechal v pb_data/storage navždy — přesně
  // ta nejcitlivější data by přežívala 30denní slib zásad soukromí
  // (nález panelu 24. 8. 2026). $app.delete() uklidí i soubor.
  const stare = $app.findRecordsByFilter("reports", "created < {:hranice}", "", 500, 0,
    { hranice: new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString().replace("T", " ") });
  for (const rec of stare) {
    // jeden vzdorující záznam nesmí zastavit úklid — ale musí být vidět v logu
    try { $app.delete(rec); } catch (err) {
      try { $app.logger().warn("prune_reports: záznam nešel smazat", "id", rec.id, "error", String(err)); } catch (e2) { /* log je bonus */ }
    }
  }
});

// AI obrázky (4. 11. 2026, rozhodnutí Richarda): nepoužité po 90 dnech (mimo „natrvalo“), bannery sumáře po 30;
// maže se PŘES ZÁZNAMY (obrazky.uklid → app.delete), ať zmizí i soubory ve storage
cronAdd("prune_ai_images", "5 4 * * *", () => {
  try {
    const n = require(`${__hooks}/obrazky.js`).uklid($app);
    if (n) $app.logger().info("prune_ai_images: smazáno", "pocet", n);
  } catch (err) {
    try { $app.logger().warn("prune_ai_images selhal", "error", String(err).slice(0, 300)); } catch (e2) { /* log je bonus */ }
  }
});

// smazaný rozhovor (ručně, úklidem i se smazaným uživatelem) → jeho nepoužité obrázky pryč hned
onRecordAfterDeleteSuccess((e) => {
  try { require(`${__hooks}/obrazky.js`).poSmazaniChatu(e.app, e.record.id); } catch (err) { /* úklid je bonus, mazání rozhovoru nezdrží */ }
  e.next();
}, "ai_chats");

// Záznamník změn je jediná kolekce, která roste sama s každým uložením mapy —
// bez úklidu by po letech provozu nabobtnala donekonečna. 400 dní = rok
// s rezervou; rozhraní nabízí okna 7 / 30 dní / vše, takže „vše" nově znamená
// „vše za poslední rok". ⚠️ ZTRÁTOVÉ: starší historie zmizí nenávratně, kdo ji
// potřebuje, ať si ji vyexportuje. Indexy k dotazům viz migrace 1785180000.
cronAdd("prune_map_changes", "55 3 * * *", () => {
  $app.db().newQuery("DELETE FROM map_changes WHERE created < datetime('now','-400 days')").execute();
});

// Odeslání zařazených běhů: na jedno uložení mapy se odešle nejvýš pár webhooků
// (ať uživatel nečeká na součet timeoutů) a zbytek vyzvedne tenhle cron. Chytá
// i běhy, které zůstaly viset po restartu serveru mezi zařazením a odesláním.
cronAdd("agent_run_dispatch", "* * * * *", () => {
  try {
    const { dispatchQueuedAgentRuns } = require(`${__hooks}/helpers.js`);
    const n = dispatchQueuedAgentRuns($app);
    if (n > 0) $app.logger().info("agent_run_dispatch: odesláno zařazených běhů", "count", n);
  } catch (err) {
    try { $app.logger().warn("agent_run_dispatch: běh selhal", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
});

// Retence běhů automatizací: hotové/selhané starší 60 dní. Při řetězených
// automatizacích je to nejrychleji rostoucí tabulka v instanci (request+result
// až 8 kB na řádek) a jako jediná neměla úklid.
cronAdd("prune_agent_runs", "45 3 * * *", () => {
  $app.db().newQuery("DELETE FROM agent_runs WHERE status IN ('done','failed') AND created < datetime('now','-60 days')").execute();
});

// Retence logu běhů pravidel: RULE_RUNS_PRUNE_DAYS (60), bez rozlišení stavu
// (i skipped řádky jsou jen diagnostika). Slot 3:35 je volný mezi nočními
// úklidy. ⚠️ Hodnota se MUSÍ krýt s oknem overdue triggeru (helpers.js) —
// dedup „jednou na termín" stojí na těchhle řádcích.
cronAdd("prune_rule_runs", "35 3 * * *", () => {
  const { RULE_RUNS_PRUNE_DAYS } = require(`${__hooks}/helpers.js`);
  $app.db().newQuery("DELETE FROM rule_runs WHERE created < datetime('now','-" + RULE_RUNS_PRUNE_DAYS + " days')").execute();
});

// Osiřelé přílohy: cascadeDelete je jen na MAPU, takže smazáním uzlu soubory
// zůstaly na disku napořád a nikdo je neviděl. Denně smaže přílohy, jejichž
// uzel v mapě už neexistuje.
cronAdd("prune_orphan_node_files", "50 3 * * *", () => {
  try {
    const { jsonVal } = require(`${__hooks}/helpers.js`);
    // VŠECHNY přílohy po stránkách — jednorázových 500 nechávalo sirotky nad
    // 500. záznamem navždy (nález S8-01); mazat až po sběru, ať se offset neposune
    const rows = [];
    for (let off = 0; ; off += 500) {
      const page = $app.findRecordsByFilter("node_files", "id != ''", "created", 500, off);
      for (const r of page) rows.push(r);
      if (page.length < 500) break;
    }
    const nodesByMap = {};
    let removed = 0;
    for (const r of rows) {
      const mapId = r.getString("map");
      if (!nodesByMap[mapId]) {
        try {
          const ids = {};
          for (const n of jsonVal($app.findRecordById("goalmaps", mapId), "nodes", [])) if (n && n.id) ids[n.id] = true;
          nodesByMap[mapId] = ids;
        } catch (err) {
          nodesByMap[mapId] = null; // mapa nedohledatelná → nechat být (smaže ji cascade)
        }
      }
      const ids = nodesByMap[mapId];
      if (ids && !ids[r.getString("node_id")]) { $app.delete(r); removed++; }
    }
    if (removed > 0) $app.logger().info("prune_orphan_node_files: smazáno osiřelých příloh", "count", removed);
  } catch (err) {
    try { $app.logger().warn("prune_orphan_node_files: úklid selhal", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
});

// Pojistka zaseknutých agentních běhů: automatizace, která se neozve zpět do
// FLOWMAP_AGENT_TIMEOUT_MIN (default 90) minut, se označí za selhanou. Bez toho
// by uzel visel navždy a guard proti dvojímu spuštění by nepustil další pokus.
cronAdd("agent_run_watchdog", "10 * * * *", () => {
  try {
    const { failStaleAgentRuns } = require(`${__hooks}/helpers.js`);
    const n = failStaleAgentRuns($app);
    if (n > 0) $app.logger().info("agent_run_watchdog: uzavřeno zaseknutých běhů", "count", n);
  } catch (err) {
    try { $app.logger().warn("agent_run_watchdog: běh selhal", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
});

// Pojistka zapomenutých stopek (viz helpers.autoStopStaleTimers) — hodinově
cronAdd("auto_stop_timers", "5 * * * *", () => {
  try {
    const { autoStopStaleTimers } = require(`${__hooks}/helpers.js`);
    const n = autoStopStaleTimers($app);
    if (n > 0) $app.logger().info("auto_stop_timers: zavřeno zapomenutých stopek", "count", n);
  } catch (err) {
    try { $app.logger().warn("auto_stop_timers: běh selhal", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
});

// ---------- routy ----------

// ruční/testovací spuštění opakovaných šablon — jen superuser (admin API)
// PŘECHOD (přejmenování killBottleneck → killBottleneck, 28. 7. 2026): každá routa žije
// pod NOVOU cestou /api/kb/… a zároveň pod starou /api/flowmap/…. Bez toho by
// aktualizace utnula běžící agentní běhy (mají uloženou starou `callback_url`),
// MCP servery i skripty zákazníků na API klíč. Stará podoba se odstraní jedním
// řezem až s vydáním po zveřejnění repa — hledat „PŘECHOD".
function kbRoute(method, cesta, handler, ...middleware) {
  routerAdd(method, "/api/kb" + cesta, handler, ...middleware);
  routerAdd(method, "/api/flowmap" + cesta, handler, ...middleware);
}

// An unknown address under the API answers 404 in JSON. Without this it fell through to the app's pages: a client
// with a typo in the address got "200 OK" and the HTML of the home page (whole-app analysis 5, c11-7). Exact routes
// win over the wildcard.
["GET", "POST", "PATCH", "PUT", "DELETE"].forEach((m) => {
  kbRoute(m, "/{kbUnknown...}", (e) => e.json(404, { error: "not found", path: e.request.url.path }));
});

kbRoute("POST", "/run-auto-templates", (e) => {
  if (!e.hasSuperuserAuth()) {
    return e.json(404, { error: "Not found." }); // neprozrazovat existenci routy
  }
  const { runAutoTemplates } = require(`${__hooks}/helpers.js`);
  const n = runAutoTemplates($app, { force: true }); // ruční spuštění obchází hodinovou bránu
  return e.json(200, { created: n });
});

// ruční/testovací spuštění časových triggerů pravidel — jen superuser (admin API)
kbRoute("POST", "/run-rule-schedule", (e) => {
  if (!e.hasSuperuserAuth()) {
    return e.json(404, { error: "Not found." }); // neprozrazovat existenci routy
  }
  const { runScheduledRules } = require(`${__hooks}/helpers.js`);
  const n = runScheduledRules($app, { force: true }); // obchází hodinové brány, NE dedup
  return e.json(200, { fired: n });
});

// ruční/testovací spuštění denních sumářů — jen superuser (admin API)
kbRoute("POST", "/run-daily-summaries", (e) => {
  if (!e.hasSuperuserAuth()) {
    return e.json(404, { error: "Not found." }); // neprozrazovat existenci routy
  }
  const { runDailySummaries } = require(`${__hooks}/helpers.js`);
  const n = runDailySummaries($app, { force: true });
  return e.json(200, { generated: n });
});

// manual/test run of the weekly overview — superuser only; ignores the Monday time, not the once-a-week rule
kbRoute("POST", "/run-weekly-emails", (e) => {
  if (!e.hasSuperuserAuth()) {
    return e.json(404, { error: "Not found." }); // do not reveal the route
  }
  // `now` (ISO time) moves the reported week — the only way a test can see "last week" with today's work in it
  let now = null;
  try { const b = e.requestInfo().body || {}; if (b.now) { const d = new Date(String(b.now)); if (!isNaN(d.getTime())) now = d; } } catch (err) { now = null; }
  return e.json(200, { sent: require(`${__hooks}/weeklyMail.js`).send($app, now ? { now: now } : null) });
});

// ruční/testovací spuštění auto-stopu stopek — jen superuser (admin API)
kbRoute("POST", "/run-auto-stop", (e) => {
  if (!e.hasSuperuserAuth()) {
    return e.json(404, { error: "Not found." }); // neprozrazovat existenci routy
  }
  const { autoStopStaleTimers } = require(`${__hooks}/helpers.js`);
  return e.json(200, { stopped: autoStopStaleTimers($app) });
});

// „Označit vše přečtené" jedním dotazem. Klient jinak posílá N PATCHů a zasáhne
// jen to, co má načtené — starší nepřečtené by zůstaly navždy. RLS řeší WHERE user.
kbRoute("POST", "/notifications/read-all", (e) => {
  try {
    $app.db()
      .newQuery("UPDATE notifications SET read = true WHERE user = {:u} AND read = false")
      .bind({ u: e.auth.id })
      .execute();
  } catch (err) {
    return e.json(500, { error: String(err) });
  }
  return e.json(200, { success: true });
}, $apis.requireAuth());

// ruční/testovací spuštění hlídače zaseknutých běhů — jen superuser (admin API).
// Bez téhle routy se logika hlídače nedala pokrýt regresí (cron má hodinovou periodu).
kbRoute("POST", "/run-agent-watchdog", (e) => {
  if (!e.hasSuperuserAuth()) {
    return e.json(404, { error: "Not found." }); // neprozrazovat existenci routy
  }
  const { failStaleAgentRuns } = require(`${__hooks}/helpers.js`);
  return e.json(200, { closed: failStaleAgentRuns($app) });
});

// ruční/testovací spuštění termínových upozornění — jen superuser (admin API).
// force obchází hodinovou bránu i denní razítko, dedup index platí dál.
kbRoute("POST", "/run-deadline-notices", (e) => {
  if (!e.hasSuperuserAuth()) {
    return e.json(404, { error: "Not found." }); // neprozrazovat existenci routy
  }
  const { runDeadlineNotices } = require(`${__hooks}/helpers.js`);
  return e.json(200, { sent: runDeadlineNotices($app, { force: true }) });
});

// ruční/testovací spuštění časových připomínek — jen superuser (admin API).
// `at` = "YYYY-MM-DD HH:MM" podvrhne „teď" (deterministické testy); dedup platí dál.
kbRoute("POST", "/run-reminders", (e) => {
  if (!e.hasSuperuserAuth()) {
    return e.json(404, { error: "Not found." }); // neprozrazovat existenci routy
  }
  const { runReminders, runDeferredNotifyMails } = require(`${__hooks}/helpers.js`);
  const info = e.requestInfo().body || {};
  const sent = runReminders($app, { at: info.at });
  runDeferredNotifyMails($app); // the minute tick hands over their e-mails right after them
  return e.json(200, { sent: sent });
});

// manual run of the notification e-mails that wait for the minute tick (suites + debugging) — superuser only. `at` (ms since the epoch) fakes "now"; honoured only with KB_TEST_CLOCK=1.
kbRoute("POST", "/run-notify-mails", (e) => {
  if (!e.hasSuperuserAuth()) {
    return e.json(404, { error: "Not found." }); // do not reveal the route
  }
  const { runDeferredNotifyMails } = require(`${__hooks}/helpers.js`);
  const info = e.requestInfo().body || {};
  return e.json(200, { sent: runDeferredNotifyMails($app, { nowMs: info.at }) });
});

// B1: ruční spuštění denního e-mailového souhrnu (testy + ladění na instanci)
kbRoute("POST", "/run-email-digests", (e) => {
  if (!e.hasSuperuserAuth()) {
    return e.json(404, { error: "Not found." }); // neprozrazovat existenci routy
  }
  const { runEmailDigests } = require(`${__hooks}/helpers.js`);
  return e.json(200, { sent: runEmailDigests($app, { force: true }) });
});

// ruční spuštění návratových e-mailů (testy + ladění na instanci) — force obchází
// hodinovou bránu a denní zámek v paměti, NE stav na uživateli (žádné dvojité maily)
kbRoute("POST", "/run-navrat-maily", (e) => {
  if (!e.hasSuperuserAuth()) {
    return e.json(404, { error: "Not found." }); // neprozrazovat existenci routy
  }
  const { runNavratMaily } = require(`${__hooks}/navratMaily.js`);
  return e.json(200, { sent: runNavratMaily($app, { force: true }) });
});

// Odhlášení návratových e-mailů odkazem z mailu — bez přihlášení (klik ze schránky,
// často z telefonu bez session). GET = klik člověka, POST = One-Click poštovního
// klienta (RFC 8058). Token je v DB jen jako otisk; nesoulad vrací stejnou stránku
// s jiným textem, existenci účtu neprozrazuje.
const odhlasitNavratHandler = (e) => {
  const { odhlasitNavrat, odhlaseniHtml } = require(`${__hooks}/navratMaily.js`);
  const { instanceInfo } = require(`${__hooks}/mailTemplate.js`);
  const q = e.requestInfo().query || {};
  const v = odhlasitNavrat($app, q["u"], q["t"]);
  return e.html(200, odhlaseniHtml(v.ok, v.lang, instanceInfo($app, "").base));
};
kbRoute("GET", "/navrat/odhlasit", odhlasitNavratHandler);
kbRoute("POST", "/navrat/odhlasit", odhlasitNavratHandler);

// The morning e-mails sent before 22 Dec 2026 have their main button on /my-day, a page the app never had. My day is on
// the home page ("/" leads on to the person's level — Everyday, Focus), so the old address leads there.
routerAdd("GET", "/my-day", (e) => e.redirect(302, "/"));

// ruční refresh vlastního sumáře („Aktualizovat" na dashboardu /tasks) —
// přegeneruje a přepíše dnešní záznam přihlášeného uživatele
// „Můj den" spočítaný NA SERVERU — hotové sekce a počty místo toho, aby si
// klient stáhl až 200 map (JSON bloby!) a 1000 úkolů a filtroval je sám.
// Kvůli tomu tenhle endpoint vůbec vznikl: na telefonu je objem stažených dat
// větší bolest než velikost JS (změřeno v product/tests/scale-limits.js).
//
// Session auth (ne v1 API klíč): tohle je pohled pro přihlášeného člověka;
// stroje mají od kroku 4c GET /v1/portfolio (buildPortfolio nad tím, co vlastník
// klíče vidí — od 26. 8. 2026 klíč jedná za vlastníka včetně sdílených map).
//
// ?today=YYYY-MM-DD posílá KLIENT ze svého zařízení. Kontejner běží v UTC a po
// půlnoci SELČ by se serverový „dnešek" rozešel s tím, co má člověk na
// hodinkách. Neplatná hodnota tiše spadne na datum serveru.
// Since v1.9.0 the web client sends its day in the X-KB-Day header instead (one place for every
// request, helpers.js dayFromRequest); `?today=` stays for older app shells and wins when present.
kbRoute("GET", "/my-day", (e) => {
  const { buildMyDay, minuteLimitHit, dayFromRequest } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  // Brzda: přehled je nejdražší čtecí operace v aplikaci (projde všechny mé
  // mapy i úkoly) a volá se po KAŽDÉ řádkové akci. Rozbitá smyčka v klientovi
  // by z jednoho telefonu udělala zátěžový test. 60 volání za minutu na účet
  // je nad rámec i svižného odbavování a pod prahem, kde to začne bolet.
  // Stejný levný vzor jako u API klíčů (helpers.apiKeyAuth) — fixní minutové
  // okno, bez atomicity; jde o brzdu, ne o účtování.
  if (minuteLimitHit($app.store(), "mdrl:" + e.auth.id, 60)) return e.json(429, { error: t(L, "err.tooManyRequests") });

  const day = buildMyDay($app, e.auth.id, e.auth.email(), {
    today: e.request.url.query().get("today") || dayFromRequest(e),
    // začátek uživatelova dne v UTC — viz buildMyDay, bez něj „Hotovo dnes"
    // po půlnoci mlčí, protože razítka jsou v UTC a datum je místní
    since: e.request.url.query().get("since") || "",
    untitled: t(L, "misc.untitled"),
  });
  // osobní data — nikdy do sdílené cache (za Cloudflare stačí jedno špatné pravidlo)
  e.response.header().set("Cache-Control", "private, no-store");
  e.response.header().add("Vary", "Authorization");
  return e.json(200, {
    today: day.today,
    counts: day.counts,
    sections: day.sections,
    stuckProcess: day.stuckProcess, // kroky procesů vynechané z „nehýbe se" (jen vysvětlivka)
    truncated: day.truncated, // null, když se vešlo všechno
  });
}, $apis.requireAuth());

// A3 „Co se změnilo od minule" — souhrn pohybu na projektu ze záznamníku změn.
//
// ⚠️ Počítá se PŘI VOLÁNÍ, nic se nepředgeneruje. Rozhodnutí Richarda 27. 7. 2026:
// bez AI je to čistý výpočet z dat, takže souhrn NIKDY není zastaralý — kdo si
// ve středu ráno otevře dashboard před poradou, vidí stav ke středě ráno.
// Proto tu není žádný cron ani notifikace: není co generovat a není na co upozorňovat.
//
// Okno se NEPOSOUVÁ tím, že se podíváš (to by po druhém otevření ukázalo prázdno) —
// je to vždy „posledních N dní od teď". range: 7 | 30 | all.
// Rytmus a ZDRAVÍ BĚHU jedné mapy (styl Proces, Richard 21. 10. 2026) — pro
// vrchol procesu, přehled „Zdraví běhu" a čtecí větu „Opakuje se každé pondělí"
// u kroku. Na rozdíl od /rules (jen editor) ho vidí KAŽDÝ, kdo mapu vidí, i ve
// veřejném náhledu: vrací jen rytmus kroků a historii průchodů, ne pravidla.
// Funguje i u projektu (opakované kroky existují i tam), zdraví ale kreslí jen proces.
kbRoute("GET", "/process-health", (e) => {
  const { userSeesMap, processHealth, minuteLimitHit, dayFromRequest } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const q = e.request.url.query();
  const mapId = String(q.get("map") || "");
  if (!mapId) return e.json(400, { error: t(L, "err.mapNotFound") });
  const who = e.auth ? e.auth.id : (e.realIP() || "anon");
  if (minuteLimitHit($app.store(), "phrl:" + who, 60)) return e.json(429, { error: t(L, "err.tooManyRequests") });
  let map;
  try {
    map = e.app.findFirstRecordByFilter("goalmaps", "id = {:id}", { id: mapId });
  } catch (err) {
    return e.json(404, { error: t(L, "err.mapNotFound") });
  }
  const sees = e.auth
    ? userSeesMap(e.app, map, e.auth.id, e.auth.email(), { includePublic: true })
    : map.getBool("is_public");
  if (!sees) return e.json(404, { error: t(L, "err.mapNotFound") });
  const h = processHealth(e.app, map, { today: q.get("today") || dayFromRequest(e) });
  e.response.header().set("Cache-Control", "private, no-store");
  // veřejný náhled (anonym / cizí přes is_public): jen rytmus a včas / po termínu — historie průchodů
  // (kdy kdo odškrtl) je provozní pohled jako /map-changes (Richard 29. 10. 2026 po /checkup)
  const zevnitr = !!e.auth && userSeesMap(e.app, map, e.auth.id, e.auth.email());
  if (!zevnitr) {
    return e.json(200, { kind: map.getString("kind"), recurring: h.recurring, late: h.late, ok: h.ok, today: h.today,
      steps: h.steps.map((s) => ({ id: s.id, title: s.title, rhythm: s.rhythm, deadline: s.deadline, status: s.status, late: s.late })) });
  }
  return e.json(200, Object.assign({ kind: map.getString("kind") }, h));
});

// Rytmus kroků víc map naráz (Úkoly: štítek „🔁 každé pondělí“ u procesů) — jen čistá opakovací pravidla,
// bez historie průchodů; jeden dotaz místo /process-health za každý proces (/checkup 29. 10. 2026: N+1 → 429).
// Mapy, které uživatel nevidí, se tiše vynechají. { maps: { mapId: { nodeId: rytmus } } }
kbRoute("GET", "/process-rhythms", (e) => {
  const { userSeesMap, recurrenceByMaps, minuteLimitHit } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (minuteLimitHit($app.store(), "prrl:" + e.auth.id, 60)) return e.json(429, { error: t(L, "err.tooManyRequests") });
  const ids = String(e.request.url.query().get("maps") || "").split(",").map((x) => x.trim()).filter((x) => /^[a-z0-9]{1,32}$/.test(x)).slice(0, 200);
  const viditelne = [];
  for (const id of ids) {
    try {
      const m = e.app.findRecordById("goalmaps", id);
      if (userSeesMap(e.app, m, e.auth.id, e.auth.email(), { includePublic: true })) viditelne.push(id);
    } catch (err) { /* neexistuje → vynechat */ }
  }
  const rec = recurrenceByMaps(e.app, viditelne);
  const maps = {};
  for (const id of viditelne) maps[id] = rec[id] || {};
  e.response.header().set("Cache-Control", "private, no-store");
  return e.json(200, { maps: maps });
}, $apis.requireAuth());

// Stagnace uzlů JEDNÉ mapy pro editor (odznak „Úzké hrdlo") — jen obal nad
// helpers.js:mapStagnantNodes, TÝŽ předpis jako sekce „Nehýbe se". Viditelnost
// jako /map-changes: userSeesMap BEZ includePublic (veřejný náhled mapy odznaky
// stagnace nedostane — je to provozní pohled, ne prezentace).
kbRoute("GET", "/map-activity", (e) => {
  const { userSeesMap, mapStagnantNodes, minuteLimitHit, dayFromRequest } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const q = e.request.url.query();
  const mapId = String(q.get("map") || "");
  if (!mapId) return e.json(400, { error: t(L, "err.mapNotFound") });
  if (minuteLimitHit($app.store(), "marl:" + e.auth.id, 60)) return e.json(429, { error: t(L, "err.tooManyRequests") });

  let map;
  try {
    map = e.app.findFirstRecordByFilter("goalmaps", "id = {:id}", { id: mapId });
  } catch (err) {
    return e.json(404, { error: t(L, "err.mapNotFound") });
  }
  if (!userSeesMap(e.app, map, e.auth.id, e.auth.email())) {
    return e.json(404, { error: t(L, "err.mapNotFound") });
  }

  const data = mapStagnantNodes(e.app, map, { today: q.get("today") || dayFromRequest(e) });
  e.response.header().set("Cache-Control", "private, no-store");
  e.response.header().add("Vary", "Authorization");
  return e.json(200, data);
}, $apis.requireAuth());

kbRoute("GET", "/map-changes", (e) => {
  const { userSeesMap } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const q = e.request.url.query();
  const mapId = String(q.get("map") || "");
  const range = String(q.get("range") || "7");
  if (!mapId) return e.json(400, { error: t(L, "err.mapNotFound") });

  let map;
  try {
    // findFirstRecordByFilter v hooku běží jako superuser a pravidla NEAPLIKUJE
    // (dřívější komentář tvrdil opak) — viditelnost proto řeší userSeesMap níž
    map = e.app.findFirstRecordByFilter("goalmaps", "id = {:id}", { id: mapId });
  } catch (err) {
    return e.json(404, { error: t(L, "err.mapNotFound") });
  }
  // ⚠️ Historie NENÍ součástí veřejné prezentace mapy: veřejný odkaz ukazuje
  // aktuální stav, ne kdo co kdy měnil, jaké názvy tam byly dřív a co vlastník
  // smazal. Proto `includePublic` NENÍ zapnuté (nález panelu 27. 7. 2026 —
  // endpoint dřív vydával historii i cizímu účtu u veřejné mapy).
  // Sdílení se čte z map_shares, ne z JSON zrcadla `shared_with`.
  if (!userSeesMap(e.app, map, e.auth.id, e.auth.email())) {
    return e.json(404, { error: t(L, "err.mapNotFound") });
  }

  const days = range === "all" ? 0 : (range === "30" ? 30 : 7);
  // logika pohybu práce je sdílená s nástrojem asistenta get_project_changes (helpers.mapChangeGroups)
  const { mapChangeGroups } = require(`${__hooks}/helpers.js`);
  const d = mapChangeGroups(e.app, mapId, days);

  e.response.header().set("Cache-Control", "private, no-store");
  e.response.header().add("Vary", "Authorization");
  return e.json(200, {
    range: range,
    since: d.since ? d.since.slice(0, 10) : "",
    truncated: d.truncated,
    counts: d.counts,
    groups: d.groups,
  });
}, $apis.requireAuth());

// „ORGANIZACE" — pohled shora (P2-02 + P3-03), rozhodnutí Richarda 25. 8. 2026.
// Session auth, jen role admin a manager (člen dostane 403 a v liště položku
// nevidí). Výpočet je v helpers.js:buildPortfolio — JEN týmové a sdílené mapy,
// které přihlášený smí číst; soukromé mapy nejdou ani do součtů. Stejný
// rate-limit a `?today=` z klienta jako Můj den; Cache-Control private.
kbRoute("GET", "/portfolio", (e) => {
  const { buildPortfolio, minuteLimitHit, dayFromRequest } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const role = e.auth.getString("role");
  if (role !== "admin" && role !== "manager") {
    return e.json(403, { error: t(L, "err.portfolioAdminManagerOnly") });
  }
  if (minuteLimitHit($app.store(), "pfrl:" + e.auth.id, 60)) return e.json(429, { error: t(L, "err.tooManyRequests") });

  const data = buildPortfolio($app, e.auth.id, e.auth.email(), {
    today: e.request.url.query().get("today") || dayFromRequest(e),
    untitled: t(L, "misc.untitled"),
  });
  e.response.header().set("Cache-Control", "private, no-store");
  e.response.header().add("Vary", "Authorization");
  return e.json(200, data);
}, $apis.requireAuth());

// The Everyday view ("Základ", Dec 2026): the projects in its left list with their counts and the newest
// change — every role, only what the person sees (helpers.js buildBaseProjects). The day of the device
// decides "past the deadline", as for My day.
kbRoute("GET", "/base-projects", (e) => {
  const { buildBaseProjects, minuteLimitHit, dayFromRequest } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (minuteLimitHit($app.store(), "bprl:" + e.auth.id, 60)) return e.json(429, { error: t(L, "err.tooManyRequests") });
  const data = buildBaseProjects($app, e.auth.id, e.auth.email(), {
    today: dayFromRequest(e),
    untitled: t(L, "misc.untitled"),
  });
  e.response.header().set("Cache-Control", "private, no-store");
  e.response.header().add("Vary", "Authorization");
  return e.json(200, data);
}, $apis.requireAuth());

// The Everyday calendar's task deadlines for the week it shows (helpers.js baseDeadlines): open tasks in the
// projects of the left list, from..to — at most six weeks in one request.
kbRoute("GET", "/base-deadlines", (e) => {
  const { baseDeadlines, minuteLimitHit, isRealDay, shiftDay } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (minuteLimitHit($app.store(), "bdrl:" + e.auth.id, 60)) return e.json(429, { error: t(L, "err.tooManyRequests") });
  const q = e.request.url.query();
  const from = String(q.get("from") || "");
  const to = String(q.get("to") || "");
  if (!isRealDay(from) || !isRealDay(to) || to < from || shiftDay(from, 41) < to) return e.json(400, { error: t(L, "err.badDate") });
  const data = baseDeadlines($app, e.auth.id, e.auth.email(), from, to, { untitled: t(L, "misc.untitled") });
  e.response.header().set("Cache-Control", "private, no-store");
  e.response.header().add("Vary", "Authorization");
  return e.json(200, data);
}, $apis.requireAuth());

// „STÁHNOUT VŠECHNA MOJE DATA" (P2-03) — jeden JSON pro odchod/zálohu; session
// auth, každá role (jen to, co uživatel vidí — helpers.js:buildExport). GET,
// takže projde i po vypršení zkušebky (middleware níž pouští čtení vždy).
// Rate-limit 5/min: dotahuje všechny mapy včetně JSON blobů.
kbRoute("GET", "/export", (e) => {
  const { buildExport, minuteLimitHit, env } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const store = $app.store();
  if (minuteLimitHit(store, "exrl:" + e.auth.id, 5)) return e.json(429, { error: t(L, "err.tooManyRequests") });
  // Na instanci běží NEJVÝŠ JEDEN export naráz: celý JSON se skládá v paměti
  // (500 map × bloby uzlů + změny) a pět souběžných by mohlo položit sdílený
  // kontejner na hostingu (nález panelu 26. 8. 2026). Zámek sám vyprší po 2 min.
  const lockKey = "export:running";
  const lockAt = Number(store.get(lockKey) || 0);
  if (lockAt && Date.now() - lockAt < 120000) return e.json(429, { error: t(L, "err.tooManyRequests") });
  store.set(lockKey, Date.now());
  let data;
  try {
    data = buildExport($app, e.auth.id, e.auth.email(), { version: env("VERSION") || "" });
  } finally {
    store.remove(lockKey);
  }
  e.response.header().set("Cache-Control", "private, no-store");
  e.response.header().add("Vary", "Authorization");
  e.response.header().set("Content-Disposition", `attachment; filename="killbottleneck-export-${data.exported_at.slice(0, 10)}.json"`);
  // the lists cut at their limit — the app saves the file without reading it and tells the person from here (S3-07)
  if (data.truncated) e.response.header().set("X-KB-Export-Truncated", Object.keys(data.truncated).join(","));
  return e.json(200, data);
}, $apis.requireAuth());

// ŽIVOTOPIS JEDNOHO CÍLE — „kdo kdy co s tímhle udělal" (Richard 19. 8. 2026).
//
// Liší se od /map-changes záměrně: ten je REPORT NA PORADU za celý projekt
// (skupiny, okno 7/30 dní, bez časů). Tohle je LOG jednoho cíle — jeden řádek
// = jedna událost, s časem, odshora dolů.
//
// Komentáře a přílohy se sem berou PŘÍMO z jejich kolekcí, ne ze záznamníku.
// Zápis do map_changes by ukázal historii až od nasazení téhle verze; čtení ji
// ukáže zpětně u všech existujících map, a nevzniká druhý zdroj pravdy.
// ⚠️ Daň za to: smazaný komentář nebo příloha zmizí i z historie, na rozdíl od
// smazaného cíle (ten má v záznamníku řádek "deleted"). Přiznáno v dokumentaci.
kbRoute("GET", "/node-history", (e) => {
  const { userSeesMap, jsonVal } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const q = e.request.url.query();
  const mapId = String(q.get("map") || "");
  const nodeId = String(q.get("node") || "");
  if (!mapId || !nodeId) return e.json(400, { error: t(L, "err.mapNotFound") });

  let map;
  try {
    map = e.app.findFirstRecordByFilter("goalmaps", "id = {:id}", { id: mapId });
  } catch (err) {
    return e.json(404, { error: t(L, "err.mapNotFound") });
  }
  // ⚠️ includePublic ZÁMĚRNĚ vypnuté — stejně jako u /map-changes. Veřejný odkaz
  // na mapu ukazuje AKTUÁLNÍ STAV, ne kdo co kdy měnil, jaké názvy tam byly dřív
  // a co vlastník smazal. (Nález panelu 27. 7. 2026: endpoint historie tehdy
  // vydával data i cizímu účtu u veřejné mapy.)
  if (!userSeesMap(e.app, map, e.auth.id, e.auth.email())) {
    return e.json(404, { error: t(L, "err.mapNotFound") });
  }

  const STROP = 300;
  const polozky = [];
  const params = { m: mapId, n: nodeId };
  // Ořez se PŘIZNÁVÁ. Kdyby se hlídalo jen `polozky.length > STROP`, pak by
  // 300 změn a žádný komentář vyšlo jako „nic se neuseklo", ačkoli starší
  // změny dotaz vůbec nevrátil. Tiché zkrácení čte člověk jako úplný seznam.
  let useknuto = false;

  try {
    const rows = e.app.findRecordsByFilter("map_changes",
      "map = {:m} && item_id = {:n} && kind = 'node'", "-created", STROP, 0, params);
    if (rows.length >= STROP) useknuto = true;
    for (const r of rows) {
      polozky.push({
        kind: "change",
        field: r.getString("field"),
        from: r.getString("from"),
        to: r.getString("to"),
        actor: r.getString("actor_email"),
        via: r.getString("via"),
        when: r.getString("created"),
      });
    }
  } catch (err) { /* prázdná historie není chyba */ }

  try {
    const rows = e.app.findRecordsByFilter("comments",
      "goalmap = {:m} && node_id = {:n}", "-created", 100, 0, params);
    if (rows.length >= 100) useknuto = true;
    for (const r of rows) {
      // ⚠️ ŽÁDNÝ text komentáře, ani náhled (Richard 19. 8. 2026). Životopis
      // říká JEN „kdo kdy sáhl na co" — text patří do kategorie Úkoly
      // a komentáře, kam ho autor psal. Náhled by ho vynesl na jiné místo UI
      // (a do jiné odpovědi API) všem, kdo mapu vidí. Neposílá se vůbec, ne
      // že by se jen neukazoval — co neodejde ze serveru, nemůže uniknout.
      polozky.push({
        kind: "comment",
        actor: r.getString("author_email"),
        when: r.getString("created"),
      });
    }
  } catch (err) { /* kolekce může chybět na staré instanci */ }

  try {
    const rows = e.app.findRecordsByFilter("node_files",
      "map = {:m} && node_id = {:n}", "-created", 100, 0, params);
    if (rows.length >= 100) useknuto = true;
    for (const r of rows) {
      polozky.push({
        kind: "attachment",
        name: r.getString("name"),
        isLink: !!r.getString("url"),
        actor: r.getString("owner_email"),
        when: r.getString("created"),
      });
    }
  } catch (err) { /* přílohy mohou být na instanci vypnuté */ }

  try {
    const rows = e.app.findRecordsByFilter("rule_runs",
      "map = {:m} && node_id = {:n}", "-created", 100, 0, params);
    if (rows.length >= 100) useknuto = true;
    for (const r of rows) {
      polozky.push({
        kind: "rule",
        name: r.getString("rule_name"),
        status: r.getString("status"),
        when: r.getString("created"),
      });
    }
  } catch (err) { /* pravidla nemusí být použitá */ }

  // jedna časová osa: nejnovější nahoře
  polozky.sort((a, b) => (a.when < b.when ? 1 : (a.when > b.when ? -1 : 0)));
  const oriznuto = useknuto || polozky.length > STROP;
  const vysledek = oriznuto ? polozky.slice(0, STROP) : polozky;

  // Uzel může být mezitím smazaný — název pak vezmeme z posledního řádku
  // záznamníku (ten si ho pamatuje k okamžiku změny).
  let nazev = "";
  try {
    const node = jsonVal(map, "nodes", []).find((n) => n && n.id === nodeId);
    nazev = node ? String((node.data || {}).title || (node.data || {}).apexText || "") : "";
  } catch (err) { /* název je bonus */ }

  e.response.header().set("Cache-Control", "private, no-store");
  e.response.header().add("Vary", "Authorization");
  return e.json(200, {
    node: nodeId,
    title: nazev,
    truncated: oriznuto,
    items: vysledek,
  });
}, $apis.requireAuth());

kbRoute("POST", "/my-summary/refresh", (e) => {
  const { summaryAiConfig, generateDailySummary, withUserDay } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const cfg = summaryAiConfig($app);
  if (!["ollama", "api", "custom", "openai"].includes(cfg.provider)) {
    return e.json(503, { error: t(L, "err.aiDisabled") });
  }
  // brzda: každé volání = LLM inference (GPU / u provider=api placená kvóta) —
  // max 1× za minutu na uživatele; po chybě se zámek uvolní hned
  const store = $app.store();
  const rlKey = "sumref:" + e.auth.id;
  const nowSec = Math.floor(Date.now() / 1000);
  const last = store.get(rlKey);
  if (last && nowSec - last < 60) {
    return e.json(429, { error: t(L, "err.summaryRateLimited") });
  }
  store.set(rlKey, nowSec);
  try {
    // the person asked for it → the summary is of THEIR day (the header of the web client), as My day on the same screen
    const rec = withUserDay(e, () => generateDailySummary($app, e.auth.id, e.auth.email(), cfg, L));
    if (!rec) {
      return e.json(200, { summary: null, note: t(L, "err.noOpenTasks") });
    }
    return e.json(200, { summary: {
      date: rec.getString("date"),
      text: rec.getString("text"),
      provider: rec.getString("provider"),
      updated: rec.getString("updated"),
    } });
  } catch (err) {
    store.remove(rlKey); // po chybě nechat uživatele zkusit hned znovu
    return e.json(502, { error: t(L, "err.summaryGenFailed", { msg: (err && err.message ? err.message : err) }) });
  }
}, $apis.requireAuth());

// ---------- AI chat na boku (13. 9. 2026) — jádro v pb_hooks/chat.js ----------
// Konfigurace modelu: KB_CHAT_* → KB_SUMMARY_* → obecná AI. Model z požadavku
// smí zvolit JEN správce (zkoušení modelů na stagingu), jinak 403 — člen by si
// mohl na sdílené GPU pustit největší model. Hodinová brzda na uživatele jako u
// ostatních AI rout (KB_AI_MAX_PER_HOUR, výchozí 60).
// pomocné funkce (brzda, konfigurace, chyba) žijí v chat.js — handlery se serializují
// a nevidí closure tohoto souboru (reference-pocketbase-handler-serializace)
// inTurn (chat-queue.js): the message waits at the door before anything of the assistant is loaded and before its body is read

// Strop těla PŘED parsováním (checkup 16. 9.): bez něj se celé mnohamegabajtové tělo načetlo do paměti,
// než chatRun zkontroloval obrázek. Obrázek max KB_CHAT_MAX_IMG_MB (výchozí 1,2) → base64 ×4/3 + náhled a text.
const CHAT_BODY_LIMIT = Math.max(2 * 1024 * 1024, Math.round(Math.max(Number($os.getenv("KB_CHAT_MAX_IMG_MB")) || 1.2, Number($os.getenv("KB_CHAT_MAX_AUDIO_MB")) || 3) * 1048576 * 4 / 3) + 256 * 1024); // obrázek nebo hlasovka (1. 10. 2026)
// Dictation into the Everyday field (Dec 2026, the approved mock-up's microphone): a recording in, its text out —
// nothing else happens; the person reads the text in the field and sends it as a task, a message or a question.
// The checks of a voice message to the assistant (transcription on, a sound file, the size), its weekly credit
// quota and hourly brake — weighed as one turn, there is no assistant's loop after it — and the transcript is
// charged by its length like there (prepis.js logDictation). The body cap of a voice message too: without it the whole
// body (up to PocketBase's default 32 MB) was read into memory before zkontrolujHlas refused it.
// It waits in the same line as the messages (inTurn): recordings at once take the memory the same way.
kbRoute("POST", "/dictate", (e) => require(`${__hooks}/chat-queue.js`).inTurn(e, () => {
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const { chatBrzda, chatChyba } = require(`${__hooks}/chat.js`);
  const P = require(`${__hooks}/prepis.js`);
  const L = userLang(e.auth);
  const raw = e.requestInfo().body || {};
  const audio = typeof raw.audio_base64 === "string" ? raw.audio_base64 : "";
  if (!audio) return e.json(400, { error: t(L, "err.chatVoiceType"), code: "ai_hlas_typ" });
  let ext;
  try { ext = P.zkontrolujHlas($app, { audio_base64: audio }, L); } catch (err) { const ch = chatChyba(e, err, L); return e.json(ch.status, ch.body); }
  // the quota applies whatever the chat model is (no `cfg`: a customer's own model does not pay our transcriber)
  const b = chatBrzda(e, L, {}, null);
  if (b) return e.json(b.status, b.body);
  const seconds = P.audioSeconds(audio, ext);
  const t0 = Date.now();
  try {
    const text = P.prepisHlasovky($app, L, audio, ext);
    P.logDictation($app, e.auth, seconds, Date.now() - t0, "");
    return e.json(200, { text: text });
  } catch (err) {
    P.logDictation($app, e.auth, seconds, Date.now() - t0, err && err.message ? err.message : String(err));
    const ch = chatChyba(e, err, L);
    return e.json(ch.status, ch.body);
  }
}), $apis.requireAuth(), $apis.bodyLimit(CHAT_BODY_LIMIT));

kbRoute("POST", "/chat", (e) => require(`${__hooks}/chat-queue.js`).inTurn(e, () => {
  const { userLang } = require(`${__hooks}/i18n.js`);
  const { chatRun, chatCfg, chatBrzda, chatChyba, zkontrolujObrazek, zkontrolujPdf, jeRezim } = require(`${__hooks}/chat.js`);
  const L = userLang(e.auth);
  const body = e.requestInfo().body || {};
  const c = chatCfg(e, body, L);
  if (c.chyba) return e.json(c.chyba.status, c.chyba.body);
  // přílohy ignoruje jen ZNÁMÝ režim (start průvodce); neznámý `mode` chatRun nebere a přílohu zpracuje →
  // předkontroly i váha brzdy se řídí tímtéž (dřív stačilo poslat mode:"x" a obrázek šel s váhou 1)
  const bezRezimu = !jeRezim(body.mode);
  // vadný obrázek / vypnuté čtení obrázků → 400 DŘÍV, než brzda ubere hodinový strop
  if (body.image_base64 && bezRezimu) {
    try { zkontrolujObrazek(body, L); } catch (err) { const ch = chatChyba(e, err, L); return e.json(ch.status, ch.body); }
  }
  // totéž pro text z PDF (moc stran / znaků, špatný tvar) — 18. 9. 2026
  if (body.pdf_text && bezRezimu) {
    try { zkontrolujPdf(body, L); } catch (err) { const ch = chatChyba(e, err, L); return e.json(ch.status, ch.body); }
  }
  // a pro hlasovku: vypnutý přepis, neznámý formát, moc velká nahrávka — 1. 10. 2026
  if (body.audio_base64 && bezRezimu) {
    const { zkontrolujHlas } = require(`${__hooks}/prepis.js`);
    try { zkontrolujHlas($app, body, L); } catch (err) { const ch = chatChyba(e, err, L); return e.json(ch.status, ch.body); }
  }
  // the conversation is still answering another request → 409 BEFORE the hourly limit is charged
  // (the atomic lock is taken inside chatRun; this is only the cheap early answer)
  if (body.chat_id && bezRezimu) {
    const C = require(`${__hooks}/chat.js`);
    const ch = C.nactiChat($app, e.auth, body.chat_id);
    if (ch && C.chatBezi($app, ch.id)) { const x = chatChyba(e, C.chybaBezi(L), L); return e.json(x.status, x.body); }
  }
  const b = chatBrzda(e, L, body, c.cfg);
  if (b) return e.json(b.status, b.body);
  let vysledek;
  try {
    // the assistant answers in the day of the person who asks (X-KB-Day), like the screens next to it
    vysledek = require(`${__hooks}/helpers.js`).withUserDay(e, () => chatRun($app, e.auth, body, c.cfg, L));
  } catch (err) {
    const ch = chatChyba(e, err, L, c.cfg);
    return e.json(ch.status, ch.body);
  }
  return e.json(200, { chat: vysledek });
}), $apis.requireAuth(), $apis.bodyLimit(CHAT_BODY_LIMIT));

// oprava přepisu poslední hlasovky / fotky (tužka v bublině): zahodí nepotvrzené návrhy a model odpoví znovu
kbRoute("POST", "/chat/oprav", (e) => require(`${__hooks}/chat-queue.js`).inTurn(e, () => {
  const { userLang } = require(`${__hooks}/i18n.js`);
  const { chatOprav, chatCfg, chatBrzda, chatChyba } = require(`${__hooks}/chat.js`);
  const L = userLang(e.auth);
  const body = e.requestInfo().body || {};
  const c = chatCfg(e, body, L);
  if (c.chyba) return e.json(c.chyba.status, c.chyba.body);
  if (body.chat_id) { // still answering another request → 409 before the hourly limit is charged
    const C = require(`${__hooks}/chat.js`);
    const ch = C.nactiChat($app, e.auth, body.chat_id);
    if (ch && C.chatBezi($app, ch.id)) { const x = chatChyba(e, C.chybaBezi(L), L); return e.json(x.status, x.body); }
  }
  const b = chatBrzda(e, L, null, c.cfg);
  if (b) return e.json(b.status, b.body);
  let vysledek;
  try {
    vysledek = require(`${__hooks}/helpers.js`).withUserDay(e, () => chatOprav($app, e.auth, body, c.cfg, L));
  } catch (err) {
    const ch = chatChyba(e, err, L, c.cfg);
    return e.json(ch.status, ch.body);
  }
  return e.json(200, { chat: vysledek });
}), $apis.requireAuth(), $apis.bodyLimit(64 * 1024)); // opravený přepis má nejvýš 8000 znaků

kbRoute("POST", "/chat/potvrdit", (e) => require(`${__hooks}/chat-queue.js`).inTurn(e, () => {
  const { userLang } = require(`${__hooks}/i18n.js`);
  const { chatPotvrdit, chatCfg, chatBrzda, chatChyba, answerNeedsNoModel } = require(`${__hooks}/chat.js`);
  const L = userLang(e.auth);
  const body = e.requestInfo().body || {};
  const c = chatCfg(e, body, L);
  if (c.chyba) return e.json(c.chyba.status, c.chyba.body);
  if (body.chat_id) { // still answering another request → 409 before the hourly limit is charged
    const C = require(`${__hooks}/chat.js`);
    const ch = C.nactiChat($app, e.auth, body.chat_id);
    if (ch && C.chatBezi($app, ch.id)) { const x = chatChyba(e, C.chybaBezi(L), L); return e.json(x.status, x.body); }
  }
  let b = chatBrzda(e, L, null, c.cfg);
  // out of the weekly credits: what needs no model still goes through, and the app says why the assistant stops here
  if (b && b.body.code === "ai_kvota" && answerNeedsNoModel($app, e.auth, body, c.cfg)) {
    c.cfg.withoutModel = b.body.error;
    b = chatBrzda(e, L, null, c.cfg, { noQuota: true });
  }
  if (b) return e.json(b.status, b.body);
  let vysledek;
  try {
    vysledek = require(`${__hooks}/helpers.js`).withUserDay(e, () => chatPotvrdit($app, e.auth, body, c.cfg, L));
  } catch (err) {
    const ch = chatChyba(e, err, L, c.cfg);
    return e.json(ch.status, ch.body);
  }
  return e.json(200, { chat: vysledek });
}), $apis.requireAuth(), $apis.bodyLimit(64 * 1024));

// Předehřátí druhého hlavního modelu (rozjezd, 10. 10. 2026): klient volá po každé odpovědi; nic se neukládá, odpověď jen pro měření
kbRoute("POST", "/chat/predehrat", (e) => require(`${__hooks}/chat-queue.js`).inTurn(e, () => {
  const { userLang } = require(`${__hooks}/i18n.js`);
  const { chatPredehrat, chatCfg } = require(`${__hooks}/chat.js`);
  const L = userLang(e.auth);
  const body = e.requestInfo().body || {};
  const c = chatCfg(e, body, L);
  if (c.chyba) return e.json(c.chyba.status, c.chyba.body);
  try { return e.json(200, require(`${__hooks}/helpers.js`).withUserDay(e, () => chatPredehrat($app, e.auth, body, c.cfg, L))); } // the same day as the real turn, or the warmed prompt would differ
  catch (err) { return e.json(200, { stav: "chyba", chyba: String(err && err.message ? err.message : err).slice(0, 200) }); }
}, () => e.json(200, { stav: "plno" })), $apis.requireAuth(), $apis.bodyLimit(16 * 1024));

// Vrátit u karty nastavení: zapsat do rozhovoru, ať se vrácené nastavení už znovu neprojeví (viz chat.js chatVratit)
kbRoute("POST", "/chat/vratit", (e) => {
  const { userLang } = require(`${__hooks}/i18n.js`);
  const { chatVratit, chatChyba } = require(`${__hooks}/chat.js`);
  const L = userLang(e.auth);
  try {
    return e.json(200, { chat: require(`${__hooks}/helpers.js`).withUserDay(e, () => chatVratit($app, e.auth, e.requestInfo().body || {}, L)) });
  } catch (err) {
    const ch = chatChyba(e, err, L);
    return e.json(ch.status, ch.body);
  }
}, $apis.requireAuth(), $apis.bodyLimit(16 * 1024));

kbRoute("GET", "/chat/seznam", (e) => {
  const { seznamChatu } = require(`${__hooks}/chat.js`);
  return e.json(200, { chats: seznamChatu($app, e.auth) });
}, $apis.requireAuth());

kbRoute("GET", "/chat/detail/{id}", (e) => {
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const { nactiChat, chatDto } = require(`${__hooks}/chat.js`);
  const rec = nactiChat($app, e.auth, e.request.pathValue("id"));
  if (!rec) return e.json(404, { error: t(userLang(e.auth), "err.chatNotFound") });
  return e.json(200, { chat: chatDto(rec) });
}, $apis.requireAuth());

kbRoute("POST", "/chat/smazat", (e) => {
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const { nactiChat } = require(`${__hooks}/chat.js`);
  const body = e.requestInfo().body || {};
  const rec = nactiChat($app, e.auth, body.chat_id);
  if (!rec) return e.json(404, { error: t(userLang(e.auth), "err.chatNotFound") });
  $app.delete(rec);
  return e.json(200, { success: true });
}, $apis.requireAuth());

// paměť asistenta o uživateli — uživatel ji vidí a smí přepsat/smazat
kbRoute("GET", "/chat/pamet", (e) => {
  const { pametText, pametProjektu } = require(`${__hooks}/chat.js`);
  return e.json(200, { text: pametText($app, e.auth.id, ""), projekty: pametProjektu($app, e.auth) });
}, $apis.requireAuth());

// {text, map_id?}: bez map_id paměť o uživateli, s map_id poznámky k projektu
// (jen mapa, kterou uživatel vidí); prázdný text = smazat
kbRoute("POST", "/chat/pamet", (e) => {
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const { ulozPamet, mapaId, MAX_PAMET } = require(`${__hooks}/chat.js`);
  const body = e.requestInfo().body || {};
  const text = String(body.text || "");
  if (text.length > MAX_PAMET) return e.json(400, { error: t(userLang(e.auth), "err.chatMemoryTooLong", { max: MAX_PAMET }) });
  let mid = "";
  if (body.map_id) {
    mid = mapaId($app, e.auth, String(body.map_id));
    if (!mid) return e.json(404, { error: t(userLang(e.auth), "err.mapNotFound") });
  }
  const rec = ulozPamet($app, e.auth.id, text, mid);
  return e.json(200, { text: rec.getString("text"), map_id: mid });
}, $apis.requireAuth());

// ---------- Dokumenty asistenta (30. 9. 2026) ----------
// Soukromé poznámky, koncepty e-mailů a sumáře (dokumenty.js). Vlastník se hlídá v modulu:
// cizí id = 404 stejně jako neexistující (neprozrazovat, že dokument existuje).
// ⚠️ pomocné funkce v modulu — handler v PB JSVM nevidí funkce deklarované v tomhle souboru.
// ?skupina=poznamky|emaily|sumare &q=hledání &map=<id>|- (project filter, "-" = no project) → bez plného textu (náhled);
// `projekty` / `bez_projektu` = choices for the panel's project filter (23 Nov 2026)
kbRoute("GET", "/chat/dokumenty", (e) => {
  const D = require(`${__hooks}/dokumenty.js`);
  const q = e.requestInfo().query || {};
  const rows = D.seznam($app, e.auth.id, { skupina: String(q.skupina || ""), q: String(q.q || ""), map: String(q.map || "") });
  const p = D.projects($app, e.auth, String(q.map || ""));
  // filtered to a project: how many documents WITHOUT a project match the same kind and search — the list offers them
  // in a row below ("1 more without a project"), else a card the assistant just wrote outside a project vanishes on "Back"
  const mapQ = String(q.map || "").trim();
  const noneHere = mapQ && mapQ !== "-" ? D.seznam($app, e.auth.id, { skupina: String(q.skupina || ""), q: String(q.q || ""), map: "-" }).length : 0;
  return e.json(200, { dokumenty: D.sProjekty($app, e.auth, rows.map((r) => D.dto(r, false))), max: D.MAX_DOKUMENTU, projekty: p.projects, bez_projektu: p.none, bez_projektu_filtr: noneHere });
}, $apis.requireAuth());

kbRoute("GET", "/chat/dokument/{id}", (e) => {
  const D = require(`${__hooks}/dokumenty.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const rec = D.najdi($app, e.auth.id, e.request.pathValue("id"));
  if (!rec) return e.json(404, { error: t(userLang(e.auth), "err.docNotFound") });
  return e.json(200, { dokument: D.sProjekty($app, e.auth, [D.dto(rec, true)])[0] });
}, $apis.requireAuth());

// {id, title?, text?, email_to?, email_subject?}: úprava (předchozí verze se schová). Nové dokumenty
// zakládá JEN asistent (draft_text) — ruční poznámky by se tloukly se zásobníkem nápadů (Richard 1. 10. 2026)
kbRoute("POST", "/chat/dokument", (e) => {
  const D = require(`${__hooks}/dokumenty.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const b = e.requestInfo().body || {};
  if (!b.id) return e.json(404, { error: t(userLang(e.auth), "err.docNotFound") });
  const data = {};
  for (const k of ["title", "text", "email_to", "email_subject"]) if (b[k] != null) data[k] = String(b[k]);
  if (b.meta != null && typeof b.meta === "object" && !Array.isArray(b.meta)) data.meta = b.meta; // kancelář: šablona, barva, datum, místo, odkaz… (celý objekt)
  try {
    const rec = D.uloz($app, e.auth.id, data, { id: String(b.id) });
    return e.json(200, { dokument: D.sProjekty($app, e.auth, [D.dto(rec, true)])[0] });
  } catch (err) { return D.odpovedChyby(e, err); }
}, $apis.requireAuth());

kbRoute("POST", "/chat/dokument/vratit", (e) => {
  const D = require(`${__hooks}/dokumenty.js`);
  const b = e.requestInfo().body || {};
  try { return e.json(200, { dokument: D.sProjekty($app, e.auth, [D.dto(D.vratit($app, e.auth.id, String(b.id || "")), true)])[0] }); } catch (err) { return D.odpovedChyby(e, err); }
}, $apis.requireAuth());

kbRoute("POST", "/chat/dokument/smazat", (e) => {
  const D = require(`${__hooks}/dokumenty.js`);
  const b = e.requestInfo().body || {};
  try { D.smazat($app, e.auth.id, String(b.id || "")); return e.json(200, { ok: true }); } catch (err) { return D.odpovedChyby(e, err); }
}, $apis.requireAuth());

// {id, slot, prompt}: obrázek do prezentace / přání z panelu (3. 11. 2026) — zadá ho; nakreslí /chat/obrazek/vytvorit
kbRoute("POST", "/chat/dokument/obrazek", (e) => {
  const D = require(`${__hooks}/dokumenty.js`);
  const O = require(`${__hooks}/obrazky.js`);
  const { minuteLimitHit } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  // každé volání = nový záznam ai_images + nová verze dokumentu → strop jako u Nového obrázku (checkup 5. 11.)
  if (minuteLimitHit($app.store(), "img:dok:" + e.auth.id, 20)) return e.json(429, { error: t(userLang(e.auth), "err.tooManyRequests") });
  const b = e.requestInfo().body || {};
  try {
    const r = D.pridejObrazek($app, e.auth.id, String(b.id || ""), String(b.slot || ""), String(b.prompt || ""));
    return e.json(200, { dokument: D.sProjekty($app, e.auth, [D.dto(r.rec, true)])[0], obrazek: O.dto(r.obrazek) });
  } catch (err) { return D.odpovedChyby(e, err); }
}, $apis.requireAuth(), $apis.bodyLimit(16 * 1024));

// ---------- Stránky asistenta (14. 10. 2026) ----------
// HTML stránky, které napsal asistent (page writer) nebo připojený agent (MCP/v1); stranky.js.
// Vlastník se hlídá v modulu (cizí id = 404). Týmové stránky (team_visible) čte člen přes
// tyhle routy, nikdy přes record API (DTO bez tokenu). KB_PAGES=0 → vše 404.
// ⚠️ pomocné funkce v modulu — handler v PB JSVM nevidí funkce deklarované v tomhle souboru.
// ?skupina=moje|tym &q=hledání → bez HTML
kbRoute("GET", "/chat/stranky", (e) => {
  const S = require(`${__hooks}/stranky.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const l = S.limity();
  if (!l.zapnuto) return e.json(404, { error: t(userLang(e.auth), "err.pagesOff") });
  const q = e.requestInfo().query || {};
  const tym = String(q.skupina || "") === "tym";
  const rows = tym ? S.seznamTymu($app, e.auth.id, { q: String(q.q || "") }) : S.seznam($app, e.auth.id, { q: String(q.q || "") });
  // share_url rovnou v seznamu i detailu: panel po znovunačtení nesmí odkaz skládat z adresy okna (127.0.0.1 × KB_PUBLIC_URL)
  const dtos = rows.map((r) => { const d = S.dtoSeznamu(r, e.auth.id); if (d.mine && d.shared) d.share_url = S.verejnaAdresa($app, e, r); return d; });
  return e.json(200, { stranky: S.sAutory($app, dtos), max: l.max, kb: l.kb });
}, $apis.requireAuth(), $apis.bodyLimit(16 * 1024)); // těla jsou jen id/akce/název

kbRoute("GET", "/chat/stranka/{id}", (e) => {
  const S = require(`${__hooks}/stranky.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  if (!S.limity().zapnuto) return e.json(404, { error: t(userLang(e.auth), "err.pagesOff") });
  const rec = S.najdiCitelnou($app, e.auth.id, e.request.pathValue("id"));
  if (!rec) return e.json(404, { error: t(userLang(e.auth), "err.pageNotFound") });
  const d = S.dto(rec, true, { vlastnik: rec.getString("user") === e.auth.id }); d.owner = rec.getString("user");
  if (d.mine && d.shared) d.share_url = S.verejnaAdresa($app, e, rec);
  if (d.mine) d.shared_with = S.lideDto($app, rec); // jmenovitě nasdílení lidé (jen vlastníkovi)
  return e.json(200, { stranka: S.sAutory($app, [d])[0] });
}, $apis.requireAuth(), $apis.bodyLimit(16 * 1024)); // těla jsou jen id/akce/název

// {id, title}: jediná ruční úprava = přejmenování (obsah přepisuje asistent — update_page)
kbRoute("POST", "/chat/stranka", (e) => {
  const S = require(`${__hooks}/stranky.js`);
  const b = e.requestInfo().body || {};
  try { return e.json(200, { stranka: S.dto(S.prejmenuj($app, e.auth.id, String(b.id || ""), String(b.title || "")), false) }); } catch (err) { return S.odpovedChyby(e, err); }
}, $apis.requireAuth(), $apis.bodyLimit(16 * 1024)); // těla jsou jen id/akce/název

// {id, model?}: page writer — model bez nástrojů napíše celý dokument (minuty); výsledek přijde
// panelu přes realtime (ai_pages), odpověď tu klient čekat nemusí (Cloudflare ji po ~100 s utne)
kbRoute("POST", "/chat/stranka/napsat", (e) => {
  const S = require(`${__hooks}/stranky.js`);
  const r = S.napsat($app, e, e.requestInfo().body || {});
  return e.json(r.status, r.body);
}, $apis.requireAuth(), $apis.bodyLimit(16 * 1024)); // těla jsou jen id/akce/název

kbRoute("POST", "/chat/stranka/vratit", (e) => {
  const S = require(`${__hooks}/stranky.js`);
  const b = e.requestInfo().body || {};
  try { return e.json(200, { stranka: S.dto(S.vratit($app, e.auth.id, String(b.id || "")), true) }); } catch (err) { return S.odpovedChyby(e, err); }
}, $apis.requireAuth(), $apis.bodyLimit(16 * 1024)); // těla jsou jen id/akce/název

kbRoute("POST", "/chat/stranka/smazat", (e) => {
  const S = require(`${__hooks}/stranky.js`);
  const b = e.requestInfo().body || {};
  try { S.smazat($app, e.auth.id, String(b.id || "")); return e.json(200, { ok: true }); } catch (err) { return S.odpovedChyby(e, err); }
}, $apis.requireAuth(), $apis.bodyLimit(16 * 1024)); // těla jsou jen id/akce/název

// {id, akce: zapnout|vypnout|obnovit} → stránka s share_token + hotová adresa
kbRoute("POST", "/chat/stranka/sdilet", (e) => {
  const S = require(`${__hooks}/stranky.js`);
  const b = e.requestInfo().body || {};
  try {
    const rec = S.sdileni($app, e.auth.id, String(b.id || ""), String(b.akce || ""));
    const d = S.dto(rec, false); d.share_url = S.verejnaAdresa($app, e, rec);
    return e.json(200, { stranka: d });
  } catch (err) { return S.odpovedChyby(e, err); }
}, $apis.requireAuth(), $apis.bodyLimit(16 * 1024)); // těla jsou jen id/akce/název

kbRoute("POST", "/chat/stranka/tym", (e) => {
  const S = require(`${__hooks}/stranky.js`);
  const b = e.requestInfo().body || {};
  try { return e.json(200, { stranka: S.dto(S.nastavTym($app, e.auth.id, String(b.id || ""), !!b.team_visible), false) }); } catch (err) { return S.odpovedChyby(e, err); }
}, $apis.requireAuth(), $apis.bodyLimit(16 * 1024)); // těla jsou jen id/akce/název
// {id, akce: pridat|odebrat, user: id nebo e-mail člena} — jmenovité sdílení „jako u mapy“ (15. 10. 2026)
kbRoute("POST", "/chat/stranka/lide", (e) => {
  const S = require(`${__hooks}/stranky.js`);
  const b = e.requestInfo().body || {};
  try {
    const rec = S.sdilejS($app, e.auth.id, String(b.id || ""), String(b.akce || ""), String(b.user || ""));
    const d = S.dto(rec, false); d.shared_with = S.lideDto($app, rec);
    return e.json(200, { stranka: d });
  } catch (err) { return S.odpovedChyby(e, err); }
}, $apis.requireAuth(), $apis.bodyLimit(16 * 1024)); // těla jsou jen id/akce/název

// ---------- Obrázky asistenta (29. 10. 2026, obrazky.js): FLUX na GPU serveru přes bránu ----------
// {id, znovu?} → nakreslí zadaný obrázek (karta po tahu), znovu = nový seed místo hotového
kbRoute("POST", "/chat/obrazek/vytvorit", (e) => {
  const O = require(`${__hooks}/obrazky.js`);
  const r = O.vytvorit($app, e, e.requestInfo().body || {});
  return e.json(r.status, r.body);
}, $apis.requireAuth(), $apis.bodyLimit(16 * 1024)); // těla jsou jen id

// smazaný (úklid po 90 dnech, záložka Obrázky) i cizí obrázek = {obrazek: null}: karta v historii napíše „smazán“
// bez 404 v konzoli; cizí id se tím neprozradí (stejná odpověď jako neexistující)
kbRoute("GET", "/chat/obrazek/{id}", (e) => {
  const O = require(`${__hooks}/obrazky.js`);
  const rec = O.najdi($app, e.auth.id, e.request.pathValue("id"));
  return e.json(200, { obrazek: rec ? O.dto(rec) : null });
}, $apis.requireAuth());

// záložka Obrázky v Kanceláři (4. 11. 2026): vlastní obrázky s tím, kde se použily a kdy je úklid smaže
// ?q=hledání &strana=0.. ; banner ranního sumáře do seznamu nepatří (obrazky.seznam)
kbRoute("GET", "/chat/obrazky", (e) => {
  const O = require(`${__hooks}/obrazky.js`);
  const { minuteLimitHit } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  // hledání píše s prodlevou 250 ms — 60/min stačí člověku, ne smyčce (checkup 5. 11. večer)
  if (minuteLimitHit($app.store(), "img:sez:" + e.auth.id, 60)) return e.json(429, { error: t(userLang(e.auth), "err.tooManyRequests") });
  const q = e.requestInfo().query || {};
  return e.json(200, { ...O.seznam($app, e.auth.id, { q: String(q.q || ""), strana: q.strana }), dni: O.DNI_NEPOUZITY });
}, $apis.requireAuth());

// {prompt, preset, styl?, text?}: „Nový obrázek“ ze záložky Obrázky (4. 11. 2026, Richard) — jen zadá; nakreslí /chat/obrazek/vytvorit
// (zámek, brzda, kredity jako u karty v chatu). Popis přepíše chatovací model na podrobný anglický prompt (obrazky.napisPopis).
kbRoute("POST", "/chat/obrazek/novy", (e) => {
  const O = require(`${__hooks}/obrazky.js`);
  const D = require(`${__hooks}/dokumenty.js`);
  const { minuteLimitHit } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  if (minuteLimitHit($app.store(), "img:novy:" + e.auth.id, 20)) return e.json(429, { error: t(userLang(e.auth), "err.tooManyRequests") });
  const b = e.requestInfo().body || {};
  try { return e.json(200, { obrazek: O.dto(O.novy($app, e, b, userLang(e.auth))) }); } catch (err) {
    if (err && err.odpoved) return e.json(err.status || 503, err.odpoved); // AI vypnutá / brzda kvóty
    return D.odpovedChyby(e, err);
  }
}, $apis.requireAuth(), $apis.bodyLimit(16 * 1024));

// {id, trvale}: „Ponechat natrvalo“ — úklid nepoužitých obrázků ho pak vynechá
kbRoute("POST", "/chat/obrazek/ponechat", (e) => {
  const O = require(`${__hooks}/obrazky.js`);
  const D = require(`${__hooks}/dokumenty.js`);
  const b = e.requestInfo().body || {};
  try { return e.json(200, { obrazek: O.dtoSprava($app, O.ponechat($app, e.auth.id, String(b.id || ""), !!b.trvale)) }); } catch (err) { return D.odpovedChyby(e, err); }
}, $apis.requireAuth(), $apis.bodyLimit(16 * 1024));

// {id}: smazat nepoužitý obrázek; použitý v dokumentu / stránce → 409 s místy, kde je
kbRoute("POST", "/chat/obrazek/smazat", (e) => {
  const O = require(`${__hooks}/obrazky.js`);
  const D = require(`${__hooks}/dokumenty.js`);
  const b = e.requestInfo().body || {};
  try { O.smazat($app, e.auth.id, String(b.id || "")); return e.json(200, { ok: true }); } catch (err) { return D.odpovedChyby(e, err); }
}, $apis.requireAuth(), $apis.bodyLimit(16 * 1024));

// ---------- Faktury a klienti (9. 10. 2026, faktury.js) ----------
// Profil DODAVATELE na faktury: společný na instanci (jen správce) + vlastní na uživatele (/me) — NEPLÉST s /billing (odběratel KB, jen hosting).
// Tytéž funkce (profilOcisti/profilUloz) používá nástroj set_invoicing_profile → jedna validace pro UI i asistenta.
kbRoute("GET", "/invoicing-profile", (e) => {
  const F = require(`${__hooks}/faktury.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const { jeAdmin } = require(`${__hooks}/helpers.js`);
  if (!jeAdmin(e.auth)) return e.json(403, { error: t(userLang(e.auth), "err.invoicingAdminOnly") });
  return e.json(200, F.profilDto(F.profilNacti($app)));
}, $apis.requireAuth());

kbRoute("POST", "/invoicing-profile", (e) => {
  const F = require(`${__hooks}/faktury.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const { jeAdmin } = require(`${__hooks}/helpers.js`);
  const L = userLang(e.auth);
  if (!jeAdmin(e.auth)) return e.json(403, { error: t(L, "err.invoicingAdminOnly") });
  const body = e.requestInfo().body || {};
  // whitelist + validace v modulu; částečná změna se slévá s aktuálním stavem (celé body se NIKDY neukládá)
  const r = F.profilOcisti(body, F.profilNacti($app));
  if (r.chyba) return e.json(400, { error: t(L, r.chyba), field: r.pole });
  F.profilUloz($app, r.profil);
  return e.json(200, Object.assign({ success: true }, F.profilDto(r.profil)));
}, $apis.requireAuth());

// VLASTNÍ údaje dodavatele uživatele (24. 10. 2026): mají přednost před společnými a dávají vlastní číselnou řadu.
// GET → { own: dto|null, shared: {complete, name}, active: "vlastni"|"spolecny" }; POST tělo = změny (sléváno),
// { smazat: true } vlastní profil odstraní → zase platí společné údaje.
kbRoute("GET", "/invoicing-profile/me", (e) => {
  const F = require(`${__hooks}/faktury.js`);
  const own = F.profilVlastniNacti($app, e.auth.id);
  const sp = F.profilNacti($app);
  return e.json(200, { own: own ? F.profilDto(own) : null, shared: { complete: F.profilKompletni(sp), name: sp.name || "" }, active: own && F.profilKompletni(own) ? "vlastni" : "spolecny" }); // neúplné vlastní = platí společné
}, $apis.requireAuth());

kbRoute("POST", "/invoicing-profile/me", (e) => {
  const F = require(`${__hooks}/faktury.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const body = e.requestInfo().body || {};
  if (body.smazat === true) {
    F.profilVlastniUloz($app, e.auth.id, null);
    const sp = F.profilNacti($app);
    return e.json(200, { success: true, own: null, shared: { complete: F.profilKompletni(sp), name: sp.name || "" }, active: "spolecny" });
  }
  const r = F.profilOcisti(body, F.profilVlastniNacti($app, e.auth.id) || {});
  if (r.chyba) return e.json(400, { error: t(L, r.chyba), field: r.pole });
  F.profilVlastniUloz($app, e.auth.id, r.profil);
  const sp = F.profilNacti($app);
  return e.json(200, { success: true, own: F.profilDto(r.profil), shared: { complete: F.profilKompletni(sp), name: sp.name || "" }, active: F.profilKompletni(r.profil) ? "vlastni" : "spolecny" });
}, $apis.requireAuth());

// vystavené faktury: vlastní (správce všechny); ?year=2026&unpaid=1
kbRoute("GET", "/chat/faktury", (e) => {
  const F = require(`${__hooks}/faktury.js`);
  const q = e.requestInfo().query || {};
  const rows = F.seznam($app, e.auth, { year: q.year ? Number(q.year) : 0, unpaid: q.unpaid === "1" || q.unpaid === "true" });
  return e.json(200, { faktury: rows.map((r) => F.dto(r, false)), max: F.MAX_FAKTUR });
}, $apis.requireAuth());

// detail = DTO, ze kterého prohlížeč vyrobí PDF (snímky dodavatele/odběratele, položky, součty, SPAYD); cizí = 404
kbRoute("GET", "/chat/faktura/{id}", (e) => {
  const F = require(`${__hooks}/faktury.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const rec = F.najdi($app, e.auth, e.request.pathValue("id"));
  if (!rec) return e.json(404, { error: t(userLang(e.auth), "err.invNotFound") });
  return e.json(200, { faktura: F.dto(rec, true) });
}, $apis.requireAuth());

// {id, paid: true | false | "YYYY-MM-DD"} — jediná změna, kterou faktura připouští (zbytek je neměnný)
kbRoute("POST", "/chat/faktura/zaplaceno", (e) => {
  const F = require(`${__hooks}/faktury.js`);
  const b = e.requestInfo().body || {};
  try { return e.json(200, { faktura: F.dto(F.zaplaceno($app, e.auth, String(b.id || ""), b.paid === undefined ? true : b.paid), true) }); }
  catch (err) { return F.odpovedChyby(e, err); }
}, $apis.requireAuth());

// modely k vyzkoušení (jen správce; u ollamy seznam z /api/tags)
kbRoute("GET", "/chat/modely", (e) => {
  const { jeAdmin } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const { chatAiConfig } = require(`${__hooks}/chat.js`);
  if (!jeAdmin(e.auth)) return e.json(403, { error: t(userLang(e.auth), "err.adminOnly") });
  const cfg = chatAiConfig($app, "");
  let models = [];
  if (cfg.provider === "ollama") {
    try {
      const hl = cfg.token ? { Authorization: "Bearer " + cfg.token } : {};
      const res = $http.send({ url: String(cfg.url || "").replace(/\/+$/, "") + "/api/tags", method: "GET", headers: hl, timeout: 5 });
      models = ((res.json && res.json.models) || []).map((m) => m.name).filter(Boolean).sort();
    } catch (err) { models = []; }
  }
  return e.json(200, { provider: cfg.provider, model: cfg.model || "", models: models });
}, $apis.requireAuth());

// spotřeba chatu (správce): součty podle modelu za posledních N dní
kbRoute("GET", "/chat/spotreba", (e) => {
  const { jeAdmin } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  if (!jeAdmin(e.auth)) return e.json(403, { error: t(userLang(e.auth), "err.adminOnly") });
  const dni = Math.min(90, Math.max(1, parseInt((e.requestInfo().query || {})["dni"], 10) || 7));
  const od = new Date(Date.now() - dni * 86400000).toISOString().replace("T", " ").slice(0, 19);
  const rows = arrayOf(new DynamicModel({ model: "", n: 0, tokens_in: 0, tokens_out: 0, tokens_cached: 0, ms: 0, calls: 0 }));
  try {
    $app.db().newQuery("SELECT model, COUNT(*) AS n, COALESCE(SUM(tokens_in),0) AS tokens_in, COALESCE(SUM(tokens_out),0) AS tokens_out, COALESCE(SUM(tokens_cached),0) AS tokens_cached, COALESCE(SUM(ms),0) AS ms, COALESCE(SUM(calls),0) AS calls FROM ai_chat_log WHERE created >= {:od} GROUP BY model ORDER BY n DESC")
      .bind({ od: od }).all(rows);
  } catch (err) { /* prázdno */ }
  return e.json(200, { dni: dni, radky: rows.map((r) => ({ model: r.model, n: r.n, tokens_in: r.tokens_in, tokens_out: r.tokens_out, tokens_cached: r.tokens_cached, ms: r.ms, calls: r.calls })) });
}, $apis.requireAuth());

// ---------- AI kredity organizace (Richard 14. 9. 2026) ----------
// Spotřeba chatu asistenta v kreditech za organizaci a po lidech + týdenní kvóta
// dělená správci × ostatní. Jen admin (sekce ve Správě organizace). Logika v kredity.js.
kbRoute("GET", "/ai-kredity", (e) => {
  const { jeAdmin } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  if (!jeAdmin(e.auth)) return e.json(403, { error: t(userLang(e.auth), "err.adminOnly") });
  const { proApi } = require(`${__hooks}/kredity.js`);
  const tydnu = parseInt((e.requestInfo().query || {})["tydnu"], 10) || 4;
  return e.json(200, proApi($app, tydnu));
}, $apis.requireAuth());

kbRoute("POST", "/ai-kredity/nastaveni", (e) => {
  const { jeAdmin } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (!jeAdmin(e.auth)) return e.json(403, { error: t(L, "err.adminOnly") });
  const body = e.requestInfo().body || {};
  const kvota = Number(body.kvota_tyden), podil = Number(body.podil_admin);
  if (!Number.isInteger(kvota) || kvota < 0 || kvota > 1000000 || !Number.isInteger(podil) || podil < 0 || podil > 100) {
    return e.json(400, { error: t(L, "err.aiKvotaNeplatna") });
  }
  const { ulozNastaveni, proApi } = require(`${__hooks}/kredity.js`);
  ulozNastaveni($app, kvota, podil);
  return e.json(200, Object.assign({ success: true }, proApi($app, 4)));
}, $apis.requireAuth());

// ---------- instance lock: the instance keeps running, but READ-ONLY ----------
//
// Introduced on 6 Aug 2026 with the sign-up funnel (30-day trial). The lock is ONE middleware, not
// eighteen record hooks — custom routes write through $app.save, record hooks do not see them and
// writing would go on through them.
//
// Four states lock the instance: the move to another server (503), the end of the trial (402), the
// end of the subscription (402) and more accounts than the plan covers (409). Reading (GET) always
// passes — browsing and the EXPORT of maps. What else passes, and why, is ONE table:
// lock-exceptions.js. Do not add conditions here; add a row there (tests/zamek-vyjimky.js walks it).
// Blocked writes answer 402 Payment Required (not 403 — it is not a ban, it is the account).
routerUse((e) => {
  const metoda = String(e.request.method || "GET").toUpperCase();
  if (metoda === "GET" || metoda === "HEAD" || metoda === "OPTIONS") return e.next();
  // Superuser = US, the operator. We must be able to act on a locked instance (backup, repair, manual
  // run). A customer cannot become one: on a hosted instance Caddy closes /api/collections/_superusers,
  // /api/settings, /api/crons and /_/ from outside (tenant-add.sh), and a self-hosted instance has no
  // trial, so trialExpired() is always false there.
  if (e.hasSuperuserAuth()) return e.next();
  const { trialExpired, userLimitExceeded, stehujeme, predplatneSkoncilo } = require(`${__hooks}/helpers.js`);
  // The first state that holds decides the answer. The move comes first: the instance is about to be
  // transferred and a write would be lost (503 = temporary, not the customer's fault).
  const stav = stehujeme() ? "migrating"
    : trialExpired() ? "trial_expired"
    : predplatneSkoncilo() ? "subscription_ended"
    : userLimitExceeded($app) ? "user_limit" : "";
  if (!stav) return e.next();
  const cesta = String(e.request.url.path || "");
  const { lockException } = require(`${__hooks}/lock-exceptions.js`);
  // the body is parsed only when the instance IS locked and only for the rows that need it
  if (lockException(stav, metoda, cesta, () => e.requestInfo().body)) return e.next();
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (stav === "migrating") return e.json(503, { error: t(L, "err.stehujeme"), code: "migrating" });
  if (stav === "trial_expired") return e.json(402, { error: t(L, "err.trialExpired") });
  if (stav === "subscription_ended") return e.json(402, { error: t(L, "err.predplatneSkoncilo"), code: "subscription_ended" });
  // More accounts than the plan covers: happens on the way from the trial (no cap on people) to a plan
  // with a cap. Writing stays locked until the customer sorts the accounts out — we do not delete them.
  const { userLimit, userCount } = require(`${__hooks}/helpers.js`);
  return e.json(409, {
    error: t(L, "err.userLimitExceeded", { count: userCount($app), max: userLimit() }),
    code: "user_limit_exceeded",
  });
});

// ⚠️ KOMPRESE ZDE ZÁMĚRNĚ NENÍ — a stojí za to vědět proč.
//
// Server posílá frontend nekomprimovaně: hlavní JS balík 488 kB místo 157 kB
// (změřeno 27. 7. 2026, product/tests/lite-bundle.js). Na telefonu na
// mobilních datech je to největší jednotlivá položka prvního načtení.
//
// `routerUse($apis.gzip())` to spraví, ale ROZBIJE v1 API: po odmítnutí
// velkého těla (413) vrátí další požadavek na tomtéž spojení 431 místo 401
// (chytí product/tests/v1-api.js). Zúžit middleware jen na statické soubory
// nejde — GzipConfig v PocketBase nemá skipper a handler se z JS zavolat ručně
// nedá (rozbije směrování na 404). Ověřeno oběma směry, ne odhad.
//
// ŘEŠENÍ: komprimovat PŘED aplikací. Náš cloud i tunel jedou přes Cloudflare,
// který gzip/brotli dělá sám — platícího zákazníka se to netýká. Kdo si
// killBottleneck hostuje sám a vystavuje ho ven, ať dá dopředu nginx/Caddy
// s kompresí; je to trojnásobná úspora zadarmo (viz product/README.md).

// SPA index.html se nesmí cachovat — jinak prohlížeč po nasazení drží starý
// frontend (assety jsou hashované, ty cache mít můžou). Bez tohohle musel
// uživatel po každém deployi dělat tvrdý refresh.
//
// The opposite for what never changes under its name: /assets/* carry a content hash in the file name and
// the UI fonts are one file per content — without a Cache-Control the browser re-validated or re-downloaded
// them after every release (whole-app analysis 5, measurement m-1). Only for files that exist: a cached 404
// would be worse than no caching. Fonts get a month, not "immutable" — their names carry no hash.
routerUse((e) => {
  const p = e.request.url.path;
  if (!p.startsWith("/api/") && !p.startsWith("/assets/") && !p.includes(".")) {
    e.response.header().set("Cache-Control", "no-store");
  } else if ((p.startsWith("/assets/") || (p.startsWith("/fonts/") && p.endsWith(".woff2"))) && !p.includes("..")) {
    let exists = false;
    try { exists = !$os.stat(`${__hooks}/../pb_public${p}`).isDir(); } catch (err) { exists = false; }
    if (exists) e.response.header().set("Cache-Control", p.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "public, max-age=2592000");
  }
  return e.next();
});

// stav AI zástrčky pro frontend (schování AI tlačítek)
kbRoute("GET", "/config", (e) => {
  const { aiConfig, env } = require(`${__hooks}/helpers.js`);
  const cfg = aiConfig($app);
  const provider = cfg.provider;
  const ALL_MODES = ["questions", "generate", "expand", "chat", "from_text", "transcribe", "chat_panel"];
  let modes = [];
  // Zdraví AI služby. V hostovaném provozu běží AI u nás doma a appka na pronajatém
  // boxu — když domácí strana vypadne, NENÍ to chyba zákazníka: frontend podle
  // ai_healthy AI akce schová a slušně to vysvětlí, místo aby uživateli padaly chyby.
  // „Nevím" = zdravé; zhoršujeme jen s důkazem (odpověď služby), aby výpadek sítě
  // mezi kontejnerem a světem neschoval AI i tam, kde funguje.
  let healthy = true;
  const store = $app.store();
  const now = Math.floor(Date.now() / 1000);
  const cached = store.get("aiModesCache");
  const fresh = cached && now - cached.at < 60 && cached.provider === provider;

  if (provider === "custom") {
    modes = ALL_MODES; // vlastní endpoint zákazníka: kontrakt neznáme, neprobujeme
  } else if (provider === "ollama") {
    modes = ["questions", "generate", "expand", "chat", "from_text", "chat_panel"];
    if (cfg.transcribeUrl) modes.push("transcribe");
    if (fresh) {
      healthy = cached.healthy;
    } else {
      try {
        const res = $http.send({ url: (cfg.url || "").replace(/\/+$/, "") + "/api/tags", method: "GET", timeout: 5 });
        healthy = res.statusCode === 200;
      } catch (err) {
        healthy = false;
      }
      store.set("aiModesCache", { at: now, modes: modes, healthy: healthy, provider: provider });
    }
  } else if (provider === "openai") {
    modes = ["questions", "generate", "expand", "chat", "from_text", "chat_panel"];
    if (fresh) {
      modes = cached.modes;
      healthy = cached.healthy;
    } else {
      // ⚠️ Diktování NENABÍZET naslepo. „OpenAI-kompatibilní" mluví o chatu —
      // /audio/transcriptions má OpenAI, ale OpenRouter, vLLM ani LM Studio ho
      // běžně nemají. Mikrofon, který vždycky skončí chybou, je horší než žádný
      // (nález panelu 20. 8. 2026). Ptáme se proto SLUŽBY: nabídne-li v seznamu
      // modelů nějaký přepisovací, diktování zapneme. Vlastní adresa přepisu
      // (transcribeUrl) rozhoduje vždycky a bez ptaní.
      if (cfg.transcribeUrl) modes.push("transcribe");
      try {
        const { openaiBase } = require(`${__hooks}/llm.js`);
        const res = $http.send({
          url: openaiBase(cfg.url) + "/models",
          method: "GET",
          headers: { "Authorization": "Bearer " + (cfg.token || "") },
          timeout: 5,
        });
        // 401/403 = špatný klíč, tedy chyba NASTAVENÍ, ne výpadek: admin má
        // vidět chybu v nastavení, ne „AI je dočasně nedostupná" (stejné
        // pravidlo jako u provideru api).
        healthy = res.statusCode < 500;
        if (!cfg.transcribeUrl && res.statusCode === 200 && res.json && Array.isArray(res.json.data)) {
          const umiPrepis = res.json.data.some((m) => /whisper|transcribe/i.test(String((m || {}).id || "")));
          if (umiPrepis) modes.push("transcribe");
        }
      } catch (err) {
        healthy = false;
      }
      store.set("aiModesCache", { at: now, modes: modes, healthy: healthy, provider: provider });
    }
  } else if (provider === "api") {
    // tarifní módy z AI služby (/v1/status), cache 60 s ať se config nezpožďuje
    if (fresh) {
      modes = cached.modes;
      healthy = cached.healthy;
    } else {
      modes = ALL_MODES;
      try {
        const base = (cfg.url || "").replace(/\/v1\/advisor\/?$/, "");
        if (base) {
          const res = $http.send({
            url: base + "/v1/status",
            method: "GET",
            headers: { "X-KB-Token": cfg.token || "" },
            timeout: 5,
          });
          // A1: převzít módy jen z kompatibilní verze kontraktu (jinak nechat ALL_MODES —
          // server stejně vynucuje; nekompatibilní verze se řeší až v advisor cestě).
          if (res.statusCode === 200 && res.json && Array.isArray(res.json.modes) &&
              (res.json.schema_version === undefined || res.json.schema_version === 1)) {
            modes = res.json.modes;
          }
          // 5xx a nedostupnost = výpadek; 401/403 je chyba nastavení, ne výpadek
          // (tam má admin vidět chybu v nastavení, ne „dočasně nedostupné").
          healthy = res.statusCode < 500;
        }
      } catch (err) {
        healthy = false; // služba neodpovídá — typicky vypnutá domácí strana
      }
      store.set("aiModesCache", { at: now, modes: modes, healthy: healthy, provider: provider });
    }
  }
  // claim stav instance (registrační klíč — viz users hook)
  const totalUsers = arrayOf(new DynamicModel({ c: 0 }));
  $app.db().newQuery("SELECT COUNT(*) as c FROM users").all(totalUsers);
  // instanční výchozí skin (admin, /instance-skin) — veřejně: obarvuje i login
  // obrazovku a skin není tajemství (jen barvy/fonty prošlé validátorem)
  let instanceSkin = null;
  try {
    const skinRec = $app.findFirstRecordByFilter("instance_settings", "id != ''");
    const rawSkin = skinRec.getString("skin");
    if (rawSkin) instanceSkin = JSON.parse(rawSkin);
  } catch (err) { /* žádný záznam = žádný default */ }
    // chat na boku má vlastní model (KB_CHAT_*) — může běžet, i když obecná AI
  // nastavená není; brána (api) nástroje zatím neumí, proto jen ollama/openai
  try {
    const { chatAiConfig } = require(`${__hooks}/chat.js`);
    const ccfg = chatAiConfig($app, "");
    if (["ollama", "openai"].includes(ccfg.provider) && !modes.includes("chat_panel")) modes = modes.concat(["chat_panel"]);
    if (ccfg.provider !== "ollama" && ccfg.provider !== "openai") modes = modes.filter((m) => m !== "chat_panel");
    // obrázky v asistentovi jen s modelem, který obrázky vidí (KB_VISION_*) — jinak panel fotku
    // nenabízí a porada ani noční plánování o ni nežádají (30. 9. 2026)
    const { visionAiConfig } = require(`${__hooks}/chat.js`);
    if (modes.includes("chat_panel") && visionAiConfig($app).length) modes = modes.concat(["chat_image"]);
    // přepis řeči: vlastní KB_TRANSCRIBE_* ho zapne i bez obecné AI, KB_TRANSCRIBE_PROVIDER=none vypne;
    // hlasovky v asistentovi (chat_voice) jen tam, kde přepis opravdu jde (1. 10. 2026)
    const { prepisConfig } = require(`${__hooks}/prepis.js`);
    const pc = prepisConfig($app);
    if (pc && pc.vlastni && !modes.includes("transcribe")) modes = modes.concat(["transcribe"]);
    if (!pc) modes = modes.filter((m) => m !== "transcribe");
    if (modes.includes("chat_panel") && modes.includes("transcribe")) modes = modes.concat(["chat_voice"]);
    // kreslení obrázků v asistentovi (29. 10. 2026): jen s KB_IMAGE_* a v tarifu brány; text v obrázku = FLUX 3 (KB_IMAGE_TEXT)
    const O = require(`${__hooks}/obrazky.js`);
    if (modes.includes("chat_panel") && O.dostupne($app)) modes = modes.concat(O.konfigurace($app).text ? ["chat_draw", "chat_draw_text"] : ["chat_draw"]);
  } catch (err) { /* bez chatu */ }
  return e.json(200, {
    skin: instanceSkin,
    ai_enabled: modes.length > 0,
    ai_provider: provider,
    ai_modes: modes,
    // nejdelší hlasovka v asistentovi (s) — klient podle toho zastaví nahrávání
    chat_voice_max_s: (() => { const n = parseInt(env("CHAT_HLAS_MAX_S"), 10); return n > 0 && n <= 900 ? n : 300; })(),
    // největší nahrávka (MB) — klient podle ní zastaví nahrávání a moc velký soubor odmítne dřív, než ho pošle
    chat_voice_max_mb: (() => { const n = Number(env("CHAT_MAX_AUDIO_MB")); return n > 0 ? n : 3; })(),
    // false = AI je nastavená, ale právě neodpovídá (výpadek domácí strany)
    ai_healthy: healthy,
    claimed: totalUsers[0].c > 0,
    setup_code_required: !!env("SETUP_CODE"),
    // Jméno zákazníka z prostředí instance — ukazuje se na přihlašovací
    // a registrační obrazovce, kde ještě žádná organizace v databázi není.
    // Bez něj člověk kliknutím z mailu netuší, KAM se vlastně hlásí
    // (Richard 6. 8. 2026). Jakmile si organizaci pojmenuje sám, platí její název.
    customer: env("CUSTOMER") || null,
    // časová zóna instance — v ní chodí časové připomínky (události, uzly);
    // kalendář ji ukáže, když se liší od zóny prohlížeče
    tz: $os.getenv("TZ") || "UTC",
    // zkušebka: datum konce a jestli už vypršela (frontend podle toho ukáže pruh)
    trial_until: (() => { const { trialUntil } = require(`${__hooks}/helpers.js`);
      const ms = trialUntil(); return ms ? new Date(ms).toISOString().slice(0, 10) : null; })(),
    trial_expired: (() => { const { trialExpired } = require(`${__hooks}/helpers.js`); return trialExpired(); })(),
    // předplatné skončilo (KB_PREDPLATNE_SKONCILO=1): frontend ukáže červený pruh „zápis pozastaven" s exportem
    subscription_ended: (() => { const { predplatneSkoncilo } = require(`${__hooks}/helpers.js`); return predplatneSkoncilo(); })(),
    // kolik lidí se ještě vejde (null = bez omezení) — FE to řekne adminovi dřív,
    // než mu pozvánku odmítne server
    max_users: (() => { const { userLimit } = require(`${__hooks}/helpers.js`); return userLimit() || null; })(),
    // Počet účtů posíláme VŽDY, i když strop není. Zkušebka počet lidí
    // neomezuje, ale Cloud Start je pro dva — zákazník musí vidět DOPŘEDU, kolik
    // účtů bude muset odebrat, ne to zjistit až po zaplacení. (Richard 6. 8. 2026.)
    user_count: totalUsers[0].c,
    // účel instance (team/family/solo); "" = první admin ještě neodpověděl → dialog
    // jen přihlášenému — nepřihlášený nemá co vědět, k čemu instance je
    purpose: e.auth ? (() => { const { instancePurpose } = require(`${__hooks}/helpers.js`); return instancePurpose($app); })() : "",
    // smí se prvního admina ptát na účel? KB_PURPOSE_ASK=0 vypne (testy, obnova
    // ze zálohy); bez úvodní mapy (KB_UVODNI_MAPA=0) není co skládat → neptat se
    purpose_ask: (env("PURPOSE_ASK") || "").trim() !== "0" && (env("UVODNI_MAPA") || "").trim() !== "0",
    // smí se po prvním přihlášení nabídnout „Připoj svého AI agenta"? KB_AGENT_SETUP_ASK=0
    // vypne (provozovatel, který MCP nechce nabízet); KB_PURPOSE_ASK=0 vypíná OBOJÍ —
    // testovací sady ho posílají všechny (harness i staré docker run), takže nový dialog
    // žádné kliky neblokuje bez úprav sad.
    agent_setup_ask: (env("AGENT_SETUP_ASK") || "").trim() !== "0" && (env("PURPOSE_ASK") || "").trim() !== "0",
    // App start (owner 16 Nov 2026: the aquarium on every start was too pushy): the assistant panel opens by itself
    // (start_open), the aquarium beside it only with KB_START_RELAX=1 (start_relax). KB_START_RELAX=0 turns both off;
    // KB_PURPOSE_ASK=0 (test suites) too, so nothing covers their clicks — a suite that tests it sets KB_START_RELAX=1.
    start_open: (() => { const sr = (env("START_RELAX") || "").trim(); return sr === "1" || (sr !== "0" && (env("PURPOSE_ASK") || "").trim() !== "0"); })(),
    start_relax: (env("START_RELAX") || "").trim() === "1",
    over_user_limit: (() => { const { userLimitExceeded } = require(`${__hooks}/helpers.js`);
      return userLimitExceeded($app); })(),
    // strop tarifu, na který zkušebka překlápí — ať jde varovat před nákupem
    lite_max_users: parseInt(env("LITE_MAX_USERS") || "2", 10) || 2,
    // frontend podle toho ukáže pruh „stěhujeme vás na vlastní server"
    stehujeme: (() => { const { stehujeme } = require(`${__hooks}/helpers.js`); return stehujeme(); })(),
    // je vůbec kam poslat e-mail? Bez SMTP nemá smysl nabízet e-mailový kanál
    // v nastavení notifikací (FE ho podle tohohle zašedne).
    email_enabled: !!$app.settings().smtp.enabled,
    // nahrávání souborů: v hostované verzi vypnuté (FLOWMAP_FILES_MB=0), přílohy
    // se tam přidávají jako odkazy → frontend podle toho schová tlačítko
    uploads_enabled: String(env("FILES_MB") || "").trim() !== "0",
    // stránky asistenta (14. 10. 2026): KB_PAGES=0 vypne tvorbu stránek (nástroje, routy, záložka v panelu)
    pages: (() => { const S = require(`${__hooks}/stranky.js`); const l = S.limity(); return l.zapnuto ? { max: l.max, kb: l.kb, timeout: l.timeout } : null; })(),
    // Google Drive picker („Vybrat z Disku" → příloha ODKAZEM, žádný upload):
    // ukáže se jen s nakonfigurovaným OAuth clientem + Picker API klíčem.
    // client_id i api_key jsou z podstaty veřejné hodnoty (jdou do prohlížeče).
    google_picker: (() => {
      const cid = env("GOOGLE_CLIENT_ID");
      const key = env("GOOGLE_PICKER_API_KEY");
      return cid && key ? { client_id: cid, api_key: key } : null;
    })(),
    // verze instance — razítkuje ji build (KB_VERSION v Dockerfile). Prázdná
    // hodnota = vývojový build, frontend pak hlídání verzí vůbec nenabídne.
    version: env("VERSION") || "",
    // Smí frontend hledat novou verzi? U HOSTOVANÉ instance NE: zákazník
    // aktualizaci stejně neprovede (děláme ji my přes fleet-update.sh) a hláška
    // "je nová verze" by ho jen mátla. Self-hoster si to může vypnout
    // proměnnou KB_UPDATE_CHECK=0. Kontrolu dělá PROHLÍŽEČ, ne server —
    // instance nikam neodesílá nic o sobě, žádná telemetrie.
    update_check: env("HOSTED") !== "1" && String(env("UPDATE_CHECK") || "1").trim() !== "0",
    update_repo: env("UPDATE_REPO") || "tengolabs/killbottleneck",
    // Kdo jede na bete, chce vedet i o dalsi bete. Vychozi chovani se NEMENI:
    // bez tohohle prepinace se predbezna vydani nikomu nenabizeji.
    update_prerelease: String(env("UPDATE_PRERELEASE") || "0").trim() === "1",
    // Smí se z téhle instance nahlásit chyba nebo nápad provozovateli?
    // Zapíná se JEN nastavením KB_REPORT_TO (cílová adresa) — bez ní se
    // formulář v aplikaci vůbec nenabídne. Je to vědomé: cizí self-host nemá
    // kam psát a nesmí nic odesílat ven bez vědomí svého provozovatele
    // (Richard 18. 8. 2026: „jen z našich instancí"). Adresa samotná ven NEJDE.
    report_enabled: !!(env("REPORT_TO") || "").trim() && !!$app.settings().smtp.enabled,
    // Hostovaná instance: AI konfiguruje provozovatel (.env z tenant-add), ne
    // zákazník — frontend podle toho schová sekci AI ve správě organizace
    // (Richard 6. 8. 2026: „v cloud verzi je AI nadefinované, nezobrazovat").
    hosted: env("HOSTED") === "1",
    // public demo (demo.js): the signed-out page offers "Explore the demo", the header shows the demo bar
    demo: String(env("DEMO") || "").trim() === "1",
    // the demo's visit counting (Richard 1 Dec 2026: "where people click and where they get lost") — our own
    // cookieless Umami, only on the demo and only when the operator set both values (cloud/ukazka/README.md)
    demo_umami: (() => {
      const src = String(env("DEMO_UMAMI_SRC") || "").trim(), id = String(env("DEMO_UMAMI_ID") || "").trim();
      return String(env("DEMO") || "").trim() === "1" && /^https:\/\//.test(src) && /^[0-9a-f-]{36}$/.test(id) ? { src, id } : null;
    })(),
    // asistent jede na vlastním modelu zákazníka (hostovaná, 14. 10. 2026) — jen ano/ne, adresa ani model ven nejdou
    chat_vlastni: (() => { try { const { vlastniAiConfig } = require(`${__hooks}/helpers.js`); return !!vlastniAiConfig($app); } catch (err) { return false; } })(),
    // KB Cloud Pro / AI Agent: adresa portálu serveru (agent Hermes, stav služeb) —
    // plní provisioning (KB_PORTAL_URL, relativně „/portal", ať platí na slug doméně
    // i na vlastní doméně zákazníka). Bez ní se položka v menu neukáže.
    portal_url: (env("PORTAL_URL") || "").trim() || null,
    // tarif vlastního serveru (kb | pro | agent) — jen hostované instance
    plan: (env("PLAN") || "").trim() || null,
    // identifikátor instance u provozovatele (Stripe client_reference_id). Dřív se
    // odvozoval z hostname, což na vlastní doméně zákazníka nevyjde.
    slug: (env("ORG_SLUG") || "").trim() || null,
    // samoobslužná vlastní doména: jen tam, kde ji provisioning připravil (cíl CNAME)
    custom_domain_enabled: (env("CUSTOM_DOMAIN_TARGET") || "").trim() !== "",
    // Stripe payment linky pro košík členství ({plan_id: url}, plní provozovatel
    // přes KB_PAYMENT_LINKS). Nejsou tajemství — jsou i na veřejném ceníku.
    // Bez nich košík kartu nenabízí (jen převod u ročního).
    payment_links: (() => {
      try { return JSON.parse(env("PAYMENT_LINKS") || "{}"); } catch (err) { return {}; }
    })(),
  });
});

// AI poradce — proxy na n8n kontrakt (modes: questions/generate/expand/chat/from_text/transcribe)
// polohy: none (vypnuto) | api (killBottleneck API) | custom (vlastní endpoint)
//         | ollama (vlastní Ollama) | openai (OpenAI-kompatibilní rozhraní)
kbRoute("POST", "/advisor", (e) => {
  const { aiConfig, jeAdmin } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const cfg = aiConfig($app);
  const provider = cfg.provider;
  const body = e.requestInfo().body || {};
  // přepis má vlastní nastavení (KB_TRANSCRIBE_*) — smí i bez obecné AI (1. 10. 2026)
  const { prepisConfig } = require(`${__hooks}/prepis.js`);
  if (!["api", "custom", "ollama", "openai"].includes(provider) && !(body.mode === "transcribe" && prepisConfig($app))) {
    return e.json(503, { error: t(L, "err.aiDisabled") });
  }

  // Blokace privátních cílů se kontroluje při ULOŽENÍ adresy (/ai-settings) —
  // jenže mezi uložením a voláním se záznam dá změnit i jinudy (přímý zápis do
  // DB, data z doby před zavedením kontroly). Hostovaná instance proto adresu
  // ověří znovu těsně před odesláním. Jen pro adresy z DB: hodnoty z prostředí
  // nastavuje provozovatel a uloženou kontrolou nikdy neprošly.
  const { aiHostBlocked } = require(`${__hooks}/helpers.js`);
  if (cfg.source === "db" &&
      (aiHostBlocked(cfg.url) || (cfg.transcribeUrl && aiHostBlocked(cfg.transcribeUrl)))) {
    return e.json(503, { error: t(L, "err.aiHostPrivate") });
  }

  // jazyk uživatele → do payloadu; vlastní model (advisor.js), cloud/n8n advisor
  // i přepis zvuku (Whisper language na bráně) podle něj volí jazyk. Vždy
  // PŘEPÍŠEME serverovým userLang (∈ cs/en) — klient nesmí podvrhnout
  // libovolný lang do payloadu na gateway.
  body.lang = L;

  // ⚠️ BRZDA. U provideru openai je každé volání PENÍZE ZÁKAZNÍKA (u ollamy jen
  // vlastní GPU čas, u api hlídá kvótu brána). Bez stropu by kterýkoli člen —
  // nebo unesený účet — vypálil kredit ve smyčce. Fixní hodinové okno ve
  // sdíleném store, stejný levný vzor jako brzda u registrace a u sumářů.
  // Ostatní módy schválně JEN pro openai: stávajícím instancím se nesmí nic změnit pod rukama.
  // PŘEPIS má strop u každého providera (panel 1. 10. 2026): vlastní přepisovač přes KB_TRANSCRIBE_* je placená
  // služba nebo sdílená GPU bez ohledu na to, co je obecná AI — bez stropu by šel volat ve smyčce.
  const jePrepis = body.mode === "transcribe";
  if (provider === "openai" || jePrepis) {
    const { env } = require(`${__hooks}/helpers.js`);
    // přepis je dražší a nikdo ho nepotřebuje desetkrát za minutu → vlastní strop
    const strop = parseInt(env(jePrepis ? "AI_MAX_TRANSCRIBE_PER_HOUR" : "AI_MAX_PER_HOUR"), 10);
    const limit = strop > 0 ? strop : (jePrepis ? 20 : 60);
    const okno = Math.floor(Date.now() / 3600000);
    const klic = "airl:" + (jePrepis ? "t:" : "c:") + e.auth.id;
    // atomicky (setFunc): souběžné požadavky jinak přečetly stejné `pouzito` a strop šel obejít
    let odmitnuto = false;
    $app.store().setFunc(klic, (stary) => {
      const drive = String(stary || "").split(":");
      const pouzito = Number(drive[0]) === okno ? Number(drive[1]) || 0 : 0;
      if (pouzito >= limit) { odmitnuto = true; return stary; }
      return okno + ":" + (pouzito + 1);
    });
    if (odmitnuto) return e.json(429, { error: t(L, "err.aiRateLimited", { limit: limit }), code: "ai_rate" });
  }

  // vlastní model (Ollama i OpenAI-kompatibilní rozhraní): killBottleneck si
  // prompty i parsování řeší sám (pb_hooks/advisor.js), doprava je v llm.js
  // přepis řeči: JEDNO místo i pro hlasovky v asistentovi (pb_hooks/prepis.js, 1. 10. 2026) — pořadí
  // KB_TRANSCRIBE_* → adresa přepisu → služba openai → brána; dosavadní nastavení se chovají stejně
  if (body.mode === "transcribe") {
    const { prepisSurovy } = require(`${__hooks}/prepis.js`);
    const v = prepisSurovy($app, L, body);
    return e.json(v.status, v.json);
  }
  if (provider === "ollama" || provider === "openai") {
    try {
      const { advisorRun } = require(`${__hooks}/advisor.js`);
      return e.json(200, advisorRun(body, {
        provider: provider, url: cfg.url, model: cfg.model, token: cfg.token,
        // extra = KB_AI_OPENAI_EXTRA (reasoning_effort) — bez něj DeepSeek@AKI
        // promyslí celý strop a vrátí 500 (stejně jako u sumáře v helpers.js)
        extra: cfg.extra || null,
        // podrobnost cizí chyby jen adminovi — může nést i materiál klíče
        podrobneChyby: jeAdmin(e.auth),
      }));
    } catch (err) {
      // Síťová výjimka goja ($http.send) nese celé URL brány i rozlišenou IP — plné
      // znění dostane jen správce (stejně jako chatChyba v chat.js, panel 28. 9. 2026),
      // člen obecnou hlášku; plné znění vždy do logu.
      const m = String(err && err.message ? err.message : err);
      try { $app.logger().warn("advisor: selhal", "user", e.auth.id, "mode", String(body.mode || ""), "error", m); } catch (e2) { /* log je bonus */ }
      if (!jeAdmin(e.auth)) return e.json(502, { error: t(L, "err.aiFailedShort") });
      const klic = provider === "openai" ? "err.aiFailed" : "err.localModel";
      return e.json(502, { error: t(L, klic, { msg: m }) });
    }
  }

  const baseUrl = cfg.url;
  const token = cfg.token || "";
  if (!baseUrl) {
    return e.json(503, { error: t(L, "err.missingAiUrl") });
  }

  // (přepis řeči odbočil výš do prepis.js — tam žije i odvození kb-advisor → kb-transcribe)
  const url = baseUrl;

  try {
    const res = $http.send({
      url: url,
      method: "POST",
      body: JSON.stringify(body),
      headers: {
        "Content-Type": "application/json",
        "X-KB-Token": token,
      },
      timeout: 120,
    });
    if (res.statusCode < 200 || res.statusCode >= 300) {
      // tarifní odmítnutí (mimo tarif / vyčerpaný limit) i dočasnou brzdu propustit s vysvětlením;
      // kdy se mluví o zkušebce a kdy jen „zkuste to za chvíli", rozhoduje helpers.odmitnutiBrany
      if (res.statusCode === 403 || res.statusCode === 429) {
        const { odmitnutiBrany } = require(`${__hooks}/helpers.js`);
        const o = odmitnutiBrany(res, L);
        return e.json(o.status, o.body);
      }
      return e.json(502, { error: t(L, "err.aiAdvisorError", { status: res.statusCode }) });
    }
    // A1: kontrola verze AI kontraktu. Když služba pošle jiný schema_version než umíme,
    // radši srozumitelná chyba než tiché rozbití. Chybějící verzi propustíme (ollama/
    // custom ji neposílají, jen placená brána).
    if (res.json && res.json.schema_version !== undefined && res.json.schema_version !== 1) {
      return e.json(502, { error: t(L, "err.aiIncompatibleVersion", { version: res.json.schema_version }) });
    }
    return e.json(200, res.json);
  } catch (err) {
    // deník výpadků pro vyhodnocování (jen událost — NIKDY goal/text/audio)
    try {
      $app.logger().warn("advisor: spojení s AI selhalo",
        "mode", String(body.mode || ""), "provider", provider, "error", String(err));
    } catch (e2) { /* log je bonus, odpověď má přednost */ }
    return e.json(502, { error: t(L, "err.aiConnectFailed") });
  }
}, $apis.requireAuth());

// správa sdílení — věrná replika Base44 funkce shareMap (owner-only).
// Every changing action returns `updated` as the signal "the version moved, look at the map again" — the editor
// must never take it as known without the content behind it, or it overwrites a colleague (analysis 6, F1-01).
// Transfer of project ownership (feature analysis 5 Nov 2026: the server only knew a
// bare PATCH of `owner` with no button; deleting the account then cascaded to its
// projects). The owner, or an administrator who ALREADY has access to the project under
// the ordinary rules (team access / named share) — decision 11 Nov 2026: an administrator
// must not take over a private project of another person, and to them it does not exist
// (404). The previous owner stays a co-admin (edit), is notified, and the transfer is
// written to the project's change log. The org structure can only go to an administrator.
kbRoute("POST", "/maps/{id}/transfer", (e) => {
  const { jeAdmin, transferMapOwnership, transferTargetError, recordMapTransfer, userSeesMap } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (!e.auth) return e.json(401, { error: t(L, "err.transferOwnerOnly") });
  let map;
  try { map = $app.findRecordById("goalmaps", e.request.pathValue("id")); } catch (err) { return e.json(404, { error: t(L, "err.mapNotFound") }); }
  const isOwner = map.getString("owner") === e.auth.id;
  if (!isOwner && !jeAdmin(e.auth)) return e.json(403, { error: t(L, "err.transferOwnerOnly") });
  if (!isOwner && !userSeesMap($app, map, e.auth.id, e.auth.email())) return e.json(404, { error: t(L, "err.mapNotFound") });
  const email = String((e.requestInfo().body || {}).email || "").trim().toLowerCase(); // accounts are lower-case (finding S3-05)
  let newOwner = null;
  if (email) { try { newOwner = $app.findFirstRecordByData("users", "email", email); } catch (err) { newOwner = null; } }
  const bad = transferTargetError($app, map, newOwner, L);
  if (bad) return e.json(400, { error: bad });
  let prevEmail = map.getString("owner_email");
  if (!prevEmail) { try { prevEmail = $app.findRecordById("users", map.getString("owner")).getString("email"); } catch (err) { prevEmail = ""; } }
  transferMapOwnership($app, map, newOwner);
  recordMapTransfer($app, map, prevEmail, newOwner.getString("email"), e.auth.email());
  return e.json(200, { id: map.id, owner_email: newOwner.getString("email"), updated: map.getString("updated") });
});

// How many projects each account owns — one number per person for user administration
// (finding F4-06: the list used to count only the projects the administrator could see,
// so the row and the delete dialog disagreed). Numbers only, no titles.
// Time entries of members who were deleted (whole-app analysis 5, c12-2; owner 23 Dec 2026): the delete dialog
// promises they stay, but an entry is readable only by its owner and the owner is gone — nobody saw them again.
// The administrator gets them here (the collection rules stay personal, so nobody's own lists change).
// ?count=1 → only how many.
kbRoute("GET", "/time/former-members", (e) => {
  const { jeAdmin } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (!e.hasSuperuserAuth() && (!e.auth || !jeAdmin(e.auth))) return e.json(403, { error: t(L, "err.adminOnly") });
  const q = e.requestInfo().query || {};
  if (q.count) {
    const c = new DynamicModel({ c: 0 });
    $app.db().newQuery("SELECT COUNT(*) as c FROM time_entries WHERE owner = '' AND ended != ''").one(c);
    return e.json(200, { count: c.c });
  }
  const rows = arrayOf(new DynamicModel({ id: "", owner_email: "", label: "", started: "", ended: "", duration_min: 0, note: "", map: "", project: "" }));
  $app.db().newQuery("SELECT e.id, e.owner_email, e.label, e.started, e.ended, e.duration_min, e.note, e.map, COALESCE(m.title, '') as project "
    + "FROM time_entries e LEFT JOIN goalmaps m ON m.id = e.map WHERE e.owner = '' AND e.ended != '' ORDER BY e.started DESC LIMIT 5000").all(rows);
  return e.json(200, { entries: rows.map((r) => ({ id: r.id, owner_email: r.owner_email, label: r.label, started: r.started, ended: r.ended,
    duration_min: r.duration_min, note: r.note, map: r.map, project: r.project })) });
}, $apis.requireAuth());

kbRoute("GET", "/users/map-counts", (e) => {
  const { jeAdmin } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (!e.hasSuperuserAuth() && (!e.auth || !jeAdmin(e.auth))) return e.json(403, { error: t(L, "err.adminOnly") });
  const rows = arrayOf(new DynamicModel({ owner: "", c: 0 }));
  $app.db().newQuery("SELECT owner, COUNT(*) as c FROM goalmaps GROUP BY owner").all(rows);
  const counts = {};
  for (const r of rows) counts[r.owner] = r.c;
  return e.json(200, { counts: counts });
});

// Projects an account owns — for user administration before deleting the account.
// `count` is the total; `maps` lists ONLY the projects the calling administrator already
// has access to (those can be taken over). Private projects of another person are
// reported as a number, never by title or id (decision 11 Nov 2026).
kbRoute("GET", "/users/{id}/maps", (e) => {
  const { jeAdmin, ownedMapsFor, userDeletionSummary, memberOpenStepsSummary } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (!e.hasSuperuserAuth() && (!e.auth || !jeAdmin(e.auth))) return e.json(403, { error: t(L, "err.adminOnly") });
  const uid = e.request.pathValue("id");
  try { $app.findRecordById("users", uid); } catch (err) { return e.json(404, { error: t(L, "err.userNotFound") }); }
  const o = ownedMapsFor($app, uid, e.hasSuperuserAuth() ? null : e.auth);
  const maps = o.visible.map((m) => ({ id: m.id, title: m.getString("title"), archived: m.getBool("archived"), kind: m.getString("kind") }));
  // `?reassign_to=<e-mail>`: how many of the open steps that member would receive
  // (numbers only — see memberOpenStepsSummary)
  const actor = e.hasSuperuserAuth() ? null : e.auth;
  let target = null;
  const wanted = String((e.requestInfo().query || {}).reassign_to || "").trim().toLowerCase(); // accounts are lower-case
  if (wanted) {
    try { target = $app.findFirstRecordByData("users", "email", wanted); } catch (err) { target = null; }
    if (!target || target.getString("kind") === "guest" || target.id === uid) return e.json(400, { error: t(L, "err.reassignTargetNotMember") });
  }
  return e.json(200, Object.assign({ count: o.total, maps: maps, private_count: o.privateCount, hidden_shared_count: o.hiddenSharedCount,
    steps: memberOpenStepsSummary($app, uid, actor, target) },
    userDeletionSummary($app, uid, actor)));
});

// Transfer the projects of an account to another member (default = the calling
// administrator) — the step before deleting the account. Only the projects the caller
// already has access to are transferred; private ones stay untouched and are reported
// as `private_count` / `hidden_shared_count` (decision 11 Nov 2026). The previous owner
// STAYS a co-admin and is notified: the route does not know whether the account will
// really be deleted, and a living account must never silently lose its projects
// (findings S4-01/S3-02). When the account is deleted, the users delete hook removes its
// address from every share list, so nothing revives on re-registration.
// `skipped` = visible maps that could not be transferred (the org structure when the
// target is not an admin) — the client must refuse to delete the account while it is
// non-empty.
kbRoute("POST", "/users/{id}/transfer-maps", (e) => {
  const { jeAdmin, transferMapOwnership, transferTargetError, recordMapTransfer, ownedMapsFor } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (!e.hasSuperuserAuth() && (!e.auth || !jeAdmin(e.auth))) return e.json(403, { error: t(L, "err.adminOnly") });
  const uid = e.request.pathValue("id");
  let prev;
  try { prev = $app.findRecordById("users", uid); } catch (err) { return e.json(404, { error: t(L, "err.userNotFound") }); }
  const email = String((e.requestInfo().body || {}).email || "").trim().toLowerCase(); // accounts are lower-case (finding S3-05)
  // a superuser is not a member: without `email` there is nobody to hand the projects to (S3-06)
  let newOwner = e.hasSuperuserAuth() ? null : (e.auth || null);
  if (email) { try { newOwner = $app.findFirstRecordByData("users", "email", email); } catch (err) { newOwner = null; } }
  if (!newOwner || newOwner.getString("kind") === "guest") return e.json(400, { error: t(L, "err.transferTargetNotMember") });
  if (newOwner.id === uid) return e.json(400, { error: t(L, "err.transferSameOwner") });
  const o = ownedMapsFor($app, uid, e.hasSuperuserAuth() ? null : e.auth);
  let n = 0;
  const skipped = [];
  for (const m of o.visible) {
    if (transferTargetError($app, m, newOwner, L)) { skipped.push({ id: m.id, title: m.getString("title"), kind: m.getString("kind") }); continue; }
    transferMapOwnership($app, m, newOwner);
    recordMapTransfer($app, m, prev.getString("email"), newOwner.getString("email"), e.auth ? e.auth.email() : "");
    n += 1;
  }
  return e.json(200, { transferred: n, skipped: skipped, owner_email: newOwner.getString("email"),
    private_count: o.privateCount, hidden_shared_count: o.hiddenSharedCount });
});

kbRoute("POST", "/share", (e) => {
  const { jsonList, jsonVal, syncShares, notify, mapShareAdminAccess, jeAdmin } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const info = e.requestInfo().body || {};
  const action = info.action;
  const mapId = info.mapId;

  let map;
  try {
    map = $app.findRecordById("goalmaps", mapId);
  } catch (err) {
    return e.json(404, { error: t(L, "err.mapNotFound") });
  }
  // Adresné sdílení spravuje vlastník NEBO jmenovaný spolusprávce („Upravovat"
  // z map_shares, ne z team_access) — rozhodnutí Richarda 20. 8. 2026.
  const isOwner = map.getString("owner") === e.auth.id;
  if (!mapShareAdminAccess($app, map, e.auth)) {
    return e.json(403, { error: t(L, "err.onlyOwnerCanShare") });
  }
  // Plošná/veřejná expozice (týmový přístup, zveřejnění) zůstává vlastníkovi —
  // spolusprávce spravuje jen jmenovitý seznam.
  if (!isOwner && (action === "set_team_access" || action === "toggle_public")) {
    return e.json(403, { error: t(L, "err.teamPublicOwnerOnly") });
  }
  // Řádek sdílení pro vlastníka nesmí vzniknout ani se měnit — vlastník má plný
  // přístup mimo seznam. Dřív to hlídalo owner-only pravidlo samo sebou.
  // ⚠️ Cílový e-mail se čte PODLE AKCE (share→email, update/unshare→memberEmail)
  // — společné `email || memberEmail` šlo obejít přibalením nevyužitého pole
  // (nález panelu 21. 8.).
  let ownerEmail = "";
  try { ownerEmail = $app.findRecordById("users", map.getString("owner")).getString("email").toLowerCase(); } catch (err) { /* bez účtu */ }
  const targetEmail = String((action === "share" ? info.email : info.memberEmail) || "").trim().toLowerCase();
  if (ownerEmail && targetEmail && targetEmail === ownerEmail) {
    return e.json(400, { error: t(L, "err.cannotShareWithOwner") });
  }
  // ⚠️ ORG MAPA se tudy nesdílí ani nezveřejňuje — smí na ni JEN VLASTNÍK
  // (a ten musí být admin). Sdílení struktury srovnává výhradně /org-map a
  // users hook podle práv; ruční zásah by je rozešel. A `toggle_public` by
  // z organigramu udělal veřejnou stránku (nález panelu 17. 8.). Vlastníkovský
  // zámek tu MUSÍ být zvlášť: org sync dává adminům edit řádky v map_shares,
  // takže by admin-nevlastník jinak prošel spolusprávcovským gatem
  // (nález panelu 21. 8.).
  if (map.getString("kind") === "org") {
    if (!isOwner) return e.json(403, { error: t(L, "err.orgAdminOnly") });
    if (!jeAdmin(e.auth)) {
      return e.json(403, { error: t(L, "err.orgAdminOnly") });
    }
  }
  const sharedWith = jsonList(map, "shared_with");
  const sharedWithEdit = jsonList(map, "shared_with_edit");
  const sharedWithWork = jsonList(map, "shared_with_work");
  // Porovnání e-mailů case-insensitive: `share` zapisuje lowercase, ale org
  // sync a /org-map berou adresy z users tak, jak jsou uložené — přesná shoda
  // by mixed-case řádek tiše NEODEBRALA a vrátila success (nález panelu 21. 8.).
  const eqi = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
  const maILc = (list, emailVal) => list.some((x) => eqi(x, emailVal));
  // tři úrovně: read < work (spolupracovník — jen vlastní úkoly) < edit
  const permOf = (emailVal) => (maILc(sharedWithEdit, emailVal) ? "edit" : (maILc(sharedWithWork, emailVal) ? "work" : "read"));
  const setPermLists = (emailVal, perm) => {
    map.set("shared_with_edit", perm === "edit"
      ? sharedWithEdit.filter((x) => !eqi(x, emailVal)).concat([emailVal])
      : sharedWithEdit.filter((x) => !eqi(x, emailVal)));
    map.set("shared_with_work", perm === "work"
      ? sharedWithWork.filter((x) => !eqi(x, emailVal)).concat([emailVal])
      : sharedWithWork.filter((x) => !eqi(x, emailVal)));
  };

  // Mapa (JSON zrcadlo shared_with*) a map_shares (jediný zdroj autorizace) se
  // ukládají V JEDNÉ TRANSAKCI — dřív selhání uprostřed syncShares (smaž vše,
  // vlož znovu) nechalo zrcadlo „sdíleno" a řádky prázdné (nález S7-04).
  const ulozSeSdilenim = (m) => $app.runInTransaction((tx) => { tx.save(m); syncShares(tx, m); });

  // Adresát BEZ ÚČTU se o sdílení dřív nedozvěděl vůbec — notify() neregistrovaného
  // tiše přeskočí, takže nepřišlo nic ani s mailovou bránou (nález z bety 16. 9. 2026).
  // Posílá se i při `quiet` (zadání práce): souhrnná notifikace o práci, kvůli
  // které quiet existuje, člověku bez účtu taky nepřijde. Vrací pole pro dialog:
  //   invite               stav pozvánky (pozvankaSdileni.js; "external" = kontakt bez adresy)
  //   registration_open    smí se adresát zaregistrovat sám (jinak mu účet musí založit správce)
  //   can_invite_to_org    smí sdílející rovnou pozvat do organizace (/invite, nebo share s invite_to_org)
  //   admin_asked          sdílející zvát nesmí → správci dostali žádost ve zvonečku
  // ⚠️ Účet se tu NIKDY nezakládá. Člen organizace vidí týmové projekty i seznam
  // lidí a zabírá křeslo — sdílení jedné mapy to nesmí udělat potichu (Richard
  // 14. 10. 2026). Založení jde jen na výslovné potvrzení z dialogu (invite_to_org výš).
  // `o.invite` = the pending share row (share_invites); `o.newToken` = issue a fresh
  // one-time token (a new pending share, or an explicit "send again"). The invitation
  // link carries the token — only whoever comes through it gets the share (S4-02).
  // When the e-mail did NOT go out (no SMTP, daily cap, already sent earlier, failure),
  // the person managing the sharing gets `invite_path` back and can hand the link over
  // themselves; the plain token is never stored, so this is the only moment it exists.
  const pozvatBezUctu = (adresa, o) => {
    const { posliPozvankuKeSdileni, registraceOtevrena } = require(`${__hooks}/pozvankaSdileni.js`);
    const { isExternalOwner, orgManagerEmails, newShareInviteToken, shareInviteTokenValid } = require(`${__hooks}/helpers.js`);
    const { smiZvatDoOrganizace } = require(`${__hooks}/pozvaniDoOrganizace.js`);
    const otevrena = registraceOtevrena($app);
    const smiZvat = smiZvatDoOrganizace(e.auth);
    const opt = o || {};
    let token = "";
    const vysledek = (stav, extra) => Object.assign({
      invite: stav,
      registration_open: otevrena,
      can_invite_to_org: smiZvat,
    }, (token && stav !== "sent") ? { invite_path: "/register?email=" + encodeURIComponent(adresa) + "&invite=" + encodeURIComponent(token) } : {}, extra || {});
    if (isExternalOwner(adresa)) return vysledek("external");
    if (opt.invite && (opt.newToken || !shareInviteTokenValid(opt.invite))) token = newShareInviteToken($app, opt.invite);
    // a pending share whose earlier invitation (and its token) is still valid: nothing is
    // sent again and no link can be shown — the plain token is not stored
    if (opt.invite && !token) return vysledek("already_sent");

    // Zavřená registrace a sdílející zvát nesmí → správci dostanou žádost přímo
    // v aplikaci (dřív mail „odpovězte na e-mail", a správce byl často ten, kdo
    // sdílel — 14. 10. 2026). Mail adresátovi to říká rovnou.
    const zadostSpravcum = !otevrena && !smiZvat;
    let stav = "failed";
    try {
      stav = posliPozvankuKeSdileni($app, { komu: adresa, odesilatel: e.auth, mapa: map, lang: L, spravceDostalZadost: zadostSpravcum, token: token, znovu: opt.resend === true });
    } catch (err) {
      stav = "failed";
      try { $app.logger().warn("share: pozvánka neregistrovanému selhala", "error", String(err)); } catch (e2) { /* log je bonus */ }
    }

    // Brzda (nález /checkup 14. 10.): žádost jde jen tam, kde prošla i pozvánka
    // adresátovi (denní stropy sdílejícího a instance), nebo kde mail nemá jak
    // odejít (bez brány je zvoneček jediný kanál). „limit"/„failed" = žádná žádost,
    // jinak by jeden člen smyšlenými adresami ohlušil všechny správce. Dedup bez
    // mapy: jedna žádost na adresu a správce, ne za každý projekt. Adresáti =
    // ti, kdo pozvánkový dialog ve Správě organizace skutečně otevřou
    // (admin + správce struktury), ne manažer, kterého tam stránka nepustí.
    let zadost = false;
    if (zadostSpravcum && ["sent", "already_sent", "no_smtp"].includes(stav)) {
      try {
        const spravci = orgManagerEmails($app);
        const klice = [];
        spravci.forEach((komu) => {
          // dedup_key má strop 200 znaků a dvě dlouhé adresy by ho přelezly → otisk
          const klic = "invite_request:" + $security.md5(komu + ":" + adresa).slice(0, 24);
          klice.push(klic);
          notify($app, {
            email: komu,
            actorEmail: e.auth.email(),
            type: "org_notice",
            mapId: map.id,
            textKey: "notify.inviteRequest",
            params: { actor: e.auth.email(), email: adresa, project: map.getString("title") },
            dedupKey: klic,
            extra: { pozvat: adresa },
          });
        });
        // „žádost odešla" = záznam opravdu existuje (dnešní nebo dřívější), ne počet správců
        zadost = klice.some((k) => {
          try { return $app.findRecordsByFilter("notifications", "dedup_key = {:k}", "", 1, 0, { k: k }).length > 0; } catch (err) { return false; }
        });
      } catch (err) {
        try { $app.logger().warn("share: žádost správci selhala", "error", String(err)); } catch (e2) { /* log je bonus */ }
      }
    }
    return vysledek(stav, { admin_asked: zadost });
  };

  // Předběžná otázka dialogu PŘED sdílením: má adresa účet, je registrace zavřená
  // a smí sdílející zvát? Když ano, dialog se zeptá, jestli člověka pozvat do
  // organizace (vidí pak týmové projekty, seznam lidí, zabírá křeslo), jen
  // sdílet, nebo mu dát veřejný odkaz k nahlédnutí. Nic nezapisuje, nic neposílá.
  if (action === "check") {
    const email = String(info.email || "").trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return e.json(400, { error: t(L, "err.emailInvalid") });
    const { registraceOtevrena } = require(`${__hooks}/pozvankaSdileni.js`);
    const { smiZvatDoOrganizace } = require(`${__hooks}/pozvaniDoOrganizace.js`);
    const { isExternalOwner } = require(`${__hooks}/helpers.js`);
    let registrovan = false;
    try { $app.findFirstRecordByFilter("users", "email = {:email}", { email: email }); registrovan = true; } catch (err) { /* bez účtu */ }
    const externi = isExternalOwner(email);
    const otevrena = registraceOtevrena($app);
    const smiZvat = smiZvatDoOrganizace(e.auth);
    return e.json(200, {
      registered: registrovan, external: externi, registration_open: otevrena, can_invite_to_org: smiZvat,
      needs_confirm: !registrovan && !externi && !otevrena && smiZvat,
    });
  }

  if (action === "list") {
    // `has_work`: člen má na mapě SVOU práci (garant uzlu / řešitel legacy
    // úkolu) — tedy i s úrovní „Číst" si svůj krok odškrtne (právo z práce,
    // /node-status). Bez příznaku seznam říkal míň, než je pravda (Richard 20. 8.).
    const workEmails = {};
    jsonVal(map, "nodes", []).forEach((n) => {
      if (!n || n.type === "note") return;
      const g = String(((n.data || {}).owner) || "").trim().toLowerCase();
      if (g) workEmails[g] = true;
    });
    try {
      $app.findRecordsByFilter("tasks", "map = {:m}", "", 0, 0, { m: map.id }).forEach((r) => {
        const a = r.getString("assignee_email").trim().toLowerCase();
        if (a) workEmails[a] = true;
      });
    } catch (err) { /* legacy úkoly nemusí existovat */ }
    const members = sharedWith.map((emailVal) => {
      let fullName = null;
      let registered = false;
      try {
        const u = $app.findFirstRecordByFilter("users", "email = {:email}", { email: emailVal });
        fullName = u.getString("full_name") || null;
        registered = true;
      } catch (err) { /* neregistrovaný — jen e-mail */ }
      return {
        email: emailVal,
        full_name: fullName,
        registered: registered,
        permission: permOf(emailVal),
        has_work: !!workEmails[String(emailVal).toLowerCase()],
      };
    });
    // U TÝMOVÉ mapy (team_access) mají přístup i lidé BEZ řádku v seznamu —
    // a když na mapě mají svou práci, seznam o nich mlčel (Richard 21. 8.:
    // sekce „mají tu práci přes týmový přístup"). Jen registrovaní členové
    // instance; externí kontakty (pseudo-e-maily) sem nepatří — nejsou tým.
    const teamWorkers = [];
    if (map.getString("team_access") !== "") {
      const { isExternalOwner } = require(`${__hooks}/helpers.js`);
      Object.keys(workEmails).forEach((w) => {
        if (isExternalOwner(w) || (ownerEmail && w === ownerEmail) || maILc(sharedWith, w)) return;
        try {
          const u = $app.findFirstRecordByFilter("users", "email = {:email}", { email: w });
          teamWorkers.push({ email: u.getString("email"), full_name: u.getString("full_name") || null });
        } catch (err) { /* není člen instance — ručně vepsaný e-mail bez účtu */ }
      });
      teamWorkers.sort((a, b) => a.email.localeCompare(b.email));
    }
    // Pending shares (an address without an account, or an account that has not proved
    // the invitation yet) — shown only here, i.e. only to those who manage the sharing.
    const { pendingShareRows, emailHasAccount, shareInviteTokenValid } = require(`${__hooks}/helpers.js`);
    pendingShareRows($app, map.id).forEach((r) => {
      const em = r.getString("email");
      if (maILc(sharedWith, em)) return;
      members.push({
        email: em, full_name: null, registered: emailHasAccount($app, em), pending: true,
        permission: r.getString("permission"), has_work: !!workEmails[em],
        invite_valid: shareInviteTokenValid(r),
      });
    });
    return e.json(200, { members: members, team_workers: teamWorkers, is_public: map.getBool("is_public"), team_access: map.getString("team_access") });
  }

  if (action === "set_team_access") {
    const access = ["read", "edit"].includes(info.access) ? info.access : "";
    map.set("team_access", access);
    $app.save(map);
    return e.json(200, { success: true, team_access: access, updated: map.getString("updated") });
  }

  if (action === "toggle_public") {
    const newValue = !map.getBool("is_public");
    map.set("is_public", newValue);
    ulozSeSdilenim(map);
    return e.json(200, { success: true, is_public: newValue, updated: map.getString("updated") });
  }

  if (action === "share") {
    const email = String(info.email || "").trim().toLowerCase(); // a number or an object in `email` ended with a bare TypeError (S3-10)
    if (!email) return e.json(400, { error: t(L, "err.emailRequired") });
    // Bez tvaru e-mailu by `map_shares.email` (typ email) odmítl zápis AŽ po
    // uložení mapy → zrcadlo říká „sdíleno", řádky chybí (nález S7-04).
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return e.json(400, { error: t(L, "err.emailInvalid") });
    if (email === e.auth.email().toLowerCase()) {
      return e.json(400, { error: t(L, "err.cannotShareWithSelf") });
    }
    const perm = ["edit", "work"].includes(info.permission) ? info.permission : "read";
    // Už nasdílený e-mail: POVÝŠIT, ne odmítnout (Richard 20. 8. 2026). Přisdílení
    // při zadání úkolu posílá „work"; když adresát mapu už viděl KE ČTENÍ, skončilo
    // hláškou „už je sdílena" a zadavateli nikdo neřekl, že člověk sice úkol dostal,
    // ale nemá ho jak dokončit. Povyšuje se výhradně NAHORU (read → work → edit);
    // snížení dál patří do dialogu sdílení („update_permission"), aby se omylem
    // nesebrala práva editorovi, kterému někdo zadá úkol.
    // `quiet`: přisdílení/povýšení v rámci ZADÁNÍ PRÁCE — adresátovi hned nato
    // přijde souhrnná notifikace o přidělené práci (notifyAssignedFromNodes),
    // druhá o sdílení by byla duplikát (Richard 21. 8.: „nesmí chodit 2
    // notifikace"). Jen doručení — autorizace se flagem nemění.
    const quiet = !!info.quiet;
    // Pozvání do organizace jde JEN na výslovné potvrzení z dialogu (Richard
    // 14. 10. 2026): člen organizace vidí týmové projekty i seznam lidí a zabírá
    // křeslo — sdílení jedné mapy to nesmí udělat potichu. Zadání práce (quiet)
    // ani asistent (share_map) příznak neposílají; asistent zve přes
    // invite_member s potvrzením karty. Účet vzniká PŘED sdílením, takže
    // oznámení o nasdílení níž už dojde registrovanému.
    let zalozeni = null;
    if (info.invite_to_org === true && !quiet) {
      const { registraceOtevrena } = require(`${__hooks}/pozvankaSdileni.js`);
      const { pozviDoOrganizace, smiZvatDoOrganizace } = require(`${__hooks}/pozvaniDoOrganizace.js`);
      const { isExternalOwner } = require(`${__hooks}/helpers.js`);
      if (!smiZvatDoOrganizace(e.auth)) return e.json(403, { error: t(L, "err.inviteAdminManagerOnly") });
      if (!isExternalOwner(email) && !registraceOtevrena($app)) {
        const v = pozviDoOrganizace($app, { zvouci: e.auth, email: email, role: "user", projekt: map.getString("title") });
        if (v.ok) {
          zalozeni = Object.assign({ invite: "org_invited" }, v.invited_via_email ? { invited_via_email: true } : { temp_password: v.temp_password });
        } else if (v.errorKey !== "err.userAlreadyExists") {
          // strop křesel apod. — nic nesdílet, dialog ukáže důvod; závod
          // (účet mezitím vznikl) je v pořádku, sdílí se registrovanému
          return e.json(v.status, { error: t(L, v.errorKey) });
        }
      }
    }
    const RANK = { read: 0, work: 1, edit: 2 };
    const { emailHasAccount, isExternalOwner: jeExterni, shareInviteRow, upsertShareInvite } = require(`${__hooks}/helpers.js`);
    const maUcet = emailHasAccount($app, email);
    if (!maUcet && !jeExterni(email)) {
      // PENDING SHARE (finding S4-02, 11 Nov 2026): the address has no account, so no
      // authorization row and no entry on the project record — whoever registered the
      // address would otherwise pick the access up. It waits in share_invites until the
      // recipient comes through the invitation link (one-time token).
      const drive = shareInviteRow($app, map.id, email);
      if (drive && RANK[perm] <= RANK[drive.getString("permission")]) return e.json(400, { error: t(L, "err.alreadyShared") });
      if (maILc(sharedWith, email)) { // leftover on the record (written by hand) — out
        map.set("shared_with", sharedWith.filter((x) => !eqi(x, email)));
        map.set("shared_with_edit", sharedWithEdit.filter((x) => !eqi(x, email)));
        map.set("shared_with_work", sharedWithWork.filter((x) => !eqi(x, email)));
        ulozSeSdilenim(map);
      }
      const ceka = upsertShareInvite($app, map.id, email, perm, e.auth.email());
      return e.json(200, Object.assign(
        { success: true, updated: map.getString("updated"), member: { email: email, full_name: null, permission: perm, registered: false, pending: true } },
        drive ? { upgraded: true } : {},
        pozvatBezUctu(email, { invite: ceka, newToken: !drive })
      ));
    }
    // The address HAS an account: a real share. A pending share for it (the person signed
    // up without the invitation link) ends here — whoever manages the sharing has just
    // confirmed it for the existing account.
    if (maUcet) { const stara = shareInviteRow($app, map.id, email); if (stara) $app.delete(stara); }
    if (maILc(sharedWith, email)) {
      // Stejné/nižší právo = „už je sdílena" — ledaže právě vznikl účet
      // (invite_to_org nad dřív nasdílenou adresou bez účtu): pak je odpověď
      // úspěch s pozvánkou, ne 400 (nález /checkup 14. 10.: dorovnání lidí,
      // kterým dřív přišel jen mail „odpovězte správci").
      if (RANK[perm] <= RANK[permOf(email)] && !zalozeni) {
        return e.json(400, { error: t(L, "err.alreadyShared") });
      }
      setPermLists(email, perm);
      ulozSeSdilenim(map);
      let jmeno = null;
      let registrovan = false;
      try {
        jmeno = $app.findFirstRecordByFilter("users", "email = {:email}", { email: email }).getString("full_name") || null;
        registrovan = true;
      } catch (err) { /* neregistrovaný */ }
      // Povýšení z dialogu sdílení adresáta informuje (Richard 21. 8.) —
      // dřív mlčelo a člověk se o širším přístupu neměl jak dozvědět.
      if (!quiet) {
        try {
          notify($app, {
            email: email,
            actorEmail: e.auth.email(),
            type: "map_shared",
            mapId: map.id,
            textKey: "notify.mapShareUpgraded",
            params: { actor: e.auth.email(), project: map.getString("title") },
          });
        } catch (err) {
          try { $app.logger().warn("share: notifikace povýšení selhala", "error", String(err)); } catch (e2) { /* log je bonus */ }
        }
      }
      // stejný tvar `member` jako u zakládání — klient řádek jen přepíše a nesmí
      // přitom přijít o jméno (nález panelu 20. 8. 2026)
      return e.json(200, Object.assign({
        success: true, upgraded: true, updated: map.getString("updated"),
        member: { email: email, full_name: jmeno, permission: perm, registered: registrovan },
      }, registrovan ? (zalozeni || {}) : pozvatBezUctu(email)));
    }
    // Přístup se váže na e-mail — adresát bez účtu ho získá, jakmile se s ním
    // zaregistruje. O sdílení se dozví pozvánkou e-mailem (pozvatBezUctu výš).
    map.set("shared_with", sharedWith.concat([email]));
    setPermLists(email, perm);
    ulozSeSdilenim(map);
    let fullName = null;
    let registrovan = false;
    try {
      const u = $app.findFirstRecordByFilter("users", "email = {:email}", { email: email });
      fullName = u.getString("full_name") || null;
      registrovan = true;
    } catch (err) { /* neregistrovaný */ }
    // adresát se dosud o nasdíleném projektu nedozvěděl nijak. Jen akce `share` —
    // set_team_access/update_permission jsou hromadné a jejich oznamování je šum.
    // `quiet` (zadání práce) mlčí — přijde souhrnná notifikace o přidělené práci.
    // shared again: a still unread "access removed" is no longer true — "shared with you" replaces it
    try {
      require(`${__hooks}/helpers.js`).retractPendingNotification($app, email, { type: "map_shared", mapId: map.id, kind: "unshared" });
    } catch (err) { /* the worst case is one stale row */ }
    if (!quiet) {
      try {
        notify($app, {
          email: email,
          actorEmail: e.auth.email(),
          type: "map_shared",
          mapId: map.id,
          textKey: "notify.mapShared",
          params: { actor: e.auth.email(), project: map.getString("title") },
        });
      } catch (err) {
        try { $app.logger().warn("share: notifikace sdílení selhala", "error", String(err)); } catch (e2) { /* log je bonus */ }
      }
    }
    // `updated` = the signal for the editor to look at the map again (see the note above the route)
    return e.json(200, Object.assign(
      { success: true, updated: map.getString("updated"), member: { email: email, full_name: fullName, permission: perm, registered: registrovan } },
      registrovan ? (zalozeni || {}) : pozvatBezUctu(email)
    ));
  }

  if (action === "update_permission") {
    const memberEmail = String(info.memberEmail || "").trim().toLowerCase();
    if (!memberEmail) return e.json(400, { error: t(L, "err.emailRequired") });
    const perm = ["edit", "work"].includes(info.permission) ? info.permission : "read";
    if (!maILc(sharedWith, memberEmail)) {
      // a pending share: the permission is kept on its own row
      const { shareInviteRow } = require(`${__hooks}/helpers.js`);
      const ceka = shareInviteRow($app, map.id, memberEmail);
      if (!ceka) return e.json(400, { error: t(L, "err.userNoAccess") });
      ceka.set("permission", perm);
      $app.save(ceka);
      return e.json(200, { success: true, permission: perm, updated: map.getString("updated") });
    }
    const permBefore = permOf(memberEmail);
    setPermLists(memberEmail, perm);
    ulozSeSdilenim(map);
    // A wider access through this picker stays silent (noise). A NARROWER one is told: the person
    // may have the project open and would only meet a refused save (analysis 5, c5-5). Repeated
    // changes within the coalescing window keep one row with the current level; back at (or above)
    // the level the person knew, the unread row goes away.
    try {
      const RANK = { read: 0, work: 1, edit: 2 };
      if (RANK[perm] !== RANK[permBefore]) {
        const spec = {
          textKey: "notify.mapShareReduced", params: { actor: e.auth.email(), project: map.getString("title") },
          parts: { level: perm === "work" ? "notify.levelWork" : "notify.levelRead" },
        };
        notify($app, Object.assign({}, spec, {
          email: memberEmail, actorEmail: e.auth.email(), type: "map_shared", mapId: map.id, kind: "reduced",
          extra: { from: permBefore },
          onlyMerge: RANK[perm] > RANK[permBefore], // a raise only corrects an unread "reduced" row
          onMerge: (prev, ex) => (RANK[perm] >= RANK[ex.from] ? { drop: true } : Object.assign({}, spec, { extra: { from: ex.from } })),
        }));
      }
    } catch (err) {
      try { $app.logger().warn("share: reduced-access notification failed", "error", String(err)); } catch (e2) { /* the log is a bonus */ }
    }
    return e.json(200, { success: true, permission: perm, updated: map.getString("updated") });
  }

  if (action === "unshare") {
    const memberEmail = String(info.memberEmail || "").trim().toLowerCase();
    if (!memberEmail) return e.json(400, { error: t(L, "err.emailRequired") });
    const hadAccess = maILc(sharedWith, memberEmail);
    map.set("shared_with", sharedWith.filter((x) => !eqi(x, memberEmail)));
    map.set("shared_with_edit", sharedWithEdit.filter((x) => !eqi(x, memberEmail)));
    map.set("shared_with_work", sharedWithWork.filter((x) => !eqi(x, memberEmail)));
    ulozSeSdilenim(map);
    { // a pending share of the same address goes too
      const { shareInviteRow } = require(`${__hooks}/helpers.js`);
      const ceka = shareInviteRow($app, map.id, memberEmail);
      if (ceka) $app.delete(ceka);
    }
    // The person learns that the project is no longer theirs to open (analysis 5, c5-5). One row,
    // never two: it replaces what is still unread about this sharing from the coalescing window
    // ("shared with you", "access changed") — they may have glimpsed it, so the end is always told.
    if (hadAccess) {
      try {
        const { retractPendingNotification } = require(`${__hooks}/helpers.js`);
        retractPendingNotification($app, memberEmail, { type: "map_shared", mapId: map.id, kind: "reduced" });
        retractPendingNotification($app, memberEmail, { type: "map_shared", mapId: map.id });
        const spec = { textKey: "notify.mapUnshared", params: { actor: e.auth.email(), project: map.getString("title") } };
        notify($app, Object.assign({}, spec, {
          email: memberEmail, actorEmail: e.auth.email(), type: "map_shared", mapId: map.id, kind: "unshared",
          onMerge: () => spec,
        }));
      } catch (err) {
        try { $app.logger().warn("share: removed-access notification failed", "error", String(err)); } catch (e2) { /* the log is a bonus */ }
      }
    }
    return e.json(200, { success: true, updated: map.getString("updated") });
  }

  // Send the invitation of a pending share again (a new one-time token; the previous
  // link stops working). Without SMTP — or when the e-mail cannot go out — the answer
  // carries `invite_path` and the person managing the sharing hands the link over.
  if (action === "reinvite") {
    const memberEmail = String(info.memberEmail || "").trim().toLowerCase();
    const { shareInviteRow } = require(`${__hooks}/helpers.js`);
    const ceka = memberEmail ? shareInviteRow($app, map.id, memberEmail) : null;
    if (!ceka) return e.json(400, { error: t(L, "err.userNoAccess") });
    return e.json(200, Object.assign({ success: true }, pozvatBezUctu(memberEmail, { invite: ceka, newToken: true, resend: true })));
  }

  return e.json(400, { error: t(L, "err.unknownAction") });
}, $apis.requireAuth());

// Proof that the signed-in account received a share invitation: the one-time token from
// the invitation link (finding S4-02, 11 Nov 2026). The web client calls it right after
// sign-up / sign-in when it arrived through the link. A wrong, foreign or expired token
// answers the same 400 — nothing about other people's invitations leaks. One token
// confirms one share (its own project). Brake: 10 failed attempts per ACCOUNT and 10
// minutes — a fresh account starts from zero, so the brake only slows one account down;
// what protects the invitation is the 40-character random token.
kbRoute("POST", "/share-invite/claim", (e) => {
  const { claimShareInvitesByToken } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const store = $app.store();
  const bucket = Math.floor(Date.now() / 600000);
  const rlKey = "sicl:" + e.auth.id;
  const prev = String(store.get(rlKey) || "").split(":");
  const used = Number(prev[0]) === bucket ? Number(prev[1]) || 0 : 0;
  if (used >= 10) return e.json(429, { error: t(L, "err.tooManyRequests") });
  const n = claimShareInvitesByToken($app, e.auth, (e.requestInfo().body || {}).token);
  if (n < 0) {
    store.set(rlKey, bucket + ":" + (used + 1));
    return e.json(400, { error: t(L, "err.shareInviteInvalid") });
  }
  return e.json(200, { success: true, claimed: n });
}, $apis.requireAuth());

// Cílená změna STAVU jednoho uzlu — jediná zapisovací cesta pro každého, kdo
// mapu needituje. Záměrně NE PATCH celé mapy: nikdo z nich nemá edit RLS
// (edit-práva na celý JSON nodes byla zdrojem děr termínů/vrcholu) a autosave
// read-only klienta by kolidoval s editory. Vlastník/edit smí kterýkoli uzel
// (pohodlí z přehledů), VŠICHNI OSTATNÍ, kdo mapu vidí (spolupracovník, čtenář,
// týmový přístup), JEN svou práci: uzel, kde jsou garant (data.owner), nebo mají
// na uzlu úkol jako řešitel. Kdo dostal práci, musí ji umět odškrtnout —
// rozhodnuto Richardem 20. 8. 2026 (do té doby to uměl jen „spolupracovník").
kbRoute("POST", "/node-status", (e) => {
  const { jsonVal, v1SaveMapData, mapAccessLevel, nodeIsMine } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const info = e.requestInfo().body || {};
  const status = String(info.status || "");
  if (!["todo", "in_progress", "done"].includes(status)) {
    return e.json(400, { error: t(L, "err.badStatus") });
  }
  // One row action on a map at a time, on a FRESH load, repeated when the write is refused
  // (finding S3-01, helpers.withMapWrite) — two people ticking their steps at the same
  // moment used to lose one tick with both answers 200.
  const HW = require(`${__hooks}/helpers.js`);
  // The lock is taken only by somebody who SEES the map (cheap check first; everything is
  // checked again inside, on the fresh load) — otherwise any signed-in account could hold
  // up the row actions of a map it has no access to, or of an id that does not exist.
  try {
    const pre = $app.findRecordById("goalmaps", String(info.mapId || ""));
    if (mapAccessLevel($app, pre, e.auth.id, e.auth.email()) === "") {
      // 403 told a stranger that the private project exists (S4-06, Richard 17 Nov 2026); a public
      // project is no secret — there the answer stays "no write access"
      if (!pre.getBool("is_public")) return e.json(404, { error: t(L, "err.mapNotFound") });
      return e.json(403, { error: t(L, "err.noWriteAccess") });
    }
  } catch (err) {
    return e.json(404, { error: t(L, "err.mapNotFound") });
  }
  // agent runs queued by the save; their webhooks (up to seconds) go out AFTER the lock is released
  let queued = [];
  const out = HW.withMapWrite($app, String(info.mapId || ""), () => {
  queued = [];
  let map;
  try {
    map = $app.findRecordById("goalmaps", String(info.mapId || ""));
  } catch (err) {
    return e.json(404, { error: t(L, "err.mapNotFound") });
  }
  const email = e.auth.email();
  const isOwner = map.getString("owner") === e.auth.id;
  // úroveň = mapAccessLevel (map_shares + team_access; JSON zrcadla shared_with_*
  // nejsou autorizace) — tentýž výpočet používá v1 API pro klíč spolupracovníka
  const level = mapAccessLevel($app, map, e.auth.id, email);
  const canEditMap = level === "edit";
  // ⭐ PRÁVO PLYNE Z PRÁCE (Richard 20. 8. 2026): kdo mapu VIDÍ a má na uzlu
  // SVOU práci (garant / řešitel úkolu — kontrola `mine` níže), ten smí přepnout
  // stav TOHO uzlu. Dřív to uměl jen „spolupracovník" (work), takže komu se mapa
  // nasdílela KE ČTENÍ nebo ji viděl jen přes týmový přístup, dostal úkol a NEMĚL
  // ho jak odškrtnout (403 „nemáte právo zápisu"). Doloženo reprodukcí 20. 8.:
  // úkolový záznam odškrtnout šel, ale uzel — a tím i procento projektu — zůstal
  // viset na „Založeno", takže práce navenek vypadala nehotově.
  // Rozsah zápisu se NEMĚNÍ: pořád jen pole `status` jednoho uzlu touhle routou,
  // pořád jen na vlastní práci. Kdo mapu nevidí vůbec, nemá tu co pohledávat.
  // ⚠️ `is_public` tu ZÁMĚRNĚ NENÍ: veřejná mapa je vývěska ke čtení, ne pozvánka
  // k zápisu pro kohokoli, komu se ve `data.owner` objeví jeho adresa.
  const canSeeMap = level !== "";
  if (!canSeeMap) {
    return e.json(403, { error: t(L, "err.noWriteAccess") });
  }
  const origNodes = jsonVal(map, "nodes", []);
  const origEdges = jsonVal(map, "edges", []);
  const node = origNodes.find((n) => n.id === String(info.nodeId || "") && n.type !== "note");
  if (!node) return e.json(404, { error: t(L, "err.nodeNotFound") });
  if (!canEditMap && !nodeIsMine($app, map.id, node, email)) {
    return e.json(403, { error: t(L, "err.nodeStatusOwnOnly") });
  }
  const newNodes = origNodes.map((n) => (n.id === node.id
    ? Object.assign({}, n, { data: Object.assign({}, n.data || {}, { status: status }) })
    : n));
  // the shared writer: shape, guards, stamps, the change log and everything that follows a save
  const saved = v1SaveMapData($app, map, newNodes, origEdges, L, false, email, { isOwner: canEditMap && isOwner, queued: queued });
  if (saved.conflict) return HW.MAP_RETRY;
  if (saved.error) return e.json(saved.status, { error: saved.error });
  return { ok: true, updated: map.getString("updated") };
  });
  if (out === HW.MAP_RETRY) return e.json(409, { error: t(L, "err.mapConflict") });
  if (out && out.ok === true) {
    HW.dispatchQueued($app, queued);
    return e.json(200, { success: true, status: status, updated: out.updated });
  }
  return out;
}, $apis.requireAuth());

// Targeted update of ONE step — what the row actions outside the map editor (My Day, the Tasks
// page, the calendar, the phone view) used to do by downloading the whole map, changing one step
// and sending all steps back. Body: { mapId, nodeId, data: { <field>: <value>, … }, type?,
// expected?: { <field>: <value> } }. With `remove: true` (and no data, no type) the step is taken
// out of the project instead — the row's "delete" and "stash": its links fall with it, its
// sub-steps are detached, exactly what the old path stored; the "edit" level only, and the
// shared writer's guards decide (a step with a due date belongs to its assigner / the owner,
// the apex stays). Adding a step is NOT here (the old path).
//
// The route may never allow more than the PATCH of the map record did (the update rule of
// `goalmaps` + its update hook above):
//  · the "edit" level (owner, a named edit share, team edit) changes any field of the step; the
//    guards of the shared writer are the hook's guards (the due date of an assigned step and the
//    step itself belong to the assigner / the owner, the apex stays, an org chart only by its manager);
//  · everybody else who sees the map changes ONLY the status of their own work — exactly what
//    /node-status allows (the old client fell back to it after the refused PATCH);
//  · `expected` = compare-and-set of one step: a field that no longer holds the expected value
//    answers 409 with code "expected_mismatch" and the current value (the calendar's due-date drag).
// A NEW status is one of todo / in_progress / done for everybody (the PATCH of the record stores
// whatever it is sent; this route does not).
// What follows the save (notifications, agents, rules) is the shared writer's (helpers.afterMapSave); the
// agent runs are only QUEUED there, their webhooks are sent after the lock of the map is released.
// Every refusal carries a `code`: a client talking to an older server tells "no such route"
// (PocketBase's bare 404) from an answer of this route.
kbRoute("POST", "/node-update", (e) => {
  const H = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  // (a body over 1 MB never gets here: the bodyLimit middleware at the end answers 413 first)
  const info = e.requestInfo().body || {};
  const mapId = String(info.mapId || "");
  const nodeId = String(info.nodeId || "");
  const patch = info.data === undefined || info.data === null ? {} : info.data;
  const badRequest = () => e.json(400, { error: t(L, "err.nodeBadData"), code: "bad_request" });
  if (typeof patch !== "object" || Array.isArray(patch)) return badRequest();
  const nodeType = info.type === undefined || info.type === null || info.type === "" ? "" : String(info.type);
  if (nodeType && nodeType !== "goalNode" && nodeType !== "apexNode") return badRequest();
  const keys = Object.keys(patch);
  // `remove: true` takes the step out of the project (its links fall with it, its sub-steps are
  // detached — what the row's "delete" and "stash" did by sending the whole project back)
  const remove = info.remove === true;
  if (remove ? (keys.length > 0 || !!nodeType) : (!keys.length && !nodeType)) return badRequest();
  const hasStatus = Object.prototype.hasOwnProperty.call(patch, "status");
  const badStatus = () => e.json(400, { error: t(L, "err.badStatus"), code: "bad_request" });
  if (hasStatus && typeof patch.status !== "string") return badStatus();
  // only fields of the canonical shape of a step can be expected (and only the request's own keys)
  const CANONICAL = H.normalizeNodeShapes([{ id: "x", data: {} }])[0].data;
  const expected = {};
  if (info.expected && typeof info.expected === "object" && !Array.isArray(info.expected)) {
    for (const k of Object.keys(info.expected)) {
      if (Object.prototype.hasOwnProperty.call(CANONICAL, k)) expected[k] = info.expected[k];
    }
  }
  // what a level under "edit" may change on its own work: the status, and a collaborator ("work"
  // share) also the plan (Richard 17 Dec 2026) and the name of a step they added themselves (Richard 23 Dec 2026)
  const ownWorkOnly = (lvl, added) => !nodeType && keys.length > 0
    && keys.every((k) => k === "status" || (lvl === "work" && (k === "plannedOn" || (k === "title" && added))));
  const warn = (what, err) => { try { $app.logger().warn("node-update: " + what + " failed", "map", mapId, "error", String(err)); } catch (e2) { /* the log is a bonus */ } };
  // the lock only for somebody who sees the map (checked again inside, on the fresh load)
  try {
    const pre = $app.findRecordById("goalmaps", mapId);
    if (H.mapAccessLevel($app, pre, e.auth.id, e.auth.email()) === "") {
      if (!pre.getBool("is_public")) return e.json(404, { error: t(L, "err.mapNotFound"), code: "map_not_found" });
      return e.json(403, { error: t(L, "err.noWriteAccess"), code: "no_write_access" });
    }
  } catch (err) {
    return e.json(404, { error: t(L, "err.mapNotFound"), code: "map_not_found" });
  }
  // agent runs queued by the save; their webhooks (up to seconds) go out AFTER the lock is released
  let queued = [];
  const out = H.withMapWrite($app, mapId, () => {
    queued = [];
    let map;
    try {
      map = $app.findRecordById("goalmaps", mapId);
    } catch (err) {
      return e.json(404, { error: t(L, "err.mapNotFound"), code: "map_not_found" });
    }
    const email = e.auth.email();
    const isOwner = map.getString("owner") === e.auth.id;
    const level = H.mapAccessLevel($app, map, e.auth.id, email);
    if (level === "") return e.json(403, { error: t(L, "err.noWriteAccess"), code: "no_write_access" });
    const canEditMap = level === "edit";
    const origNodes = H.jsonVal(map, "nodes", []);
    const origEdges = H.jsonVal(map, "edges", []);
    const node = origNodes.find((n) => n && n.id === nodeId && n.type !== "note");
    if (!node) return e.json(404, { error: t(L, "err.nodeNotFound"), code: "node_not_found" });
    const isOrg = map.getString("kind") === "org";
    if (!canEditMap) {
      // no edit level = the scope of /node-status: the status of one's own work, and for a
      // collaborator its plan too; a collaborator also renames or removes a step they ADDED themselves while it is
      // still their work, and removes it only without sub-steps (Richard 23 Dec 2026) — nothing else
      const added = level === "work" && H.stepAddedBy(node, email);
      const renames = !remove && Object.prototype.hasOwnProperty.call(patch, "title");
      // the refusal names the own-added rule only when that rule is what stands in the way: a removal, or a rename
      // with nothing else out of scope (a whole dialog with a name in it keeps the general sentence)
      const ownAddedRule = level === "work" && (remove || (renames && ownWorkOnly(level, true)));
      if (remove ? !added : !ownWorkOnly(level, added)) {
        const which = ownAddedRule ? (remove ? "err.workRemoveOwnAddedOnly" : "err.workRenameOwnAddedOnly") : level === "work" ? "err.workUpdateScope" : "err.noWriteAccess";
        return e.json(403, { error: t(L, which), code: ownAddedRule ? "own_added_only" : "status_only" });
      }
      if (!H.nodeIsMine($app, map.id, node, email)) {
        const which = remove ? "err.workRemoveOwnAddedOnly" : renames ? "err.workRenameOwnAddedOnly" : hasStatus ? "err.nodeStatusOwnOnly" : "err.nodePlanOwnOnly";
        return e.json(403, { error: t(L, which), code: remove || renames ? "own_added_only" : "own_work_only" });
      }
      if (remove && H.hasChildSteps(origNodes, origEdges, node.id)) return e.json(403, { error: t(L, "err.workRemoveHasChildren"), code: "has_children" });
      if (renames && (typeof patch.title !== "string" || !patch.title.trim())) return e.json(400, { error: t(L, "err.titleRequired"), code: "bad_request" });
    } else if (isOrg && !H.smiEditovatOrgStrukturu(e.auth)) {
      // the org chart is edited by an admin or the manager of the structure only — the edit
      // level of the map is not enough (the same refusal as the update hook)
      return e.json(400, { error: t(L, "err.orgManagerOnly"), code: "org_manager_only" });
    }
    const d0 = node.data || {};
    // a status is one of the three; the one exception is the value the step already holds (the
    // step window sends all its fields back — older or imported data must stay editable)
    if (hasStatus && !["todo", "in_progress", "done"].includes(patch.status) && (!canEditMap || patch.status !== d0.status)) return badStatus();
    for (const k of Object.keys(expected)) {
      const now = d0[k] || "";
      if (now !== (expected[k] || "")) {
        return e.json(409, { error: t(L, "err.mapConflict"), code: "expected_mismatch", field: k, current: now });
      }
    }
    const data = canEditMap ? patch : {};
    // only status / plannedOn / the title of an own added step got this far
    if (!canEditMap) keys.forEach((k) => { data[k] = k === "title" ? patch.title.trim().slice(0, 200) : patch[k]; });
    let newNodes = remove
      ? origNodes.filter((n) => !n || n.id !== node.id)
      : origNodes.map((n) => (n.id === node.id
        ? Object.assign({}, n, nodeType ? { type: nodeType } : {}, { data: Object.assign({}, n.data || {}, data) })
        : n));
    const newEdges = remove
      ? origEdges.filter((ed) => !ed || (ed.source !== node.id && ed.target !== node.id))
      : origEdges;
    // mirror of the update hook BEFORE the write: the author of a new automation request is
    // stamped by the server and a request whose automation was just written is dropped
    let satisfied = [];
    if (canEditMap && !remove) {
      try {
        // the canonical shape of the ONE changed step (the hook shapes all of them; the others are
        // what is stored, so there is nothing to stamp or drop on them that was not there before)
        const shaped = newNodes.map((n) => (n.id === node.id ? H.normalizeNodeShapes([n])[0] : n));
        const res = H.satisfyAutomationRequests(origNodes, H.stampAutomationRequesters(origNodes, shaped, email));
        satisfied = res.pending;
        newNodes = res.nodes;
      } catch (err) { warn("aligning the automation requests", err); }
    }
    const saved = H.v1SaveMapData($app, map, newNodes, newEdges, L, false, email, {
      isOwner: canEditMap && isOwner,
      orgAllowed: canEditMap && isOrg ? true : undefined,
      satisfied: satisfied,
      queued: queued,
    });
    if (saved.conflict) {
      // nothing was stored; the next round starts clean
      return H.MAP_RETRY;
    }
    // The shared writer is strict about the WHOLE stored map (see `strict` there), the update hook
    // only refuses new damage. A map already damaged must stay editable the way it was: the
    // client is told to take the old path (code "legacy_save").
    if (saved.error) return e.json(saved.status, { error: saved.error, code: saved.strict ? "legacy_save" : "refused" });
    const stored = H.jsonVal(map, "nodes", []).find((n) => n && n.id === nodeId) || null;
    return { ok: true, updated: map.getString("updated"), node: stored, removed: remove };
  });
  if (out === H.MAP_RETRY) return e.json(409, { error: t(L, "err.mapConflict"), code: "map_conflict" });
  if (out && out.ok === true) {
    H.dispatchQueued($app, queued);
    return e.json(200, Object.assign({ success: true, updated: out.updated, node: out.node }, out.removed ? { removed: true } : {}));
  }
  return out;
}, $apis.requireAuth(), $apis.bodyLimit(1024 * 1024));

// A new step into a project — what the lists outside the map editor (the Tasks page, the phone's
// quick add) used to do by downloading the whole project, adding the step, laying the tree out
// and sending all steps back (frontend/src/lib/mapNodes.js addNodeToMap). Body: { mapId, title,
// parentId: <id of a step> | "auto" (under the main goal) | "" (no parent), data?: { <field>:
// <value> }, style?: "classic" | "compact" | "bands" }.
// The step is built the way the client built it (the same defaults, the parent's colour), the
// tree is laid out by the server's twin of the client's layout (helpers.js layoutTreeServer, held
// equal by tests/layout-parity.js) in the style the client would have used, and the save goes
// through the shared writer as in /node-update above. The "edit" level — and a collaborator ("work" share, Richard
// 17 Dec 2026), whose step is always their own work and carries only H.WORK_ADD_FIELDS (the PATCH of the record stays
// edit only). Answers the stored step and its link; the client re-reads the project for the new positions.
kbRoute("POST", "/node-add", (e) => {
  const H = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const info = e.requestInfo().body || {};
  const mapId = String(info.mapId || "");
  const extra = info.data === undefined || info.data === null ? {} : info.data;
  const badRequest = () => e.json(400, { error: t(L, "err.nodeBadData"), code: "bad_request" });
  if (typeof extra !== "object" || Array.isArray(extra)) return badRequest();
  if (typeof info.title !== "string" || !info.title.trim()) return e.json(400, { error: t(L, "err.titleRequired"), code: "bad_request" });
  if (info.parentId !== undefined && info.parentId !== null && typeof info.parentId !== "string") return badRequest();
  const parentAsked = info.parentId || "";
  if (Object.prototype.hasOwnProperty.call(extra, "status") && !["todo", "in_progress", "done"].includes(extra.status)) {
    return e.json(400, { error: t(L, "err.badStatus"), code: "bad_request" });
  }
  // the client's styles of laying a tree out (frontend/src/lib/alignStyles.js ALIGN_OPTS);
  // without a known one the style a new project gets
  const STYLES = { classic: {}, compact: { stagger: 2 }, bands: { bands: 2 } };
  const layoutOpts = Object.prototype.hasOwnProperty.call(STYLES, info.style) ? STYLES[info.style] : STYLES.compact;
  const warn = (what, err) => { try { $app.logger().warn("node-add: " + what + " failed", "map", mapId, "error", String(err)); } catch (e2) { /* the log is a bonus */ } };
  try {
    const pre = $app.findRecordById("goalmaps", mapId);
    // the lock only for somebody who may add (checked again inside, on the fresh load)
    const preLevel = H.mapAccessLevel($app, pre, e.auth.id, e.auth.email());
    if (preLevel === "" && !pre.getBool("is_public")) return e.json(404, { error: t(L, "err.mapNotFound"), code: "map_not_found" });
    if (preLevel !== "edit" && preLevel !== "work") return e.json(403, { error: t(L, "err.noWriteAccess"), code: "no_write_access" });
  } catch (err) {
    return e.json(404, { error: t(L, "err.mapNotFound"), code: "map_not_found" });
  }
  let queued = [];
  let addCounted = false; // the hourly limit below counted this add (once, also when a save conflict repeats the write)
  const out = H.withMapWrite($app, mapId, () => {
    queued = [];
    let map;
    try {
      map = $app.findRecordById("goalmaps", mapId);
    } catch (err) {
      return e.json(404, { error: t(L, "err.mapNotFound"), code: "map_not_found" });
    }
    const email = e.auth.email();
    const isOwner = map.getString("owner") === e.auth.id;
    const level = H.mapAccessLevel($app, map, e.auth.id, email);
    if (level !== "edit" && level !== "work") return e.json(403, { error: t(L, "err.noWriteAccess"), code: "no_write_access" });
    const isOrg = map.getString("kind") === "org";
    if (isOrg && level !== "edit") return e.json(403, { error: t(L, "err.noWriteAccess"), code: "no_write_access" });
    if (isOrg && !H.smiEditovatOrgStrukturu(e.auth)) return e.json(400, { error: t(L, "err.orgManagerOnly"), code: "org_manager_only" });
    // a collaborator's new step is their own work: no due date, nobody else on it
    const work = level === "work";
    // an empty value sets nothing (Focus's quick add always sends `deadline: ""`) — only a filled field counts
    if (work && Object.keys(extra).some((k) => !H.emptyValue(extra[k]) && (H.WORK_ADD_FIELDS.indexOf(k) < 0 || (k === "owner" && extra.owner !== email)))) {
      return e.json(403, { error: t(L, "err.workAddScope"), code: "work_scope" });
    }
    const allowedExtra = work ? H.pickFields(extra, H.WORK_ADD_FIELDS) : extra;
    const origNodes = H.jsonVal(map, "nodes", []);
    const origEdges = H.jsonVal(map, "edges", []);
    let parentId = parentAsked;
    if (parentId === "auto") {
      const targets = Object.create(null); // a step may be called "constructor"
      origEdges.forEach((ed) => { if (ed) targets[ed.target] = true; });
      const roots = origNodes.filter((n) => n && n.type !== "note" && !targets[n.id]);
      // a collaborator's "auto" is the goal (H.isGoalNode) or, in a project without one, the top — never the first
      // root, which there is somebody's plain step
      const top = work ? (roots.find(H.isGoalNode) || origNodes.find(H.isGoalNode)) : (roots.find((r) => r.type === "apexNode") || roots[0]);
      parentId = top ? top.id : "";
    }
    const parent = parentId ? origNodes.find((n) => n && n.id === parentId && n.type !== "note") : null;
    if (parentId && !parent) return e.json(404, { error: t(L, "err.parentNotFound"), code: "parent_not_found" });
    // a collaborator: under the goal or under their own step, never under somebody else's (H.workParentAllowed);
    // "auto" in a project without a goal (or without any step) makes a step at the top, which is under nobody
    if (work && !(parentAsked === "auto" && !parentId) && !H.workParentAllowed($app, map, parentId, email, origNodes)) return e.json(403, { error: t(L, "err.workAddParent"), code: "work_parent" });
    // and at most KB_WORK_ADD_MAX_PER_HOUR new steps an hour (H.workAddOverLimit) — the last check before the save; an
    // add counted and then not stored gives its count back below
    if (work && !addCounted) {
      const over = H.workAddOverLimit($app, e.auth.id, 1);
      if (over) return e.json(429, { error: t(L, "err.workAddRateLimited", { limit: over }), code: "work_add_rate" });
      addCounted = true;
    }
    let ts = new Date().getTime();
    while (origNodes.some((n) => n && n.id === "node-" + ts) || origEdges.some((ed) => ed && ed.id === "edge-" + ts)) ts++;
    const newId = "node-" + ts;
    const newNode = {
      id: newId,
      type: "goalNode",
      position: { x: 0, y: 0 },
      data: Object.assign({
        title: info.title,
        status: "todo",
        description: "",
        collapsed: false,
        color: (parent && parent.data && parent.data.color) || "",
        nodeType: "normal",
        goalType: "",
        apexText: "",
        deadline: "",
        owner: "",
      }, allowedExtra, { title: info.title }, work ? { owner: email } : {}, work && extra.icon !== undefined ? { icon: H.ikonaUzlu(extra.icon) } : {}), // the title is the checked one, whatever `data` carries
    };
    const newEdge = parentId ? { id: "edge-" + ts, source: parentId, target: newId, type: "deletable" } : null;
    let nodes = origNodes.concat([newNode]);
    const edges = newEdge ? origEdges.concat([newEdge]) : origEdges;
    try {
      const positions = H.layoutTreeServer(nodes, edges, layoutOpts);
      nodes = nodes.map((n) => (n && positions[n.id] ? Object.assign({}, n, { position: positions[n.id] }) : n));
    } catch (err) {
      // nothing is stored without its place on the map: the old path lays the tree out itself
      warn("laying the tree out", err);
      return e.json(400, { error: t(L, "err.nodeBadData"), code: "legacy_save" });
    }
    // mirror of the update hook BEFORE the write (see /node-update)
    let satisfied = [];
    try {
      const shaped = nodes.map((n) => (n.id === newId ? H.normalizeNodeShapes([n])[0] : n));
      const res = H.satisfyAutomationRequests(origNodes, H.stampAutomationRequesters(origNodes, shaped, email));
      satisfied = res.pending;
      nodes = res.nodes;
    } catch (err) { warn("aligning the automation requests", err); }
    const saved = H.v1SaveMapData($app, map, nodes, edges, L, false, email, {
      isOwner: isOwner,
      orgAllowed: isOrg ? true : undefined,
      satisfied: satisfied,
      queued: queued,
    });
    if (saved.conflict) return H.MAP_RETRY;
    if (saved.error) return e.json(saved.status, { error: saved.error, code: saved.strict ? "legacy_save" : "refused" });
    const stored = H.jsonVal(map, "nodes", []).find((n) => n && n.id === newId) || null;
    const link = newEdge ? (H.jsonVal(map, "edges", []).find((ed) => ed && ed.id === newEdge.id) || null) : null;
    return { ok: true, updated: map.getString("updated"), nodeId: newId, node: stored, edge: link };
  });
  // counted, not stored (the layout or the save refused it, a repeat after a conflict was refused, the conflicts ran out)
  if (addCounted && !(out && out.ok === true)) H.workAddGiveBack($app, e.auth.id, 1);
  if (out === H.MAP_RETRY) return e.json(409, { error: t(L, "err.mapConflict"), code: "map_conflict" });
  if (out && out.ok === true) {
    H.dispatchQueued($app, queued);
    return e.json(200, { success: true, updated: out.updated, nodeId: out.nodeId, node: out.node, edge: out.edge });
  }
  return out;
}, $apis.requireAuth(), $apis.bodyLimit(1024 * 1024));

// Žádost o změnu termínu úkolu na uzlu (Richard 7. 8. 2026). Akce:
// `request` — řešitel/spolupracovník/editor navrhne datum + důvod → notifikace
//   zadavateli (razítko žadatele drží server, viz stampDeadlineRequesters);
// `decline` — jen zadavatel (assignedBy, fallback vlastník) nebo vlastník mapy;
//   žádost se shodí a žadateli odejde zamítnutí;
// `cancel` — žadatel svou žádost stáhne (bez notifikace).
// SCHVÁLENÍ tu záměrně NENÍ: zadavatel prostě změní termín (kteroukoli
// zapisovací cestou) a satisfyDeadlineRequests žádost uzavře + oznámí.
kbRoute("POST", "/deadline-requests", (e) => {
  const { jsonVal, v1SaveMapData, notify, mapAccessLevel, nodeIsMine } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const info = e.requestInfo().body || {};
  const action = String(info.action || "request");
  // one row action on a map at a time, on a fresh load, repeated when refused (S3-01, helpers.withMapWrite)
  const HW = require(`${__hooks}/helpers.js`);
  // the lock only for somebody who sees the map (checked again inside, on the fresh load)
  try {
    const pre = $app.findRecordById("goalmaps", String(info.mapId || ""));
    if (mapAccessLevel($app, pre, e.auth.id, e.auth.email()) === "") {
      // 403 told a stranger that the private project exists (S4-06, Richard 17 Nov 2026); a public
      // project is no secret — there the answer stays "no write access"
      if (!pre.getBool("is_public")) return e.json(404, { error: t(L, "err.mapNotFound") });
      return e.json(403, { error: t(L, "err.noWriteAccess") });
    }
  } catch (err) {
    return e.json(404, { error: t(L, "err.mapNotFound") });
  }
  const out = HW.withMapWrite($app, String(info.mapId || ""), () => {
  let map;
  try {
    map = $app.findRecordById("goalmaps", String(info.mapId || ""));
  } catch (err) {
    return e.json(404, { error: t(L, "err.mapNotFound") });
  }
  const email = e.auth.email();
  const isOwner = map.getString("owner") === e.auth.id;
  const level = mapAccessLevel($app, map, e.auth.id, email); // map_shares + team_access, bez is_public
  // úrovně se vztahem k práci: work/edit (jmenovitě), tým s editací, vlastník —
  // ti žádají kdekoli. ČTENÁŘ (jmenovitý i org-wide) navíc JEN u uzlu se SVOU
  // prací (garant/řešitel) — právo plyne z práce (Richard 21. 8. 2026): kdo
  // práci dostal, musí umět říct, že termín nestíhá. Cizí uzly čtenáři dál
  // nežádají (původní spam argument platí). Veřejná mapa tudy nezapisuje.
  const hasAccess = ["work", "edit"].includes(level);
  const canSee = level !== "";
  if (!canSee) return e.json(403, { error: t(L, "err.noWriteAccess") });
  const origNodes = jsonVal(map, "nodes", []);
  const origEdges = jsonVal(map, "edges", []);
  const node = origNodes.find((n) => n.id === String(info.nodeId || "") && n.type !== "note");
  if (!node) return e.json(404, { error: t(L, "err.nodeNotFound") });
  if (!hasAccess && !nodeIsMine($app, map.id, node, email)) {
    return e.json(403, { error: t(L, "err.deadlineRequestOwnWorkOnly") });
  }
  const d = node.data || {};
  const assigner = d.assignedBy || map.getString("owner_email");
  const requester = d.deadlineChangeRequestedBy || "";

  const saveNodes = (patch) => {
    const newNodes = origNodes.map((n) => (n.id === node.id
      ? Object.assign({}, n, { data: Object.assign({}, n.data || {}, patch) })
      : n));
    return v1SaveMapData($app, map, newNodes, origEdges, L, false, email, { isOwner: isOwner });
  };

  if (action === "request") {
    if (!d.deadline) return e.json(400, { error: t(L, "err.deadlineRequestNeedsDeadline") });
    // běžící žádost jiného žadatele se nepřepisuje — razítko by dál mluvilo za něj
    if (d.deadlineChangeWanted && requester && requester !== email) {
      return e.json(409, { error: t(L, "err.deadlineRequestPending") });
    }
    const date = String(info.date || "");
    const HD = require(`${__hooks}/helpers.js`);
    if (!HD.isRealDay(date)) return e.json(400, { error: HD.badDayError(L, date) });
    // the current deadline: changing the deadline could never satisfy it (satisfyDeadlineRequests) and it would
    // block other requesters with 409 — refused like the assistant's request_deadline_change
    if (date === String(d.deadline)) return e.json(400, { error: t(L, "err.deadlineRequestSameDate", { date: date }) });
    const note = String(info.note || "").slice(0, 500);
    // razítko žadatele doplní stampDeadlineRequesters uvnitř v1SaveMapData
    const saved = saveNodes({ deadlineChangeWanted: date, deadlineChangeNote: note });
    if (saved.conflict) return HW.MAP_RETRY;
    if (saved.error) return e.json(saved.status, { error: saved.error });
    return e.json(200, { success: true, updated: map.getString("updated") });
  }

  if (action === "decline") {
    if (!isOwner && email !== assigner) {
      return e.json(403, { error: t(L, "err.deadlineRequestAssignerOnly") });
    }
    if (!d.deadlineChangeWanted) return e.json(400, { error: t(L, "err.deadlineRequestNone") });
    const saved = saveNodes({ deadlineChangeWanted: "", deadlineChangeNote: "" });
    if (saved.conflict) return HW.MAP_RETRY;
    if (saved.error) return e.json(saved.status, { error: saved.error });
    if (requester && requester !== email) {
      try {
        notify($app, {
          email: requester,
          actorEmail: email,
          type: "deadline_request_resolved",
          mapId: map.id,
          nodeId: node.id,
          textKey: "notify.deadlineRequestDeclined",
          params: { actor: email, title: d.title || "", date: d.deadline || "" },
        });
      } catch (err) {
        try { $app.logger().warn("deadline-requests: notifikace zamítnutí selhala", "error", String(err)); } catch (e2) { /* log je bonus */ }
      }
    }
    return e.json(200, { success: true, updated: map.getString("updated") });
  }

  if (action === "cancel") {
    if (email !== requester) return e.json(403, { error: t(L, "err.deadlineRequestRequesterOnly") });
    const saved = saveNodes({ deadlineChangeWanted: "", deadlineChangeNote: "" });
    if (saved.conflict) return HW.MAP_RETRY;
    if (saved.error) return e.json(saved.status, { error: saved.error });
    return e.json(200, { success: true, updated: map.getString("updated") });
  }

  return e.json(400, { error: t(L, "err.unknownAction") });
  });
  if (out === HW.MAP_RETRY) return e.json(409, { error: t(L, "err.mapConflict") });
  return out;
}, $apis.requireAuth());

// veřejné mapy — věrná replika Base44 funkce getPublicMap (bez přihlášení)
kbRoute("POST", "/public-maps", (e) => {
  const { jsonVal, publicMapDto } = require(`${__hooks}/helpers.js`);
  const { t, requestLang } = require(`${__hooks}/i18n.js`);
  const L = requestLang(e); // public endpoint without a sign-in → the browser's Accept-Language decides

  // jednoduchý rate-limit (endpoint je bez přihlášení): 30 požadavků/min/IP
  const ip = e.realIP();
  const win = Math.floor(Date.now() / 60000);
  const store = $app.store();
  const entry = store.get("pubmaps:" + ip);
  const count = entry && entry.win === win ? entry.count + 1 : 1;
  store.set("pubmaps:" + ip, { win: win, count: count });
  if (count > 30) {
    return e.json(429, { error: t(L, "err.tooManyRequests") });
  }

  const info = e.requestInfo().body || {};
  if (info.mapId) {
    let map;
    try {
      map = $app.findRecordById("goalmaps", info.mapId);
    } catch (err) {
      return e.json(404, { error: t(L, "err.mapNotFound") });
    }
    if (!map.getBool("is_public")) {
      return e.json(403, { error: t(L, "err.mapNotPublic") });
    }
    // sanitizovaný DTO: veřejně jde ven obsah mapy, NIKDY e-maily lidí
    return e.json(200, { map: publicMapDto(map) });
  }
  // ⚠️ Seznam jen PŘIHLÁŠENÉMU. Veřejná mapa má být dostupná ODKAZEM, který
  // majitel někomu pošle — ne k nalezení kýmkoli. Galerie z nepřihlášené titulky
  // zmizela (rozhodnutí 6. 8. 2026), jenže server ji vydával dál: anonymní
  // POST /api/kb/public-maps vrátil id a názvy všech veřejných map instance
  // a s tím id šel stáhnout celý obsah. Politika ve frontendu není politika.
  // (Nález kontrolního panelu 6. 8. 2026; předchozí test to dokonce zafixoval
  // jako správné chování.)
  if (!e.auth) {
    return e.json(400, { error: t(L, "err.mapIdRequired") });
  }
  // seznam jen s metadaty — plný obsah mapy se veřejně vydává jen po jedné (mapId)
  const maps = $app.findRecordsByFilter("goalmaps", "is_public = true", "-updated", 200, 0);
  return e.json(200, {
    maps: maps.map((m) => ({
      id: m.id,
      title: m.getString("title"),
      node_count: jsonVal(m, "nodes", []).length,
      updated_date: m.getString("updated"),
    })),
  });
});

// pozvání uživatele adminem (Base44 users.inviteUser) — lokálně bez SMTP:
// vytvoří účet s dočasným heslem, které se adminovi vrátí k předání
// ---------- nastavení AI (administrace) ----------
// Kolekce ai_settings je zamčená — token nikdy neopouští server, admin UI
// dostane jen token_set. Prázdný provider v DB = fallback na .env.

kbRoute("GET", "/ai-settings", (e) => {
  const { jeAdmin } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (!jeAdmin(e.auth)) {
    return e.json(403, { error: t(L, "err.aiSettingsAdminOnly") });
  }
  const { aiConfig, env } = require(`${__hooks}/helpers.js`);
  // hostovaná instance: AI nastavuje provozovatel (do 14. 10. 2026 to hlídal JEN frontend — admin zákazníka
  // mohl přes REST přesměrovat rádce i souhrny a GET mu vracel adresu provozovatele); vlastní model má /ai-vlastni
  if (env("HOSTED") === "1") return e.json(403, { error: t(L, "err.aiSettingsHosted") });
  const cfg = aiConfig($app);
  return e.json(200, {
    provider: cfg.provider,
    url: cfg.url,
    model: cfg.model,
    transcribe_url: cfg.transcribeUrl,
    transcribe_model: cfg.transcribeModel,
    token_set: !!cfg.token,
    source: cfg.source,
    // obrázky v asistentovi (30. 9. 2026); vision_env = nastavil provozovatel přes KB_VISION_* (Administrace je nemění)
    vision_enabled: !!cfg.visionEnabled,
    vision_model: cfg.visionModel || "",
    vision_ok: !!cfg.visionOk,
    vision_env: ["ollama", "openai"].includes(String(env("VISION_PROVIDER") || "").toLowerCase()),
  });
}, $apis.requireAuth());

kbRoute("POST", "/ai-settings", (e) => {
  const { jeAdmin } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (!jeAdmin(e.auth)) {
    return e.json(403, { error: t(L, "err.aiSettingsAdminOnly") });
  }
  const { aiHostBlocked, env, puvodUrl } = require(`${__hooks}/helpers.js`);
  if (env("HOSTED") === "1") return e.json(403, { error: t(L, "err.aiSettingsHosted") });
  const info = e.requestInfo().body || {};
  const provider = String(info.provider || "none").toLowerCase();
  if (!["none", "ollama", "api", "custom", "openai"].includes(provider)) {
    return e.json(400, { error: t(L, "err.unknownProvider") });
  }
  // Uloženou adresu volá i cron sumářů a generování map — kdyby prošla privátní,
  // stačilo by ji uložit a číst návratové stavy jinudy než přes test připojení.
  const wantUrl = String(info.url || "").trim();
  const wantTranscribe = String(info.transcribe_url || "").trim();
  if (provider !== "none" && (aiHostBlocked(wantUrl) || (wantTranscribe && aiHostBlocked(wantTranscribe)))) {
    return e.json(400, { error: t(L, "err.aiHostPrivate") });
  }
  let rec;
  let isNew = false;
  try {
    rec = $app.findFirstRecordByFilter("ai_settings", "id != ''");
  } catch (err) {
    rec = new Record($app.findCollectionByNameOrId("ai_settings"));
    isNew = true;
  }
  // otisk toho, na čem čtení obrázků závisí — změna = obrázky se musí znovu otestovat (30. 9. 2026)
  const otiskObrazku = () => [rec.getString("provider"), rec.getString("url"), rec.getString("model"), rec.getString("token"), rec.getString("vision_model"), rec.getBool("vision_enabled")].join("|");
  const predtim = isNew ? "" : otiskObrazku();
  rec.set("provider", provider);
  rec.set("url", String(info.url || "").trim());
  rec.set("model", String(info.model || "").trim());
  rec.set("transcribe_url", String(info.transcribe_url || "").trim());
  rec.set("transcribe_model", String(info.transcribe_model || "").trim());
  if (info.vision_enabled !== undefined) rec.set("vision_enabled", !!info.vision_enabled);
  if (info.vision_model !== undefined) rec.set("vision_model", String(info.vision_model || "").trim().slice(0, 120));
  // token: prázdný v požadavku = ponechat stávající (admin ho nemusí přepisovat)
  if (info.clear_token) {
    rec.set("token", "");
  } else if (info.token) {
    rec.set("token", String(info.token).trim());
  } else if (isNew && puvodUrl(rec.getString("url")) && puvodUrl(rec.getString("url")) === puvodUrl(env("AI_URL"))) {
    // první uložení: převzít token z .env — prohlížeč ho nikdy nedostane, takže by se jinak konfigurací
    // z administrace ztratil. JEN když adresa zůstává u téže služby: s cizí adresou by token z .env
    // odešel na cizí server (nález 14. 10. 2026).
    rec.set("token", env("AI_TOKEN") || "");
  }
  const zmenaObrazku = otiskObrazku() !== predtim;
  if (zmenaObrazku) rec.set("vision_ok", false);
  $app.save(rec);
  $app.store().remove("aiModesCache"); // ať se tarifní módy přenačtou hned
  // obrázky zapnuté a nastavení se změnilo → rovnou otestovat (model bez vidění by si přepis vymyslel)
  const out = { success: true, provider: provider, token_set: !!rec.getString("token"), vision_ok: rec.getBool("vision_ok") };
  if (zmenaObrazku && rec.getBool("vision_enabled")) {
    const { otestujObrazek } = require(`${__hooks}/chat.js`);
    const v = otestujObrazek($app, L);
    rec.set("vision_ok", !!v.ok);
    $app.save(rec);
    out.vision_ok = !!v.ok;
    out.vision_message = v.ok ? t(L, "err.visionTestOk", { model: v.model })
      : v.duvod === "nastaveni" ? t(L, "err.visionTestSettings")
      : v.duvod === "chyba" ? t(L, "err.visionTestError", { text: v.text || "?" })
      : t(L, "err.visionTestFail", { model: v.model, text: v.text || "—" });
  }
  return e.json(200, out);
}, $apis.requireAuth());

// ---------- vlastní model zákazníka (hostovaná instance, 14. 10. 2026) ----------
// Zákazník cloudu si asistenta přepne na VLASTNÍ OpenAI-kompatibilní službu (domácí GPU za tunelem, vlastní
// server, cizí poskytovatel). Jen hostovaná instance (self-host má plnou dlaždici AI) a jen správce.
// Klíč: nikdy do prohlížeče (token_set), v DB šifrovaný klíčem instance, odchází JEN na uloženou adresu.
// Privátní/LAN/Tailscale adresy odmítá aiHostBlocked (sdílený box = sousedé) — zákazník potřebuje veřejnou adresu.
kbRoute("GET", "/ai-vlastni", (e) => {
  const { jeAdmin, env, vlastniAiDto } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  if (env("HOSTED") !== "1") return e.json(404, { error: "Not found." });
  if (!jeAdmin(e.auth)) return e.json(403, { error: t(userLang(e.auth), "err.aiSettingsAdminOnly") });
  return e.json(200, vlastniAiDto($app));
}, $apis.requireAuth());

kbRoute("POST", "/ai-vlastni", (e) => {
  const H = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (H.env("HOSTED") !== "1") return e.json(404, { error: "Not found." });
  if (!H.jeAdmin(e.auth)) return e.json(403, { error: t(L, "err.aiSettingsAdminOnly") });
  const info = e.requestInfo().body || {};
  const enabled = !!info.enabled;
  const url = String(info.url || "").trim().slice(0, 500);
  const model = String(info.model || "").trim().slice(0, 120);
  const extraRaw = info.extra === undefined ? undefined : String(info.extra || "").trim().slice(0, 2000);
  if (extraRaw && !H.extraJson(extraRaw)) return e.json(400, { error: t(L, "err.aiVlastniExtra") });
  if (extraRaw && H.extraZakazane(H.extraJson(extraRaw))) return e.json(400, { error: t(L, "err.aiVlastniExtraKeys") });
  if (enabled || url) {
    if (!/^https?:\/\/\S+$/i.test(url)) return e.json(400, { error: t(L, "err.aiVlastniUrl") });
    // uloženou adresu volá každý tah chatu — privátní cíl nesmí ani do DB (jinak skener sítě boxu)
    if (H.aiHostBlocked(url)) return e.json(400, { error: t(L, "err.aiHostPrivate") });
  }
  if (enabled && !model) return e.json(400, { error: t(L, "err.openaiModelMissing") });
  if ((enabled || info.token) && !H.sifrovaciKlic()) return e.json(400, { error: t(L, "err.aiVlastniNoKey") });
  let rec = H.vlastniAiZaznam($app);
  if (!rec) rec = new Record($app.findCollectionByNameOrId("ai_vlastni"));
  const stareUrl = rec.getString("url");
  rec.set("url", url);
  rec.set("model", model);
  if (extraRaw !== undefined) rec.set("extra", extraRaw);
  // klíč: prázdný v požadavku = ponechat (správce ho nemusí přepisovat); clear_token = smazat;
  // adresa jinam (jiný původ) bez nového klíče = starý klíč SMAZAT — klíč patří k adrese, na cizí nesmí odejít
  if (info.clear_token) rec.set("token_enc", "");
  else if (info.token) rec.set("token_enc", H.sifrujTajemstvi(String(info.token).trim().slice(0, 500)));
  else if (stareUrl && H.puvodUrl(stareUrl) !== H.puvodUrl(url)) rec.set("token_enc", "");
  // „ověřeno“ se neruší ručně: DTO porovná tested_otisk s uloženou dvojicí adresa|model (test před uložením tak platí)
  rec.set("enabled", enabled);
  $app.save(rec);
  $app.store().remove("aiModesCache");
  return e.json(200, Object.assign({ success: true }, H.vlastniAiDto($app)));
}, $apis.requireAuth());

// test připojení k vlastnímu modelu — hodnoty z formuláře (neuložené); prázdný klíč = uložený, ale JEN pro
// adresu téhož původu jako uložená (jinak by test vynášel klíč na cizí adresu)
kbRoute("POST", "/ai-vlastni/test", (e) => {
  const H = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (H.env("HOSTED") !== "1") return e.json(404, { error: "Not found." });
  if (!H.jeAdmin(e.auth)) return e.json(403, { error: t(L, "err.aiSettingsAdminOnly") });
  const info = e.requestInfo().body || {};
  const rec = H.vlastniAiZaznam($app);
  const url = String(info.url || "").trim() || (rec ? rec.getString("url") : "");
  const model = String(info.model || "").trim() || (rec ? rec.getString("model") : "");
  if (!url) return e.json(200, { ok: false, message: t(L, "err.missingUrl") });
  if (!/^https?:\/\/\S+$/i.test(url)) return e.json(200, { ok: false, message: t(L, "err.aiVlastniUrl") });
  if (H.aiHostBlocked(url)) return e.json(200, { ok: false, message: t(L, "err.aiHostPrivate") });
  if (!model) return e.json(200, { ok: false, message: t(L, "err.openaiModelMissing") });
  const ulozenyKlic = rec && H.puvodUrl(url) && H.puvodUrl(url) === H.puvodUrl(rec.getString("url")) ? H.odsifrujTajemstvi(rec.getString("token_enc")) : "";
  const token = String(info.token || "").trim() || ulozenyKlic;
  const extra = H.extraJson(info.extra !== undefined ? info.extra : (rec ? rec.getString("extra") : "")) || {};
  if (H.extraZakazane(extra)) return e.json(200, { ok: false, message: t(L, "err.aiVlastniExtraKeys") });
  const { openaiBase } = require(`${__hooks}/llm.js`);
  const base = openaiBase(url);
  const hlavicky = Object.assign({ "Content-Type": "application/json" }, token ? { "Authorization": "Bearer " + token } : {});
  try {
    const res = $http.send({ url: base + "/models", method: "GET", headers: hlavicky, timeout: 8 });
    if (res.statusCode === 401 || res.statusCode === 403) return e.json(200, { ok: false, message: t(L, "err.serviceInvalidToken") });
    const ids = res.statusCode === 200 && res.json && Array.isArray(res.json.data) ? res.json.data.map((m) => String(m.id || "")) : [];
    if (ids.length && ids.indexOf(model) === -1) return e.json(200, { ok: false, message: t(L, "err.openaiModelNotFound", { model: model, count: ids.length }) });
    // skutečný chat (to, co produkt používá); bohaté tělo s poli navíc, po HTTP 400 jednou holé (rodina „OpenAI-kompatibilní“)
    const zpravy = [{ role: "user", content: "ping" }];
    let zk = $http.send({ url: base + "/chat/completions", method: "POST", headers: hlavicky, timeout: 20,
      body: JSON.stringify(Object.assign({ model: model, messages: zpravy, stream: false, max_tokens: 5 }, extra)) });
    if (zk.statusCode === 400) {
      zk = $http.send({ url: base + "/chat/completions", method: "POST", headers: hlavicky, timeout: 20,
        body: JSON.stringify({ model: model, messages: zpravy, stream: false, max_completion_tokens: 5 }) });
    }
    if (zk.statusCode === 401 || zk.statusCode === 403) return e.json(200, { ok: false, message: t(L, "err.serviceInvalidToken") });
    if (zk.statusCode < 200 || zk.statusCode >= 300) return e.json(200, { ok: false, message: t(L, "err.serviceHttp", { status: zk.statusCode }) });
    // úspěch → zapsat otisk otestované dvojice adresa|model (i když se liší od uložené: správce obvykle testuje
    // PŘED uložením — po Uložit se otisk shoduje a „ověřeno“ drží); bez záznamu založit VYPNUTÝ záznam (bez klíče)
    const kdy = new Date().toISOString().replace("T", " ").slice(0, 19) + "Z";
    const cil = rec || new Record($app.findCollectionByNameOrId("ai_vlastni"));
    if (!rec) { cil.set("enabled", false); cil.set("url", url); cil.set("model", model); }
    cil.set("tested_otisk", H.vlastniOtisk(url, model)); cil.set("tested_at", kdy);
    $app.save(cil);
    return e.json(200, { ok: true, tested_at: kdy, message: t(L, "err.openaiOkModel", { model: model }) });
  } catch (err) {
    return e.json(200, { ok: false, message: t(L, "err.testConnectFailed") });
  }
}, $apis.requireAuth());

// Výchozí skin instance (kolekce instance_settings, jediný záznam). Platí pro
// uživatele bez vlastní volby; do frontendu jde přes veřejný GET /config.
// Na rozdíl od users hooku (tichá sanitizace) tady chybu VRACÍME — admin má
// vidět, PROČ jeho skin neprošel.
kbRoute("GET", "/instance-skin", (e) => {
  const { jeAdmin } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  if (!jeAdmin(e.auth)) {
    return e.json(403, { error: t(userLang(e.auth), "err.instanceSkinAdminOnly") });
  }
  let skin = null;
  let builtinId = "";
  try {
    const rec = $app.findFirstRecordByFilter("instance_settings", "id != ''");
    const raw = rec.getString("skin");
    if (raw) skin = JSON.parse(raw);
    builtinId = rec.getString("builtin_id");
  } catch (err) { /* žádný záznam = žádný default */ }
  return e.json(200, { skin: skin, builtin_id: builtinId });
}, $apis.requireAuth());

kbRoute("POST", "/instance-skin", (e) => {
  const { jeAdmin } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (!jeAdmin(e.auth)) {
    return e.json(403, { error: t(L, "err.instanceSkinAdminOnly") });
  }
  const { validateSkin, KNOWN_SKIN_IDS } = require(`${__hooks}/skinValidator.js`);
  const body = e.requestInfo().body || {};
  let cleanSkin = null;
  if (body.skin !== null && body.skin !== undefined) {
    const res = validateSkin(body.skin);
    if (!res.ok) {
      return e.json(400, { error: t(L, "err.invalidSkin", { reason: res.errors.join(", ") }) });
    }
    cleanSkin = res.clean;
  }
  // marker původu: id vestavěného, prázdné = vlastní JSON. Bez markeru by se
  // custom skin pojmenovaný jako vestavěný v admin UI tiše přepsal (checkup).
  let builtinId = String(body.builtin_id || "");
  if (!cleanSkin || builtinId === "custom" || !KNOWN_SKIN_IDS.includes(builtinId)) builtinId = "";
  let rec;
  try {
    rec = $app.findFirstRecordByFilter("instance_settings", "id != ''");
  } catch (err) {
    rec = new Record($app.findCollectionByNameOrId("instance_settings"));
  }
  rec.set("skin", cleanSkin);   // null = default smazán
  rec.set("builtin_id", builtinId);
  $app.save(rec);
  return e.json(200, { success: true, skin: cleanSkin, builtin_id: builtinId });
}, $apis.requireAuth());

// ---------- fakturační údaje + objednávka členství (Richard 8. 8. 2026) ----------
// Údaje se NEVYŽADUJÍ při registraci zkušebky (musí zůstat krátká) — povinné
// jsou až při objednávce. Bydlí v instance_settings.billing, čtou/píší je jen
// admini (IČO a adresa nejsou pro členy ani pro veřejný /config).
// ⚠️ Sdílená logika je v helpers.js (require v handleru) — handlery běží každý
// ve vlastním goja VM a funkce z těla tohohle souboru NEVIDÍ (ReferenceError).

kbRoute("GET", "/billing", (e) => {
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const { billingNacti, billingKompletni, jeAdmin } = require(`${__hooks}/helpers.js`);
  if (!jeAdmin(e.auth)) {
    return e.json(403, { error: t(userLang(e.auth), "err.billingAdminOnly") });
  }
  const billing = billingNacti($app);
  return e.json(200, { billing: billing, complete: billingKompletni(billing) });
}, $apis.requireAuth());

kbRoute("POST", "/billing", (e) => {
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const { billingKompletni, jeAdmin } = require(`${__hooks}/helpers.js`);
  if (!jeAdmin(e.auth)) {
    return e.json(403, { error: t(userLang(e.auth), "err.billingAdminOnly") });
  }
  const L = userLang(e.auth);
  const body = e.requestInfo().body || {};
  // whitelist + stropy délek — do JSONu se NIKDY neukládá celé body
  const POLE = { company: 200, ico: 20, dic: 20, street: 120, city: 120, zip: 12, email: 120 };
  const cisty = {};
  for (const k in POLE) {
    const v = String(body[k] === undefined || body[k] === null ? "" : body[k]).trim();
    if (v) cisty[k] = v.slice(0, POLE[k]);
  }
  if (cisty.email && !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(cisty.email)) {
    return e.json(400, { error: t(L, "err.billingEmailInvalid") });
  }
  let rec;
  try {
    rec = $app.findFirstRecordByFilter("instance_settings", "id != ''");
  } catch (err) {
    rec = new Record($app.findCollectionByNameOrId("instance_settings"));
  }
  rec.set("billing", Object.keys(cisty).length ? cisty : null);
  $app.save(rec);
  return e.json(200, { success: true, billing: cisty, complete: billingKompletni(cisty) });
}, $apis.requireAuth());

kbRoute("POST", "/order-transfer", (e) => {
  const { jeAdmin } = require(`${__hooks}/helpers.js`);
  // Objednávka členství PŘEVODEM — jen ROČNÍ tarify (rozhodnutí Richarda
  // 8. 8. 2026: měsíční se převodem nehlídají, karta ano). Objednávka letí
  // na AI bránu (/v1/orders) pod zákaznickým tokenem — tudy instance k
  // provozovateli už mluví, žádný nový kanál se neotvírá.
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (!jeAdmin(e.auth)) {
    return e.json(403, { error: t(L, "err.billingAdminOnly") });
  }
  const body = e.requestInfo().body || {};
  const tier = String(body.tier || "");
  // Jen hosting (cloud-lite). Tarif ai-solo odstraněn 15. 8. 2026 — self-host
  // si u nás AI nekupuje (rozhodnutí Richarda: neprodávat, ne schovávat).
  if (tier !== "cloud-lite" || String(body.period || "") !== "year") {
    return e.json(400, { error: t(L, "err.orderTierInvalid") });
  }
  const { aiConfig, billingNacti, billingKompletni } = require(`${__hooks}/helpers.js`);
  const billing = billingNacti($app);
  if (!billingKompletni(billing)) {
    return e.json(400, { error: t(L, "err.billingRequired"), code: "billing_required" });
  }
  const cfg = aiConfig($app);
  const ordersUrl = String(cfg.url || "").replace(/\/v1\/advisor\/?$/, "/v1/orders");
  if (cfg.provider !== "api" || !ordersUrl.endsWith("/v1/orders") || !cfg.token) {
    // custom/ollama provider nemá naši bránu — objednávka se sjednává mailem
    return e.json(503, { error: t(L, "err.orderUnavailable") });
  }
  try {
    const res = $http.send({
      url: ordersUrl, method: "POST",
      body: JSON.stringify({ tier: tier, period: "year", billing: billing }),
      headers: { "Content-Type": "application/json", "X-KB-Token": cfg.token },
      timeout: 20,
    });
    if (res.statusCode < 200 || res.statusCode >= 300) {
      return e.json(502, { error: t(L, "err.orderFailed") });
    }
    return e.json(200, { success: true, order: res.json });
  } catch (err) {
    return e.json(502, { error: t(L, "err.orderFailed") });
  }
}, $apis.requireAuth());

// Vlastní doména hostované instance (KB Cloud Pro / AI Agent) — jen správce. Instance
// sama nic nepřepíná: ukáže záznamy, předkontroluje DNS a žádost pošle na bránu
// provozovatele (stejný kanál jako objednávky převodem). Logika ve vlastniDomena.js.
kbRoute("GET", "/custom-domain", (e) => {
  const { jeAdmin } = require(`${__hooks}/helpers.js`);
  if (!jeAdmin(e.auth)) return e.json(403, { error_code: "admin_only" });
  const V = require(`${__hooks}/vlastniDomena.js`);
  if (!V.dostupna()) return e.json(200, { available: false });
  return e.json(200, V.stav());
}, $apis.requireAuth());

kbRoute("POST", "/custom-domain/records", (e) => {
  const { jeAdmin } = require(`${__hooks}/helpers.js`);
  if (!jeAdmin(e.auth)) return e.json(403, { error_code: "admin_only" });
  const V = require(`${__hooks}/vlastniDomena.js`);
  if (!V.dostupna()) return e.json(404, { error_code: "unavailable" });
  const d = V.normalizuj((e.requestInfo().body || {}).domain);
  if (!d) return e.json(400, { error_code: "bad_domain" });
  return e.json(200, { domain: d, apex: V.jeApex(d), records: V.zaznamy(d) });
}, $apis.requireAuth());

kbRoute("POST", "/custom-domain/check", (e) => {
  const { jeAdmin } = require(`${__hooks}/helpers.js`);
  if (!jeAdmin(e.auth)) return e.json(403, { error_code: "admin_only" });
  const V = require(`${__hooks}/vlastniDomena.js`);
  if (!V.dostupna()) return e.json(404, { error_code: "unavailable" });
  const d = V.normalizuj((e.requestInfo().body || {}).domain);
  if (!d) return e.json(400, { error_code: "bad_domain" });
  if (!V.brzda()) return e.json(429, { error_code: "too_often" });
  const checks = V.kontrola(d);
  if (!checks.every((c) => c.ok)) return e.json(200, { domain: d, checks: checks, requested: false });
  // DNS sedí → žádost na bránu; přepnutí udělá centrála (ověří DNS znovu, sama)
  const r = V.brana("POST", { action: "set", domain: d });
  if (r.status === 409) return e.json(409, { error_code: "busy", request: (r.json.detail || {}).request || null });
  if (r.status < 200 || r.status >= 300) return e.json(502, { error_code: "gateway_error", checks: checks });
  return e.json(200, { domain: d, checks: checks, requested: true, request: r.json.request || null });
}, $apis.requireAuth());

kbRoute("POST", "/custom-domain/remove", (e) => {
  const { jeAdmin } = require(`${__hooks}/helpers.js`);
  if (!jeAdmin(e.auth)) return e.json(403, { error_code: "admin_only" });
  const V = require(`${__hooks}/vlastniDomena.js`);
  if (!V.dostupna()) return e.json(404, { error_code: "unavailable" });
  if (!V.brzda()) return e.json(429, { error_code: "too_often" });
  const r = V.brana("POST", { action: "remove", domain: String($os.getenv("KB_CUSTOM_DOMAIN") || "") });
  if (r.status === 409) return e.json(409, { error_code: "busy", request: (r.json.detail || {}).request || null });
  if (r.status < 200 || r.status >= 300) return e.json(502, { error_code: "gateway_error" });
  return e.json(200, { requested: true, request: r.json.request || null });
}, $apis.requireAuth());

// test připojení — bere hodnoty z formuláře (neuložené), prázdný token = uložený
kbRoute("POST", "/ai-test", (e) => {
  const { jeAdmin } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (!jeAdmin(e.auth)) {
    return e.json(403, { error: t(L, "err.aiSettingsAdminOnly") });
  }
  const { aiConfig, aiHostBlocked, env, puvodUrl } = require(`${__hooks}/helpers.js`);
  if (env("HOSTED") === "1") return e.json(403, { error: t(L, "err.aiSettingsHosted") });
  const saved = aiConfig($app);
  const info = e.requestInfo().body || {};
  // „Otestovat obrázek“ (30. 9. 2026): jen ULOŽENÉ nastavení, výsledek se zapíše (zapne/vypne obrázky v asistentovi)
  if (String(info.mode || "") === "vision") {
    const { otestujObrazek } = require(`${__hooks}/chat.js`);
    const v = otestujObrazek($app, L);
    try {
      const rec = $app.findFirstRecordByFilter("ai_settings", "id != ''");
      rec.set("vision_ok", !!v.ok);
      $app.save(rec);
    } catch (err) { /* bez záznamu není co zapisovat — v.duvod = nastaveni */ }
    return e.json(200, { ok: !!v.ok, vision_ok: !!v.ok, message: v.ok ? t(L, "err.visionTestOk", { model: v.model })
      : v.duvod === "nastaveni" ? t(L, "err.visionTestSettings")
      : v.duvod === "chyba" ? t(L, "err.visionTestError", { text: v.text || "?" })
      : t(L, "err.visionTestFail", { model: v.model, text: v.text || "—" }) });
  }
  const provider = String(info.provider || saved.provider || "none").toLowerCase();
  const url = String(info.url || "").trim() || saved.url;
  const model = String(info.model || "").trim() || saved.model;
  // uložený token se doplní JEN k adrese téhož původu jako uložená — jinak test připojení posloužil jako
  // vynášečka klíče: adresa z požadavku + klíč ze serveru (nález panelu 20. 8. 2026, opraveno 14. 10. 2026)
  const token = String(info.token || "").trim() || (puvodUrl(url) && puvodUrl(url) === puvodUrl(saved.url) ? saved.token : "");

  if (provider === "none") {
    return e.json(200, { ok: true, message: t(L, "err.aiTestDisabled") });
  }
  if (!url) return e.json(200, { ok: false, message: t(L, "err.missingUrl") });
  // Test připojení jinak poslouží jako skener vnitřní sítě boxu: odpověď rozliší
  // otevřený port od zavřeného. Na hostované instanci proto privátní cíle NE.
  if (aiHostBlocked(url)) return e.json(200, { ok: false, message: t(L, "err.aiHostPrivate") });

  try {
    if (provider === "ollama") {
      const res = $http.send({ url: url.replace(/\/+$/, "") + "/api/tags", method: "GET", timeout: 8 });
      if (res.statusCode !== 200) {
        return e.json(200, { ok: false, message: t(L, "err.ollamaHttp", { status: res.statusCode }) });
      }
      const models = ((res.json || {}).models || []).map((m) => m.name);
      if (model && !models.some((m) => m === model || m.split(":")[0] === model)) {
        return e.json(200, { ok: false, message: t(L, "err.ollamaModelNotFound", { model: model, list: (models.join(", ") || (L === "en" ? "none" : "žádný")) }) });
      }
      return e.json(200, { ok: true, message: model ? t(L, "err.ollamaOkModel", { model: model }) : t(L, "err.ollamaOkNoModel") });
    }
    if (provider === "openai") {
      const { openaiBase } = require(`${__hooks}/llm.js`);
      const base = openaiBase(url);
      // bez klíče hlavičku neposílat (prázdné „Bearer “ není klíč; služby bez klíče — vlastní vLLM/llama-server — ji nečekají)
      const bearer = token ? { "Authorization": "Bearer " + token } : {};
      const res = $http.send({
        url: base + "/models", method: "GET",
        headers: bearer, timeout: 8,
      });
      if (res.statusCode === 401 || res.statusCode === 403) {
        return e.json(200, { ok: false, message: t(L, "err.serviceInvalidToken") });
      }
      // Bez názvu modelu nemá smysl hlásit úspěch ANI JEDNOU cestou — dřív
      // fallback větev vracela zelenou s prázdným modelem (nález panelu 20. 8.)
      if (!model) return e.json(200, { ok: false, message: t(L, "err.openaiModelMissing") });
      // Ne každá OpenAI-kompatibilní brána seznam modelů vůbec má. Když ho
      // nemá, není to důkaz nefunkčnosti — zeptáme se nejmenším možným
      // dotazem na chat, protože ten produkt reálně používá.
      if (res.statusCode !== 200 || !res.json) {
        const zk = $http.send({
          url: base + "/chat/completions", method: "POST",
          body: JSON.stringify({ model: model, messages: [{ role: "user", content: "ping" }], max_tokens: 1 }),
          headers: Object.assign({ "Content-Type": "application/json" }, bearer),
          timeout: 15,
        });
        if (zk.statusCode === 401 || zk.statusCode === 403) {
          return e.json(200, { ok: false, message: t(L, "err.serviceInvalidToken") });
        }
        if (zk.statusCode < 200 || zk.statusCode >= 300) {
          return e.json(200, { ok: false, message: t(L, "err.serviceHttp", { status: zk.statusCode }) });
        }
        return e.json(200, { ok: true, message: t(L, "err.openaiOkModel", { model: model || "?" }) });
      }
      const ids = (res.json.data || []).map((m) => String(m.id || ""));
      if (ids.length && ids.indexOf(model) === -1) {
        return e.json(200, { ok: false, message: t(L, "err.openaiModelNotFound", { model: model, count: ids.length }) });
      }
      return e.json(200, { ok: true, message: t(L, "err.openaiOkModel", { model: model }) });
    }
    if (provider === "api") {
      const base = url.replace(/\/v1\/advisor\/?$/, "").replace(/\/+$/, "");
      const res = $http.send({ url: base + "/v1/status", method: "GET", headers: token ? { "X-KB-Token": token } : {}, timeout: 8 });
      if (res.statusCode === 401) return e.json(200, { ok: false, message: t(L, "err.serviceInvalidToken") });
      if (res.statusCode !== 200) return e.json(200, { ok: false, message: t(L, "err.serviceHttp", { status: res.statusCode }) });
      const j = res.json || {};
      return e.json(200, { ok: true, message: t(L, "err.connectedPlan", { name: (j.name || "?"), used: (j.used || 0), quota: (j.monthly_quota || "?") }) });
    }
    // custom: stačí, že endpoint odpovídá (jakýkoli HTTP status = dosažitelný)
    const res = $http.send({ url: url, method: "GET", timeout: 8 });
    return e.json(200, { ok: true, message: t(L, "err.endpointReachable", { status: res.statusCode }) });
  } catch (err) {
    return e.json(200, { ok: false, message: t(L, "err.testConnectFailed") });
  }
}, $apis.requireAuth());

kbRoute("POST", "/invite", (e) => {
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  // Zve admin, manažer — a správce struktury: je to personální práce a bez ní
  // by musel o každý nový účet žádat admina (Richard 17. 8.). Logika (role,
  // strop křesel, úvodní mapa, pozvánkový mail) žije v pozvaniDoOrganizace.js,
  // protože tutéž cestu používá i sdílení projektu s adresou bez účtu.
  const { pozviDoOrganizace } = require(`${__hooks}/pozvaniDoOrganizace.js`);
  const info = e.requestInfo().body || {};
  const v = pozviDoOrganizace($app, { zvouci: e.auth, email: info.email, role: info.role, language: info.language });
  if (!v.ok) return e.json(v.status, { error: t(L, v.errorKey) });
  return e.json(200, Object.assign({ success: true, email: v.email, role: v.role },
    v.invited_via_email ? { invited_via_email: true } : { temp_password: v.temp_password }));
}, $apis.requireAuth());

// Nahlásit chybu nebo nápad provozovateli.
//
// Proč vůbec: uživatelé neměli kudy dát vědět, že něco nefunguje — psali to
// Richardovi mimo aplikaci, nebo vůbec (18. 8. 2026).
//
// ⚠️ ZAPÍNÁ SE JEN proměnnou KB_REPORT_TO. Bez ní routa vrací 404 a formulář
// se v aplikaci ani nenabídne. Je to brzda uvnitř ODESÍLAJÍCÍ cesty, ne
// v prostředí testu — přesně proto, že „vypnutí přes prostředí" nám už jednou
// tiše nefungovalo a testy posílaly skutečné zprávy (feedback z 6. 8. 2026).
// Zároveň to plní Richardovo zadání „jen z našich instancí": cizí self-host
// proměnnou nemá, takže z něj nikdy nic neodejde.
//
// Reply-To je adresa hlásícího, ať jde odpovědět rovnou z inboxu. From zůstává
// noreply@ — měnit ho by rozbilo SPF/DKIM (stejný důvod jako u pozvánky).
kbRoute("POST", "/report", (e) => {
  const { env } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const { mailHtml, mailText, patickaRadky, instanceInfo, WEB, predmetOrg, nazevOrganizace } = require(`${__hooks}/mailTemplate.js`);
  const L = userLang(e.auth);

  const komu = String(env("REPORT_TO") || "").trim();
  if (!komu) return e.json(404, { error: "Not found." });   // neprozrazovat existenci routy
  if (!$app.settings().smtp.enabled) return e.json(503, { error: t(L, "err.reportUnavailable") });

  // Rate limit na uživatele — vzor /my-summary/refresh. Hlášení chyb je
  // dobrovolné a vzácné; pět za hodinu pokryje i upovídaného zákazníka.
  const store = $app.store();
  const rlKey = "report:" + e.auth.id;
  const nowSec = Math.floor(Date.now() / 1000);
  const historie = (store.get(rlKey) || []).filter((x) => nowSec - x < 3600);
  if (historie.length >= 5) return e.json(429, { error: t(L, "err.reportRateLimited") });
  // Druhý, volnější čítač na VŠECHNY pokusy včetně odmítnutých: kvóta 5/h se
  // schválně počítá až po validacích (odmítnutý obrázek nesmí sežrat hlášení),
  // jenže bez tohohle stropu šlo routu mlátit ~2,7MB payloady donekonečna
  // (nález panelu 24. 8. 2026). 20/h nikoho poctivého nebrzdí.
  const tryKey = "report_pokusy:" + e.auth.id;
  const pokusy = (store.get(tryKey) || []).filter((x) => nowSec - x < 3600);
  if (pokusy.length >= 20) return e.json(429, { error: t(L, "err.reportRateLimited") });
  pokusy.push(nowSec);
  store.set(tryKey, pokusy);

  const info = e.requestInfo().body || {};
  const druh = info.kind === "napad" ? "napad" : "chyba";
  const text = String(info.text || "").trim().slice(0, 5000);
  if (text.length < 5) return e.json(400, { error: t(L, "err.reportEmpty") });
  // kde v aplikaci to bylo — pomůcka pro hledání, ne sledování uživatele
  const stranka = String(info.page || "").trim().slice(0, 300);
  const prohlizec = String(info.browser || "").trim().slice(0, 300);

  // Volitelný snímek obrazovky (podnět z bety 21. 8. 2026). Jen rastr a max
  // 2 MB — dialog snímek před odesláním zmenšuje, limit je pojistka. Validace
  // MUSÍ být před připočtením pokusu: moc velký obrázek nesmí žrát kvótu.
  const MAX_IMG_MB = 2;
  const imgB64 = String(info.image_base64 || "");
  let imgExt = "";
  if (imgB64) {
    if (imgB64.length * 3 / 4 > MAX_IMG_MB * 1024 * 1024) {
      return e.json(400, { error: t(L, "err.reportImageTooBig", { mb: MAX_IMG_MB }) });
    }
    // ze jména od klienta se bere VÝHRADNĚ přípona z bezpečné abecedy (vzor llm.js)
    const mExt = String(info.image_name || "").toLowerCase().match(/\.(png|jpe?g|webp)$/);
    if (!mExt) return e.json(400, { error: t(L, "err.reportImageType") });
    imgExt = mExt[1];
    // jen standardní base64 abeceda — garbage (i data:URI prefix) ať dostane
    // srozumitelnou 400, ne výjimku z `base64 -d` (nález panelu 24. 8. 2026)
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(imgB64)) return e.json(400, { error: t(L, "err.reportImageType") });
  }

  const inst = instanceInfo($app, "");
  // ⚠️ ADRESA ODCHÁZÍ JEN NA VÝSLOVNÉ PŘÁNÍ. Richard 19. 8. 2026: „nepotřebujeme
  // vědět, jaký uživatel a jaká firma — stejně neopravujeme zákaznické účty, ale
  // program pro všechny." Bez adresy a bez názvu instance to nejsou osobní údaje,
  // takže z toho neplyne ani povinnost v zásadách soukromí. Kdo chce odpověď,
  // zaškrtne si to v dialogu; teprve pak se přiloží e-mail a Reply-To.
  const chceOdpoved = info.reply === true;
  const odesilatel = e.auth.getString("email");
  const podklad = {
    nadpis: t(L, druh === "napad" ? "report.headingIdea" : "report.headingBug"),
    // ⚠️ NEescapovat tady: mailHtml si odstavce escapuje sám (mailTemplate.js).
    // Dvojí escapování dorazilo operátorovi jako „&amp;amp;lt;b&amp;amp;gt;" — a hlášení
    // chyby je právě ten obsah, kde ampersandy a úryvky kódu chodí běžně.
    odstavce: [text],
    karta: {
      ikona: druh === "napad" ? "💡" : "🐛",
      nadpis: t(L, "report.boxTitle"),
      radky: [
        // adresa jen se souhlasem; název instance NIKDY — identifikoval by firmu
        { label: t(L, "report.boxFrom"), hodnota: chceOdpoved ? odesilatel : "" },
        { label: t(L, "report.boxVersion"), hodnota: env("VERSION") || "" },
        { label: t(L, "report.boxPage"), hodnota: stranka },
        { label: t(L, "report.boxBrowser"), hodnota: prohlizec },
        // žádné data: URI do HTML (Gmail je zahazuje) — snímek jde jako příloha
        { label: t(L, "report.boxImage"), hodnota: imgB64 ? t(L, "report.boxImageAttached") : "" },
      ].filter((r) => r.hodnota),
    },
    paticka: patickaRadky(t, L, inst.base),
    domov: inst.base || WEB,
    org: nazevOrganizace($app, inst), // v hlavičce jako v předmětu (operátor vidí, odkud hlášení je)
  };

  // Snímek: base64 → binárka přes dočasný soubor (vzor llm.js — čistě JS dekód
  // by v goja jen žral paměť). Úklid MUSÍ proběhnout i po chybě, proto finally.
  let imgB64Path = null, imgPath = null;
  try {
    if (imgB64) {
      const stem = $os.tempDir() + "/kb-report-" + $security.randomString(12);
      imgB64Path = stem + ".b64";
      imgPath = stem + "." + imgExt;
      $os.writeFile(imgB64Path, imgB64, 0o600);
      // cílový soubor založit s 0600 PŘED redirektem — jinak vznikne dle umask
      // a snímek je po dobu zpracování čitelný ostatním účtům na hostiteli
      $os.writeFile(imgPath, "", 0o600);
      try {
        $os.cmd("sh", "-c", "base64 -d < '" + imgB64Path + "' > '" + imgPath + "'").run();
      } catch (err) {
        return e.json(400, { error: t(L, "err.reportImageType") });
      }
      // obsah musí být opravdu ten rastr, který tvrdí přípona — mime kontrola
      // FileFieldu se při neuložení záznamu tiše spolkne a příloha by odešla
      // mailem tak jako tak (nález panelu 24. 8. 2026)
      const surove = $os.readFile(imgPath);   // dle prostředí string, nebo pole čísel
      const bajt = (i) => (typeof surove === "string" ? surove.charCodeAt(i) & 0xff : surove[i]);
      const sedi = (imgExt === "png" && surove.length > 8 && bajt(0) === 0x89 && bajt(1) === 0x50 && bajt(2) === 0x4e && bajt(3) === 0x47)
        || (imgExt !== "png" && imgExt !== "webp" && surove.length > 3 && bajt(0) === 0xff && bajt(1) === 0xd8 && bajt(2) === 0xff)
        || (imgExt === "webp" && surove.length > 12 && bajt(0) === 0x52 && bajt(1) === 0x49 && bajt(2) === 0x46 && bajt(3) === 0x46
            && bajt(8) === 0x57 && bajt(9) === 0x45 && bajt(10) === 0x42 && bajt(11) === 0x50);
      if (!sedi) return e.json(400, { error: t(L, "err.reportImageType") });
    }

    // ⚠️ Pokus se počítá HNED po validacích, ne až po úspěšném odeslání. Dokud
    // se zapisoval až na konci, mohl uživatel při rozbitém SMTP tlouct routu
    // donekonečna — každý pokus zakládal záznam v `reports` a nové SMTP spojení.
    // Hlídač, který při chybě pustí všechno, není hlídač (nález panelu 19. 8.).
    // Odmítnutý obrázek (velikost/typ/obsah) kvótu neužírá — na hrubou sílu je
    // volnější čítač report_pokusy nahoře.
    historie.push(nowSec);
    store.set(rlKey, historie);

    // Záznam vzniká PŘED odesláním: uživatel má v aplikaci vidět, co už nahlásil
    // (Richard 18. 8. 2026), a když selže pošta, hlášení se aspoň neztratí.
    let zaznam = null;
    try {
      zaznam = new Record($app.findCollectionByNameOrId("reports"));
      zaznam.set("kind", druh);
      zaznam.set("text", text);
      zaznam.set("page", stranka);
      zaznam.set("browser", prohlizec);
      zaznam.set("version", env("VERSION") || "");
      zaznam.set("owner", e.auth.id);
      // ⚠️ Tohle NEODCHÁZÍ z instance — drží jen seznam „co jsem už nahlásil"
      // pro samotného pisatele (RLS: vidí jen svoje).
      zaznam.set("owner_email", odesilatel);
      zaznam.set("sent", false);
      // snímek se ukládá i k záznamu: pisatel ho vidí v „Už jste nahlásili"
      // a při výpadku pošty se neztratí; maže ho prune_reports s celým záznamem.
      // ⚠️ Schválně MIMO bránu KB_FILES_MB — ta je o zákaznických datech
      // (v cloudu vypnutá), tohle je jednorázový snímek pro operátora.
      if (imgPath) zaznam.set("image", $filesystem.fileFromPath(imgPath));
      $app.save(zaznam);
    } catch (err) {
      // Neuložení nesmí zabránit odeslání — mail je to podstatné, seznam pomůcka.
      try { $app.logger().warn("report: záznam se neuložil", "error", String(err)); } catch (e2) { /* log je bonus */ }
      zaznam = null;
    }

    const zprava = new MailerMessage({
      from: { address: $app.settings().meta.senderAddress, name: $app.settings().meta.senderName },
      to: [{ address: komu }],
      subject: predmetOrg($app, t(L, druh === "napad" ? "report.subjectIdea" : "report.subjectBug", { verze: env("VERSION") || "?" })),
      html: mailHtml(podklad),
      text: mailText(podklad),
    });
    // Reply-To jen když člověk o odpověď stojí — jinak by adresa odešla i tak
    if (chceOdpoved && odesilatel) zprava.headers = { "Reply-To": odesilatel };
    // Skutečná SMTP příloha — žádné URL instance do mailu (název instance NIKDY).
    // ⚠️ attachments chce io.Reader: fileFromPath sám o sobě nestačí, čtečku
    // vrací až .reader.open() — ověřeno testem hlaseni-chyby na živém kontejneru.
    let ctecka = null;
    if (imgPath) {
      ctecka = $filesystem.fileFromPath(imgPath).reader.open();
      zprava.attachments = { ["snimek." + imgExt]: ctecka };
    }

    try {
      $app.newMailClient().send(zprava);
    } catch (err) {
      try { $app.logger().warn("report: odeslání selhalo", "error", String(err)); } catch (e2) { /* log je bonus */ }
      return e.json(502, { error: t(L, "err.reportSendFailed") });
    } finally {
      // čtečku zavřít vždy — jinak každé hlášení se snímkem nechá viset file descriptor
      if (ctecka) { try { ctecka.close(); } catch (err) { /* nevadí */ } }
    }

    if (zaznam) {
      try { zaznam.set("sent", true); $app.save(zaznam); } catch (err) { /* mail už odešel, příznak je bonus */ }
    }
    return e.json(200, { success: true });
  } finally {
    if (imgB64Path) { try { $os.remove(imgB64Path); } catch (err) { /* nevadí */ } }
    if (imgPath) { try { $os.remove(imgPath); } catch (err) { /* nevadí */ } }
  }
}, $apis.requireAuth());

// Obnova hesla RUKOU SPRÁVCE — jediná cesta na instanci bez SMTP.
//
// ⚠️ Proč to musí existovat: bez pošty vede „Zapomněli jste heslo?" do prázdna
// (PocketBase vrátí 204, ale nic neodešle), takže zapomenuté heslo = ztracený
// účet. Frontend proto odkaz bez SMTP skrývá a odkazuje na správce — a správce
// od téhle chvíle má čím pomoct. Se SMTP se chová jako pozvánka: pošle se
// standardní reset a heslo se NEVRACÍ v odpovědi.
//
// Kdo NA KOHO smí: jen `admin`. Manažer ne — reset hesla je silnější právo než
// zvaní (kdo mění hesla, přebírá účty).
// Postižený se to VŽDY dozví in-app notifikací; tichá výměna hesla pod rukama
// je přesně to, co by měl útočník rád.
kbRoute("POST", "/reset-user-password", (e) => {
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  // Reset hesla dělá admin a správce struktury (personální agenda). Hranice
  // níž ZŮSTÁVAJÍ: ne sobě a ne adminovi — jinak by si správce struktury
  // přepsáním admina převzal celou instanci.
  const { smiEditovatOrgStrukturu: smiReset, jeAdmin } = require(`${__hooks}/helpers.js`);
  if (!smiReset(e.auth)) {
    return e.json(403, { error: t(L, "err.resetPasswordAdminOnly") });
  }
  const info = e.requestInfo().body || {};
  // typeof kontrola: `String(["a@b.cz"])` by pole tiše převedl na řetězec a reset provedl
  const email = typeof info.email === "string" ? info.email.trim().toLowerCase() : "";
  if (!email) return e.json(400, { error: t(L, "err.emailRequired") });
  // SÁM SOBĚ ne (Richard 11. 8.): admin by si zneplatnil vlastní relaci, dialog
  // s heslem by zmizel dřív, než ho přečte, a na instanci bez pošty by se
  // z vlastní instance vyzamkl. V cloudu si pošle běžný reset e-mailem,
  // na self-hostu vede cesta přes konzoli PocketBase (viz dokumentace).
  if (email === String(e.auth.email()).toLowerCase()) {
    return e.json(400, { error: t(L, "err.resetPasswordNotSelf") });
  }
  let rec;
  try {
    rec = $app.findFirstRecordByFilter("users", "email = {:email}", { email: email });
  } catch (err) {
    return e.json(404, { error: t(L, "err.userNotFound") });
  }
  // ANI JINÉMU ADMINOVI (Richard 11. 8.): dva rovnocenní správci by si mohli
  // navzájem převzít účet a vystrnadit se z instance. Role je hranice, ne řád.
  if (jeAdmin(rec)) {
    return e.json(403, { error: t(L, "err.resetPasswordNotAdmin") });
  }
  // ⚠️ A NE-ADMIN nesmí sáhnout ani na účet, který nese JAKÝKOLI správcovský
  // příznak nebo vyšší roli. Hranice z 11. 8. počítala jen s rolemi; vedle nich
  // ale mezitím vyrostly příznaky se skutečnou mocí (registr AI agentů, org
  // struktura). Přepsáním hesla by si správce struktury převzal účet správce AI
  // i manažera — a s ním jeho pravomoci (nález panelu 17. 8.).
  if (!jeAdmin(e.auth)
      && (rec.getString("role") !== "user" || rec.getBool("is_ai_manager") || rec.getBool("is_org_manager"))) {
    return e.json(403, { error: t(L, "err.resetPasswordNotAdmin") });
  }

  // Brake: one caller resets ONE account at most 3 times in 10 minutes (code analysis 4, wave 4). Counted per
  // CALLER (decision 16 Nov 2026): with one shared counter a structure manager who used the three attempts
  // blocked the administrator's reset of the same account. Every reset signs the person
  // out everywhere and, with SMTP, sends them a mail — a loop (or a stolen admin session) must not do that
  // without end. Three, not one: an admin who closed the dialog with the password before copying it needs
  // another try. Counted in the process memory (a restart clears it); the value is a "count|windowStart" string.
  // Check and count in ONE setFunc step — a parallel burst must not read the same count and pass together.
  {
    const RESET_MAX = 3, RESET_WINDOW_MS = 10 * 60 * 1000;
    const nowMs = Date.now();
    let refused = false;
    $app.store().setFunc("reset-hesla:" + rec.id + ":" + e.auth.id, (cur) => {
      const parts = String(cur || "").split("|");
      let count = Number(parts[0]) || 0, since = Number(parts[1]) || 0;
      if (nowMs - since >= RESET_WINDOW_MS) { count = 0; since = nowMs; }
      if (count >= RESET_MAX) { refused = true; return count + "|" + since; }
      return (count + 1) + "|" + since;
    });
    if (refused) return e.json(429, { error: t(L, "err.resetPasswordTooOften") });
  }

  const tempPassword = $security.randomString(12);
  rec.setPassword(tempPassword);
  // ⚠️ Zneplatnit odhlášené relace: bez toho by ten, kdo se do účtu dostal,
  // zůstal přihlášený i po výměně hesla a oprava by byla jen zdánlivá.
  rec.refreshTokenKey();
  $app.save(rec);
  // S7 (audit 14. 10. 2026): totéž pro API klíče — relace zneplatní refreshTokenKey,
  // ale klíč by jinak útočníkovi přežil reset hesla a přístup by zůstal.
  try {
    const { zrusApiKlice } = require(`${__hooks}/helpers.js`);
    zrusApiKlice($app, rec.id);
  } catch (err) { /* úklid klíčů je bonus, heslo je změněné */ }

  try {
    const { notify } = require(`${__hooks}/helpers.js`);
    notify($app, {
      email: email,
      actorEmail: "", // ať se hláška NEvynechá, i když si admin mění heslo sám sobě
      type: "password_reset",
      textKey: "notify.passwordResetByAdmin",
      params: { admin: e.auth.email() },
    });
  } catch (err) { /* oznámení je bonus, heslo je změněné */ }

  if ($app.settings().smtp.enabled) {
    // tells the mail hook (onMailerRecordPasswordResetSend) that this reset was done by an administrator
    const mailMark = "admin-reset-mail:" + rec.id;
    try {
      $app.store().set(mailMark, String(e.auth.email() || ""));
      $mails.sendRecordPasswordReset($app, rec);
      return e.json(200, { success: true, email: email, sent_via_email: true });
    } catch (err) {
      // pošta selhala — spadneme na ruční předání, heslo už je změněné
    } finally {
      try { $app.store().remove(mailMark); } catch (err2) { /* nothing to clean */ }
    }
  }
  return e.json(200, { success: true, email: email, temp_password: tempPassword });
}, $apis.requireAuth());

// adresář členů týmu (instance = jeden tým) — pro výběr přiřazené osoby.
// users kolekce má listRule jen pro adminy; tady vracíme bezpečnou podmnožinu polí.
kbRoute("GET", "/members", (e) => {
  // POZOR: bezpečná podmnožina polí — routu vidí KAŽDÝ přihlášený (a přes
  // /v1/members každý klíč). Pole definuje helpers.memberRows; notify_prefs
  // tam NIKDY nepatří.
  const { memberRows } = require(`${__hooks}/helpers.js`);
  return e.json(200, { members: memberRows($app) });
}, $apis.requireAuth());

// ---------- ÚČEL INSTANCE (dotazník prvního admina, 25. 8. 2026) ----------
// team / family / solo → org_settings.purpose. Řídí obsah úvodní mapy pro
// každého dalšího uživatele. Když odpovídá první admin a jeho vlastní úvodní
// mapa je ještě NEDOTČENÁ (vznikla při registraci jako „team"), nahradí se
// variantou pro zvolený účel — jinak by sólista dostal „rozdejte role".
// Přeskočení = team (dnešní chování), ať se dialog už neptá.
kbRoute("POST", "/purpose", (e) => {
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const { instancePurpose, jeNedotcenaUvodniMapa, zalozUvodniMapu, jeAdmin } = require(`${__hooks}/helpers.js`);
  const { PURPOSES } = require(`${__hooks}/uvodni_mapa.js`);
  const L = userLang(e.auth);
  if (!jeAdmin(e.auth)) return e.json(403, { error: t(L, "err.adminOnly") });
  const body = e.requestInfo().body || {};
  const purpose = String(body.purpose || "");
  if (PURPOSES.indexOf(purpose) === -1) return e.json(400, { error: t(L, "err.badPurpose") });
  // náhradu map smí vyvolat JEN dialog (replace:true) — select ve Správě
  // organizace mění účel jen pro budoucí pozvané (panel /checkup 25. 8.)
  const replace = body.replace === true;
  const before = instancePurpose($app);
  let rec;
  try { rec = $app.findFirstRecordByFilter("org_settings", "id != ''"); } catch (err) { rec = null; }
  if (!rec) rec = new Record($app.findCollectionByNameOrId("org_settings"));
  rec.set("purpose", purpose);
  $app.save(rec);
  let regenerated = false;
  const pocet = arrayOf(new DynamicModel({ c: 0 }));
  $app.db().newQuery("SELECT COUNT(*) as c FROM users").all(pocet);
  // three levels (Dec 2026): the first administrator's first answer decides where they start — a team in Expert,
  // a family or "just me" in Everyday (helpers.js startLevel; '' on an older instance or with the rules off).
  // Saved BEFORE the welcome projects are replaced: the replacement follows the level (Everyday has its own texts,
  // uvodni_mapa.js MAPA_ZAKLAD), so it is built from the record with the new level, not from e.auth.
  // The level does not wait for "the only account" as the replacement does: an administrator who invited somebody
  // before answering (the questionnaire closes with Esc) stayed without one — a family's own administrator outside
  // Everyday while everybody they invited was in it (checkup 24 Dec 2026)
  let uiLevel = "";
  let owner = e.auth;
  if (replace && !before) {
    const { startLevel } = require(`${__hooks}/helpers.js`);
    uiLevel = startLevel($app, "admin", purpose);
    if (uiLevel) {
      try {
        const me = $app.findRecordById("users", e.auth.id);
        if (me.getString("ui_level") !== uiLevel) { me.set("ui_level", uiLevel); $app.save(me); }
        owner = me;
      } catch (err) {
        uiLevel = "";
        try { $app.logger().warn("purpose: the starting level was not saved", "error", String(err)); } catch (e2) { /* the log is a bonus */ }
      }
    }
  }
  if (replace && !before && purpose !== "team" && pocet[0].c === 1) {
    // první odpověď PRVNÍHO admina z dialogu: nedotčené „team" úvodní projekty
    // (úvodní mapa + druhý zkušební) nahradit variantou pro účel — jen když
    // jsou VŠECHNY jeho mapy nedotčené projekty prohlídky (přísně, viz helper)
    try {
      const moje = $app.findRecordsByFilter("goalmaps", "owner = {:o} && archived = false", "created", 50, 0, { o: e.auth.id });
      if (moje.length >= 1 && moje.every((m) => jeNedotcenaUvodniMapa($app, m))) {
        for (const m of moje) $app.delete(m);
        regenerated = !!zalozUvodniMapu($app, owner);
      }
    } catch (err) {
      try { $app.logger().warn("purpose: náhrada úvodní mapy selhala", "error", String(err)); } catch (e2) { /* log je bonus */ }
    }
  }
  return e.json(200, { purpose: purpose, regenerated: regenerated, ui_level: uiLevel });
}, $apis.requireAuth());

// ---------- ORGANIZAČNÍ STRUKTURA (mapa kind='org') ----------
// Jeden zdroj pravdy: mapa. Správa organizace je jen tabulkový pohled nad ní.

// Založení/otevření org mapy — IDEMPOTENTNÍ (existující se vrací, druhá nikdy
// nevznikne). Jen admin. Při každém volání se adminům dorovná edit sdílení —
// strukturu kreslí VŠICHNI admini, ne jen ten, kdo ji založil.
kbRoute("POST", "/org-map", (e) => {
  const { zalozOrgMapu, syncShares, jsonList, mapToDto, smiEditovatOrgStrukturu, orgManagerEmails } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (!smiEditovatOrgStrukturu(e.auth)) return e.json(403, { error: t(L, "err.orgManagerOnly") });
  const map = zalozOrgMapu($app, e.auth, L);
  try {
    // edit dostanou VŠICHNI, kdo smějí strukturu editovat — admini i jmenovaní
    // správci struktury. Routy je sice pouštějí, ale bez sdílení by na mapu
    // nedosáhli přes RLS a editor by jim ji ukázal jen ke čtení.
    const admins = orgManagerEmails($app)
      .filter((em) => em && em !== map.getString("owner_email"));
    const sharedWith = jsonList(map, "shared_with");
    const sharedEdit = jsonList(map, "shared_with_edit");
    const missing = admins.filter((em) => !sharedEdit.includes(em));
    if (missing.length) {
      map.set("shared_with", [...new Set(sharedWith.concat(missing))]);
      map.set("shared_with_edit", [...new Set(sharedEdit.concat(missing))]);
      $app.save(map);
      syncShares($app, map); // JSON je zrcadlo — autorizaci drží map_shares
    }
  } catch (err) {
    try { $app.logger().warn("org-map: dorovnání admin sdílení selhalo", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
  return e.json(200, { map: mapToDto(map) });
}, $apis.requireAuth());

// Struktura pro tabulku zastupování a výběr pozic v pravidlech — čte KAŽDÝ
// přihlášený (mapa má team_access=read, tohle je jen pohodlnější tvar).
kbRoute("GET", "/org-structure", (e) => {
  const { findOrgMap, orgStructureRows } = require(`${__hooks}/helpers.js`);
  const map = findOrgMap($app);
  if (!map) return e.json(200, { exists: false, positions: [] });
  return e.json(200, { exists: true, map_id: map.id, positions: orgStructureRows(map) });
}, $apis.requireAuth());

// Jmenování držitele/zástupce pozice (a přepnutí pozice/funkce) — jen admin.
// Zápis jde přes v1SaveMapData (historie změn, kanonizace) do TÉŽE mapy,
// kterou kreslí editor — žádná druhá evidence.
kbRoute("POST", "/org-structure/assign", (e) => {
  const { findOrgMap, setPositionAssignment, smiEditovatOrgStrukturu } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (!smiEditovatOrgStrukturu(e.auth)) return e.json(403, { error: t(L, "err.orgManagerOnly") });
  const map = findOrgMap($app);
  if (!map) return e.json(404, { error: t(L, "err.orgMapMissing") });
  const info = e.requestInfo().body || {};
  // one row action on the map at a time, on a fresh load, repeated when refused (S3-01)
  const HW = require(`${__hooks}/helpers.js`);
  const res = HW.withMapWrite($app, map.id, () => {
    const fresh = findOrgMap($app);
    if (!fresh) return { error: t(L, "err.orgMapMissing"), status: 404 };
    const r = setPositionAssignment($app, fresh, String(info.node_id || ""), {
      holder: info.holder === undefined ? undefined : String(info.holder || ""),
      deputy: info.deputy === undefined ? undefined : String(info.deputy || ""),
      position_kind: info.position_kind === undefined ? undefined : String(info.position_kind || ""),
      title: info.title === undefined ? undefined : String(info.title || ""),
    }, e.auth.email(), L);
    return r.conflict ? HW.MAP_RETRY : r;
  });
  if (res === HW.MAP_RETRY) return e.json(409, { error: t(L, "err.mapConflict") });
  if (res.error) return e.json(res.status || 400, { error: res.error });
  return e.json(200, { position: res.row });
}, $apis.requireAuth());

// Založení pozice PŘÍMO Z TABULKY zastupování — bez vstupu do mapy (jen admin).
// {parent_node_id?: id pozice | prázdno = pod vrchol, title?}
kbRoute("POST", "/org-structure/add", (e) => {
  const { findOrgMap, addOrgPosition, smiEditovatOrgStrukturu } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (!smiEditovatOrgStrukturu(e.auth)) return e.json(403, { error: t(L, "err.orgManagerOnly") });
  const map = findOrgMap($app);
  if (!map) return e.json(404, { error: t(L, "err.orgMapMissing") });
  const info = e.requestInfo().body || {};
  // one row action on the map at a time, on a fresh load, repeated when refused (S3-01)
  const HW = require(`${__hooks}/helpers.js`);
  const res = HW.withMapWrite($app, map.id, () => {
    const fresh = findOrgMap($app);
    if (!fresh) return { error: t(L, "err.orgMapMissing"), status: 404 };
    const r = addOrgPosition($app, fresh, String(info.parent_node_id || ""), String(info.title || ""), e.auth.email(), L);
    return r.conflict ? HW.MAP_RETRY : r;
  });
  if (res === HW.MAP_RETRY) return e.json(409, { error: t(L, "err.mapConflict") });
  if (res.error) return e.json(res.status || 400, { error: res.error });
  return e.json(200, { position: res.row });
}, $apis.requireAuth());

// Zápis ZÁSTUPCE člena — úzká routa pro admina i správce struktury.
// Proč routa a ne přímý PATCH users: kolekce users pouští zápis do CIZÍHO účtu
// jen adminovi (updateRule). Rozšířit to pravidlo na správce struktury by mu
// otevřelo VŠECHNA pole cizího účtu včetně e-mailu — a s právem měnit hesla
// je změna cizího e-mailu rovnou převzetí identity. Tahle routa proto umí
// jedinou věc: nastavit `deputy`, se stejnou validací jako admin (Richard
// 17. 8.: „mohla by dávat zástupce, to patří k personální").
kbRoute("POST", "/member-deputy", (e) => {
  const { smiEditovatOrgStrukturu, deputyValueError, jeAdmin } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (!smiEditovatOrgStrukturu(e.auth)) return e.json(403, { error: t(L, "err.orgManagerOnly") });
  const info = e.requestInfo().body || {};
  const id = typeof info.id === "string" ? info.id : "";
  const deputy = typeof info.deputy === "string" ? info.deputy.trim() : "";
  let rec;
  try {
    rec = $app.findRecordById("users", id);
  } catch (err) {
    return e.json(404, { error: t(L, "err.userNotFound") });
  }
  // ⚠️ Cíl nesmí být PRIVILEGOVANÝ účet. `users.deputy` je osobní fallback
  // dynamického cíle „zástupce zodpovědné osoby", takže zápisem k adminovi by
  // se správce struktury udělal jeho zástupcem a přesměroval si na sebe
  // přiřazení práce i notifikace z jeho map (ověřeno živě 17. 8.).
  // SÁM SOBĚ ho ale nastavit SMÍ: je to jeho vlastní zastupování, nikomu tím
  // nic nebere a spravovat zastupování je přesně jeho práce (Richardův
  // klik-test 18. 8.: „nemohu sobě dát zástupce"). Manažeři jsou taky v pořádku
  // — manažer dnes nemá žádné rozšířené právo kromě zvaní lidí.
  const jeSam = rec.id === e.auth.id;
  if (!jeAdmin(e.auth) && !jeSam
      && (jeAdmin(rec) || rec.getBool("is_ai_manager") || rec.getBool("is_org_manager"))) {
    return e.json(403, { error: t(L, "err.deputyPrivilegedTarget") });
  }
  const bad = deputyValueError($app, rec.getString("email"), deputy, L);
  if (bad) return e.json(400, { error: bad });
  rec.set("deputy", deputy);
  $app.save(rec);
  return e.json(200, { deputy: rec.getString("deputy") });
}, $apis.requireAuth());

// Odebrání pozice z tabulky (jen admin). Pozice s podřízenými se odmítá —
// kaskádu ať admin udělá vědomě v mapě, ne omylem jedním klikem v tabulce.
kbRoute("POST", "/org-structure/remove", (e) => {
  const { findOrgMap, removeOrgPosition, smiEditovatOrgStrukturu } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (!smiEditovatOrgStrukturu(e.auth)) return e.json(403, { error: t(L, "err.orgManagerOnly") });
  const map = findOrgMap($app);
  if (!map) return e.json(404, { error: t(L, "err.orgMapMissing") });
  // one row action on the map at a time, on a fresh load, repeated when refused (S3-01)
  const HW = require(`${__hooks}/helpers.js`);
  const nodeIdToRemove = String((e.requestInfo().body || {}).node_id || "");
  const res = HW.withMapWrite($app, map.id, () => {
    const fresh = findOrgMap($app);
    if (!fresh) return { error: t(L, "err.orgMapMissing"), status: 404 };
    const r = removeOrgPosition($app, fresh, nodeIdToRemove, e.auth.email(), L);
    return r.conflict ? HW.MAP_RETRY : r;
  });
  if (res === HW.MAP_RETRY) return e.json(409, { error: t(L, "err.mapConflict") });
  if (res.error) return e.json(res.status || 400, { error: res.error });
  return e.json(200, { success: true });
}, $apis.requireAuth());

// ---------- import projektu z JSON ----------
// Export se skládá na klientovi (lib/mapPortable.js), ale import je SERVEROVÁ routa:
// nahraný soubor je nedůvěryhodný vstup a jediná brána se kontroluje líp než důvěra
// v prohlížeč. Navíc to dá atomicitu (mapa + úkoly jedním voláním) a autoritativní
// ověření e-mailů. Replikuje ručně goalmaps create hook — jako POST /v1/maps.
//
// Import ZÁMĚRNĚ nikomu nic nesdílí a NEposílá žádné notifikace: jinak by stačil
// podvržený soubor s 500 uzly a cizími e-maily k rozeslání spamu celé instanci.
kbRoute("POST", "/map-import", (e) => {
  const { normalizeMapData, validateMapData, layoutTreeServer, stampAutomationRequesters,
    notifyAutomationRequests, remapRuleIdsServer, createRulesFromList,
    MAX_RULES_PER_MAP } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);

  const clen = Number(e.request.header.get("Content-Length") || 0);
  if (clen > 5 * 1024 * 1024) return e.json(413, { error: t(L, "err.importTooLarge") });
  const info = e.requestInfo().body || {};
  if (JSON.stringify(info).length > 5 * 1024 * 1024) {
    return e.json(413, { error: t(L, "err.importTooLarge") });
  }
  // brzda proti sérii velkých importů (vzor rate-limitu u sumářů)
  const store = $app.store();
  const rlKey = "imprl:" + e.auth.id;
  const nowSec = Math.floor(Date.now() / 1000);
  const prev = String(store.get(rlKey) || "").split(":");
  const bucket = Math.floor(nowSec / 60);
  const used = Number(prev[0]) === bucket ? Number(prev[1]) || 0 : 0;
  if (used >= 3) return e.json(429, { error: t(L, "err.tooManyRequests") });
  store.set(rlKey, bucket + ":" + (used + 1));

  const { importJednuMapu } = require(`${__hooks}/helpers.js`);
  const vys = importJednuMapu($app, e.auth, L, info, {});
  return e.json(vys.status, vys.body);
}, $apis.requireAuth());

// „NAHRÁT DATA Z EXPORTU" — celý soubor killbottleneck.export/1 (P2-03, Richard
// 26. 8. 2026: „kde jde naimportovat všechna data?"). Každý projekt jde stejnou
// cestou jako /map-import (mapa + pravidla; úkoly-položky se přiznaně
// přeskakují, komentáře/přílohy/sdílení/změny zůstávají v souboru jen ke
// čtení), navíc zásobník nápadů importujícího. Org mapa se nezakládá. Vše
// vlastní importér, nikomu se nic nesdílí, žádné notifikace. Zápis → po
// vypršení zkušebky 402 (middleware). Strop 50 MB, 500 map, 2 za minutu.
kbRoute("POST", "/import-all", (e) => {
  const { minuteLimitHit, importJednuMapu } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const clen = Number(e.request.header.get("Content-Length") || 0);
  if (clen > 50 * 1024 * 1024) return e.json(413, { error: t(L, "err.importTooLarge") });
  if (minuteLimitHit($app.store(), "iarl:" + e.auth.id, 2)) return e.json(429, { error: t(L, "err.tooManyRequests") });
  const info = e.requestInfo().body || {};
  if (info.format !== "killbottleneck.export/1") return e.json(400, { error: t(L, "err.badImportFormat") });
  const maps = (Array.isArray(info.maps) ? info.maps : []).slice(0, 500);
  const out = { maps_imported: 0, maps_skipped: [], nodes_imported: 0, rules_imported: 0, rules_skipped: 0, tasks_skipped: 0, assignments_dropped: 0, dates_cleared: 0, ideas_imported: 0 };
  for (const mp of maps) {
    if (!mp || !mp.map) { out.maps_skipped.push({ title: "", reason: "empty" }); continue; }
    if (mp.map.kind === "org") { out.maps_skipped.push({ title: String(mp.map.title || ""), reason: "org" }); continue; }
    let vys;
    try {
      vys = importJednuMapu($app, e.auth, L, { format: mp.format || "killbottleneck.map/1", map: mp.map, tasks: mp.tasks, rules: mp.rules }, { keepArchived: true });
    } catch (err) {
      // např. `nodes` nad 5 MB (maxSize pole) — bez tohohle celá dávka skončila
      // „Something went wrong" a už založené mapy zůstaly (nález S3-03)
      try { $app.logger().warn("import-all: mapa přeskočena", "title", String(mp.map.title || ""), "error", String(err)); } catch (e2) { /* log je bonus */ }
      out.maps_skipped.push({ title: String(mp.map.title || ""), reason: String(err && err.message || err).slice(0, 200) });
      continue;
    }
    if (vys.status !== 200) { out.maps_skipped.push({ title: String(mp.map.title || ""), reason: String((vys.body || {}).error || vys.status) }); continue; }
    out.maps_imported++;
    out.nodes_imported += vys.body.nodes_imported || 0;
    out.rules_imported += vys.body.rules_imported || 0;
    out.rules_skipped += vys.body.rules_skipped || 0;
    out.tasks_skipped += vys.body.tasks_skipped || 0;
    out.assignments_dropped += vys.body.assignments_dropped || 0;
    out.dates_cleared += vys.body.dates_cleared || 0;
  }
  // zásobník nápadů — vlastní záznamy importéra
  const ideas = (Array.isArray(info.buffer_nodes) ? info.buffer_nodes : []).slice(0, 2000);
  const realDay = require(`${__hooks}/helpers.js`).isRealDay;
  for (const b of ideas) {
    const title = String((b && b.title) || "").trim().slice(0, 200);
    if (!title) continue;
    try {
      const rec = new Record($app.findCollectionByNameOrId("buffer_nodes"));
      rec.set("title", title);
      rec.set("description", String(b.description || "").slice(0, 2000));
      rec.set("color", String(b.color || "").slice(0, 20));
      if (realDay(b.deadline)) rec.set("deadline", String(b.deadline));
      if (realDay(b.planned_on)) rec.set("planned_on", String(b.planned_on));
      rec.set("owner", e.auth.id);
      $app.save(rec);
      out.ideas_imported++;
    } catch (err) { /* nápad, který neprojde, se přeskočí */ }
  }
  // sdílené kalendáře (14. 10. 2026): podle názvu, jen správce/manažer; existující se nepřepisují
  const E = require(`${__hooks}/events-api.js`);
  const { jeAdminNeboManazer } = require(`${__hooks}/helpers.js`);
  out.calendars_imported = 0; out.calendars_skipped = 0;
  const kalendare = (Array.isArray(info.calendars) ? info.calendars : []).slice(0, 100);
  for (const c of kalendare) {
    const name = String((c && c.name) || "").trim().slice(0, 80);
    if (!name) { out.calendars_skipped++; continue; }
    if (!jeAdminNeboManazer(e.auth) || E.kalendarZaznam($app, name, { presne: true })) { out.calendars_skipped++; continue; }
    const r = E.saveCalendar($app, e.auth, null, { name: name, kind: c.kind, color: c.color || "", description: c.description || "", write_access: c.write_access || "all", needs_approval: !!c.needs_approval, visibility: c.visibility || "all", members: Array.isArray(c.members) ? c.members.filter((p) => { try { return !!$app.findFirstRecordByFilter("users", "email = {:e}", { e: String(p) }); } catch (err) { return false; } }) : [] }, { lang: L });
    if (r.status === 200) out.calendars_imported++; else out.calendars_skipped++;
  }
  // události: jen VLASTNÍ (cizí, kam mě pozvali nebo firemní od kolegů, by se zdvojily, až je naimportuje autor);
  // kalendář podle názvu (neznámý = osobní), neznámí účastníci se vynechají, bez notifikací
  out.events_imported = 0; out.events_skipped = 0;
  const udalosti = (Array.isArray(info.events) ? info.events : []).slice(0, 2000);
  const jaEmail = e.auth.email();
  for (const ev of udalosti) {
    if (!ev || !ev.title || !ev.day || (ev.owner_email && ev.owner_email !== jaEmail)) { out.events_skipped++; continue; }
    const body = { title: ev.title, day: ev.day, time: ev.time || "", end_day: ev.end_day || "", end_time: ev.end_time || "", note: ev.note || "", place: ev.place || "",
      remind: !!ev.remind, remind_before_min: Number(ev.remind_before_min) || 0 };
    const cal = ev.calendar_name ? E.kalendarZaznam($app, ev.calendar_name, { user: e.auth, presne: true }) : null;
    if (cal) body.calendar = cal.id;
    const lide = Array.isArray(ev.participants) ? ev.participants : (Array.isArray(ev.away) ? ev.away : []);
    body.participants = lide.filter((p) => { try { return !!$app.findFirstRecordByFilter("users", "email = {:e}", { e: String(p) }); } catch (err) { return false; } });
    try {
      // série z exportu zůstane (jinak by po importu zmizelo „Smazat celou sérii“); jen bezpečný tvar ID
      const series = /^[A-Za-z0-9]{1,40}$/.test(String(ev.series || "")) ? String(ev.series) : "";
      const r = E.saveEvent($app, e.auth, null, body, { lang: L, tise: true, series: series });
      if (r.status === 200) out.events_imported++; else out.events_skipped++;
    } catch (err) { out.events_skipped++; }
  }
  return e.json(200, out);
}, $apis.requireAuth());

// ---------- registr AI agentů ----------
// Kolekce ai_agents je zamčená (viz migrace 1785020003) — webhook_url a secret
// nesmí uniknout běžnému členovi. Tady je jediná cesta k ní.

// bezpečná podmnožina pro KAŽDÉHO přihlášeného: v uzlu se agent vybírá jménem
kbRoute("GET", "/ai-agents", (e) => {
  let rows = [];
  try {
    rows = $app.findRecordsByFilter("ai_agents", "id != ''", "name", 200, 0);
  } catch (err) { /* kolekce nemusí existovat na starší instanci */ }
  return e.json(200, {
    agents: rows.map((a) => ({
      id: a.id,
      name: a.getString("name"),
      description: a.getString("description"),
      enabled: a.getBool("enabled"),
    })),
  });
}, $apis.requireAuth());

// plná podoba (vč. webhook_url) — jen správce AI agentů nebo admin. `secret` se
// NIKDY nevrací ani jim; jde jen nastavit nový (vzor API klíčů).
// Pozn.: kontrola je v každém handleru zvlášť — pb_hooks běží v izolovaném VM
// a funkce z okolního scope handler NEVIDÍ (viz hlavička helpers.js).
kbRoute("GET", "/ai-agents/admin", (e) => {
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const { publicBaseUrl, jeAdmin, jeAdminNeboAiManazer } = require(`${__hooks}/helpers.js`);
  if (!jeAdminNeboAiManazer(e.auth)) {
    return e.json(403, { error: t(userLang(e.auth), "err.aiManagerOnly") });
  }
  let rows = [];
  try {
    rows = $app.findRecordsByFilter("ai_agents", "id != ''", "name", 200, 0);
  } catch (err) { /* prázdný registr */ }
  // Adresa, kterou SERVER opravdu posílá agentům — ne to, co má správce v prohlížeči.
  // Ty dvě se můžou lišit (reverzní proxy, LAN vs. veřejná doména) a rozdíl je tiše
  // fatální: agent by se ozval jinam, běh by zůstal viset až na hlídač.
  const base = publicBaseUrl($app);
  return e.json(200, {
    callback_url: (base || "") + "/api/kb/agent-callback",   // stará cesta žije dál (přechod), rozdávat se má nová
    // localhost dostane každá čerstvá instalace z „Application URL" PocketBase —
    // vypadá to platně, ale n8n běžící jinde by volalo samo sebe
    callback_url_warn: !base || /^https?:\/\/(localhost|127\.0\.0\.1|\[?::1\]?)(:|\/|$)/i.test(base),
    agents: rows.map((a) => ({
      id: a.id,
      name: a.getString("name"),
      description: a.getString("description"),
      webhook_url: a.getString("webhook_url"),
      enabled: a.getBool("enabled"),
      has_secret: !!a.getString("secret"),
      allowed_emails: (() => { try { return JSON.parse(a.getString("allowed_emails") || "[]"); } catch (err) { return []; } })(),
      owner_email: a.getString("owner_email"),
      updated: a.getString("updated"),
    })),
  });
}, $apis.requireAuth());

// založení i úprava; prázdný `secret` v těle znamená „nech stávající"
kbRoute("POST", "/ai-agents/save", (e) => {
  const { jeAdmin, jeAdminNeboAiManazer } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (!jeAdminNeboAiManazer(e.auth)) {
    return e.json(403, { error: t(L, "err.aiManagerOnly") });
  }
  const info = e.requestInfo().body || {};
  const name = String(info.name || "").trim().slice(0, 100);
  if (!name) return e.json(400, { error: t(L, "err.agentNameRequired") });
  const url = String(info.webhook_url || "").trim();
  if (!/^https?:\/\/.+/i.test(url)) return e.json(400, { error: t(L, "err.agentUrlRequired") });
  // hostovaná instance: webhook agenta nesmí mířit na privátní/lokální adresu (server na ni POSTuje běhy) — stejně jako AI nastavení
  // (výjimka: adaptér Hermese na vlastním serveru, KB_PRIVATE_WEBHOOK_HOSTS — viz webhookVyjimka)
  const H = require(`${__hooks}/helpers.js`);
  if (!H.webhookVyjimka(url) && H.aiHostBlocked(url)) return e.json(400, { error: t(L, "err.aiHostPrivate") });

  let rec;
  if (info.id) {
    try {
      rec = $app.findRecordById("ai_agents", String(info.id));
    } catch (err) {
      return e.json(404, { error: t(L, "err.agentNotFound") });
    }
  } else {
    rec = new Record($app.findCollectionByNameOrId("ai_agents"));
    rec.set("owner", e.auth.id);
    rec.set("owner_email", e.auth.email());
  }
  rec.set("name", name);
  rec.set("description", String(info.description || "").slice(0, 500));
  rec.set("webhook_url", url);
  rec.set("enabled", info.enabled !== false);
  // kdo smí agenta spustit; prázdné = kdokoli z instance
  if (info.allowed_emails !== undefined) {
    const raw = Array.isArray(info.allowed_emails) ? info.allowed_emails : [];
    const clean = [];
    for (const x of raw.slice(0, 200)) {
      const em = String(x || "").trim().toLowerCase();
      if (em && clean.indexOf(em) < 0) clean.push(em);
    }
    rec.set("allowed_emails", clean);
  }
  // prázdné tajemství = ponechat stávající (formulář ho nikdy nedostane zpět)
  if (info.secret !== undefined && String(info.secret).trim() !== "") {
    rec.set("secret", String(info.secret).trim().slice(0, 200));
  }
  try {
    $app.save(rec);
  } catch (err) {
    // jediný unique index na kolekci je název
    return e.json(400, { error: t(L, "err.agentNameTaken") });
  }
  return e.json(200, {
    agent: {
      id: rec.id, name: rec.getString("name"), description: rec.getString("description"),
      webhook_url: rec.getString("webhook_url"), enabled: rec.getBool("enabled"),
      has_secret: !!rec.getString("secret"),
      allowed_emails: (() => { try { return JSON.parse(rec.getString("allowed_emails") || "[]"); } catch (err) { return []; } })(),
    },
  });
}, $apis.requireAuth());

kbRoute("POST", "/ai-agents/delete", (e) => {
  const { jeAdmin, jeAdminNeboAiManazer } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (!jeAdminNeboAiManazer(e.auth)) {
    return e.json(403, { error: t(L, "err.aiManagerOnly") });
  }
  try {
    $app.delete($app.findRecordById("ai_agents", String((e.requestInfo().body || {}).id || "")));
  } catch (err) {
    return e.json(404, { error: t(L, "err.agentNotFound") });
  }
  return e.json(200, { success: true });
}, $apis.requireAuth());

// ---------- automatizační pravidla (session UI) ----------
// Pravidla spravuje EDITOR MAPY (mapEditAccess) — kolekce je zamčená, tohle je
// jediná session cesta. Tvar pravidla drží validateRuleInput (sdílená s v1/MCP).

// ---------- pravidla (session) ----------
// Jádro (validace, limity, toggle, šablony) je v rules-api.js — SPOLEČNÉ s v1 API.
// Tady jen: přihlášení, nalezení mapy a právo editora (mapEditAccess).
kbRoute("GET", "/rules", (e) => {
  const R = require(`${__hooks}/rules-api.js`);
  const m = R.editableMapSession($app, e, (e.requestInfo().query || {}).map);
  if (m.error) return e.json(m.error.status, m.error.body);
  const r = R.listRules($app, m.map);
  return e.json(r.status, r.body);
}, $apis.requireAuth());

kbRoute("POST", "/rules/save", (e) => {
  const R = require(`${__hooks}/rules-api.js`);
  const info = e.requestInfo().body || {};
  const m = R.editableMapSession($app, e, info.map);
  if (m.error) return e.json(m.error.status, m.error.body);
  let rec = null;
  if (info.id) {
    const f = R.findRule($app, m.map, info.id, m.lang);
    if (f.error) return e.json(f.error.status, f.error.body);
    rec = f.rec;
  }
  const r = R.saveRule($app, m.map, rec, info, { lang: m.lang, userEmail: e.auth.email() });
  return e.json(r.status, r.body);
}, $apis.requireAuth());

kbRoute("POST", "/rules/delete", (e) => {
  const R = require(`${__hooks}/rules-api.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  let rec;
  try {
    rec = $app.findRecordById("automation_rules", String((e.requestInfo().body || {}).id || ""));
  } catch (err) {
    return e.json(404, { error: t(L, "err.ruleNotFound") });
  }
  const m = R.editableMapSession($app, e, rec.getString("map"));
  if (m.error) return e.json(m.error.status, m.error.body);
  const r = R.deleteRule($app, rec);
  return e.json(r.status, r.body);
}, $apis.requireAuth());

// ---------- UDÁLOSTI a PŘIPOMÍNKY K UZLŮM (session; jádro events-api.js) ----------
// Zápis jde jen tudy (kolekce mají create/update/delete rule = null); čtení má
// klient i přes RLS (realtime v kalendáři), routa GET dává hotové DTO s e-maily.
kbRoute("GET", "/events", (e) => {
  const E = require(`${__hooks}/events-api.js`);
  const r = E.listEvents($app, e.auth, e.requestInfo().query || {});
  return e.json(r.status, r.body);
}, $apis.requireAuth());

kbRoute("POST", "/events/save", (e) => {
  const E = require(`${__hooks}/events-api.js`);
  const { userLang, t } = require(`${__hooks}/i18n.js`);
  const { minuteLimitHit } = require(`${__hooks}/helpers.js`);
  const L = userLang(e.auth);
  // brzda jako u Můj den: 60 zápisů za minutu na účet stačí i asistentovi, skript nezaplní DB
  if (minuteLimitHit($app.store(), "evsave:" + e.auth.id, 60)) return e.json(429, { error: t(L, "err.tooManyRequests") });
  const info = e.requestInfo().body || {};
  let rec = null;
  if (info.id) {
    const f = E.findEvent($app, info.id, e.auth, L);
    if (f.error) return e.json(f.error.status, f.error.body);
    rec = f.rec;
  }
  const r = E.saveEvent($app, e.auth, rec, info, { lang: L });
  return e.json(r.status, r.body);
}, $apis.requireAuth());

// víc událostí najednou (z pozvánky / rozpisu): {items: [...], calendar?, participants?, remind_before_min?} — vše, nebo nic
kbRoute("POST", "/events/batch", (e) => {
  const E = require(`${__hooks}/events-api.js`);
  const { userLang, t } = require(`${__hooks}/i18n.js`);
  const { minuteLimitHit } = require(`${__hooks}/helpers.js`);
  const L = userLang(e.auth);
  if (minuteLimitHit($app.store(), "evsave:" + e.auth.id, 60)) return e.json(429, { error: t(L, "err.tooManyRequests") });
  const r = E.createEventsBatch($app, e.auth, e.requestInfo().body || {}, { lang: L });
  return e.json(r.status, r.body);
}, $apis.requireAuth());

// smazat celou sérii (události založené najednou z jedné pozvánky) — jen ty, které uživatel smí měnit
kbRoute("POST", "/events/delete-series", (e) => {
  const E = require(`${__hooks}/events-api.js`);
  const { userLang } = require(`${__hooks}/i18n.js`);
  const r = E.deleteSeries($app, e.auth, (e.requestInfo().body || {}).series, userLang(e.auth));
  return e.json(r.status, r.body);
}, $apis.requireAuth());

kbRoute("POST", "/events/delete", (e) => {
  const E = require(`${__hooks}/events-api.js`);
  const { userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const f = E.findEvent($app, (e.requestInfo().body || {}).id, e.auth, L);
  if (f.error) return e.json(f.error.status, f.error.body);
  const r = E.deleteEvent($app, e.auth, f.rec, L);
  return e.json(r.status, r.body);
}, $apis.requireAuth());

// rozhodnutí o nepřítomnosti (schvalování zapnuté na kalendáři) — správce/manažer
kbRoute("POST", "/events/decide", (e) => {
  const E = require(`${__hooks}/events-api.js`);
  const { userLang, t } = require(`${__hooks}/i18n.js`);
  const { minuteLimitHit } = require(`${__hooks}/helpers.js`);
  const L = userLang(e.auth);
  if (minuteLimitHit($app.store(), "evsave:" + e.auth.id, 60)) return e.json(429, { error: t(L, "err.tooManyRequests") });
  const info = e.requestInfo().body || {};
  const f = E.findEvent($app, info.id, e.auth, L);
  if (f.error) return e.json(f.error.status, f.error.body);
  const r = E.decideAbsence($app, e.auth, f.rec, info, { lang: L });
  return e.json(r.status, r.body);
}, $apis.requireAuth());

// pozvaný se z události odebere sám (vlastník ji maže, ne opouští)
kbRoute("POST", "/events/leave", (e) => {
  const E = require(`${__hooks}/events-api.js`);
  const { userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const f = E.findEvent($app, (e.requestInfo().body || {}).id, e.auth, L);
  if (f.error) return e.json(f.error.status, f.error.body);
  const r = E.leaveEvent($app, e.auth, f.rec, L);
  return e.json(r.status, r.body);
}, $apis.requireAuth());

// ---------- SDÍLENÉ KALENDÁŘE (týmový kalendář, 14. 10. 2026) ----------
// Seznam vidí každý člen (vč. archivovaných — UI je schová, filtr si je pamatuje);
// zakládá a mění jen admin/manager (jádro saveCalendar). Archivace = /calendars/save {archived:true}; smazání i s událostmi = /calendars/delete.
kbRoute("GET", "/calendars", (e) => {
  const E = require(`${__hooks}/events-api.js`);
  const r = E.listCalendars($app, e.auth);
  return e.json(r.status, r.body);
}, $apis.requireAuth());

kbRoute("POST", "/calendars/save", (e) => {
  const E = require(`${__hooks}/events-api.js`);
  const { userLang, t } = require(`${__hooks}/i18n.js`);
  const { minuteLimitHit } = require(`${__hooks}/helpers.js`);
  const L = userLang(e.auth);
  if (minuteLimitHit($app.store(), "calsave:" + e.auth.id, 30)) return e.json(429, { error: t(L, "err.tooManyRequests") });
  const info = e.requestInfo().body || {};
  let rec = null;
  if (info.id) {
    rec = E.kalendarZaznam($app, info.id, { jenId: true });
    if (!rec) return e.json(404, { error: t(L, "err.calendarNotFound", { name: String(info.id).slice(0, 80) }) });
  }
  const r = E.saveCalendar($app, e.auth, rec, info, { lang: L });
  return e.json(r.status, r.body);
}, $apis.requireAuth());

// smazání kalendáře i s jeho událostmi — správce/manažer (archivace = /calendars/save {archived:true})
kbRoute("POST", "/calendars/delete", (e) => {
  const E = require(`${__hooks}/events-api.js`);
  const { userLang, t } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const info = e.requestInfo().body || {};
  const { minuteLimitHit } = require(`${__hooks}/helpers.js`);
  if (minuteLimitHit($app.store(), "calsave:" + e.auth.id, 30)) return e.json(429, { error: t(L, "err.tooManyRequests") });
  const rec = E.kalendarZaznam($app, info.id, { jenId: true });
  if (!rec) return e.json(404, { error: t(L, "err.calendarNotFound", { name: String(info.id || "").slice(0, 80) }) });
  const r = E.deleteCalendar($app, e.auth, rec, L);
  return e.json(r.status, r.body);
}, $apis.requireAuth());

// kdo je pryč (nepřítomnosti v okně dní; výchozí dnes…+14) — vidí každý člen,
// stejně jako sdílený kalendář sám
kbRoute("GET", "/away", (e) => {
  const E = require(`${__hooks}/events-api.js`);
  const q = e.requestInfo().query || {};
  const r = E.listAway($app, q, e.auth);
  return e.json(r.status, r.body);
}, $apis.requireAuth());

kbRoute("GET", "/node-reminders", (e) => {
  const E = require(`${__hooks}/events-api.js`);
  const q = e.requestInfo().query || {};
  const r = E.listNodeReminders($app, e.auth, q.map, q.node_id);
  return e.json(r.status, r.body);
}, $apis.requireAuth());

kbRoute("POST", "/node-reminders/save", (e) => {
  const E = require(`${__hooks}/events-api.js`);
  const { userLang } = require(`${__hooks}/i18n.js`);
  const info = e.requestInfo().body || {};
  const r = E.saveNodeReminder($app, e.auth, info.map, info.node_id, info, { lang: userLang(e.auth) });
  return e.json(r.status, r.body);
}, $apis.requireAuth());

kbRoute("POST", "/node-reminders/delete", (e) => {
  const E = require(`${__hooks}/events-api.js`);
  const { userLang } = require(`${__hooks}/i18n.js`);
  const r = E.deleteNodeReminder($app, e.auth, (e.requestInfo().body || {}).id, userLang(e.auth));
  return e.json(r.status, r.body);
}, $apis.requireAuth());

// log běhů — jednotný tvar pro UI (kolekce rule_runs je čitelná i přímo přes
// RLS, ale routa drží DTO a filtr na pravidlo)
kbRoute("GET", "/rule-runs", (e) => {
  const R = require(`${__hooks}/rules-api.js`);
  const q = e.requestInfo().query || {};
  const m = R.editableMapSession($app, e, q.map);
  if (m.error) return e.json(m.error.status, m.error.body);
  const r = R.listRuleRuns($app, m.map, q);
  return e.json(r.status, r.body);
}, $apis.requireAuth());

// ---------- šablony pravidel (knihovna instance) ----------
// Číst smí každý přihlášený, přepsat/smazat jen autor nebo admin (rules-api.js).
kbRoute("GET", "/rule-templates", (e) => {
  const R = require(`${__hooks}/rules-api.js`);
  const r = R.listRuleTemplates($app);
  return e.json(r.status, r.body);
}, $apis.requireAuth());

kbRoute("POST", "/rule-templates/save", (e) => {
  const { jeAdmin } = require(`${__hooks}/helpers.js`);
  const R = require(`${__hooks}/rules-api.js`);
  const { userLang } = require(`${__hooks}/i18n.js`);
  const r = R.saveRuleTemplate($app, e.requestInfo().body || {}, { lang: userLang(e.auth), userEmail: e.auth.email(), isAdmin: jeAdmin(e.auth) });
  return e.json(r.status, r.body);
}, $apis.requireAuth());

kbRoute("POST", "/rule-templates/delete", (e) => {
  const { jeAdmin } = require(`${__hooks}/helpers.js`);
  const R = require(`${__hooks}/rules-api.js`);
  const { userLang } = require(`${__hooks}/i18n.js`);
  const r = R.deleteRuleTemplate($app, (e.requestInfo().body || {}).id, { lang: userLang(e.auth), userEmail: e.auth.email(), isAdmin: jeAdmin(e.auth) });
  return e.json(r.status, r.body);
}, $apis.requireAuth());

// ---------- přílohy pro agenta ----------
// Agent běží mimo instanci a nemá účet. K souborům svého uzlu se dostane výhradně
// tokenem SVÉHO běhu — platí jen dokud běh běží a jen pro TENHLE uzel.
// Lookup je v helpers.js — handlery běží v izolovaném VM a funkci z okolního
// scope by NEVIDĚLY (viz hlavička helpers.js).

// seznam příloh uzlu — agent si ho může doptat kdykoli za běhu, takže vidí
// i soubory nahrané až po spuštění
kbRoute("GET", "/agent-files", (e) => {
  const { t } = require(`${__hooks}/i18n.js`);
  const { agentRunByToken, agentRunFiles } = require(`${__hooks}/helpers.js`);
  // stejná brzda jako u callbacku — jsou to nepřihlášené routy s DB lookupem
  const store = $app.store();
  const bucket = Math.floor(Date.now() / 60000);
  const rlKey = "afrl:" + (e.realIP() || "?");
  const prevRl = String(store.get(rlKey) || "").split(":");
  const used = Number(prevRl[0]) === bucket ? Number(prevRl[1]) || 0 : 0;
  if (used >= 120) return e.json(429, { error: t(null, "err.tooManyRequests") });
  store.set(rlKey, bucket + ":" + (used + 1));

  const __t = (e.request.header.get("X-Run-Token") || "").trim()
    || String((e.requestInfo().query || {})["run_token"] || "");
  const run = agentRunByToken($app, __t);
  if (!run) return e.json(401, { error: t(null, "err.invalidRunToken") });
  const rows = agentRunFiles($app, run);
  return e.json(200, {
    files: rows.map((r) => ({
      id: r.id,
      name: r.getString("name") || r.getString("file"),
      size: r.getInt("size"),
      url: "/api/flowmap/agent-file/" + r.id,
    })),
  });
});

// stažení jedné přílohy; soubor je v kolekci `protected`, takže tudy vede
// jediná cesta ven pro stroj bez účtu
kbRoute("GET", "/agent-file/{id}", (e) => {
  const { t } = require(`${__hooks}/i18n.js`);
  const { agentRunByToken } = require(`${__hooks}/helpers.js`);
  // stejná brzda jako u callbacku — jsou to nepřihlášené routy s DB lookupem
  const store = $app.store();
  const bucket = Math.floor(Date.now() / 60000);
  const rlKey = "afrl:" + (e.realIP() || "?");
  const prevRl = String(store.get(rlKey) || "").split(":");
  const used = Number(prevRl[0]) === bucket ? Number(prevRl[1]) || 0 : 0;
  if (used >= 120) return e.json(429, { error: t(null, "err.tooManyRequests") });
  store.set(rlKey, bucket + ":" + (used + 1));

  const __t = (e.request.header.get("X-Run-Token") || "").trim()
    || String((e.requestInfo().query || {})["run_token"] || "");
  const run = agentRunByToken($app, __t);
  if (!run) return e.json(401, { error: t(null, "err.invalidRunToken") });
  let rec;
  try {
    rec = $app.findRecordById("node_files", e.request.pathValue("id"));
  } catch (err) {
    return e.json(404, { error: t(null, "err.fileNotFound") });
  }
  // příloha musí patřit PRÁVĚ tomu uzlu, na který token zní
  if (rec.getString("map") !== run.getString("map") || rec.getString("node_id") !== run.getString("node_id")) {
    return e.json(404, { error: t(null, "err.fileNotFound") });
  }
  const fsys = $app.newFilesystem();
  try {
    fsys.serve(e.response, e.request, rec.baseFilesPath() + "/" + rec.getString("file"),
      rec.getString("name") || rec.getString("file"));
  } finally {
    fsys.close();
  }
});

// ---------- callback agenta ----------
// Bez requireAuth: volá ho n8n, autentizuje se JEDNORÁZOVÝM tokenem běhu.
// Token platí pro jeden uzel a jedno ohlášení — uniklý token nikam jinam nepustí.
kbRoute("POST", "/agent-callback", (e) => {
  const { jsonVal, v1SaveMapData,
    notify, aiManagerEmails, nowUtcString } = require(`${__hooks}/helpers.js`);
  const { t } = require(`${__hooks}/i18n.js`);
  const L = null; // volající je stroj — hlášky v defaultním jazyce

  const clen = Number(e.request.header.get("Content-Length") || 0);
  if (clen > 256 * 1024) return e.json(413, { error: t(L, "err.bodyTooLarge") });

  // Routa je bez přihlášení (autentizuje token běhu), takže potřebuje vlastní
  // brzdu proti hádání tokenů. Fixní minutové okno na zdrojovou IP — stejný
  // levný vzor jako rate-limit API klíčů (helpers.apiKeyAuth).
  const store = $app.store();
  const ip = e.realIP() || "?";
  const bucket = Math.floor(Date.now() / 60000);
  const rlKey = "cbrl:" + ip;
  const prevRl = String(store.get(rlKey) || "").split(":");
  const used = Number(prevRl[0]) === bucket ? Number(prevRl[1]) || 0 : 0;
  if (used >= 60) return e.json(429, { error: t(L, "err.tooManyRequests") });
  store.set(rlKey, bucket + ":" + (used + 1));

  const info = e.requestInfo().body || {};
  const token = String(info.run_token || "");
  if (!/^(?:kbr|fmr)_[A-Za-z0-9]+$/.test(token)) return e.json(401, { error: t(L, "err.invalidRunToken") });

  let run;
  try {
    run = $app.findFirstRecordByFilter("agent_runs", "token_hash = {:h}", { h: $security.sha256(token) });
  } catch (err) {
    return e.json(401, { error: t(L, "err.invalidRunToken") });
  }
  // run_id v těle musí sedět na nalezený běh (konstantní čas — neprozrazovat prefix)
  if (info.run_id !== undefined && !$security.equal(String(info.run_id), run.id)) {
    return e.json(401, { error: t(L, "err.invalidRunToken") });
  }
  const prev = run.getString("status");
  if (prev !== "pending" && prev !== "running") {
    return e.json(409, { error: t(L, "err.runAlreadyClosed") });
  }
  let status = String(info.status || "done");
  if (!["done", "failed"].includes(status)) return e.json(400, { error: t(L, "err.badRunStatus") });
  let result = String(info.result || "").slice(0, 4000);

  // ATOMICKÉ převzetí tokenu (nález S8-02): handlery běží paralelně a dva
  // callbacky se stejným tokenem dřív oba prošly (17/20 pokusů) — běh skončil
  // podle druhého, uzel podle prvního, notifikace 2×. Kdo token přepíše na svou
  // značku, ten běh uzavírá; druhý dostane 409. Bez rowsAffected: stačí přečíst.
  const claim = "claimed:" + $security.randomString(24);
  try {
    $app.db().newQuery("UPDATE agent_runs SET token_hash = {:c} WHERE id = {:id} AND token_hash = {:h} AND status IN ('pending', 'running')")
      .bind({ c: claim, id: run.id, h: $security.sha256(token) }).execute();
    run = $app.findRecordById("agent_runs", run.id);
  } catch (err) {
    return e.json(409, { error: t(L, "err.runAlreadyClosed") });
  }
  if (run.getString("token_hash") !== claim) return e.json(409, { error: t(L, "err.runAlreadyClosed") });

  let map = null, node = null;
  let queued = []; // the next agents' runs — their webhooks are sent after the lock is released
  // The node is ticked as one row action on a FRESH load of the map, repeated when the
  // write is refused (finding S3-01, helpers.withMapWrite) — the callback used to put
  // back whatever a person changed in the map while it was being handled.
  const HW = require(`${__hooks}/helpers.js`);
  const zapis = HW.withMapWrite($app, run.getString("map"), () => {
  map = null; node = null; queued = [];
  try {
    map = $app.findRecordById("goalmaps", run.getString("map"));
    node = jsonVal(map, "nodes", []).find((n) => n.id === run.getString("node_id"));
  } catch (err) { /* mapa mohla mezitím zmizet */ }

  // Zápis mapy v try/catch: po převzetí tokenu by výjimka (validace, maxSize)
  // vrátila 500 a běh by visel `running` s tokenem `claimed:…` až do watchdogu
  // (panel 27. 8.). Výjimka = běh selhal, uzavře se níž s důvodem.
  try {
    if (map && node && status === "done") {
      // uzel se splní jménem automatizace; relayout=false, ať se nepřepíše
      // ruční rozmístění mapy
      const origNodes = jsonVal(map, "nodes", []);
      const origEdges = jsonVal(map, "edges", []);
      const nodes = origNodes.map((n) => (n.id === node.id
        ? Object.assign({}, n, { data: Object.assign({}, n.data, { status: "done" }) })
        : n));
      const saved = v1SaveMapData($app, map, nodes, origEdges, L, false, run.getString("agent_name") || "AI",
        { rulesDepth: run.getInt("depth") || 0, queued: queued }); // hloubka řetězu pravidel platí i přes HTTP (S1-03)
      if (saved.conflict) return HW.MAP_RETRY;
      if (saved.error) {
        // uzel se nedokončil → běh NENÍ „done": garant by dostal „hotovo" nad
        // otevřeným uzlem (nález S8-04)
        try { $app.logger().warn("agent-callback: uzel se nepodařilo označit jako hotový", "run", run.id, "reason", String(saved.error)); } catch (e2) { /* log je bonus */ }
        status = "failed";
        result = ((result ? result + " | " : "") + String(saved.error)).slice(0, 4000);
      }
    }

  } catch (err) {
    try { $app.logger().warn("agent-callback: zápis mapy vyhodil výjimku", "run", run.id, "error", String(err)); } catch (e2) { /* log je bonus */ }
    status = "failed";
    result = ((result ? result + " | " : "") + String((err && err.message) || err)).slice(0, 4000);
  }
  return null;
  });
  if (zapis !== HW.MAP_RETRY) HW.dispatchQueued($app, queued);
  if (zapis === HW.MAP_RETRY) {
    // refused on every round — the node is not done, so the run is not "done" either (S8-04)
    try { $app.logger().warn("agent-callback: the map kept changing, the node was not marked done", "run", run.id); } catch (e2) { /* log is a bonus */ }
    status = "failed";
    result = ((result ? result + " | " : "") + t(L, "err.mapConflict")).slice(0, 4000);
  }
  // uzavření běhu AŽ po pokusu o zápis mapy — stav běhu odpovídá stavu mapy (S8-04)
  run.set("status", status);
  run.set("result", result);
  run.set("finished", nowUtcString());
  run.set("token_hash", ""); // JEDNORÁZOVÝ: další volání se stejným tokenem už klíč nenajde
  $app.save(run);

  // výsledek běhu garantovi uzlu (+ správcům AI, když to selhalo)
  try {
    const d = (node && node.data) || {};
    const targets = {};
    if (d.owner) targets[d.owner] = true;
    if (status === "failed") for (const email of aiManagerEmails($app)) targets[email] = true;
    for (const email of Object.keys(targets)) {
      notify($app, {
        email: email,
        actorEmail: "", // stroj nemá účet — nikdy nevynechávat příjemce
        type: status === "done" ? "agent_done" : "agent_failed",
        mapId: run.getString("map"),
        nodeId: run.getString("node_id"),
        textKey: status === "done"
          ? (result ? "notify.agentDoneResult" : "notify.agentDone")
          : "notify.agentFailed",
        params: {
          agent: run.getString("agent_name"),
          title: run.getString("node_title"),
          project: map ? map.getString("title") : "",
          reason: result,
        },
      });
    }
  } catch (err) {
    try { $app.logger().warn("agent-callback: notifikace výsledku selhala", "run", run.id, "error", String(err)); } catch (e2) { /* log je bonus */ }
  }

  return e.json(200, { success: true, run_id: run.id, status: status });
});

// ---------- AI agents and API keys of members: the administrator's switch (23 Dec 2026) ----------
// GET: anybody signed in learns whether members may connect agents and whether it applies to them
// (`notice` is the sentence for somebody about to connect something new — the connect dialog).
// POST: the administrator turns it on or off. The rule itself lives in helpers.js (agentsForMembers,
// enforced in apiKeyAuth) — these two routes only show and store the value.
kbRoute("GET", "/agents-access", (e) => {
  const { agentsForMembers, jeAdmin } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const members = agentsForMembers($app);
  const allowed = members || jeAdmin(e.auth);
  return e.json(200, { members: members, allowed: allowed, notice: allowed ? "" : t(userLang(e.auth), "err.agentsOffNew") });
}, $apis.requireAuth());

kbRoute("POST", "/agents-access", (e) => {
  const { jeAdmin, saveAgentsForMembers, agentsForMembers } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  if (!jeAdmin(e.auth)) return e.json(403, { error: t(L, "err.adminOnly") });
  const body = e.requestInfo().body || {};
  // strictly a boolean: "false" (a string) read as true would turn agents ON by a typo
  if (body.members !== true && body.members !== false) return e.json(400, { error: t(L, "err.agentsSwitchValue") });
  saveAgentsForMembers($app, body.members);
  return e.json(200, { success: true, members: agentsForMembers($app) });
}, $apis.requireAuth());

// ---------- per-user API klíče (B2) — základ pro API/MCP přístup ----------
// Token se ukládá jen jako sha256 hash; plaintext se vrátí JEN jednou.
kbRoute("POST", "/api-keys", (e) => {
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  // the administrator's switch: a member makes no new key while agents and keys are off
  if (!require(`${__hooks}/helpers.js`).agentsAllowedFor($app, e.auth)) return e.json(403, { error: t(L, "err.agentsOffNew") });
  const info = e.requestInfo().body || {};
  // strop klíčů na účet: rate-limit je per klíč, bez stropu by šel obejít N klíči
  const existing = $app.findRecordsByFilter("api_keys", "owner = {:o}", "", 21, 0, { o: e.auth.id });
  if (existing.length >= 20) return e.json(400, { error: t(L, "err.tooManyKeys") });
  const label = String(info.label || "").trim().slice(0, 100);
  // "OAuth: <app>" is how a connection made by sign-in is named — the app lists those apart from
  // the hand-made keys (My account → Connected apps), so a hand-made key cannot take that name
  if (/^oauth:/i.test(label)) return e.json(400, { error: t(L, "err.keyLabelReserved") });
  // scope: nezadaný = read; NEPLATNÁ hodnota je CHYBA, ne tiché snížení na read
  // (nález P6-05: agent pak záhadně dostával 403 na zápis a rotace scope nemění,
  // takže překlep zůstal navždy). Stejná přísnost jako u expires_at o pár řádků níž.
  let scope = "read";
  if (info.scope !== undefined && info.scope !== null && String(info.scope) !== "") {
    if (!["read", "read_write"].includes(String(info.scope))) return e.json(400, { error: t(L, "err.badScope") });
    scope = String(info.scope);
  }
  const expiresRaw = String(info.expires_at || "").trim();
  let expiresAt = "";
  if (expiresRaw) {
    // jen YYYY-MM-DD v budoucnosti; ukládá se konec dne, ať klíč platí celý zadaný den
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiresRaw) || isNaN(Date.parse(expiresRaw))) {
      return e.json(400, { error: t(L, "err.badExpiry") });
    }
    expiresAt = expiresRaw + "T23:59:59.999Z";
    if (Date.parse(expiresAt) <= Date.now()) return e.json(400, { error: t(L, "err.badExpiry") });
  }
  const token = "kb_user_" + $security.randomString(40);
  const rec = new Record($app.findCollectionByNameOrId("api_keys"));
  rec.set("owner", e.auth.id);
  rec.set("token_hash", $security.sha256(token));
  rec.set("label", label);
  rec.set("scope", scope);
  rec.set("expires_at", expiresAt);
  rec.set("use_count", 0);
  $app.save(rec);
  return e.json(200, { id: rec.id, label: label, scope: scope, expires_at: expiresAt,
    token: token, note: t(L, "err.tokenShownOnce") });
}, $apis.requireAuth());

kbRoute("GET", "/api-keys", (e) => {
  const rows = $app.findRecordsByFilter("api_keys", "owner = {:o}", "-created", 200, 0, { o: e.auth.id });
  // the administrator's switch: the lists stay visible (and a member can still disconnect), with
  // one sentence saying why nothing answers — `notice` is "" when access is allowed
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const blocked = !require(`${__hooks}/helpers.js`).agentsAllowedFor($app, e.auth);
  // what the agent did through /mcp, newest first (written by mcp-tools.js noteToolCall): the tool's
  // title in the account's language and its kind, so the app needs no table of tools of its own
  const { TOOL_META, TITLES_CS } = require(`${__hooks}/mcp-tools.js`);
  const L = userLang(e.auth);
  const recentOf = (r) => {
    const list = require(`${__hooks}/helpers.js`).jsonVal(r, "recent", []);
    // (the writer keeps at most 20 lines; no second cut here, so the list shows exactly what is stored)
    return (Array.isArray(list) ? list : []).slice().reverse().map((x) => {
      const name = String((x && x.n) || "");
      const m = TOOL_META[name];
      const k = m ? String(m[1]).charAt(0) : "r";
      return {
        at: String((x && x.t) || ""), tool: name,
        title: (L === "cs" && TITLES_CS[name]) || (m ? m[0] : name),
        kind: k === "r" ? "read" : k === "d" ? "delete" : "write",
        failed: !!(x && x.f === 1),
      };
    });
  };
  return e.json(200, { blocked: blocked, notice: blocked ? t(L, "err.agentsOffForMembers") : "", keys: rows.map((r) => ({
    id: r.id, label: r.getString("label"),
    scope: r.getString("scope") || "read", // prázdné (před-migrační) = read
    profile: r.getString("profile"), // "personal" = an agent from the web with the narrower set of tools
    // the name of the app when the record is a connection made by sign-in (OAuth), "" for a hand-made key
    client: r.getString("label").indexOf("OAuth: ") === 0 ? r.getString("label").slice(7) : "",
    expires_at: r.getString("expires_at"),
    use_count: r.getInt("use_count"),
    last_used: r.getString("last_used"), created: r.getString("created"),
    recent: recentOf(r),
  })) });
}, $apis.requireAuth());

// rotace: nový token na stejném záznamu (label/scope/expirace zůstávají),
// starý token přestává platit okamžitě. updateRule kolekce zůstává null — jen server.
kbRoute("POST", "/api-keys/rotate", (e) => {
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const id = String((e.requestInfo().body || {}).id || "");
  let rec;
  try {
    rec = $app.findRecordById("api_keys", id);
  } catch (err) {
    return e.json(404, { error: t(L, "err.keyNotFound") });
  }
  // 404 i pro cizí klíč — neprozrazovat existenci id (stejný vzor jako v1 mapy)
  if (rec.getString("owner") !== e.auth.id) return e.json(404, { error: t(L, "err.keyNotFound") });
  // the administrator's switch: no fresh token for a member while agents and keys are off
  if (!require(`${__hooks}/helpers.js`).agentsAllowedFor($app, e.auth)) return e.json(403, { error: t(L, "err.agentsOffNew") });
  const token = "kb_user_" + $security.randomString(40);
  rec.set("token_hash", $security.sha256(token));
  $app.save(rec);
  return e.json(200, { id: rec.id, label: rec.getString("label"),
    scope: rec.getString("scope") || "read", expires_at: rec.getString("expires_at"),
    token: token, note: t(L, "err.tokenShownOnce") });
}, $apis.requireAuth());

kbRoute("POST", "/api-keys/delete", (e) => {
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const L = userLang(e.auth);
  const id = String((e.requestInfo().body || {}).id || "");
  try {
    const rec = $app.findRecordById("api_keys", id);
    // 404 i pro cizí klíč — neprozrazovat existenci id
    if (rec.getString("owner") !== e.auth.id) return e.json(404, { error: t(L, "err.keyNotFound") });
    $app.delete(rec);
  } catch (err) {
    return e.json(404, { error: t(L, "err.keyNotFound") });
  }
  return e.json(200, { success: true });
}, $apis.requireAuth());

// Ověřený API endpoint (základ pro MCP/integrace): autentizace přes API klíč
// v hlavičce Authorization: Bearer kb_user_... (PŘECHOD: staré fm_user_ platí dál; NE přes cookie/JWT — samostatná routa,
// bez requireAuth, aby nekolidovala se standardním přihlášením). Vrací mapy, které
// VLASTNÍK KLÍČE VIDÍ (vlastní, týmové, sdílené jemu) — zrcadlo userSeesMap bez
// veřejných cizích; filtr v DOTAZU jako Můj den/Organizace, autorita je mapAccessLevel.
// Každá položka nese `access` (owner/edit/work/read), aby klient věděl, co smí.
kbRoute("GET", "/v1/maps", (e) => {
  const { jsonVal, apiKeyAuth, mapAccessLevel, shareRowsFor } = require(`${__hooks}/helpers.js`);
  const a = apiKeyAuth($app, e, "read");
  if (a.error) return e.json(a.status, { error: a.error });
  const wantArchived = String((e.requestInfo().query || {})["archived"] || "") === "1";
  const email = a.user.email();
  // org mapa (kind=org) v seznamu NENÍ — aplikace ji z Projektů filtruje (Home.jsx),
  // struktura má vlastní GET /v1/org-structure; get_map podle id dál funguje
  const rows = $app.findRecordsByFilter("goalmaps",
    '(owner = {:o} || team_access != "" || map_shares_via_map.email ?= {:e}) && archived = {:ar} && kind != "org"', "-updated", 200, 0,
    { o: a.user.id, e: email, ar: wantArchived });
  const shareRows = shareRowsFor($app, email); // jedním dotazem, ne 200×
  const maps = [];
  for (const mp of rows) {
    const level = mapAccessLevel($app, mp, a.user.id, email, { shareRows: shareRows });
    if (!level) continue;
    maps.push({
      id: mp.id, title: mp.getString("title"),
      project_number: Number(mp.get("project_number")) || 0,
      node_count: jsonVal(mp, "nodes", []).length,
      updated: mp.getString("updated"),
      access: mp.getString("owner") === a.user.id ? "owner" : level,
      kind: mp.getString("kind") === "org" ? "org" : (mp.getString("kind") === "process" ? "process" : "project"),   // = detail
    });
  }
  return e.json(200, { maps: maps });
});

// ---------- v1: stránky (14. 10. 2026) — externí agent (MCP) píše HTML sám ----------
// Stejné stropy a vlastnictví jako panel (stranky.js). `share_url` jen když je odkaz zapnutý.
kbRoute("GET", "/v1/pages", (e) => {
  const { apiKeyAuth } = require(`${__hooks}/helpers.js`);
  const S = require(`${__hooks}/stranky.js`);
  const { t } = require(`${__hooks}/i18n.js`);
  const a = apiKeyAuth($app, e, "read");
  if (a.error) return e.json(a.status, { error: a.error });
  if (!S.limity().zapnuto) return e.json(404, { error: t(a.lang, "err.pagesOff") });
  const pages = S.seznam($app, a.user.id, {}).map((r) => S.v1Dto($app, e, r, false));
  return e.json(200, { pages: pages });
});
kbRoute("GET", "/v1/pages/{id}", (e) => {
  const { apiKeyAuth } = require(`${__hooks}/helpers.js`);
  const S = require(`${__hooks}/stranky.js`);
  const { t } = require(`${__hooks}/i18n.js`);
  const a = apiKeyAuth($app, e, "read");
  if (a.error) return e.json(a.status, { error: a.error });
  const rec = S.limity().zapnuto ? S.najdi($app, a.user.id, e.request.pathValue("id")) : null;
  if (!rec) return e.json(404, { error: t(a.lang, "err.pageNotFound") });
  return e.json(200, { page: S.v1Dto($app, e, rec, true) });
});
// ---------- v1: obrázky (29. 10. 2026) — externí agent (MCP) nechá nakreslit obrázek, hned ho dostane ----------
// {prompt, title, text?, format?} → zadání + kreslení v jednom požadavku (sekundy); stejná brzda a kredity jako karta
kbRoute("POST", "/v1/images", (e) => {
  const { apiKeyAuth, publicBaseUrlFromRequest } = require(`${__hooks}/helpers.js`);
  const { t, userLang } = require(`${__hooks}/i18n.js`);
  const O = require(`${__hooks}/obrazky.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  if (!O.dostupne($app)) return e.json(404, { error: t(userLang(a.user), "err.imagesOff") });
  const b = e.requestInfo().body || {};
  const F = require(`${__hooks}/chat-obrazky.js`).FORMATY;
  let rec;
  try {
    rec = O.zaloz($app, a.user.id, { prompt: String(b.prompt || ""), title: String(b.title || ""), text: String(b.text || ""), preset: F[String(b.format || "")] || "ctverec" }, {});
  } catch (err) {
    if (err && err.klic) return e.json(err.status || 400, { error: t(userLang(a.user), err.klic, err.params || {}) });
    throw err;
  }
  const r = O.vytvorit($app, { auth: a.user }, { id: rec.id });
  if (r.status !== 200) { try { $app.delete(rec); } catch (err) { /* nevadí */ } return e.json(r.status, r.body); }
  const o = r.body.obrazek;
  o.url = publicBaseUrlFromRequest($app, e, { prednostPozadavku: true }).replace(/\/+$/, "") + o.url;
  return e.json(200, { image: o });
}, $apis.bodyLimit(16 * 1024));

// {title, html, team_visible?} → hotová stránka
kbRoute("POST", "/v1/pages", (e) => {
  const { apiKeyAuth } = require(`${__hooks}/helpers.js`);
  const S = require(`${__hooks}/stranky.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const b = e.requestInfo().body || {};
  try {
    const rec = S.zaloz($app, a.user.id, { title: String(b.title || ""), html: String(b.html || ""), team_visible: !!b.team_visible, zadani: "" });
    return e.json(200, { page: S.v1Dto($app, e, rec, false) });
  } catch (err) { return S.v1Chyba(e, a.user, err); }
});
// {html?, title?} → nová verze (předchozí se schová)
kbRoute("POST", "/v1/pages/{id}", (e) => {
  const { apiKeyAuth } = require(`${__hooks}/helpers.js`);
  const S = require(`${__hooks}/stranky.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const b = e.requestInfo().body || {};
  const id = e.request.pathValue("id");
  try {
    let rec;
    if (b.html != null && String(b.html).trim()) rec = S.ulozHtml($app, a.user.id, id, { html: String(b.html), title: b.title != null ? String(b.title) : null });
    else if (b.title != null) rec = S.prejmenuj($app, a.user.id, id, String(b.title));
    else throw Object.assign(new Error("err.pageNoHtml"), { status: 400, klic: "err.pageNoHtml" });
    return e.json(200, { page: S.v1Dto($app, e, rec, false) });
  } catch (err) { return S.v1Chyba(e, a.user, err); }
});
// {action: link_on|link_off|link_new|team_on|team_off}
kbRoute("POST", "/v1/pages/{id}/share", (e) => {
  const { apiKeyAuth } = require(`${__hooks}/helpers.js`);
  const S = require(`${__hooks}/stranky.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const b = e.requestInfo().body || {};
  const id = e.request.pathValue("id");
  const akce = { link_on: "zapnout", link_off: "vypnout", link_new: "obnovit" }[String(b.action || "")];
  try {
    let rec;
    if (akce) rec = S.sdileni($app, a.user.id, id, akce);
    else if (b.action === "team_on" || b.action === "team_off") rec = S.nastavTym($app, a.user.id, id, b.action === "team_on");
    else if (b.action === "user_on" || b.action === "user_off") rec = S.sdilejS($app, a.user.id, id, b.action === "user_on" ? "pridat" : "odebrat", String(b.email || ""));
    else throw Object.assign(new Error("err.pageBadAction"), { status: 400, klic: "err.pageBadAction" });
    return e.json(200, { page: S.v1Dto($app, e, rec, false) });
  } catch (err) { return S.v1Chyba(e, a.user, err); }
});
kbRoute("DELETE", "/v1/pages/{id}", (e) => {
  const { apiKeyAuth } = require(`${__hooks}/helpers.js`);
  const S = require(`${__hooks}/stranky.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  try { S.smazat($app, a.user.id, e.request.pathValue("id")); return e.json(200, { ok: true }); } catch (err) { return S.v1Chyba(e, a.user, err); }
});

// Organizační struktura pro integrace/MCP — JEN ČTENÍ. Jmenování držitelů
// a zástupců zůstává v aplikaci (admin): v1 kontrakt role NEČTE (klíč nesmí
// eskalovat), takže admin-only zápis přes klíč nabídnout nejde.
kbRoute("GET", "/v1/org-structure", (e) => {
  const { apiKeyAuth, findOrgMap, orgStructureRows } = require(`${__hooks}/helpers.js`);
  const a = apiKeyAuth($app, e, "read");
  if (a.error) return e.json(a.status, { error: a.error });
  const map = findOrgMap($app);
  if (!map) return e.json(200, { exists: false, positions: [] });
  return e.json(200, { exists: true, map_id: map.id, positions: orgStructureRows(map) });
});

// Lidé instance pro integrace/MCP — JEN ČTENÍ. Bez toho agent neměl jak zjistit,
// komu smí práci přiřadit (nález P6-02): GET /members byl jen pro session.
// Stejná bezpečná podmnožina polí jako /members (memberRows) + externí kontakty,
// které vlastník klíče smí vidět (pseudo-e-mail jde použít jako owner).
// Klíč nesmí eskalovat: žádný zápis, žádné notify_prefs, role se vrací jen
// jako informace (stejně jako v aplikaci každému přihlášenému).
kbRoute("GET", "/v1/members", (e) => {
  const { apiKeyAuth, memberRows, externalContactRows } = require(`${__hooks}/helpers.js`);
  const a = apiKeyAuth($app, e, "read");
  if (a.error) return e.json(a.status, { error: a.error });
  const members = memberRows($app).map((m) => ({
    id: m.id, email: m.email, full_name: m.full_name, name: m.name, role: m.role,
  }));
  return e.json(200, { members: members, external_contacts: externalContactRows($app, a.user.id) });
});

// Přehled „Organizace" pro integrace/MCP (get_portfolio) — spočítaný nad mapami,
// které VLASTNÍK KLÍČE vidí (buildPortfolio: týmové + sdílené, soukromé ani do
// součtů). Role se v souladu s v1 kontraktem NEČTE: i člen dostane souhrn svého
// rozsahu (rozhodnutí Richarda 26. 8. 2026). V aplikaci stránku vidí admin a
// manager, ale klíč tu neumí víc než člověk v prohlížeči — jen jeho mapy.
// Rate-limit: apiKeyAuth (120 čtení/min na klíč) + 60/min na uživatele (sdílené se session).
kbRoute("GET", "/v1/portfolio", (e) => {
  const { apiKeyAuth, buildPortfolio, minuteLimitHit } = require(`${__hooks}/helpers.js`);
  const { t } = require(`${__hooks}/i18n.js`);
  const a = apiKeyAuth($app, e, "read");
  if (a.error) return e.json(a.status, { error: a.error });
  // nejtěžší dotaz v1: limit NA ČLOVĚKA (jako session /portfolio 60/min), ne jen na klíč —
  // 20 klíčů × 120/min by z členského účtu položilo instanci (bezpečnostní panel 26. 8.)
  if (minuteLimitHit($app.store(), "pfrl:" + a.user.id, 60)) return e.json(429, { error: t(a.lang, "err.tooManyRequests") });
  const today = String((e.requestInfo().query || {})["today"] || "");
  if (today && !/^\d{4}-\d{2}-\d{2}$/.test(today)) return e.json(400, { error: t(a.lang, "err.badDate") });
  // one walk through all the projects at a time on the instance (chat-queue.js walking): the others wait for their turn
  const walk = require(`${__hooks}/chat-queue.js`).walking(() => buildPortfolio($app, a.user.id, a.user.email(), { today: today, untitled: t(a.lang, "misc.untitled") }));
  if (!walk) return e.json(429, { error: t(a.lang, "err.tooManyRequests") });
  const data = walk.value;
  e.response.header().set("Cache-Control", "private, no-store");
  e.response.header().add("Vary", "Authorization");
  return e.json(200, data);
});

// ---------- v1: the key owner's day and search across projects (23 Dec 2026) ----------
// Two reads for personal assistants ("what do I have today", "where is the task about the invoice"). Both
// reuse what the app already computes — buildMyDay (the My day panel) and the assistant's weighted search
// (chat-hledani.js) — so an agent and the app never disagree about what is whose work or what a person can see.
// Both walk every map the owner can read, hence the limit per PERSON, not per key (like /v1/portfolio),
// in buckets of their own: an agent in a loop must not lock the person out of My day in the app.
kbRoute("GET", "/v1/my-day", (e) => {
  const { apiKeyAuth, buildMyDay, minuteLimitHit } = require(`${__hooks}/helpers.js`);
  const { t } = require(`${__hooks}/i18n.js`);
  const a = apiKeyAuth($app, e, "read");
  if (a.error) return e.json(a.status, { error: a.error });
  if (minuteLimitHit($app.store(), "mdv1:" + a.user.id, 60)) return e.json(429, { error: t(a.lang, "err.tooManyRequests") });
  const today = String((e.requestInfo().query || {})["today"] || "");
  if (today && !/^\d{4}-\d{2}-\d{2}$/.test(today)) return e.json(400, { error: t(a.lang, "err.badDate") });
  // one walk through all the projects at a time on the instance (chat-queue.js walking): the others wait for their turn
  const walk = require(`${__hooks}/chat-queue.js`).walking(() => buildMyDay($app, a.user.id, a.user.email(), { today: today, untitled: t(a.lang, "misc.untitled") }));
  if (!walk) return e.json(429, { error: t(a.lang, "err.tooManyRequests") });
  const day = walk.value;
  e.response.header().set("Cache-Control", "private, no-store");
  e.response.header().add("Vary", "Authorization");
  return e.json(200, { today: day.today, counts: day.counts, sections: day.sections, truncated: day.truncated });
});
// Words, not a query language: project titles and numbers (#12), step titles, descriptions and owners; the
// same visibility as GET /v1/maps (zaznamyMap). Capped: 10 projects, 6 steps a project — the rest is counted.
kbRoute("GET", "/v1/search", (e) => {
  const { apiKeyAuth, minuteLimitHit } = require(`${__hooks}/helpers.js`);
  const { t } = require(`${__hooks}/i18n.js`);
  const a = apiKeyAuth($app, e, "read");
  if (a.error) return e.json(a.status, { error: a.error });
  if (minuteLimitHit($app.store(), "shv1:" + a.user.id, 30)) return e.json(429, { error: t(a.lang, "err.tooManyRequests") });
  const qp = e.requestInfo().query || {};
  const q = String(qp["q"] || "").trim();
  if (q.length < 2 || q.length > 200) return e.json(400, { error: t(a.lang, "err.searchQuery") });
  const scope = ["active", "archived", "all"].indexOf(String(qp["scope"] || "")) >= 0 ? String(qp["scope"]) : "active";
  const H = require(`${__hooks}/chat-hledani.js`);
  // one walk through all the projects at a time on the instance (chat-queue.js walking): the others wait for their turn
  const walk = require(`${__hooks}/chat-queue.js`).walking(() => H.hledejProjekty($app, a.user, q, scope));
  if (!walk) return e.json(429, { error: t(a.lang, "err.tooManyRequests") });
  const found = walk.value;
  const projects = found.slice(0, H.MAX_HLEDANI_PROJEKTU).map((p) => ({
    id: p.id, project_number: p.num, title: p.title, archived: p.archived, access: p.access, updated: p.updated,
    open: p.open, total: p.celkem, matched: p.proc,
    nodes: p.uzly.slice(0, H.MAX_HLEDANI_NA_PROJEKT).map((u) => ({ id: u.id, title: u.title, status: u.status, deadline: u.deadline, owner: u.owner, excerpt: u.excerpt })),
    more_nodes: Math.max(0, p.uzly.length - H.MAX_HLEDANI_NA_PROJEKT),
  }));
  e.response.header().set("Cache-Control", "private, no-store");
  e.response.header().add("Vary", "Authorization");
  return e.json(200, { query: q, scope: scope, projects: projects, more_projects: Math.max(0, found.length - projects.length), truncated: !!found.orezano });
});

// ---------- v1 API (MCP/integrace) — autentizace VÝHRADNĚ API klíčem ----------
// Zásady (bezpečnostní kontrakt; od 26. 8. 2026 „klíč jedná za svého vlastníka"):
//  · vlastník VŽDY z klíče, nikdy z body; klíč vidí a zapisuje PŘESNĚ to, co jeho
//    vlastník v aplikaci (map_shares / team_access / úroveň): vlastní mapa, týmová
//    a sdílená „edit" = plný zápis; „work" i „read" = čtení + jen stav VLASTNÍHO
//    uzlu (jako /node-status, právo plyne z práce); cizí soukromá i cizí VEŘEJNÁ (is_public)
//    = 404 (vývěska není pracovní přístup; neprozrazovat existenci). Helpery
//    v1ReadableMap / v1WritableMap nad mapAccessLevel.
//  · klíč se scope `read` nikdy nezapisuje — úroveň sdílení ho nepovýší
//  · e.auth se NIKDY nenastavuje, role se NEČTE → klíč nemůže eskalovat
//    (admin klíč nevidí cizí soukromé mapy; klíč nikdy neumí víc než člověk)
//  · zápis sdíleného editora jde přes v1SaveMapData s isOwner=false (stráže
//    termínu/mazání jako v UI); org mapa přes klíč dál jen ke čtení
//  · zápis: normalizace+validace+layout přes v1SaveMapData (request hooky se
//    u $app.save nespustí!); konflikt base_updated → 409; response nese `updated`
//  · notifikace stejné jako z UI (assigned/unblocked/recurrence — sdílené helpery)
//  · strop body 2 MB, max 200 položek na volání

// detail mapy jako strom pro LLM (bez pozic; id uzlů pro následné úpravy)
kbRoute("GET", "/v1/maps/{id}", (e) => {
  const { apiKeyAuth, v1ReadableMap, jsonVal, mapToTree } = require(`${__hooks}/helpers.js`);
  const { t } = require(`${__hooks}/i18n.js`);
  const a = apiKeyAuth($app, e, "read");
  if (a.error) return e.json(a.status, { error: a.error });
  const r = v1ReadableMap($app, e.request.pathValue("id"), a.user);
  if (!r) return e.json(404, { error: t(a.lang, "err.mapNotFound") });
  const map = r.map;
  const tr = mapToTree(jsonVal(map, "nodes", []), jsonVal(map, "edges", []));
  return e.json(200, Object.assign({
    id: map.id,
    title: map.getString("title"),
    project_number: Number(map.get("project_number")) || 0,
    description: map.getString("description"),
    archived: map.getBool("archived"),
    updated: map.getString("updated"),
    access: r.isOwner ? "owner" : r.level,
    // styl: project = dokončit (% hotovo), process = nepřetržitý běh (zdraví místo %)
    kind: map.getString("kind") === "org" ? "org" : (map.getString("kind") === "process" ? "process" : "project"),
    tree: tr.tree,
    notes: tr.notes,
  }, map.getString("kind") === "process" ? (() => {
    const { processHealth } = require(`${__hooks}/helpers.js`);
    const h = processHealth($app, map, {});
    return { health: { recurring: h.recurring, late: h.late, ok: h.ok, runs30: h.runs30, last: h.last,
      steps: h.steps.map((st) => ({ id: st.id, title: st.title, rhythm: st.rhythm, deadline: st.deadline, late: st.late, last_at: st.last_at, runs90: st.runs90, late90: st.late90 })) } };
  })() : {}));
});

// /v1/tasks ODSTRANĚNO (slovník, Richard 17. 8. 2026): úkol = uzel s řešitelem
// nebo termínem — práce se čte a zapisuje přes /v1/maps/{id}/nodes. Samostatná
// kolekce úkolů byla duplicitní tabulka a zanikla; 410 říká integrátorům proč.
// ⚠️ routerAdd handlery PB serializuje do čistého VM — closure přes proměnnou
// se ztratí, tělo musí být soběstačné. Proto dva handlery, ne factory.
// Scope drží původní sémantiku rout: POST chtěl read_write → read-only klíč
// na POST dál dostane 403, ne 410.
kbRoute("GET", "/v1/tasks", (e) => {
  const { apiKeyAuth } = require(`${__hooks}/helpers.js`);
  const { t } = require(`${__hooks}/i18n.js`);
  const a = apiKeyAuth($app, e, "read");
  if (a.error) return e.json(a.status, { error: a.error });
  return e.json(410, { error: t(a.lang, "err.tasksApiRemoved") });
});
const tasksGonePost = (e) => {
  const { apiKeyAuth } = require(`${__hooks}/helpers.js`);
  const { t } = require(`${__hooks}/i18n.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  return e.json(410, { error: t(a.lang, "err.tasksApiRemoved") });
};
kbRoute("POST", "/v1/tasks", tasksGonePost);
kbRoute("POST", "/v1/tasks/{id}", tasksGonePost);

// založení mapy ze stromu: {title, tree:[{title, description?, deadline?, owner?,
// status?, wait_for_children?, children?}], description?, apex_text?}
kbRoute("POST", "/v1/maps", (e) => {
  const { apiKeyAuth, treeItemsToNodes, v1SaveMapData, stampAutomationRequesters, mapToTree, jsonVal } = require(`${__hooks}/helpers.js`);
  const { t } = require(`${__hooks}/i18n.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const info = e.requestInfo().body || {};
  if (JSON.stringify(info).length > 2 * 1024 * 1024) return e.json(413, { error: t(a.lang, "err.bodyTooLarge") });
  // neznámá pole = 400 s výčtem povolených (ne tiché ignorování) — helpers.js V1_BODY_FIELDS
  const H = require(`${__hooks}/helpers.js`);
  const badBody = H.unknownFieldsError(info, H.V1_BODY_FIELDS.createMap, a.lang);
  if (badBody) return e.json(400, { error: badBody });
  const badItem = H.unknownTreeItemsError(info.tree, a.lang);
  if (badItem) return e.json(400, { error: badItem });
  if (H.checkTreePlans(info.tree)) return e.json(400, { error: t(a.lang, "err.badPlan") });
  const tooLong = H.tooLongError(a.lang, "title", info.title, H.TEXT_LIMITS.mapTitle) || H.tooLongError(a.lang, "description", info.description, H.TEXT_LIMITS.mapDescription)
    || H.tooLongError(a.lang, "apex_text", info.apex_text, H.TEXT_LIMITS.mapTitle) || H.treeTooLongError(info.tree, a.lang);
  if (tooLong) return e.json(400, { error: tooLong });
  const title = String(info.title || "").trim().slice(0, 200);
  if (!title) return e.json(400, { error: t(a.lang, "err.titleRequired") });
  // styl: "project" (výchozí) | "process"; org mapu přes API založit nejde
  if (info.kind !== undefined && ["", "project", "process"].indexOf(info.kind) < 0) return e.json(400, { error: t(a.lang, "err.badMapKind") });
  // řešitel musí být člen nebo viditelný externí kontakt (nález P6-01)
  const ownerErr = require(`${__hooks}/helpers.js`).resolveTreeOwners($app, info.tree, a.user.id, a.lang);
  if (ownerErr) return e.json(400, { error: ownerErr });
  const conv = treeItemsToNodes(Array.isArray(info.tree) ? info.tree : [], null, a.lang);
  if (conv.error) return e.json(400, { error: conv.error });
  if (conv.count > 200) return e.json(400, { error: t(a.lang, "err.tooManyItems", { max: 200 }) });
  const ts = new Date().getTime();
  const apexId = `node-${ts}-apex`;
  const apex = {
    id: apexId, type: "apexNode", position: { x: 0, y: -280 },
    data: { title: title.slice(0, 60), status: "todo", description: "", collapsed: false,
      color: "", icon: "", nodeType: "apex", goalType: "",
      apexText: String(info.apex_text || "").slice(0, 200) || title,
      deadline: "", owner: "", waitForChildren: false },
  };
  // kdo o automatizaci požádal plní VÝHRADNĚ server (zrcadlo goalmaps create hooku)
  const nodes = stampAutomationRequesters([], [apex].concat(conv.nodes), a.user.getString("email"));
  const edges = conv.edges.concat(conv.rootIds.map((rid, i) => ({ id: `edge-${ts}-r${i}`, source: apexId, target: rid })));
  const rec = new Record($app.findCollectionByNameOrId("goalmaps"));
  rec.set("title", title);
  rec.set("description", String(info.description || ""));
  rec.set("owner", a.user.id);
  rec.set("owner_email", a.user.getString("email"));
  rec.set("archived", false);
  rec.set("archived_at", "");
  rec.set("is_public", false);
  rec.set("series", "");
  rec.set("series_number", 0);
  rec.set("series_title", "");
  rec.set("series_year", 0);
  rec.set("project_number", 0); // přidělí model hook onRecordCreate
  rec.set("kind", info.kind === "process" ? "process" : ""); // org mapu zakládá jen /api/kb/org-map
  // řešitelé dostanou mapu nasdílenou jako spolupracovníci (work) — jinak by dostali zprávu o práci, kterou v Můj den nevidí
  const saved = v1SaveMapData($app, rec, nodes, edges, a.lang, true, a.user.email(), { isOwner: true, via: a.via,
    share: { by: a.user, emails: conv.nodes.map((n) => n.data.owner) } });
  if (saved.error) return e.json(saved.status, { error: saved.error });
  const tr = mapToTree(jsonVal(rec, "nodes", []), jsonVal(rec, "edges", []));
  // `shared` = komu se mapa právě nasdílela (work); prázdné i když aktér sdílet nesmí
  return e.json(200, { id: rec.id, title: title, kind: info.kind === "process" ? "process" : "project", updated: rec.getString("updated"), shared: saved.shared, tree: tr.tree });
});

// přidání podstromu: {parent_id?, items:[...], base_updated?} — bez parent_id se
// věší na vrchol (apex). POZOR: přepočítá kanonický layout celé mapy.
// Map title and description via v1 (MCP update_map). Until 5 Nov 2026 an agent could
// only change the apex text (update_node) and the map list and the database kept the
// old title. Full write only (owner / named edit / team edit); the org map stays
// read-only through a key (the same gate v1SaveMapData applies — this route saves the
// record directly, so it checks itself). base_updated is required like for other writes.
kbRoute("POST", "/v1/maps/{id}", (e) => {
  const { apiKeyAuth, v1WritableMap } = require(`${__hooks}/helpers.js`);
  const { t } = require(`${__hooks}/i18n.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const info = e.requestInfo().body || {};
  if (JSON.stringify(info).length > 64 * 1024) return e.json(413, { error: t(a.lang, "err.bodyTooLarge") });
  const H = require(`${__hooks}/helpers.js`);
  const badBody = H.unknownFieldsError(info, H.V1_BODY_FIELDS.updateMap, a.lang);
  if (badBody) return e.json(400, { error: badBody });
  const w = v1WritableMap($app, e.request.pathValue("id"), a.user, "edit", a.lang);
  if (w.error) return e.json(w.status, { error: w.error });
  const map = w.map;
  if (map.getString("kind") === "org") return e.json(403, { error: t(a.lang, "err.orgApiReadOnly") });
  const baseUpdated = String(info.base_updated || "");
  if (!baseUpdated) return e.json(400, { error: t(a.lang, "err.baseVersionRequired") });
  if (baseUpdated !== map.getString("updated")) return e.json(409, { error: t(a.lang, "err.mapConflict") });
  if (info.title === undefined && info.description === undefined) return e.json(400, { error: t(a.lang, "err.nothingToUpdate") });
  {
    const HL = require(`${__hooks}/helpers.js`);
    const tooLong = HL.tooLongError(a.lang, "title", info.title, HL.TEXT_LIMITS.mapTitle) || HL.tooLongError(a.lang, "description", info.description, HL.TEXT_LIMITS.mapDescription);
    if (tooLong) return e.json(400, { error: tooLong });
  }
  if (info.title !== undefined) {
    const title = String(info.title || "").trim().slice(0, 200);
    if (!title) return e.json(400, { error: t(a.lang, "err.titleRequired") });
    map.set("title", title);
  }
  if (info.description !== undefined) map.set("description", String(info.description || "").slice(0, 4000));
  $app.save(map);
  return e.json(200, { id: map.id, updated: map.getString("updated"), title: map.getString("title"), description: map.getString("description") });
});

kbRoute("POST", "/v1/maps/{id}/nodes", (e) => {
  const { apiKeyAuth, v1WritableMap, treeItemsToNodes, v1SaveMapData, stampAutomationRequesters, mapToTree, jsonVal } = require(`${__hooks}/helpers.js`);
  const { t } = require(`${__hooks}/i18n.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const info = e.requestInfo().body || {};
  if (JSON.stringify(info).length > 2 * 1024 * 1024) return e.json(413, { error: t(a.lang, "err.bodyTooLarge") });
  // a collaborator ("work" share) adds too — their own tasks only, checked below (Richard 17 Dec 2026)
  const w = v1WritableMap($app, e.request.pathValue("id"), a.user, "work", a.lang);
  if (w.error) return e.json(w.status, { error: w.error });
  const map = w.map;
  if (w.level !== "edit" && map.getString("kind") === "org") return e.json(403, { error: t(a.lang, "err.noWriteAccess") });
  // neznámá pole = 400 s výčtem povolených (ne tiché ignorování) — helpers.js V1_BODY_FIELDS
  const H = require(`${__hooks}/helpers.js`);
  const badBody = H.unknownFieldsError(info, H.V1_BODY_FIELDS.addNodes, a.lang);
  if (badBody) return e.json(400, { error: badBody });
  const badItem = H.unknownTreeItemsError(info.items, a.lang);
  if (badItem) return e.json(400, { error: badItem });
  if (H.checkTreePlans(info.items)) return e.json(400, { error: t(a.lang, "err.badPlan") });
  { const tooLong = H.treeTooLongError(info.items, a.lang); if (tooLong) return e.json(400, { error: tooLong }); }
  // base_updated je POVINNÉ: klient musí mapu nejdřív načíst (rozhodnutí 2026-07-25)
  // — tvrdá ochrana proti přepsání beze čtení. Neshoda verze = 409.
  const baseUpdated = String(info.base_updated || "");
  if (!baseUpdated) return e.json(400, { error: t(a.lang, "err.baseVersionRequired") });
  if (baseUpdated !== map.getString("updated")) {
    return e.json(409, { error: t(a.lang, "err.mapConflict") });
  }
  const nodes = jsonVal(map, "nodes", []);
  const edges = jsonVal(map, "edges", []);
  let parentId = String(info.parent_id || "");
  if (parentId) {
    const parent = nodes.find((n) => n.id === parentId && n.type !== "note");
    if (!parent) return e.json(404, { error: t(a.lang, "err.parentNotFound") });
  } else {
    const apex = nodes.find((n) => n.type === "apexNode");
    parentId = apex ? apex.id : "";
  }
  const ownerErr = require(`${__hooks}/helpers.js`).resolveTreeOwners($app, info.items, a.user.id, a.lang);
  if (ownerErr) return e.json(400, { error: ownerErr });
  if (w.level !== "edit") {
    // every task a collaborator adds is their own: title, description, status, plan; no due date
    const off = H.workTreeItemsOff(info.items, a.user.email());
    if (off) return e.json(403, { error: t(a.lang, "err.apiWorkAddScope", { item: off.item, fields: off.keys.join(", "), allowed: H.WORK_ADD_ITEM_FIELDS.join(", ") }) });
    // and it goes under the goal (parent_id left out = the goal node, or the top in a project without one, as above) or
    // under their own step (H.workParentAllowed); the items' own children hang under the new items, which are theirs
    if (info.parent_id && !H.workParentAllowed($app, map, parentId, a.user.email(), nodes)) return e.json(403, { error: t(a.lang, "err.apiWorkAddParent"), code: "work_parent" });
  }
  const conv = treeItemsToNodes(Array.isArray(info.items) ? info.items : [], null, a.lang);
  if (conv.error) return e.json(400, { error: conv.error });
  if (conv.count === 0) return e.json(400, { error: t(a.lang, "err.itemsRequired") });
  if (conv.count > 200) return e.json(400, { error: t(a.lang, "err.tooManyItems", { max: 200 }) });
  // a collaborator: at most KB_WORK_ADD_MAX_PER_HOUR new steps an hour, the whole tree counts (H.workAddOverLimit) —
  // after every other check; a tree the save then refuses gives its count back
  const counted = w.level !== "edit";
  if (counted) { const over = H.workAddOverLimit($app, a.user.id, conv.count); if (over) return e.json(429, { error: t(a.lang, "err.workAddRateLimited", { limit: over }), code: "work_add_rate" }); }
  const ts = new Date().getTime();
  const newEdges = parentId
    ? conv.rootIds.map((rid, i) => ({ id: `edge-${ts}-a${i}`, source: parentId, target: rid }))
    : [];
  // žadatele o automatizaci plní VÝHRADNĚ server (zrcadlo goalmaps hooků) — bez
  // toho zůstalo pole prázdné a splněné přání se nemělo komu oznámit
  const stampedNodes = stampAutomationRequesters(nodes, nodes.concat(conv.nodes), a.user.getString("email"));
  const queued = [];
  const saved = v1SaveMapData($app, map, stampedNodes, edges.concat(conv.edges, newEdges), a.lang, true, a.user.email(), { isOwner: w.isOwner, via: a.via,
    share: { by: a.user, emails: conv.nodes.map((n) => n.data.owner) }, queued: queued });
  if (saved.error) {
    if (counted) H.workAddGiveBack($app, a.user.id, conv.count);
    return e.json(saved.status, { error: saved.error });
  }
  H.dispatchQueued($app, queued);
  return e.json(200, { updated: map.getString("updated"), added_ids: conv.nodes.map((n) => n.id), shared: saved.shared,
    tree: mapToTree(jsonVal(map, "nodes", []), jsonVal(map, "edges", [])).tree });
});

// úprava uzlu: allowlist polí; status done může odblokovat čekající uzel →
// notifikace jako z UI. Pozice se NEMĚNÍ (žádný relayout).
kbRoute("POST", "/v1/maps/{id}/nodes/{nodeId}", (e) => {
  const { apiKeyAuth, v1WritableMap, nodeIsMine, stepAddedBy, v1SaveMapData, satisfyAutomationRequests, stampAutomationRequesters, jsonVal } = require(`${__hooks}/helpers.js`);
  const { t } = require(`${__hooks}/i18n.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const info = e.requestInfo().body || {};
  if (JSON.stringify(info).length > 2 * 1024 * 1024) return e.json(413, { error: t(a.lang, "err.bodyTooLarge") });
  // pustí KAŽDÉHO, kdo mapu vidí (i čtenáře) — kdo není editor, dostane níž jen
  // stav vlastního uzlu (rozhodnutí Richarda 26. 8. 2026, volba A: klíč = jako aplikace)
  const w = v1WritableMap($app, e.request.pathValue("id"), a.user, "read", a.lang);
  if (w.error) return e.json(w.status, { error: w.error });
  const map = w.map;
  // base_updated je POVINNÉ: klient musí mapu nejdřív načíst (rozhodnutí 2026-07-25)
  // — tvrdá ochrana proti přepsání beze čtení. Neshoda verze = 409.
  const baseUpdated = String(info.base_updated || "");
  if (!baseUpdated) return e.json(400, { error: t(a.lang, "err.baseVersionRequired") });
  if (baseUpdated !== map.getString("updated")) {
    return e.json(409, { error: t(a.lang, "err.mapConflict") });
  }
  const origNodes = jsonVal(map, "nodes", []);
  const origEdges = jsonVal(map, "edges", []);
  const nodeId = e.request.pathValue("nodeId");
  const idx = origNodes.findIndex((n) => n.id === nodeId && n.type !== "note");
  if (idx < 0) return e.json(404, { error: t(a.lang, "err.nodeNotFound") });
  // kdo mapu NEEDITUJE (spolupracovník „work" i čtenář „read"/týmový read): JEN
  // `status`, a jen na uzlu se SVOU prací — zrcadlo routy /node-status (právo plyne
  // z práce, Richard 20. 8.; přes klíč potvrzeno 26. 8. 2026 — klíč = jako aplikace).
  // Since 17 Dec 2026 (Richard) a collaborator also plans their own work (`planned_on`), as /node-update
  // does in the app, and since 23 Dec 2026 renames (`title`) a task they added themselves while it is still their
  // work. Anything more = 403.
  if (w.level !== "edit") {
    const work = w.level === "work";
    const added = work && stepAddedBy(origNodes[idx], a.user.email());
    const renames = info.title !== undefined;
    const extra = Object.keys(info).filter((k) => k !== "status" && k !== "base_updated" && !(work && k === "planned_on") && !(added && k === "title"));
    if (extra.length) return e.json(403, { error: t(a.lang, work ? "err.apiWorkScope" : "err.apiWorkStatusOnly") });
    if (info.status === undefined && !(work && (info.planned_on !== undefined || (added && renames)))) {
      return e.json(400, { error: t(a.lang, work ? "err.nothingToUpdateWork" : "err.statusRequired") }); // nothing to store
    }
    if (!nodeIsMine($app, map.id, origNodes[idx], a.user.email())) {
      return e.json(403, { error: t(a.lang, renames ? "err.workRenameOwnAddedOnly" : info.status !== undefined ? "err.nodeStatusOwnOnly" : "err.nodePlanOwnOnly") });
    }
  }
  // editor: neznámá pole = 400 s výčtem povolených + nápovědou pro cizí pojmy
  // (`priority` → planned_on …), ne tiché ignorování — helpers.js V1_BODY_FIELDS
  const H = require(`${__hooks}/helpers.js`);
  const badBody = H.unknownFieldsError(info, H.V1_BODY_FIELDS.updateNode, a.lang);
  if (badBody) return e.json(400, { error: badBody });
  if (info.status !== undefined && !["todo", "in_progress", "done"].includes(String(info.status))) {
    return e.json(400, { error: t(a.lang, "err.badStatus") });
  }
  // plán („kdy to chci řešit") — TENTÝŽ rozsah jako lišta v aplikaci (≤ 7 dní);
  // mimo rozsah CHYBA, ne tiché přijetí, které by se v přehledu neprojevilo
  let plannedOn = null;
  if (info.planned_on !== undefined) {
    const p = H.validatePlannedOn(info.planned_on);
    if (p.error) return e.json(400, { error: t(a.lang, "err.badPlan") });
    plannedOn = p.value;
  }
  // a real day of the calendar, not only the shape (2026-13-45 used to be stored and the map showed "Invalid Date")
  if (info.deadline !== undefined && String(info.deadline || "") !== "" && !H.isRealDay(info.deadline)) {
    return e.json(400, { error: H.badDayError(a.lang, info.deadline) });
  }
  const nodes = origNodes.map((n) => (n.id === nodeId ? Object.assign({}, n, { data: Object.assign({}, n.data) }) : n));
  const node = nodes[idx];
  const d = node.data;
  {
    const HL = require(`${__hooks}/helpers.js`);
    const tooLong = HL.tooLongError(a.lang, "title", info.title, node.type === "apexNode" ? HL.TEXT_LIMITS.mapTitle : HL.TEXT_LIMITS.nodeTitle)
      || HL.tooLongError(a.lang, "description", info.description, HL.TEXT_LIMITS.nodeDescription);
    if (tooLong) return e.json(400, { error: tooLong });
  }
  if (info.title !== undefined) {
    const title = String(info.title || "").trim();
    if (!title) return e.json(400, { error: t(a.lang, "err.titleRequired") });
    if (node.type === "apexNode") { d.apexText = title; d.title = title.slice(0, 60); }
    else d.title = title;
  }
  if (info.status !== undefined) d.status = String(info.status);
  if (info.description !== undefined) d.description = String(info.description || "");
  if (info.deadline !== undefined) d.deadline = String(info.deadline || "");
  if (plannedOn !== null) { d.plannedOn = plannedOn; delete d.pinnedOn; } // pinnedOn = starší název plánu
  if (info.owner !== undefined) {
    // řešitel = člen nebo viditelný externí kontakt; jinak 400 s nápovědou (P6-01);
    // uloží se KANONICKÝ e-mail, jinak by ho Můj den ani notifikace nenašly
    const ro = require(`${__hooks}/helpers.js`).resolveOwner($app, info.owner, a.user.id, a.lang);
    if (ro.error) return e.json(400, { error: ro.error });
    d.owner = ro.owner;
  }
  if (info.color !== undefined) d.color = String(info.color || "");
  if (info.icon !== undefined) d.icon = H.ikonaUzlu(info.icon);
  if (info.wait_for_children !== undefined) d.waitForChildren = !!info.wait_for_children;
  // vykonavatel kroku; neplatná hodnota je CHYBA, ne tichý fallback na "human" —
  // jinak by si LLM myslelo, že krok předalo automatizaci, a čekalo by na běh.
  // ('ai'/'cron' se tolerují jako historické aliasy a uloží se jako 'automation')
  if (info.executor_kind !== undefined) {
    const kind = String(info.executor_kind || "human");
    if (!["human", "automation", "ai", "cron"].includes(kind)) {
      return e.json(400, { error: t(a.lang, "err.badExecutorKind") });
    }
    d.executorKind = kind === "human" ? "human" : "automation";
  }
  if (info.executor_name !== undefined) d.executorName = String(info.executor_name || "").slice(0, 100);
  if (info.automation_wanted !== undefined) d.automationWanted = !!info.automation_wanted;
  if (info.automation_note !== undefined) d.automationNote = String(info.automation_note || "").slice(0, 1000);
  // zrcadlo goalmaps update hooku: doplnit autora požadavku a shodit ten, kterému
  // se právě zapsala automatizace (request hooky se u $app.save nespustí)
  let satisfied = [];
  let finalNodes = nodes;
  try {
    const stamped = stampAutomationRequesters(origNodes, nodes, a.user.getString("email"));
    const res = satisfyAutomationRequests(origNodes, stamped);
    satisfied = res.pending;
    finalNodes = res.nodes;
  } catch (err) {
    try { $app.logger().warn("v1 update_node: srovnání požadavků na automatizaci selhalo", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
  const newOwner = info.owner !== undefined && d.owner !== String((origNodes[idx].data || {}).owner || "") ? d.owner : "";
  const queued = [];
  const saved = v1SaveMapData($app, map, finalNodes, origEdges, a.lang, false, a.user.email(), { isOwner: w.isOwner, via: a.via,
    satisfied: satisfied, share: { by: a.user, emails: [newOwner] }, queued: queued });
  if (saved.error) return e.json(saved.status, { error: saved.error });
  H.dispatchQueued($app, queued);
  // A plan written on somebody else's step is said to that person (whole-app analysis 5, c11-3; owner 23 Dec 2026):
  // the step turned up in their My day as their own plan and nobody told them. Only a new day, only when the step
  // keeps its solver (a step handed over in the same call already brings "assigned to you").
  try {
    const prevD = origNodes[idx].data || {};
    const solver = String(d.owner || "");
    const me = String(a.user.getString("email") || "");
    if (plannedOn && plannedOn !== String(prevD.plannedOn || prevD.pinnedOn || "") && solver && solver.toLowerCase() !== me.toLowerCase() && !newOwner) {
      H.notify($app, {
        email: solver, actorEmail: me, type: "node_assigned", mapId: map.id, nodeId: nodeId,
        textKey: "notify.planSetByOther",
        // a long step name is shortened: the day and the project behind it must fit into the notification
        params: { who: me, step: ((x) => (x.length > 80 ? x.slice(0, 79) + "…" : x))(String(d.title || d.apexText || "")), day: plannedOn, project: map.getString("title") },
      });
    }
  } catch (err) {
    try { $app.logger().warn("v1 update_node: plan notice failed", "error", String(err)); } catch (e2) { /* log only */ }
  }
  // číst z ULOŽENÝCH dat: satisfyAutomationRequests mohlo přání shodit až po
  // sestavení `d`, takže objekt v paměti už nemusí odpovídat tomu, co je v DB
  const stored = jsonVal(map, "nodes", []).find((n) => n.id === nodeId) || node;
  const sd = stored.data || {};
  return e.json(200, { updated: map.getString("updated"), shared: saved.shared,
    node: { id: stored.id, title: stored.type === "apexNode" ? (sd.apexText || sd.title) : sd.title,
      status: sd.status, deadline: sd.deadline, planned_on: sd.plannedOn || sd.pinnedOn || "", owner: sd.owner,
      executor_kind: sd.executorKind || "human", executor_name: sd.executorName || "",
      automation_wanted: !!sd.automationWanted } });
});

// smazání uzlu VČETNĚ podstromu (reorganizace map přes AI); vrchol (apex) mazat
// nejde a mazání celé mapy přes API neexistuje (jen člověk v UI) — Richard 25.7.
kbRoute("POST", "/v1/maps/{id}/nodes/{nodeId}/delete", (e) => {
  const { apiKeyAuth, v1WritableMap, v1SaveMapData, jsonVal, stepAddedBy, nodeIsMine, hasChildSteps } = require(`${__hooks}/helpers.js`);
  const { t } = require(`${__hooks}/i18n.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const info = e.requestInfo().body || {};
  // a collaborator ("work") too — only a task they added themselves, still their work and without sub-steps
  // (Richard 23 Dec 2026, the same as /node-update in the app); checked below
  const w = v1WritableMap($app, e.request.pathValue("id"), a.user, "work", a.lang);
  if (w.error) return e.json(w.status, { error: w.error });
  const map = w.map;
  const H = require(`${__hooks}/helpers.js`);
  const badBody = H.unknownFieldsError(info, H.V1_BODY_FIELDS.deleteNode, a.lang);
  if (badBody) return e.json(400, { error: badBody });
  // base_updated je POVINNÉ: klient musí mapu nejdřív načíst (rozhodnutí 2026-07-25)
  // — tvrdá ochrana proti přepsání beze čtení. Neshoda verze = 409.
  const baseUpdated = String(info.base_updated || "");
  if (!baseUpdated) return e.json(400, { error: t(a.lang, "err.baseVersionRequired") });
  if (baseUpdated !== map.getString("updated")) {
    return e.json(409, { error: t(a.lang, "err.mapConflict") });
  }
  const nodes = jsonVal(map, "nodes", []);
  const edges = jsonVal(map, "edges", []);
  const nodeId = e.request.pathValue("nodeId");
  const target = nodes.find((n) => n.id === nodeId);
  if (!target) return e.json(404, { error: t(a.lang, "err.nodeNotFound") });
  if (target.type === "apexNode") return e.json(400, { error: t(a.lang, "err.apexDeleteForbidden") });
  if (w.level !== "edit") {
    if (!stepAddedBy(target, a.user.email()) || !nodeIsMine($app, map.id, target, a.user.email())) return e.json(403, { error: t(a.lang, "err.workRemoveOwnAddedOnly") });
    if (hasChildSteps(nodes, edges, nodeId)) return e.json(403, { error: t(a.lang, "err.workRemoveHasChildren") });
  }
  // optional guard: the caller names what it believes it deletes (412, not 409 — 409 means a stale map)
  const td = target.data || {};
  const tdTitle = String(td.title || "").trim();
  const badTitle = H.expectedTitleError(info.expected_title, td.title, a.lang,
    [td.icon ? td.icon + " " + (tdTitle || "(untitled)") : "", tdTitle ? "" : "(untitled)"]);
  if (badTitle) return e.json(412, { error: badTitle });
  const childMap = {};
  edges.forEach((ed) => { (childMap[ed.source] = childMap[ed.source] || []).push(ed.target); });
  const toDelete = {};
  // A collaborator's step has no sub-steps (above): only notes can hang under it, other people's too, so they stay in
  // the map, detached, as the app's own delete leaves them (/node-update `remove`). An editor deletes the subtree.
  const stack = [nodeId];
  while (stack.length) {
    const cur = stack.pop();
    if (toDelete[cur]) continue;
    toDelete[cur] = true;
    if (w.level === "edit") (childMap[cur] || []).forEach((k) => stack.push(k));
  }
  const keptNodes = nodes.filter((n) => !toDelete[n.id]);
  const keptEdges = edges.filter((ed) => !toDelete[ed.source] && !toDelete[ed.target]);
  const queued = [];
  const saved = v1SaveMapData($app, map, keptNodes, keptEdges, a.lang, false, a.user.email(), { isOwner: w.isOwner, via: a.via, queued: queued });
  if (saved.error) return e.json(saved.status, { error: saved.error });
  H.dispatchQueued($app, queued);
  return e.json(200, { updated: map.getString("updated"), deleted_count: Object.keys(toDelete).length });
});

// ---------- v1: automatizační pravidla ----------
// Stejný tvar jako session /rules* (validateRuleInput je JEDNA pravda o tvaru).
// Pravidla jdou přes API i ZAKLÁDAT — agent si automatizaci nastaví sám
// (rozhodnutí Richarda 14. 8. 2026, MCP tools nad těmito routami).

// seznam pravidel mapy
// jádro v rules-api.js (společné se session routami); tady jen API klíč,
// strop těla a právo editora mapy (v1WritableMap "edit" = parita s mapEditAccess:
// čtenář by jinak přes klíč viděl definice, cizí adresy v notify a chyby)
kbRoute("GET", "/v1/maps/{id}/rules", (e) => {
  const { apiKeyAuth, v1WritableMap } = require(`${__hooks}/helpers.js`);
  const R = require(`${__hooks}/rules-api.js`);
  const a = apiKeyAuth($app, e, "read");
  if (a.error) return e.json(a.status, { error: a.error });
  const w = v1WritableMap($app, e.request.pathValue("id"), a.user, "edit", a.lang);
  if (w.error) return e.json(w.status, { error: w.error });
  const r = R.listRules($app, w.map);
  return e.json(r.status, r.body);
});

// založení pravidla: {name, trigger:{type,…}, actions:[…], conditions?, node_id?, enabled?}
kbRoute("POST", "/v1/maps/{id}/rules", (e) => {
  const { apiKeyAuth, v1WritableMap } = require(`${__hooks}/helpers.js`);
  const R = require(`${__hooks}/rules-api.js`);
  const { t } = require(`${__hooks}/i18n.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const info = e.requestInfo().body || {};
  if (JSON.stringify(info).length > 2 * 1024 * 1024) return e.json(413, { error: t(a.lang, "err.bodyTooLarge") });
  const w = v1WritableMap($app, e.request.pathValue("id"), a.user, "edit", a.lang);
  if (w.error) return e.json(w.status, { error: w.error });
  const H = require(`${__hooks}/helpers.js`);
  const badBody = H.unknownFieldsError(info, H.V1_BODY_FIELDS.rule, a.lang);
  if (badBody) return e.json(400, { error: badBody });
  // strict: neznámé klíče i uvnitř trigger/conditions/actions (UI zůstává tolerantní)
  const r = R.saveRule($app, w.map, null, info, { lang: a.lang, userEmail: a.user.getString("email"), strict: true });
  return e.json(r.status, r.body);
});

// úprava pravidla (plný tvar, nebo jen {enabled} pro zapnout/vypnout)
kbRoute("POST", "/v1/maps/{id}/rules/{ruleId}", (e) => {
  const { apiKeyAuth, v1WritableMap } = require(`${__hooks}/helpers.js`);
  const R = require(`${__hooks}/rules-api.js`);
  const { t } = require(`${__hooks}/i18n.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const info = e.requestInfo().body || {};
  if (JSON.stringify(info).length > 2 * 1024 * 1024) return e.json(413, { error: t(a.lang, "err.bodyTooLarge") });
  const w = v1WritableMap($app, e.request.pathValue("id"), a.user, "edit", a.lang);
  if (w.error) return e.json(w.status, { error: w.error });
  const H = require(`${__hooks}/helpers.js`);
  const badBody = H.unknownFieldsError(info, H.V1_BODY_FIELDS.rule, a.lang);
  if (badBody) return e.json(400, { error: badBody });
  const f = R.findRule($app, w.map, e.request.pathValue("ruleId"), a.lang);
  if (f.error) return e.json(f.error.status, f.error.body);
  const r = R.saveRule($app, w.map, f.rec, info, { lang: a.lang, userEmail: a.user.getString("email"), strict: true });
  return e.json(r.status, r.body);
});

// smazání pravidla
kbRoute("POST", "/v1/maps/{id}/rules/{ruleId}/delete", (e) => {
  const { apiKeyAuth, v1WritableMap } = require(`${__hooks}/helpers.js`);
  const R = require(`${__hooks}/rules-api.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const w = v1WritableMap($app, e.request.pathValue("id"), a.user, "edit", a.lang);
  if (w.error) return e.json(w.status, { error: w.error });
  const f = R.findRule($app, w.map, e.request.pathValue("ruleId"), a.lang);
  if (f.error) return e.json(f.error.status, f.error.body);
  const r = R.deleteRule($app, f.rec);
  return e.json(r.status, r.body);
});

// log běhů pravidel mapy (?rule= filtr na jedno pravidlo) — jen pro editory
kbRoute("GET", "/v1/maps/{id}/rule-runs", (e) => {
  const { apiKeyAuth, v1WritableMap } = require(`${__hooks}/helpers.js`);
  const R = require(`${__hooks}/rules-api.js`);
  const a = apiKeyAuth($app, e, "read");
  if (a.error) return e.json(a.status, { error: a.error });
  const w = v1WritableMap($app, e.request.pathValue("id"), a.user, "edit", a.lang);
  if (w.error) return e.json(w.status, { error: w.error });
  const r = R.listRuleRuns($app, w.map, e.requestInfo().query || {});
  return e.json(r.status, r.body);
});

// ---------- v1: šablony pravidel ----------
// Knihovna instance: tvar pravidla bez mapy/scope. Načtení do mapy = klient
// vezme obsah šablony a zavolá create_rule (kopie, žádná vazba).

kbRoute("GET", "/v1/rule-templates", (e) => {
  const { apiKeyAuth } = require(`${__hooks}/helpers.js`);
  const R = require(`${__hooks}/rules-api.js`);
  const a = apiKeyAuth($app, e, "read");
  if (a.error) return e.json(a.status, { error: a.error });
  const r = R.listRuleTemplates($app);
  return e.json(r.status, r.body);
});

// založení/úprava šablony: {name, trigger, actions, conditions?, id?}
kbRoute("POST", "/v1/rule-templates", (e) => {
  const { apiKeyAuth, jeAdmin } = require(`${__hooks}/helpers.js`);
  const R = require(`${__hooks}/rules-api.js`);
  const { t } = require(`${__hooks}/i18n.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const info = e.requestInfo().body || {};
  if (JSON.stringify(info).length > 2 * 1024 * 1024) return e.json(413, { error: t(a.lang, "err.bodyTooLarge") });
  const H = require(`${__hooks}/helpers.js`);
  const badBody = H.unknownFieldsError(info, H.V1_BODY_FIELDS.ruleTemplate, a.lang);
  if (badBody) return e.json(400, { error: badBody });
  const r = R.saveRuleTemplate($app, info, { lang: a.lang, userEmail: a.user.getString("email"), isAdmin: jeAdmin(a.user), strict: true });
  return e.json(r.status, r.body);
});

kbRoute("POST", "/v1/rule-templates/{id}/delete", (e) => {
  const { apiKeyAuth, jeAdmin } = require(`${__hooks}/helpers.js`);
  const R = require(`${__hooks}/rules-api.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const r = R.deleteRuleTemplate($app, e.request.pathValue("id"), { lang: a.lang, userEmail: a.user.getString("email"), isAdmin: jeAdmin(a.user) });
  return e.json(r.status, r.body);
});

// ---------- v1: UDÁLOSTI a PŘIPOMÍNKY K UZLŮM (jádro events-api.js) ----------
// Klíč jedná za svého vlastníka: vidí své události a ty, kam ho pozvali; zakládá
// a mění jen vlastní. Asistent zapisuje TUDY (dočasným klíčem) — jedna validace
// a jedny notifikace pro MCP, agenty i chat. Neznámé pole = 400 s nápovědou.
kbRoute("GET", "/v1/events", (e) => {
  const { apiKeyAuth } = require(`${__hooks}/helpers.js`);
  const E = require(`${__hooks}/events-api.js`);
  const a = apiKeyAuth($app, e, "read");
  if (a.error) return e.json(a.status, { error: a.error });
  const q = e.requestInfo().query || {};
  const r = E.listEvents($app, a.user, { from: q.from, to: q.to, calendar: q.calendar });
  return e.json(r.status, r.body);
});

// založení: {title, day, time?, note?, participants?: [e-maily], remind?, remind_before_min?}
kbRoute("POST", "/v1/events", (e) => {
  const { apiKeyAuth, unknownFieldsError, V1_BODY_FIELDS } = require(`${__hooks}/helpers.js`);
  const E = require(`${__hooks}/events-api.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const info = e.requestInfo().body || {};
  const badBody = unknownFieldsError(info, V1_BODY_FIELDS.event, a.lang);
  if (badBody) return e.json(400, { error: badBody });
  const r = E.saveEvent($app, a.user, null, info, { lang: a.lang });
  return e.json(r.status, r.body);
});

// víc událostí najednou: {items: [{title, day, time?, end_day?, end_time?, note?, place?}], calendar?, participants?,
// remind_before_min?} — max 30, vše, nebo nic; stejná událost už v kalendáři (název+den+čas) se přeskočí (skipped)
kbRoute("POST", "/v1/events/batch", (e) => {
  const { apiKeyAuth, unknownFieldsError, V1_BODY_FIELDS } = require(`${__hooks}/helpers.js`);
  const E = require(`${__hooks}/events-api.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const info = e.requestInfo().body || {};
  const badBody = unknownFieldsError(info, V1_BODY_FIELDS.eventsBatch, a.lang);
  if (badBody) return e.json(400, { error: badBody });
  // počet NEJDŘÍV — obří pole se nemá procházet pole po poli, než přijde 400
  if (Array.isArray(info.items) && info.items.length > E.MAX_EVENTS_BATCH) {
    const { t } = require(`${__hooks}/i18n.js`);
    return e.json(400, { error: t(a.lang, "err.eventsBatchCount", { max: E.MAX_EVENTS_BATCH }) });
  }
  for (const it of Array.isArray(info.items) ? info.items : []) {
    const bad = it && typeof it === "object" ? unknownFieldsError(it, V1_BODY_FIELDS.eventsBatchItem, a.lang) : null;
    if (bad) return e.json(400, { error: bad });
  }
  const r = E.createEventsBatch($app, a.user, info, { lang: a.lang });
  return e.json(r.status, r.body);
});

kbRoute("POST", "/v1/events/series/{series}/delete", (e) => {
  const { apiKeyAuth } = require(`${__hooks}/helpers.js`);
  const E = require(`${__hooks}/events-api.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const r = E.deleteSeries($app, a.user, e.request.pathValue("series"), a.lang);
  return e.json(r.status, r.body);
});

kbRoute("POST", "/v1/events/{id}", (e) => {
  const { apiKeyAuth, unknownFieldsError, V1_BODY_FIELDS } = require(`${__hooks}/helpers.js`);
  const E = require(`${__hooks}/events-api.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const info = e.requestInfo().body || {};
  const badBody = unknownFieldsError(info, V1_BODY_FIELDS.event, a.lang);
  if (badBody) return e.json(400, { error: badBody });
  const f = E.findEvent($app, e.request.pathValue("id"), a.user, a.lang);
  if (f.error) return e.json(f.error.status, f.error.body);
  const r = E.saveEvent($app, a.user, f.rec, info, { lang: a.lang });
  return e.json(r.status, r.body);
});

kbRoute("POST", "/v1/events/{id}/delete", (e) => {
  const { apiKeyAuth, expectedTitleError } = require(`${__hooks}/helpers.js`);
  const E = require(`${__hooks}/events-api.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const f = E.findEvent($app, e.request.pathValue("id"), a.user, a.lang);
  if (f.error) return e.json(f.error.status, f.error.body);
  // optional guard, same as deleting a node: expected_title must name this event
  const badTitle = expectedTitleError((e.requestInfo().body || {}).expected_title, f.rec.getString("title"), a.lang);
  if (badTitle) return e.json(412, { error: badTitle });
  const r = E.deleteEvent($app, a.user, f.rec, a.lang);
  return e.json(r.status, r.body);
});

// rozhodnutí o nepřítomnosti: {decision: approved|rejected, note?} — správce/manažer (asistent tudy dočasným klíčem)
kbRoute("POST", "/v1/events/{id}/decide", (e) => {
  const { apiKeyAuth, unknownFieldsError, V1_BODY_FIELDS } = require(`${__hooks}/helpers.js`);
  const E = require(`${__hooks}/events-api.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const info = e.requestInfo().body || {};
  const badBody = unknownFieldsError(info, V1_BODY_FIELDS.absenceDecision, a.lang);
  if (badBody) return e.json(400, { error: badBody });
  const f = E.findEvent($app, e.request.pathValue("id"), a.user, a.lang);
  if (f.error) return e.json(f.error.status, f.error.body);
  const r = E.decideAbsence($app, a.user, f.rec, info, { lang: a.lang });
  return e.json(r.status, r.body);
});

kbRoute("POST", "/v1/events/{id}/leave", (e) => {
  const { apiKeyAuth, expectedTitleError } = require(`${__hooks}/helpers.js`);
  const E = require(`${__hooks}/events-api.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const f = E.findEvent($app, e.request.pathValue("id"), a.user, a.lang);
  if (f.error) return e.json(f.error.status, f.error.body);
  const badTitle = expectedTitleError((e.requestInfo().body || {}).expected_title, f.rec.getString("title"), a.lang);
  if (badTitle) return e.json(412, { error: badTitle });
  const r = E.leaveEvent($app, a.user, f.rec, a.lang);
  return e.json(r.status, r.body);
});

// ---------- v1: SDÍLENÉ KALENDÁŘE + kdo je pryč (týmový kalendář, 14. 10. 2026) ----------
kbRoute("GET", "/v1/calendars", (e) => {
  const { apiKeyAuth } = require(`${__hooks}/helpers.js`);
  const E = require(`${__hooks}/events-api.js`);
  const a = apiKeyAuth($app, e, "read");
  if (a.error) return e.json(a.status, { error: a.error });
  const r = E.listCalendars($app, a.user);
  return e.json(r.status, r.body);
});

// založení: {name, kind: shared|resource|absence, color?, description?, write_access?, needs_approval?} — jen admin/manager
kbRoute("POST", "/v1/calendars", (e) => {
  const { apiKeyAuth, unknownFieldsError, V1_BODY_FIELDS } = require(`${__hooks}/helpers.js`);
  const E = require(`${__hooks}/events-api.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const info = e.requestInfo().body || {};
  const badBody = unknownFieldsError(info, V1_BODY_FIELDS.calendar, a.lang);
  if (badBody) return e.json(400, { error: badBody });
  const r = E.saveCalendar($app, a.user, null, info, { lang: a.lang });
  return e.json(r.status, r.body);
});

kbRoute("POST", "/v1/calendars/{id}", (e) => {
  const { apiKeyAuth, unknownFieldsError, V1_BODY_FIELDS } = require(`${__hooks}/helpers.js`);
  const { t } = require(`${__hooks}/i18n.js`);
  const E = require(`${__hooks}/events-api.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const info = e.requestInfo().body || {};
  const badBody = unknownFieldsError(info, V1_BODY_FIELDS.calendar, a.lang);
  if (badBody) return e.json(400, { error: badBody });
  const rec = E.kalendarZaznam($app, e.request.pathValue("id"), { jenId: true });
  if (!rec) return e.json(404, { error: t(a.lang, "err.calendarNotFound", { name: String(e.request.pathValue("id")).slice(0, 80) }) });
  const r = E.saveCalendar($app, a.user, rec, info, { lang: a.lang });
  return e.json(r.status, r.body);
});

kbRoute("POST", "/v1/calendars/{id}/delete", (e) => {
  const { apiKeyAuth } = require(`${__hooks}/helpers.js`);
  const { t } = require(`${__hooks}/i18n.js`);
  const E = require(`${__hooks}/events-api.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const rec = E.kalendarZaznam($app, e.request.pathValue("id"), { jenId: true });
  if (!rec) return e.json(404, { error: t(a.lang, "err.calendarNotFound", { name: String(e.request.pathValue("id")).slice(0, 80) }) });
  const r = E.deleteCalendar($app, a.user, rec, a.lang);
  return e.json(r.status, r.body);
});

kbRoute("GET", "/v1/away", (e) => {
  const { apiKeyAuth } = require(`${__hooks}/helpers.js`);
  const E = require(`${__hooks}/events-api.js`);
  const a = apiKeyAuth($app, e, "read");
  if (a.error) return e.json(a.status, { error: a.error });
  const q = e.requestInfo().query || {};
  const r = E.listAway($app, { from: q.from, to: q.to }, a.user);
  return e.json(r.status, r.body);
});

// připomínky vlastníka klíče k uzlu (mapu stačí VIDĚT — připomínka je soukromá)
kbRoute("GET", "/v1/maps/{id}/nodes/{nodeId}/reminders", (e) => {
  const { apiKeyAuth, v1ReadableMap } = require(`${__hooks}/helpers.js`);
  const { t } = require(`${__hooks}/i18n.js`);
  const E = require(`${__hooks}/events-api.js`);
  const a = apiKeyAuth($app, e, "read");
  if (a.error) return e.json(a.status, { error: a.error });
  const m = v1ReadableMap($app, e.request.pathValue("id"), a.user);
  if (!m) return e.json(404, { error: t(a.lang, "err.mapNotFound") });
  const r = E.listNodeReminders($app, a.user, m.map.id, e.request.pathValue("nodeId"));
  return e.json(r.status, r.body);
});

// upsert: {offset_days (0 = v den termínu, 1 = den před…), time "HH:MM"}
kbRoute("POST", "/v1/maps/{id}/nodes/{nodeId}/reminders", (e) => {
  const { apiKeyAuth, unknownFieldsError, V1_BODY_FIELDS } = require(`${__hooks}/helpers.js`);
  const E = require(`${__hooks}/events-api.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const info = e.requestInfo().body || {};
  const badBody = unknownFieldsError(info, V1_BODY_FIELDS.nodeReminder, a.lang);
  if (badBody) return e.json(400, { error: badBody });
  const r = E.saveNodeReminder($app, a.user, e.request.pathValue("id"), e.request.pathValue("nodeId"), info, { lang: a.lang });
  return e.json(r.status, r.body);
});

kbRoute("POST", "/v1/maps/{id}/nodes/{nodeId}/reminders/{rid}/delete", (e) => {
  const { apiKeyAuth } = require(`${__hooks}/helpers.js`);
  const E = require(`${__hooks}/events-api.js`);
  const a = apiKeyAuth($app, e, "read_write");
  if (a.error) return e.json(a.status, { error: a.error });
  const r = E.deleteNodeReminder($app, a.user, e.request.pathValue("rid"), a.lang);
  return e.json(r.status, r.body);
});

