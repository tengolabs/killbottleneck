// Serverová mini-i18n (cs + en) pro pb_hooks — goja nemá npm, takže vlastní
// slovník + interpolace. Frontend má plnohodnotný react-i18next, tohle kryje
// jen texty vzniklé na serveru: notifikace, e-maily, chybové hlášky, digest.
// Použití: const { t, plural, userLang } = require(`${__hooks}/i18n.js`);
//
// Klíče drží konvenci oblast.vyznam (notify.*, err.*, digest.*, mail.*).
// Slovník se plní průběžně (fáze F7/F8) — chybějící klíč vrátí klíč samotný,
// což je záměrně nápadné (odhalí se v testech).

const LANGS = ["cs", "en"];

// The user's language from the users record; empty/unknown = English (v1.0.0, 8 Nov 2026).
// Accounts that existed before v1.0.0 got language = "cs" from the migration
// 1793977492_users_language_cs, so nothing changed for them.
function userLang(user) {
  try {
    const l = user && user.getString ? user.getString("language") : "";
    return LANGS.includes(l) ? l : "en";
  } catch (_) {
    return "en";
  }
}

// Language for endpoints without a signed-in user (registration closed, public map, setup code):
// the browser's Accept-Language decides — Czech/Slovak → cs, anything else → en, the same rule
// the web client uses on first visit (lib/lang.js). Before v1.0.0 these answers were always Czech.
function requestLang(e) {
  try {
    // route handlers carry e.request; record hooks (onRecord*Request) carry e.requestEvent and
    // e.requestInfo() whose header keys are normalized (accept_language)
    let h = "";
    const req = (e && e.request) || (e && e.requestEvent && e.requestEvent.request) || null;
    if (req && req.header && typeof req.header.get === "function") h = req.header.get("Accept-Language") || "";
    if (!h && e && typeof e.requestInfo === "function") { const ri = e.requestInfo(); h = (ri && ri.headers && ri.headers.accept_language) || ""; }
    h = String(h).toLowerCase();
    const first = h.split(",")[0].trim();
    return /^(cs|sk)(-|;|$)/.test(first) ? "cs" : "en";
  } catch (_) {
    return "en";
  }
}

// {x} interpolace: t(lang, "notify.taskAssigned", { who: "...", title: "..." })
function t(lang, key, params) {
  const entry = STRINGS[key];
  let s = entry ? (entry[lang] || entry.en) : key;
  if (params) {
    for (const k of Object.keys(params)) {
      s = s.split("{" + k + "}").join(String(params[k]));
    }
  }
  return s;
}

// Množné číslo: cs trojtvar (1 / 2–4 / 5+ a desetinná), en dvojtvar (1 / jinak).
// plural(lang, 3, "goal") -> "cíle" | "goals"
function plural(lang, n, key) {
  const forms = PLURALS[key] && (PLURALS[key][lang] || PLURALS[key].en);
  if (!forms) return key;
  const abs = Math.abs(Number(n));
  if (lang === "en") return forms[abs === 1 ? 0 : 1];
  if (abs === 1) return forms[0];
  if (Number.isInteger(abs) && abs >= 2 && abs <= 4) return forms[1];
  return forms[2];
}

// A calendar day in the reader's language: cs "4. 12. 2026", en "4 Dec 2026" — the month by name,
// "10/11/2026" reads as October in the US and November in Europe (S7-08). The one server-side shape
// for notification texts, their e-mails and the morning summary e-mail. Anything that is not
// YYYY-MM-DD comes back unchanged.
const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function fmtDay(lang, ymd) {
  const m = String(ymd == null ? "" : ymd).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return String(ymd == null ? "" : ymd);
  const d = Number(m[3]), mo = Number(m[2]);
  return lang === "en" ? `${d} ${MONTHS_EN[mo - 1] || mo} ${m[1]}` : `${d}. ${mo}. ${m[1]}`;
}

const PLURALS = {
  // colourful mails (9 Dec 2026)
  dayRow: { cs: ["den", "dny", "dní"], en: ["day", "days"] },
  update: { cs: ["novinka", "novinky", "novinek"], en: ["update", "updates"] },
  mapIn: { cs: ["mapě", "mapách", "mapách"], en: ["map", "maps"] },
  game: { cs: ["hra", "hry", "her"], en: ["game", "games"] },
  finishedVerb: { cs: ["dokončil", "dokončily", "dokončilo"], en: ["was finished", "were finished"] },
  // ⚠️ Bez plurálu vznikalo „dalších 1 notifikací" — a n=1 je u přetoku
  // NEJČASTĚJŠÍ případ (nález kontroly 5. 8. 2026).
  notification: {
    cs: ["notifikace", "notifikace", "notifikací"],
    en: ["notification", "notifications"],
  },
  goal: { cs: ["cíl", "cíle", "cílů"], en: ["goal", "goals"] },
  // "… and 3 more" after the first two names of a list (assigned / deleted steps, comment authors)
  more: { cs: ["další", "další", "dalších"], en: ["more", "more"] },
  // termínové souhrny: všechny tři hlášky začínají „Máte …" → tvar je AKUZATIV
  // (Máte 1 položku / 3 položky / 5 položek). Nemíchat s nominativem („končí…").
  item: { cs: ["položku", "položky", "položek"], en: ["item", "items"] },
  // the unit of work in notifications is a "task" (decision 26 Nov 2026); accusative = nominative in Czech
  task: { cs: ["úkol", "úkoly", "úkolů"], en: ["task", "tasks"] },
  request: { cs: ["požadavek", "požadavky", "požadavků"], en: ["request", "requests"] },
  // Whole phrases that change with the number ({n} = the number; one item needs none). Czech
  // 1 / 2–4 / 5+: "Váš otevřený úkol … zmizel" / "Vaše 3 … zmizely" / "Vašich 5 … zmizelo".
  openTasksGone: {
    cs: ["Váš otevřený úkol v něm zmizel", "Vaše {n} otevřené úkoly v něm zmizely", "Vašich {n} otevřených úkolů v něm zmizelo"],
    en: ["Your open task in it has left", "Your {n} open tasks in it have left"],
  },
  openTasksPassed: {
    cs: ["přešel jeho otevřený úkol", "přešly jeho {n} otevřené úkoly", "přešlo jeho {n} otevřených úkolů"],
    en: ["Their open task", "Their {n} open tasks"],
  },
  // the participle follows the number of deleted tasks, never the gender of the person
  deletedWord: { cs: ["smazán", "smazány", "smazány"], en: ["deleted", "deleted"] },
  minute: { cs: ["minuty", "minut", "minut"], en: ["minute", "minutes"] },
  inDays: { cs: ["za {n} den", "za {n} dny", "za {n} dní"], en: ["in {n} day", "in {n} days"] },
  // the tail of "Máte N úkolů po termínu…": how many of them the person has planned
  // (accusative after "máte": 1 naplánovaný / 2–4 naplánované / 5+ naplánovaných)
  overduePlanned: {
    cs: [", {n} z nich máte naplánovaný", ", {n} z nich máte naplánované", ", {n} z nich máte naplánovaných"],
    en: [", {n} of them planned", ", {n} of them planned"],
  },
};

const STRINGS = {
  // ── obecné ───────────────────────────────────────────────────────
  // náhrada za prázdný název uzlu (přehled „Můj den" ze serveru)
  "misc.untitled": { cs: "(bez názvu)", en: "(untitled)" },

  // ── e-maily (notify) ─────────────────────────────────────────────
  "mail.subjectPrefix": { cs: "killBottleneck: ", en: "killBottleneck: " },
  // patička všech mailů (jednotná šablona v mailTemplate.js)
  "mail.footerSupport": {
    cs: "Potřebujete pomoc? Napište na support@killbottleneck.com.",
    en: "Need help? Write to support@killbottleneck.com.",
  },
  "mail.footerNoReply": {
    cs: "Tato zpráva je odesílána automaticky — na tuto adresu neodpovídejte.",
    en: "This message was sent automatically — please do not reply to this address.",
  },
  // pozvánka má Reply-To na zvoucího, takže odpověď NĚKAM dorazí — patička
  // to musí říct, jinak si s hlavičkou odporuje
  "mail.footerReplyGoesTo": {
    cs: "Odpověď na tuto zprávu dorazí na {email}.",
    en: "A reply to this message goes to {email}.",
  },
  "mail.footerInstance": {
    cs: "Vaše přihlašovací adresa:",
    en: "Your sign-in address:",
  },
  "mail.openButton": { cs: "Otevřít killBottleneck", en: "Open killBottleneck" },
  // the short link after one line of the daily digest
  "mail.openItem": { cs: "Otevřít", en: "Open" },
  // the button and the heading of a notification e-mail name the thing it opens ({name} comes quoted)
  "mail.openTask": { cs: "Otevřít úkol", en: "Open task" },
  "mail.openEvent": { cs: "Otevřít schůzku", en: "Open meeting" },
  "mail.openProject": { cs: "Otevřít projekt", en: "Open project" },
  "mail.headTask": { cs: "Úkol {name}", en: "Task {name}" },
  "mail.headEvent": { cs: "Schůzka {name}", en: "Meeting {name}" },
  "mail.headProject": { cs: "Projekt {name}", en: "Project {name}" },
  "mail.linkFallback": {
    cs: "Nefunguje tlačítko? Zkopírujte si tento odkaz do prohlížeče:",
    en: "Button not working? Copy this link into your browser:",
  },

  // ── systémové maily PocketBase (přepisujeme je v mailer hoocích, aby chodily
  //    v jazyce příjemce — PocketBase má jen JEDNU sadu šablon pro všechny) ──
  "sysmail.verifySubject": {
    cs: "Potvrďte svou e-mailovou adresu",
    en: "Confirm your e-mail address",
  },
  "sysmail.verifyHeading": { cs: "Vítejte v killBottlenecku", en: "Welcome to killBottleneck" },
  "sysmail.verifyBody": {
    cs: "Potvrďte prosím svou e-mailovou adresu. Bez toho vám nepůjde obnovit heslo, kdybyste ho zapomněli.",
    en: "Please confirm your e-mail address. Without it you would not be able to recover a forgotten password.",
  },
  "sysmail.verifyButton": { cs: "Potvrdit adresu", en: "Confirm address" },
  "sysmail.verifyIgnore": {
    cs: "Pokud jste se nikde neregistrovali, tuhle zprávu ignorujte — bez potvrzení se nic nestane.",
    en: "If you did not sign up anywhere, ignore this message — nothing happens without confirmation.",
  },
  "sysmail.inviteSubject": { cs: "Pozvánka do killBottlenecku", en: "Invitation to killBottleneck" },
  "sysmail.inviteHeading": { cs: "Kolega vás pozval do killBottlenecku", en: "A colleague invited you to killBottleneck" },
  "sysmail.inviteBody": {
    cs: "Ve firemním killBottlenecku vám kolega založil účet. Uvidíte v něm mapu cílů, svoje úkoly i to, jak zapadají do celku — a hned na startu na vás čeká úvodní mapa. Tímto odkazem si nastavíte heslo a můžete začít; odkaz platí omezenou dobu.",
    en: "A colleague set up an account for you in your company's killBottleneck. You will see the goal map, your tasks and how they fit into the whole — with a welcome map waiting for you at the start. Use this link to set your password and get going; it is valid for a limited time.",
  },
  "sysmail.inviteFrom": {
    cs: "Do týmu vás zve {inviter}.",
    en: "You were invited by {inviter}.",
  },
  // pozvánka vzniklá sdílením projektu (sdílení s adresou bez účtu na zavřené instanci)
  "sysmail.inviteFromProject": {
    cs: "Do týmu vás zve {inviter} a hned s vámi sdílí projekt „{project}“ — po přihlášení ho najdete mezi projekty.",
    en: "{inviter} invites you to the team and shares the project “{project}” with you right away — you will find it among your projects after signing in.",
  },
  // Nález z ostrého provozu 8. 8. 2026: pozvaná kolegyně se z aplikace omylem
  // odklikala a zpátky už netrefila. Mail byl jediná stopa, kterou po nás měla —
  // a neříkal ani JMÉNO ORGANIZACE, ani adresu; uměl jen znovu nastavit heslo.
  // Proto pozvánka jméno organizace pojmenovává (je to slovo, které se zadává
  // v rozcestníku na killbottleneck.com) a nese trvalý odkaz na přihlášení.
  // Předmět začíná ADRESOU ZVOUCÍHO (Richard 17. 8. 2026): pozvánka od
  // „killBottleneck <noreply@…>" vypadá ve schránce jako reklama a lidé ji
  // hlásili jako spam. Jméno zvoucího se do předmětu NEDÁVÁ — je dlouhé a
  // v mobilním Gmailu by uřízlo zbytek; zůstává v prvním odstavci těla.
  "sysmail.inviteSubjectFrom": {
    cs: "{inviter} vás zve do killBottlenecku",
    en: "{inviter} invites you to killBottleneck",
  },
  "sysmail.inviteHeadingOrg": {
    cs: "Byli jste pozváni do killBottlenecku organizace {org}",
    en: "You were invited to the {org} killBottleneck",
  },
  // Popisky šedé kartičky pod tlačítkem (mailTemplate.js → karticka). Údaje,
  // které dřív visely v odstavci nad tlačítkem — člověk je nepotřebuje TEĎ,
  // ale za týden, až zavře okno a nebude vědět, jak zpátky.
  "sysmail.boxTitle": {
    cs: "Kam se vrátit, až zavřete prohlížeč",
    en: "How to get back after you close the browser",
  },
  "sysmail.boxOrg": { cs: "Organizace:", en: "Organization:" },
  "sysmail.boxUrl": { cs: "Adresa pro přihlášení:", en: "Sign-in address:" },
  "sysmail.boxLogin": { cs: "Přihlašujete se e-mailem:", en: "You sign in with:" },
  "sysmail.inviteReturnOrg": {
    cs: "Uložte si adresu do záložek. Na killbottleneck.com vás k přihlášení dovede tlačítko „Přihlásit se“ — zeptá se na jméno organizace, zadejte „{org}“. Pokud odkaz na nastavení hesla mezitím vypršel, použijte na přihlašovací stránce „Zapomenuté heslo“.",
    en: "Save the address to your bookmarks. On killbottleneck.com the “Log in” button takes you there — it asks for your organization name, enter “{org}”. If the password link above has expired in the meantime, use “Forgot password” on the sign-in page.",
  },
  "sysmail.inviteReturn": {
    cs: "Uložte si adresu do záložek. Pokud odkaz na nastavení hesla mezitím vypršel, použijte na přihlašovací stránce „Zapomenuté heslo“.",
    en: "Save the address to your bookmarks. If the password link above has expired in the meantime, use “Forgot password” on the sign-in page.",
  },
  "sysmail.inviteButton": { cs: "Nastavit heslo a začít", en: "Set a password and start" },
  "sysmail.inviteIgnore": {
    cs: "Pokud pozvánku nečekáte, můžete tento e-mail v klidu ignorovat — bez nastavení hesla se nic nestane.",
    en: "If you were not expecting this invitation, feel free to ignore this e-mail — nothing happens until a password is set.",
  },
  // ── pozvánka ke SDÍLENÉMU PROJEKTU pro adresu bez účtu (pozvankaSdileni.js) ──
  // Nález z bety 16. 9. 2026: sdílení na neregistrovanou adresu neposlalo nic.
  // Předmět nese adresu sdílejícího (ne „killBottleneck") ze stejného důvodu jako
  // pozvánka do organizace — od noreply to vypadá jako reklama.
  "sharemail.subject": {
    cs: "{actor} s vámi sdílí projekt „{project}“",
    en: "{actor} shared the project “{project}” with you",
  },
  "sharemail.heading": { cs: "Někdo s vámi sdílí projekt", en: "A project was shared with you" },
  "sharemail.body": {
    cs: "{actor} s vámi v killBottlenecku sdílí projekt „{project}“ — mapu úkolů a toho, kdo na čem pracuje.",
    en: "{actor} shared the project “{project}” with you in killBottleneck — a map of tasks and who is working on what.",
  },
  "sharemail.howOpen": {
    cs: "Abyste projekt viděli, zaregistrujte se tlačítkem z tohoto e-mailu, adresou {email}. Odkaz je jen pro vás a platí 30 dní — přístup dostane jen ten, kdo přijde přes něj. Účet už máte? Otevřete odkaz a přihlaste se.",
    en: "To see the project, sign up with the button in this e-mail, using the address {email}. The link is yours only and is valid for 30 days — access goes only to whoever comes through it. Already have an account? Open the link and sign in.",
  },
  "sharemail.howClosed": {
    cs: "Na této instanci si účet nezaložíte sami — zakládá ho správce organizace. Odpovězte na tento e-mail a {actorEmail} vám pozvánku zařídí. Jakmile budete mít účet s adresou {email}, projekt uvidíte.",
    en: "You cannot create an account on this instance yourself — accounts are set up by the organization admin. Reply to this e-mail and {actorEmail} will arrange an invitation. Once you have an account with the address {email}, you will see the project.",
  },
  // zavřená instance, sdílející zvát nesmí: správci dostali žádost přímo v aplikaci
  "sharemail.howClosedAsked": {
    cs: "Na této instanci si účet nezaložíte sami — zakládá ho správce organizace. Správcům jsme poslali žádost, aby vám účet s adresou {email} založili; jakmile vznikne, přijde vám pozvánka e-mailem a projekt uvidíte hned po přihlášení.",
    en: "You cannot create an account on this instance yourself — accounts are set up by the organization admin. The admins have been asked to create an account for {email}; once it exists, you will receive an invitation e-mail and see the project right after signing in.",
  },
  "sharemail.button": { cs: "Zaregistrovat se", en: "Sign up" },
  "sharemail.ignore": {
    cs: "Pokud nikoho takového neznáte, e-mail v klidu ignorujte — bez registrace se nic nestane.",
    en: "If you do not know the sender, feel free to ignore this e-mail — nothing happens without signing up.",
  },
  "sharemail.boxTitle": { cs: "Sdílený projekt", en: "Shared project" },
  "sharemail.boxProject": { cs: "Projekt:", en: "Project:" },
  "sharemail.boxEmail": { cs: "Registrujte se e-mailem:", en: "Sign up with:" },
  // ── návratové e-maily (navratMaily.js) — žebřík 3/7/14/30 dní bez přihlášení ──
  // Předmět i úvod per stupeň: „poslední připomenutí" smí stát jen u POSLEDNÍHO
  // stupně žebříku (klíč *Last); stupeň mimo 3/7/14 dostane *Default s {days}.
  "navrat.subject3": {
    cs: "Tři dny bez vás — tohle na vás čeká",
    en: "Three days without you — here is what is waiting",
  },
  "navrat.subject7": {
    cs: "Týden bez vás: co se nahromadilo a kde začít",
    en: "A week without you: what piled up and where to start",
  },
  "navrat.subject14": {
    cs: "Dva týdny — nic se neztratilo, tady je nejkratší cesta zpátky",
    en: "Two weeks — nothing was lost, here is the shortest way back",
  },
  "navrat.subjectLast": {
    cs: "Poslední připomenutí — vaše projekty na vás čekají",
    en: "Last reminder — your projects are waiting for you",
  },
  "navrat.subjectDefault": {
    cs: "{days} dní bez vás — tohle na vás čeká",
    en: "{days} days without you — here is what is waiting",
  },
  "navrat.heading": { cs: "Co na vás čeká po {days} dnech", en: "What is waiting after {days} days" },
  "navrat.intro3": {
    cs: "Už tři dny jste se v killBottlenecku neukázali. Nic hrozného — ale ať nic nepropadne, tady je rychlý přehled a pár malých kroků, jak zase naskočit.",
    en: "It has been three days since you last opened killBottleneck. No big deal — but so nothing slips, here is a quick overview and a few small steps to get going again.",
  },
  "navrat.intro7": {
    cs: "Týden bez přehledu stačí, aby se věci nahromadily. Tady je, co na vás čeká, a tři nejmenší kroky, kterými se dá dnes začít.",
    en: "A week without an overview is enough for things to pile up. Here is what is waiting for you and the three smallest steps to start with today.",
  },
  "navrat.intro14": {
    cs: "Dva týdny jsou dlouhá doba — a je úplně v pořádku, že jste měli jiné starosti. Vaše projekty jsou přesně tam, kde jste je nechali. Tady je nejkratší cesta zpátky.",
    en: "Two weeks is a long time — and it is perfectly fine that other things needed your attention. Your projects are exactly where you left them. Here is the shortest way back.",
  },
  "navrat.introLast": {
    cs: "Už {days} dní jste se nepřihlásili, tak vás dál obtěžovat nebudeme — tohle je poslední připomenutí. Projekty na vás počkají; až budete chtít, jedna minuta stačí k rozkoukání.",
    en: "You have not signed in for {days} days, so we will not keep bothering you — this is the last reminder. Your projects will wait; whenever you are ready, a minute is enough to get your bearings.",
  },
  "navrat.introDefault": {
    cs: "Už {days} dní jste se v killBottlenecku neukázali. Tady je přehled, co na vás čeká, a pár malých kroků, jak zase naskočit.",
    en: "It has been {days} days since you last opened killBottleneck. Here is what is waiting for you and a few small steps to get going again.",
  },
  "navrat.bodyEmpty": {
    cs: "Momentálně na vás nečeká žádná otevřená práce — čistý stůl. Až budete chtít něco rozjet, stačí si zapsat první nápad.",
    en: "There is no open work waiting for you right now — a clean desk. Whenever you want to start something, just jot down the first idea.",
  },
  "navrat.fallbackIntro": { cs: "Nejdůležitější položky teď:", en: "The most important items right now:" },
  "navrat.fallbackBlocking": { cs: "blokuje ostatní", en: "blocks others" },
  "navrat.fallbackOverdue": { cs: "po termínu", en: "overdue" },
  "navrat.fallbackToday": { cs: "dnes", en: "due today" },
  "navrat.fallbackOpen": { cs: "otevřené", en: "open" },
  "navrat.boxTitle": { cs: "Váš stav v číslech", en: "Your status in numbers" },
  "navrat.boxBlocking": { cs: "Blokuje ostatní:", en: "Blocking others:" },
  "navrat.boxOverdue": { cs: "Po termínu:", en: "Overdue:" },
  "navrat.boxToday": { cs: "Dnes:", en: "Due today:" },
  "navrat.boxOpen": { cs: "Otevřené položky:", en: "Open items:" },
  "navrat.unsubscribeText": {
    cs: "Nechcete tyhle připomínky? Odhlásíte je jedním kliknutím:",
    en: "Do not want these reminders? Unsubscribe with one click:",
  },
  "navrat.unsubDoneTitle": { cs: "Hotovo — připomínky jsou vypnuté", en: "Done — reminders are off" },
  "navrat.unsubDoneBody": {
    cs: "Návratové e-maily vám už chodit nebudou. Zapnout je můžete kdykoli v aplikaci v Nastavení notifikací.",
    en: "You will no longer receive come-back e-mails. You can turn them back on any time in the app under Notification settings.",
  },
  "navrat.unsubInvalidTitle": { cs: "Odkaz už neplatí", en: "This link is no longer valid" },
  "navrat.unsubInvalidBody": {
    cs: "Tento odhlašovací odkaz už neplatí. Připomínky si můžete vypnout přímo v aplikaci v Nastavení notifikací.",
    en: "This unsubscribe link is no longer valid. You can turn the reminders off directly in the app under Notification settings.",
  },
  // ── uvítací mail po PRVNÍM VSTUPU pozvaného ──────────────────────
  // Nález z ostrého provozu: pozvaný si nastavil heslo, prošel aplikací, zavřel
  // prohlížeč — a druhý den nevěděl ani jméno organizace, ani adresu. Pozvánkový
  // mail už mezitím vypadal jako „něco s heslem" a nikdo ho nehledal. Tohle je
  // zpráva, kterou si má nechat: přijde ve chvíli, kdy už účet FUNGUJE.
  "sysmail.welcomeSubject": { cs: "Vítejte v killBottlenecku", en: "Welcome to killBottleneck" },
  "sysmail.welcomeHeading": { cs: "Vítejte v killBottlenecku", en: "Welcome to killBottleneck" },
  "sysmail.welcomeBody": {
    cs: "Účet je hotový a jste uvnitř — heslo máte nastavené a nic dalšího vyplňovat nemusíte. Tuhle zprávu si nechte ve schránce: je v ní cesta zpátky, až prohlížeč zavřete.",
    en: "Your account is ready and you are in — the password is set and there is nothing else to fill in. Keep this message: it holds the way back once you close the browser.",
  },
  "sysmail.welcomeButton": { cs: "Otevřít killBottleneck", en: "Open killBottleneck" },
  "sysmail.welcomeBoxTitle": {
    cs: "Uložte si to do oblíbených",
    en: "Save it to your bookmarks",
  },
  "sysmail.welcomeBoxNote": {
    cs: "Otevřete adresu výš a stiskněte Ctrl+D (na Macu ⌘+D) — je to ta hvězdička v adresním řádku prohlížeče. Příště se tam dostanete jedním kliknutím.",
    en: "Open the address above and press Ctrl+D (⌘+D on a Mac) — the star icon in the browser address bar. Next time you get there in one click.",
  },
  "sysmail.welcomeBoxNoteOrg": {
    cs: "Otevřete adresu výš a stiskněte Ctrl+D (na Macu ⌘+D) — je to ta hvězdička v adresním řádku prohlížeče. Kdybyste adresu ztratili, na killbottleneck.com klikněte „Přihlásit se“ a zadejte jméno organizace „{org}“.",
    en: "Open the address above and press Ctrl+D (⌘+D on a Mac) — the star icon in the browser address bar. If you lose the address, click “Log in” on killbottleneck.com and enter the organization name “{org}”.",
  },
  "sysmail.resetSubject": { cs: "Obnovení hesla", en: "Password reset" },
  "sysmail.resetHeading": { cs: "Nastavení nového hesla", en: "Set a new password" },
  "sysmail.resetBody": {
    cs: "Někdo (nejspíš vy) požádal o obnovení hesla k vašemu účtu. Nové heslo si nastavíte tímto odkazem — platí omezenou dobu.",
    en: "Someone (most likely you) asked to reset the password for your account. Use this link to set a new one — it is valid for a limited time.",
  },
  "sysmail.resetButton": { cs: "Nastavit nové heslo", en: "Set a new password" },
  "sysmail.resetIgnore": {
    cs: "Pokud jste o obnovení nežádali, nic nedělejte — vaše dosavadní heslo platí dál.",
    en: "If you did not request this, do nothing — your current password stays valid.",
  },
  // the same mail when an administrator did the reset (/reset-user-password): the old password is gone
  "sysmail.resetBodyByAdmin": {
    cs: "{admin} vám obnovil heslo k účtu. Dosavadní heslo už neplatí a ze všech zařízení jste odhlášeni. Nové heslo si nastavíte tímto odkazem — platí omezenou dobu.",
    en: "{admin} has reset the password for your account. Your previous password no longer works and you have been signed out on all devices. Use this link to set a new one — it is valid for a limited time.",
  },
  "sysmail.resetIgnoreByAdmin": {
    cs: "Bez nového hesla se už nepřihlásíte. Zrušily se také vaše klíče API — pokud jste je používali (připojený agent, automatizace), vytvořte si v aplikaci nové.",
    en: "You cannot sign in without a new password. Your API keys were cancelled as well — if you used any (a connected agent, an automation), create new ones in the app.",
  },
  "sysmail.changeSubject": { cs: "Potvrzení nové e-mailové adresy", en: "Confirm your new e-mail address" },
  "sysmail.changeHeading": { cs: "Změna e-mailové adresy", en: "E-mail address change" },
  "sysmail.changeBody": {
    cs: "Potvrďte prosím, že tato adresa má nově patřit vašemu účtu killBottleneck.",
    en: "Please confirm that this address should now belong to your killBottleneck account.",
  },
  "sysmail.changeButton": { cs: "Potvrdit změnu", en: "Confirm change" },
  "sysmail.changeIgnore": {
    cs: "Pokud jste o změnu nežádali, zprávu ignorujte a raději si změňte heslo.",
    en: "If you did not request this change, ignore the message and consider changing your password.",
  },
  "sysmail.otpSubject": { cs: "Jednorázový přihlašovací kód", en: "One-time sign-in code" },
  "sysmail.otpHeading": { cs: "Váš přihlašovací kód", en: "Your sign-in code" },
  "sysmail.otpBody": {
    cs: "Zadejte tento kód v aplikaci. Platí jen několik minut a nikomu ho nesdělujte.",
    en: "Enter this code in the app. It is valid for a few minutes only — never share it with anyone.",
  },
  // Přihlášení z nového místa (PocketBase authAlert). Do 24. 10. 2026 jediný
  // systémový mail, který chodil anglicky a bez názvu organizace (Richardův nález
  // „Login from a new location"). Tlačítko vede na /forgot-password: nové heslo
  // odhlásí všechna ostatní zařízení, a jde to i bez přihlášení.
  "sysmail.alertSubject": { cs: "Přihlášení z nového místa", en: "Sign-in from a new location" },
  "sysmail.alertHeading": { cs: "Nové přihlášení k vašemu účtu", en: "New sign-in to your account" },
  "sysmail.alertBody": {
    cs: "K vašemu účtu killBottleneck se právě někdo přihlásil z nového zařízení nebo místa.",
    en: "Someone just signed in to your killBottleneck account from a new device or location.",
  },
  "sysmail.alertIgnore": {
    cs: "Pokud jste to byli vy, nemusíte nic dělat. Pokud ne, změňte si hned heslo — tím se odhlásí všechna ostatní zařízení.",
    en: "If this was you, there is nothing to do. If not, change your password right away — that signs out every other device.",
  },
  "sysmail.alertButton": { cs: "Změnit heslo", en: "Change password" },
  "sysmail.alertBoxTitle": { cs: "Podrobnosti přihlášení", en: "Sign-in details" },
  "sysmail.alertBoxWhen": { cs: "Kdy:", en: "When:" },
  "sysmail.alertBoxFrom": { cs: "Adresa (IP):", en: "Address (IP):" },
  "sysmail.alertBoxAgent": { cs: "Prohlížeč:", en: "Browser:" },

  // ── notifikace (skládá server dle jazyka příjemce) ───────────────
  "notify.nodeUnblocked": {
    cs: "Všechny podúkoly úkolu „{title}“ v projektu „{project}“ jsou hotové — můžete začít",
    en: "All subtasks of the task \"{title}\" in project \"{project}\" are done — you can start",
  },
  // pobídka asistenta z pravidla (akce offer_assistant): klik na notifikaci otevře asistenta v balíčku
  "notify.ruleAssist.porada": { cs: "Pravidlo „{rule}“: uděláme ranní poradu? — {title}", en: "Rule \"{rule}\": shall we do the morning briefing? — {title}" },
  "notify.ruleAssist.nocni": { cs: "Pravidlo „{rule}“: uděláme noční plánování? — {title}", en: "Rule \"{rule}\": shall we do the evening planning? — {title}" },
  "notify.ruleAssist.rozbor": { cs: "Pravidlo „{rule}“: rozebereme s asistentem „{title}“?", en: "Rule \"{rule}\": shall we review \"{title}\" with the assistant?" },
  "notify.ruleAssist.trideni": { cs: "Pravidlo „{rule}“: roztřídíme poznámky? — {title}", en: "Rule \"{rule}\": shall we sort the notes? — {title}" },
  "notify.ruleAssist.po_schuzce": { cs: "Pravidlo „{rule}“: zapíšeme, jak dopadlo „{title}“? (Po schůzce)", en: "Rule \"{rule}\": shall we write up how \"{title}\" went? (After the meeting)" },
  "notify.ruleAssist.revize": { cs: "Pravidlo „{rule}“: uděláme týdenní revizi? — {project}", en: "Rule \"{rule}\": shall we do the weekly review? — {project}" },
  "notify.ruleAssist.priprava": { cs: "Pravidlo „{rule}“: připravíme se na „{title}“?", en: "Rule \"{rule}\": shall we prepare for \"{title}\"?" },
  "notify.ruleNotice": {
    cs: "Pravidlo „{rule}“: {message} — {title}",
    en: "Rule \"{rule}\": {message} — {title}",
  },
  "notify.ruleBroken": {
    cs: "Pravidlo „{rule}“ v projektu „{project}“ selhalo: {reason}. Opravte ho, nebo ho vypněte.",
    en: "Rule \"{rule}\" in project \"{project}\" failed: {reason}. Fix it or disable it.",
  },
  "notify.orgManagerGranted": {
    cs: "Jste nově správcem organizační struktury — můžete kreslit strom pozic, jmenovat do nich lidi a zastupování. Otevřete Správu organizace pod panáčkem.",
    en: "You are now the structure manager — you can draw the tree of positions, appoint people to them and set deputies. Open Organization settings under your avatar.",
  },
  "notify.orgVacated": {
    cs: "Člen {member} byl odebrán — uvolnily se pozice: {positions}. Jmenujte nové obsazení ve Správě organizace.",
    en: "Member {member} was removed — these positions are now vacant: {positions}. Appoint new holders in Organization settings.",
  },
  "notify.taskAssigned": {
    cs: "{actor} vám přiřazuje úkol „{title}“",
    en: "{actor} assigned you the task \"{title}\"",
  },
  "notify.taskComment": {
    cs: "{actor} komentuje úkol „{title}“",
    en: "{actor} commented on the task \"{title}\"",
  },
  // {steps} = the step's title, or the first two titles and "and N more" (helpers.js stepList)
  "notify.planSetByOther": {
    cs: "{who} vám plánuje „{step}“ na {day} (projekt „{project}“)",
    en: "{who} planned \"{step}\" for you on {day} (project \"{project}\")",
  },
  "notify.nodesAssigned": {
    cs: "{who} vám přiřazuje {steps} v projektu „{project}“",
    en: "{who} assigned you {steps} in project \"{project}\"",
  },
  "notify.nodesAssignedNearest": {
    cs: "{who} vám přiřazuje {steps} v projektu „{project}“, termín {deadline}",
    en: "{who} assigned you {steps} in project \"{project}\", due {deadline}",
  },
  "notify.nodesAssignedNearestMany": {
    cs: "{who} vám přiřazuje {steps} v projektu „{project}“, nejbližší termín {deadline}",
    en: "{who} assigned you {steps} in project \"{project}\", nearest due date {deadline}",
  },
  "notify.stepOne": { cs: "úkol „{a}“", en: "the task \"{a}\"" },
  "notify.stepTwo": { cs: "úkoly „{a}“ a „{b}“", en: "the tasks \"{a}\" and \"{b}\"" },
  "notify.stepMany": { cs: "úkoly „{a}“, „{b}“ a {n} {moreWord}", en: "the tasks \"{a}\", \"{b}\" and {n} {moreWord}" },
  // ── a change or the end of work somebody else has (same switch as the assignment) ──
  "notify.stepDeadlineSet": {
    cs: "{actor}: termín úkolu „{title}“ nastaven na {to}{also}",
    en: "{actor} set the due date of the task \"{title}\" to {to}{also}",
  },
  "notify.stepDeadlineMoved": {
    cs: "{actor}: termín úkolu „{title}“ posunut z {from} na {to}{also}",
    en: "{actor} moved the due date of the task \"{title}\" from {from} to {to}{also}",
  },
  "notify.stepDeadlineRemoved": {
    cs: "{actor}: termín úkolu „{title}“ zrušen (byl {from}){also}",
    en: "{actor} removed the due date of the task \"{title}\" (it was {from}){also}",
  },
  "notify.stepAlsoBrief": { cs: ", upraveno i zadání", en: " and edited its brief" },
  "notify.stepBriefChanged": {
    cs: "{actor}: zadání úkolu „{title}“ v projektu „{project}“ upraveno",
    en: "{actor} edited the brief of the task \"{title}\" in project \"{project}\"",
  },
  // one row for three or more steps of one person changed by a single write ({steps} is always plural)
  "notify.stepsDeadlineChanged": {
    cs: "{actor}: {steps} v projektu „{project}“ mají změněný termín",
    en: "{actor} changed the due dates of {steps} in project \"{project}\"",
  },
  "notify.stepsBriefChanged": {
    cs: "{actor}: {steps} v projektu „{project}“ mají upravené zadání",
    en: "{actor} edited the briefs of {steps} in project \"{project}\"",
  },
  "notify.stepsChanged": {
    cs: "{actor}: {steps} v projektu „{project}“ mají změněný termín nebo zadání",
    en: "{actor} changed the due dates or the briefs of {steps} in project \"{project}\"",
  },
  // {actor} of the texts above when the write was made by a rule's action, not by a person
  "notify.ruleActor": { cs: "Pravidlo „{rule}“", en: "Rule \"{rule}\"" },
  "notify.ruleActorUnnamed": { cs: "Pravidlo", en: "A rule" },
  "notify.stepsDeleted": {
    cs: "{actor}: {steps} v projektu „{project}“ {deleted}",
    en: "{actor} {deleted} {steps} in project \"{project}\"",
  },
  "notify.stepDone": {
    cs: "{actor}: úkol „{title}“ v projektu „{project}“ je hotový",
    en: "{actor} completed the task \"{title}\" in project \"{project}\"",
  },
  "notify.mapArchived": {
    cs: "{actor}: projekt „{project}“ archivován. {tasks} z přehledu práce.",
    en: "{actor} archived the project \"{project}\". {tasks} your work overview.",
  },
  "notify.mapCreated": {
    cs: "Ze šablony „{template}“ vznikl nový projekt „{project}“",
    en: "Template \"{template}\" created a new project \"{project}\"",
  },
  "notify.passwordResetByAdmin": {
    cs: "{admin}: vaše heslo bylo obnoveno. Nové vám předá osobně — po přihlášení si ho změňte",
    en: "{admin} reset your password — they will pass you the new one; change it after signing in",
  },
  "notify.userJoined": {
    cs: "{user}: pozvánka přijata, první přihlášení proběhlo",
    en: "{user} accepted the invitation and signed in for the first time — they are in",
  },
  "notify.timerAutostop": {
    cs: "Stopky „{label}“ běžely přes 12 hodin — automaticky zastaveno, upravte záznam podle skutečnosti",
    en: "Timer \"{label}\" ran for over 12 hours — stopped automatically, adjust the entry to reality",
  },
  "timer.ideaMeasured": {
    cs: "Měřeno {from}–{to} ({minutes} min)",
    en: "Tracked {from}–{to} ({minutes} min)",
  },
  "notify.timerLabelFallback": {
    cs: "měření času",
    en: "time tracking",
  },
  "notify.nodeComment": {
    cs: "{actor} komentuje úkol „{title}“ v projektu „{project}“",
    en: "{actor} commented on the task \"{title}\" in project \"{project}\"",
  },
  // a coalesced row written by more than one person names them all (helpers.js nameList)
  "notify.nodeCommentMany": {
    cs: "{actors} komentují úkol „{title}“ v projektu „{project}“",
    en: "{actors} commented on the task \"{title}\" in project \"{project}\"",
  },
  "notify.namesTwo": { cs: "{a} a {b}", en: "{a} and {b}" },
  "notify.namesMany": { cs: "{a}, {b} a {n} {moreWord}", en: "{a}, {b} and {n} {moreWord}" },
  "notify.mapShareReduced": {
    cs: "{actor}: váš přístup k projektu „{project}“ změněn na „{level}“",
    en: "{actor} changed your access to the project \"{project}\" to \"{level}\"",
  },
  "notify.mapUnshared": {
    cs: "{actor}: váš přístup k projektu „{project}“ odebrán",
    en: "{actor} removed your access to the project \"{project}\"",
  },
  // the same words as the sharing dialog (frontend editor.json permRead / permWork)
  "notify.levelRead": { cs: "Číst", en: "View" },
  "notify.levelWork": { cs: "Spolupracovat", en: "Collaborate" },
  "notify.mapShared": {
    cs: "{actor} s vámi sdílí projekt „{project}“",
    en: "{actor} shared the project \"{project}\" with you",
  },
  // žádost správci: člen sdílel projekt s adresou bez účtu na zavřené instanci
  "notify.mapTransferred": {
    cs: "{actor}: váš projekt „{project}“ převeden na nového vlastníka ({owner}). Zůstáváte spolusprávcem.",
    en: "{actor} transferred your project \"{project}\" to a new owner ({owner}). You stay a co-admin.",
  },
  // deleting a member hands their shared projects over (decision 11 Nov 2026)
  "notify.mapHandedOver": {
    cs: "Účet {member} byl smazán. Projekt „{project}“ přešel na vás — jste jeho novým vlastníkem.",
    en: "The account {member} was deleted. The project \"{project}\" passed to you — you are its new owner.",
  },
  // deleting a member: their open steps passed to the member the administrator chose
  "notify.stepsReassigned": {
    cs: "Účet {member} byl smazán. V projektu „{project}“ na vás {tasks}.",
    en: "The account {member} was deleted. {tasks} in the project \"{project}\" passed to you.",
  },
  "notify.inviteRequest": {
    cs: "{actor} sdílí projekt „{project}“ s adresou {email}, která zatím nemá účet. Pozvěte ji do organizace.",
    en: "{actor} shared the project \"{project}\" with {email}, who has no account yet. Invite them to the organization.",
  },
  "notify.mapShareUpgraded": {
    cs: "{actor}: váš přístup k projektu „{project}“ rozšířen",
    en: "{actor} expanded your access to the project \"{project}\"",
  },
  // práce odebrána / předána — tichý přesun působil jako trest (P3-02)
  "notify.nodeUnassigned": {
    cs: "{actor}: úkol „{title}“ v projektu „{project}“ už nemáte na starosti",
    en: "{actor} took the task \"{title}\" in project \"{project}\" off your plate",
  },
  "notify.nodeReassigned": {
    cs: "{actor}: úkol „{title}“ v projektu „{project}“ předán jinému řešiteli",
    en: "{actor} handed the task \"{title}\" in project \"{project}\" to someone else",
  },

  // ── požadavky na automatizaci (chodí správcům AI agentů) ──
  "notify.automationWantedOne": {
    cs: "{actor} žádá o automatizaci úkolu „{title}“ v projektu „{project}“",
    en: "{actor} would like an automation on the task \"{title}\" in project \"{project}\"",
  },
  "notify.automationWanted": {
    cs: "{actor} má {count} {requestWord} na automatizaci v projektu „{project}“",
    en: "{actor} raised {count} automation {requestWord} in project \"{project}\"",
  },
  // uzavření smyčky — zpátky tomu, kdo o automatizaci požádal
  "notify.automationReady": {
    cs: "U úkolu „{title}“ v projektu „{project}“ už běží automatizace „{automation}“",
    en: "The task \"{title}\" in project \"{project}\" is now handled by the automation \"{automation}\"",
  },
  "notify.deadlineRequest": {
    cs: "{actor} žádá o změnu termínu úkolu „{title}“ na {date}",
    en: "{actor} requests changing the due date of \"{title}\" to {date}",
  },
  "notify.deadlineRequestApproved": {
    cs: "Termín úkolu „{title}“ byl změněn na {date} — vaše žádost je vyřízená",
    en: "The due date of \"{title}\" was changed to {date} — your request has been resolved",
  },
  "notify.deadlineRequestClosed": {
    cs: "Termín úkolu „{title}“ byl zrušen — vaše žádost tím je vyřízená",
    en: "The due date of \"{title}\" was removed — your request is closed",
  },
  "notify.deadlineRequestDeclined": {
    cs: "{actor}: žádost o změnu termínu úkolu „{title}“ zamítnuta — platí {date}",
    en: "{actor} declined the due date change request for \"{title}\" — {date} stands",
  },

  // ── B1 rozpočet notifikací (slévání dávek, denní stropy, denní souhrn) ──
  // (×n) místo slovního tvaru — obchází českou trojtvarou plurálovou past
  "notify.coalesced": {
    cs: "(×{n})",
    en: "(×{n})",
  },
  "notify.overflowDaily": {
    cs: "Nad denní limit: {n} {itemWord} navíc. Nic se neztratilo — podrobnosti najdete v projektech.",
    en: "Over the daily limit: {n} more {itemWord}. Nothing was lost — see your projects for details.",
  },
  "digest.emailSubject": {
    cs: "Denní souhrn notifikací",
    en: "Daily notification digest",
  },
  "digest.emailIntro": {
    cs: "Za poslední den vám přišlo {n} {itemWord}:",
    en: "You received {n} {itemWord} in the past day:",
  },
  "digest.emailMore": {
    cs: "…a {n} {itemWord} navíc.",
    en: "…and {n} more {itemWord}.",
  },
  // ── termínové souhrny (denní cron; jeden souhrn na kbelík a den) ──
  // {planned} = "" or the tail from PLURALS.overduePlanned / "notify.deadlineOverduePlannedOnly":
  // the tasks past due that the person has planned (My day shows them under the day of the plan)
  "notify.deadlineOverdue": {
    cs: "Máte {count} {itemWord} po termínu{planned}, nejstarší {deadline}",
    en: "You have {count} {itemWord} past due{planned}, the oldest {deadline}",
  },
  // the only task past due is the planned one — "1 z nich" would read oddly
  "notify.deadlineOverduePlannedOnly": {
    cs: " a máte ho naplánovaný",
    en: " and it is planned",
  },
  "notify.deadlineToday": {
    cs: "Máte {count} {itemWord} s termínem dnes",
    en: "You have {count} {itemWord} due today",
  },
  "notify.deadlineTomorrow": {
    cs: "Máte {count} {itemWord} s termínem zítra",
    en: "You have {count} {itemWord} due tomorrow",
  },
  // termíny věcí zadaných EXTERNÍM kontaktŮM — hlásí se ZADAVATELI (externí
  // o systému neví a nic mu nechodí; hlídat termín je práce toho, kdo zadal)
  "notify.deadlineExtOverdue": {
    cs: "U externích lidí máte {count} {itemWord} po termínu, nejstarší {deadline}",
    en: "External people have {count} {itemWord} past due, the oldest {deadline}",
  },
  "notify.deadlineExtToday": {
    cs: "U externích lidí máte {count} {itemWord} s termínem dnes",
    en: "External people have {count} {itemWord} due today",
  },
  "notify.deadlineExtTomorrow": {
    cs: "U externích lidí máte {count} {itemWord} s termínem zítra",
    en: "External people have {count} {itemWord} due tomorrow",
  },
  // ── časové připomínky (minutový cron reminders) + pozvání na událost ──
  "notify.reminderEvent": {
    cs: "Připomínka: „{title}“ {day} v {time}{place}",
    en: "Reminder: \"{title}\" on {day} at {time}{place}",
  },
  "notify.reminderEventAllDay": {
    cs: "Připomínka: „{title}“ dnes ({day}){place}",
    en: "Reminder: \"{title}\" today ({day}){place}",
  },
  "notify.reminderEventAllDayTomorrow": {
    cs: "Připomínka: „{title}“ zítra ({day}){place}",
    en: "Reminder: \"{title}\" tomorrow ({day}){place}",
  },
  "notify.reminderEventAllDayIn": {
    cs: "Připomínka: „{title}“ {inDays} ({day}){place}",
    en: "Reminder: \"{title}\" {inDays} ({day}){place}",
  },
  // sent late (the instance was down), the day is over already
  "notify.reminderEventAllDayPast": {
    cs: "Připomínka: „{title}“ ({day}){place}",
    en: "Reminder: \"{title}\" ({day}){place}",
  },
  "notify.reminderNode": {
    cs: "Připomínka: „{title}“ v projektu „{map}“ má termín {deadline}",
    en: "Reminder: \"{title}\" in project \"{map}\" is due {deadline}",
  },
  // {meeting} = the word "meeting" in the case the sentence needs, with its space — or nothing when
  // the meeting's own name already starts with that word (helpers.js meetingWordPart)
  "notify.eventWordNom": { cs: "schůzka ", en: "the meeting " },
  "notify.eventWordAcc": { cs: "schůzku ", en: "the meeting " },
  "notify.eventWordLoc": { cs: "schůzce ", en: "the meeting " },
  "notify.eventInvited": {
    cs: "{by} vás zve na {meeting}„{title}“ {day}{time}",
    en: "{by} invited you to {meeting}\"{title}\" on {day}{time}",
  },
  "notify.eventsInvited": {
    cs: "{by} vás zve na {meeting}„{title}“ ({count}×, od {day})",
    en: "{by} invited you to {meeting}\"{title}\" ({count}×, from {day})",
  },
  "notify.eventMoved": {
    cs: "{by}: {meeting}„{title}“ přesunuta z {from}{fromTime} na {day}{time}",
    en: "{by} moved {meeting}\"{title}\" from {from}{fromTime} to {day}{time}",
  },
  "notify.eventRemoved": {
    cs: "{by}: už nejste na {meeting}„{title}“ {day}{time}",
    en: "{by} removed you from {meeting}\"{title}\" on {day}{time}",
  },
  "notify.eventCancelled": {
    cs: "{by}: {meeting}„{title}“ {day}{time} zrušena",
    en: "{by} cancelled {meeting}\"{title}\" on {day}{time}",
  },
  "notify.eventsCancelled": {
    cs: "{by}: {meeting}„{title}“ ({count}×, od {day}) zrušena",
    en: "{by} cancelled {meeting}\"{title}\" ({count}×, from {day})",
  },
  // ── nepřítomnost se schvalováním (týmový kalendář) ──
  "notify.absenceRequested": {
    cs: "{by} žádá o nepřítomnost: {who} {from}–{to} („{title}“) — posuďte v kalendáři",
    en: "{by} requests time off: {who} {from}–{to} (\"{title}\") — review it in the calendar",
  },
  "notify.absenceApproved": {
    cs: "{by}: nepřítomnost {from}–{to} („{title}“) schválena{note}",
    en: "{by} approved the time off {from}–{to} (\"{title}\"){note}",
  },
  "notify.absenceRejected": {
    cs: "{by}: nepřítomnost {from}–{to} („{title}“) zamítnuta{note}",
    en: "{by} declined the time off {from}–{to} (\"{title}\"){note}",
  },

  // ── agentní běhy (webhook → callback) ──
  "notify.agentDone": {
    cs: "Automatizace „{agent}“ dokončila úkol „{title}“ v projektu „{project}“",
    en: "Automation \"{agent}\" completed the task \"{title}\" in project \"{project}\"",
  },
  // s výsledkem od agenta — bez samostatného klíče by prázdný výsledek nechal
  // v textu viset dvojtečku s ničím
  "notify.agentDoneResult": {
    cs: "Automatizace „{agent}“ dokončila úkol „{title}“ v projektu „{project}“: {reason}",
    en: "Automation \"{agent}\" completed the task \"{title}\" in project \"{project}\": {reason}",
  },
  "notify.agentFailed": {
    cs: "Automatizace „{agent}“ selhala u úkolu „{title}“ v projektu „{project}“: {reason}",
    en: "Automation \"{agent}\" failed on the task \"{title}\" in project \"{project}\": {reason}",
  },

  // ── chybové hlášky rout/validací (err) ───────────────────────────
  // cs = původní znění 1:1, en = idiomatický překlad. {param} interpolace.

  // validateMapData (helpers.js) — důvody se skládají za prefix err.invalidMapData
  "err.nodesMustBeArray": { cs: "uzly musí být pole", en: "nodes must be an array" },
  "err.tooManyNodes": { cs: "příliš mnoho uzlů (max 1000)", en: "too many nodes (max 1000)" },
  "err.edgesMustBeArray": { cs: "hrany musí být pole", en: "edges must be an array" },
  "err.tooManyEdges": { cs: "příliš mnoho hran (max 2000)", en: "too many edges (max 2000)" },
  "err.nodeMustBeObject": { cs: "uzel musí být objekt", en: "node must be an object" },
  "err.nodeNoId": { cs: "uzel bez platného id", en: "node without a valid id" },
  "err.nodeNoPosition": { cs: "uzel bez platné pozice", en: "node without a valid position" },
  "err.nodeBadData": { cs: "uzel má neplatné pole data", en: "node has an invalid data field" },
  "err.edgeMustBeObject": { cs: "hrana musí být objekt", en: "edge must be an object" },
  "err.edgeNoId": { cs: "hrana bez platného id", en: "edge without a valid id" },
  "err.edgeNoSourceTarget": { cs: "hrana bez source/target", en: "edge without source/target" },

  // normalizeTimeEntry (helpers.js) — důvody za prefix err.invalidTimeEntry
  "err.invalidStartEndDate": { cs: "neplatné datum začátku/konce", en: "invalid start/end date" },
  "err.endAfterStart": { cs: "konec záznamu musí být po začátku", en: "entry end must be after its start" },
  "err.timeEntryAlreadyEnded": { cs: "Tohle měření už bylo ukončeno jinde — jeho konec se nemění.", en: "This time entry has already been stopped elsewhere — its end stays as it is." },
  "err.timeMapNotFound": { cs: "mapa nenalezena", en: "map not found" },
  "err.mapNotAvailable": { cs: "mapa není dostupná", en: "map not available" },

  // registrace (users create hook — PŘED auth, default cs)
  "err.setupCodeActivation": {
    cs: "Registrace vyžaduje aktivační kód z uvítacího e-mailu.",
    en: "Registration requires the activation code from the welcome e-mail.",
  },
  "err.setupCodeOrg": {
    cs: "Registrace vyžaduje registrační klíč organizace — získáte ho od svého správce.",
    en: "Registration requires your organization's registration key — ask your administrator for it.",
  },

  // goalmaps / tasks / time_entries hooky
  "err.invalidMapData": { cs: "Neplatná data mapy: {reason}", en: "Invalid map data: {reason}" },
  "err.mapConflict": {
    cs: "Mapa byla mezitím upravena z jiného místa. Načtěte ji prosím znovu.",
    en: "The map was edited elsewhere in the meantime. Please reload it.",
  },
  "err.subtaskNoChildren": {
    cs: "Podúkol nemůže mít vlastní podúkoly.",
    en: "A subtask cannot have its own subtasks.",
  },
  "err.taskOwnParent": {
    cs: "Úkol nemůže být svým rodičem.",
    en: "A task cannot be its own parent.",
  },
  "err.invalidTimeEntry": { cs: "Neplatný záznam času: {reason}", en: "Invalid time entry: {reason}" },

  // sumáře / advisor / AI
  "err.aiDisabled": {
    cs: "AI funkce nejsou na tomto serveru aktivované.",
    en: "AI features are not enabled on this server.",
  },
  "err.summaryRateLimited": {
    cs: "Souhrn jde přegenerovat nejdřív za minutu.",
    en: "The summary can be regenerated in a minute at the earliest.",
  },
  "err.noOpenTasks": {
    cs: "Žádné otevřené úkoly — není co shrnovat.",
    en: "No open tasks — nothing to summarize.",
  },
  "err.summaryGenFailed": {
    cs: "Generování souhrnu selhalo: {msg}",
    en: "Summary generation failed: {msg}",
  },
  "err.transcribeNotConfigured": {
    cs: "Přepis hlasu není u lokálního modelu nakonfigurován.",
    en: "Voice transcription is not configured for the local model.",
  },
  "err.transcribeUnavailable": {
    cs: "Přepisovací služba je nedostupná.",
    en: "The transcription service is unavailable.",
  },
  "err.localModel": { cs: "Lokální model: {msg}", en: "Local model: {msg}" },
  // provider=openai: „lokální model" by lhalo (běží u poskytovatele), a u přepisu
  // je to navíc služba, ne model — proto neutrální předpona
  "err.aiFailed": { cs: "AI služba: {msg}", en: "AI service: {msg}" },
  "err.aiFailedShort": { cs: "AI služba neodpověděla. Zkuste to za chvíli znovu; když chyba trvá, dejte vědět správci.", en: "The AI service did not respond. Try again in a moment; if it keeps failing, tell your admin." },
  "err.missingAiUrl": {
    cs: "Chybí konfigurace FLOWMAP_AI_URL.",
    en: "Missing FLOWMAP_AI_URL configuration.",
  },
  "err.aiRejected": {
    cs: "AI služba požadavek odmítla.",
    en: "The AI service rejected the request.",
  },
  // dočasná brzda (minutový strop brány, ochrana před ní) — NENÍ to vyčerpaná kvóta
  "err.aiBusy": {
    cs: "AI je teď vytížená. Zkuste to prosím za chvíli znovu.",
    en: "The AI is busy right now. Please try again in a moment.",
  },
  "err.aiAdvisorError": { cs: "Chyba od AI poradce: HTTP {status}", en: "AI advisor error: HTTP {status}" },
  "err.aiIncompatibleVersion": {
    cs: "AI služba používá nekompatibilní verzi kontraktu ({version} ≠ 1). Aktualizujte prosím killBottleneck.",
    en: "The AI service uses an incompatible contract version ({version} ≠ 1). Please update killBottleneck.",
  },
  "err.aiConnectFailed": {
    cs: "Nepodařilo se připojit k AI poradci. Zkontrolujte konfiguraci serveru.",
    en: "Could not connect to the AI advisor. Check the server configuration.",
  },

  // sdílení map (share routa) + veřejné mapy
  // history of rule runs (helpers.js ruleText) — written in the language of the project's owner
  "ruleRun.skipped": { cs: "přeskočeno", en: "skipped" },
  "ruleRun.noOwnerForDeputy": { cs: "úkol nemá zodpovědnou osobu, jejíhož zástupce by šlo najít", en: "the task has no responsible person whose deputy could be found" },
  "ruleRun.noDeputy": { cs: "„{owner}“ nemá zástupce (žádná držená pozice se zástupcem ani osobní zástupce)", en: "\"{owner}\" has no deputy (no held position with a deputy and no personal deputy)" },
  "ruleRun.noOrg": { cs: "organizační struktura neexistuje", en: "the organisation structure does not exist" },
  "ruleRun.positionGone": { cs: "pozice už v organizační struktuře není", en: "the position is no longer in the organisation structure" },
  "ruleRun.positionNoDeputy": { cs: "pozice „{title}“ nemá zástupce", en: "the position \"{title}\" has no deputy" },
  "ruleRun.positionVacant": { cs: "pozice „{title}“ je neobsazená", en: "the position \"{title}\" is vacant" },
  "ruleRun.noParent": { cs: "úkol nemá nadřazený úkol", en: "the task has no parent task" },
  "ruleRun.targetGone": { cs: "cílový úkol už v mapě není", en: "the target task is no longer in the map" },
  "ruleRun.ambiguousDeputy": { cs: "zodpovědná osoba drží více pozic s různými zástupci ({emails}) — nastavte v pravidle zástupce konkrétní pozice", en: "the responsible person holds several positions with different deputies ({emails}) — set the deputy of a specific position in the rule" },
  "ruleRun.tasksNotRestored": { cs: "podúkoly se nepodařilo obnovit", en: "the subtasks could not be restored" },
  "ruleRun.orgNoRestructure": { cs: "organizační strukturu přeskládává jen správce přímo, ne pravidla", en: "the organisation structure is rearranged only by an administrator directly, not by rules" },
  "ruleRun.apexNoMove": { cs: "vrchol mapy nejde přesunout", en: "the top of the map cannot be moved" },
  "ruleRun.selfMove": { cs: "úkol nejde přesunout sám pod sebe", en: "a task cannot be moved under itself" },
  "ruleRun.cycleMove": { cs: "cílový úkol leží pod přesouvaným úkolem (vznikl by cyklus)", en: "the target task lies under the moved task (it would create a cycle)" },
  "ruleRun.orgNoChange": { cs: "organizační strukturu mění jen správce přímo, ne pravidla", en: "the organisation structure is changed only by an administrator directly, not by rules" },
  "ruleRun.unknownAssignee": { cs: "neznámý řešitel ({who}) — podúkol vznikl bez řešitele", en: "unknown assignee ({who}) — the subtask was created without an assignee" },
  "ruleRun.nodeGone": { cs: "úkol už v mapě není (mapa se změnila za běhu pravidla)", en: "the task is no longer in the map (it changed while the rule was running)" },
  "ruleRun.conditionsGone": { cs: "podmínky už neplatí (mapa se změnila za běhu pravidla)", en: "the conditions no longer hold (the map changed while the rule was running)" },
  "ruleRun.chainCut": { cs: "řetěz pravidel přerušen (pojistka proti smyčce, hloubka {depth})", en: "rule chain interrupted (loop guard, depth {depth})" },
  "ruleRun.saveCap": { cs: "strop spuštění na jedno uložení ({n}, vč. řetězu)", en: "cap of rule runs per save ({n}, including the chain)" },
  "ruleRun.saveCapLater": { cs: "strop spuštění na jedno uložení ({n}, vč. řetězu) — úkol se vrátí do hodiny", en: "cap of rule runs per save ({n}, including the chain) — the task comes back within the hour" },
  "ruleRun.passCap": { cs: "strop {n} běhů na průchod — zbylých {left} úkolů dožene další hodina", en: "cap of {n} runs per pass — the remaining {left} tasks follow in the next hour" },
  "err.mapNotFound": { cs: "Mapa nebyla nalezena.", en: "Map not found." },
  // project archiving and ownership (feature analysis 5 Nov 2026: silent 200 for non-owners, cascade on account deletion)
  "err.archiveOwnerOnly": { cs: "Archivovat nebo obnovit projekt smí jen jeho vlastník.", en: "Only the project owner can archive or restore it." },
  "err.transferOwnerOnly": { cs: "Vlastnictví projektu smí předat jen jeho vlastník nebo administrátor.", en: "Only the project owner or an administrator can transfer ownership." },
  "err.transferTargetNotMember": { cs: "Nový vlastník musí být člen instance s vlastním účtem.", en: "The new owner must be a member of this instance with an account." },
  "err.reassignTargetNotMember": { cs: "Úkoly jde přeřadit jen na jiného člena s vlastním účtem.", en: "Tasks can be reassigned only to another member with an account." },
  "err.transferSameOwner": { cs: "Tento účet už je vlastníkem projektu.", en: "This account already owns the project." },
  "err.nothingToUpdate": { cs: "Není co změnit — pošlete title nebo description.", en: "Nothing to update — send title or description." },
  "err.badMapKind": { cs: "Neplatný styl mapy — povolené hodnoty jsou project (dokončit) a process (nepřetržitý běh).", en: "Invalid map kind — allowed values are project (to finish) and process (keeps running)." },
  "err.taskCreateDisabled": {
    cs: "Samostatné položky už nejde zakládat — práce se zapisuje jako úkol v mapě. Založte nový úkol.",
    en: "Standalone task items can no longer be created — work is written as a task on the map. Create a new task instead.",
  },
  "err.tasksApiRemoved": {
    cs: "Rozhraní /v1/tasks bylo odstraněno — úkol je uzel s řešitelem nebo termínem. Používejte /v1/maps/{id}/nodes (MCP: add_nodes, update_node).",
    en: "The /v1/tasks endpoints were removed — a task is a node with an assignee or deadline. Use /v1/maps/{id}/nodes (MCP: add_nodes, update_node).",
  },
  "err.taskNeedsNode": {
    cs: "Položka musí patřit ke konkrétnímu úkolu v mapě. Vyberte úkol, nebo ho pro tu práci nejdřív založte.",
    en: "An item must belong to a specific task in the map. Pick a task, or create one for this work first.",
  },
  "err.taskNotOnApex": {
    cs: "Na cíl projektu se položky věšet nedají — plní se splněním svých úkolů. Vyberte konkrétní úkol.",
    en: "Items can't be attached to the project goal — it completes through its tasks. Pick a specific task.",
  },
  "err.taskDeadlineOwnerOnly": {
    cs: "Termín úkolu „{title}\" smí změnit jen zadavatel nebo vlastník projektu.",
    en: "Only the assigner or project owner can change the due date of task \"{title}\".",
  },
  "err.onlyOwnerCanShare": {
    cs: "Sdílení smí spravovat jen vlastník mapy nebo jmenovaný spolusprávce (úroveň Upravovat).",
    en: "Only the map owner or a named co-manager (Edit level) can manage sharing.",
  },
  "err.teamPublicOwnerOnly": {
    cs: "Týmový přístup a zveřejnění mapy mění jen její vlastník.",
    en: "Only the map owner can change team access or public visibility.",
  },
  "err.deadlineRequestOwnWorkOnly": {
    cs: "O jiný termín můžete požádat jen u úkolu, kde máte svou práci.",
    en: "You can only request a different due date on a task with your own work.",
  },
  "err.cannotShareWithOwner": {
    cs: "Vlastník mapy má plný přístup — nasdílet mu ji nejde.",
    en: "The map owner already has full access — they can't be added to sharing.",
  },
  "err.emailRequired": { cs: "E-mail je povinný.", en: "E-mail is required." },
  "err.emailInvalid": { cs: "Zadejte platný e-mail.", en: "Enter a valid e-mail address." },
  "err.lastAdminDemote": { cs: "Poslední administrátor nemůže o roli přijít. Nejdřív udělte roli administrátora někomu dalšímu — instance nesmí zůstat bez správce.", en: "This is the only administrator. Make somebody else an administrator first — the instance must not be left without one." },
  "err.lastAdminDelete": { cs: "Účet posledního administrátora nejde smazat. Nejdřív udělte roli administrátora někomu dalšímu.", en: "The last administrator's account cannot be deleted. Make somebody else an administrator first." },
  "err.shareInviteInvalid": { cs: "Odkaz z pozvánky neplatí — vypršel, už byl použit, nebo patří jiné adrese. Požádejte toho, kdo s vámi projekt sdílí, o novou pozvánku.", en: "The invitation link is not valid — it expired, was already used, or belongs to another address. Ask the person sharing the project to send a new invitation." },
  "err.userNotFound": { cs: "Takový uživatel na instanci není.", en: "No such user on this instance." },
  "err.resetPasswordTooOften": {
    cs: "Heslo tohoto účtu jste za posledních 10 minut obnovili už třikrát. Zkuste to prosím později.",
    en: "You have already reset this account's password three times in the last 10 minutes. Please try again later.",
  },
  "err.resetPasswordNotSelf": {
    cs: "Vlastní heslo si takhle obnovit nelze — v hostované verzi si nechte poslat e-mail, na vlastním serveru vede cesta přes konzoli PocketBase.",
    en: "You cannot reset your own password this way — in the hosted version request an e-mail; on your own server use the PocketBase console.",
  },
  "err.resetPasswordNotAdmin": {
    cs: "Jinému administrátorovi heslo obnovit nelze.",
    en: "You cannot reset another administrator's password.",
  },
  "err.resetPasswordAdminOnly": {
    cs: "Heslo jiného člověka smí obnovit jen administrátor.",
    en: "Only an administrator can reset someone else's password.",
  },
  // hostovaný box bez aktivačního kódu = registrace zavřená (fail-closed)
  "err.registrationClosed": {
    cs: "Registrace na této instanci není otevřená. Účet se zakládá přes killbottleneck.com.",
    en: "Registration on this instance is not open. Accounts are created via killbottleneck.com.",
  },
  // adresa ext-<id>@kontakt.invalid je vyhrazená pro externí kontakty — účet s ní
  // by obešel pojistku „externímu nikdy nic nechodí" (notify() by ho našel v users)
  "err.extEmailReserved": { cs: "Tato e-mailová adresa je vyhrazená pro interní evidenci externích kontaktů.", en: "This e-mail address is reserved for the internal external-contacts directory." },
  "err.cannotShareWithSelf": {
    cs: "Nemůžete sdílet mapu sami se sebou.",
    en: "You cannot share a map with yourself.",
  },
  "err.alreadyShared": {
    cs: "Mapa je již s tímto e-mailem sdílena.",
    en: "The map is already shared with this e-mail.",
  },
  "err.userNoAccess": {
    cs: "Uživatel nemá přístup k mapě.",
    en: "The user does not have access to the map.",
  },
  "err.unknownAction": { cs: "Neznámá akce.", en: "Unknown action." },
  "err.tooManyRequests": {
    cs: "Příliš mnoho požadavků, zkuste to za chvíli.",
    en: "Too many requests, try again in a moment.",
  },
  // Zkušebka: AI je jediné, co je v ní omezené. Hláška to musí říct nahlas,
  // ať si zákazník nemyslí, že takhle skoupý je produkt sám.
  // Přechod ze zkušebky (bez stropu lidí) na Cloud Start (dva) — účtů je víc, než
  // na kolik tarif je. Zámek drží, dokud si zákazník účty neprobere.
  "err.stehujeme": {
    cs: "Přesouváme vaši instanci na váš vlastní server. Chvíli nejde nic ukládat — "
      + "data se právě přenášejí. Jakmile bude hotovo, dáme vám vědět e-mailem "
      + "a adresa zůstane stejná.",
    en: "We're moving your instance to your own server. Saving is paused for a few "
      + "minutes while the data is transferred. We'll e-mail you when it's done — "
      + "the address stays the same.",
  },
  "err.userLimitExceeded": {
    cs: "Máte {count} účtů, ale váš tarif je pro {max}. Odeberte prosím "
      + "přebývající účty v Nastavení → Tým; do té doby nejde nic ukládat. "
      + "Za lidi se v placených tarifech neplatí — stačí zvolit tarif v Nastavení organizace.",
    en: "You have {count} accounts but your plan covers {max}. Please remove "
      + "the extra accounts in Settings → Team; until then nothing can be saved. "
      + "Paid plans don't charge per person — just pick a plan in Organization settings.",
  },
  "err.aiTrialQuota": {
    cs: "Ve zkušební verzi je AI omezená a pro tento měsíc je vyčerpaná. "
      + "Není to strop produktu — v placených tarifech AI běží dál. "
      + "Zbytek aplikace funguje beze změny; limit se obnoví prvního.",
    en: "AI is limited during the trial and you've used up this month's allowance. "
      + "This is not a product limit — on paid plans AI keeps running. "
      + "Everything else works as usual; the allowance resets on the 1st.",
  },
  "err.mapNotPublic": { cs: "Mapa není veřejná.", en: "The map is not public." },
  // Nepřihlášený smí veřejnou mapu otevřít ODKAZEM (s mapId), ale ne si nechat
  // vypsat, jaké veřejné mapy na instanci vůbec jsou.
  "err.mapIdRequired": {
    cs: "Chybí odkaz na konkrétní mapu.",
    en: "A link to a specific map is required.",
  },

  // nastavení AI (administrace) + test připojení
  "err.aiSettingsAdminOnly": {
    cs: "Nastavení AI může měnit jen administrátor.",
    en: "Only an administrator can change AI settings.",
  },
  "err.unknownProvider": { cs: "Neznámý provider.", en: "Unknown provider." },
  // vlastní model zákazníka na hostované instanci (14. 10. 2026)
  "err.aiSettingsHosted": {
    cs: "Na hostované instanci nastavuje AI provozovatel. Vlastní model připojíte v sekci „Vlastní model nebo API klíč“.",
    en: "On a hosted instance the AI is run by the operator. Connect your own model in the “Own model or API key” section.",
  },
  "err.aiVlastniUrl": {
    cs: "Adresa musí začínat http:// nebo https:// (např. https://moje-gpu.example.com/v1).",
    en: "The address must start with http:// or https:// (e.g. https://my-gpu.example.com/v1).",
  },
  "err.aiVlastniNoKey": {
    cs: "Instance nemá šifrovací klíč (KB_ENCRYPTION_KEY), takže váš API klíč nejde bezpečně uložit. Napište podpoře.",
    en: "This instance has no encryption key (KB_ENCRYPTION_KEY), so your API key cannot be stored safely. Contact support.",
  },
  "err.aiVlastniExtra": {
    cs: "Pole navíc musí být platný JSON objekt, např. {\"reasoning_effort\":\"none\"}.",
    en: "Extra fields must be a valid JSON object, e.g. {\"reasoning_effort\":\"none\"}.",
  },
  "err.aiVlastniDown": {
    cs: "Vlastní model vaší organizace neodpovídá. Dejte vědět správci — může zkontrolovat počítač s modelem a tunel, nebo vlastní model vypnout.",
    en: "Your organization's own model is not responding. Tell your administrator — they can check the machine running it and the tunnel, or turn the own model off.",
  },
  "err.aiVlastniExtraKeys": {
    cs: "Pole navíc nesmí přepisovat model, messages, tools, tool_choice, stream, n ani response_format.",
    en: "Extra fields must not override model, messages, tools, tool_choice, stream, n or response_format.",
  },
  "err.aiVlastniKeyUnreadable": {
    cs: "Vlastní model vaší organizace teď nejde použít: uložený API klíč nejde přečíst. Dejte vědět správci, ať ho zadá znovu.",
    en: "Your organization's own model cannot be used right now: the stored API key cannot be read. Tell your administrator to enter it again.",
  },
  "err.aiVlastniKeyUnreadableAdmin": {
    cs: "Uložený API klíč vlastního modelu nejde přečíst (změnil se šifrovací klíč instance). Zadejte klíč znovu v Správě organizace → Vlastní model nebo API klíč.",
    en: "The stored API key of the own model cannot be read (the instance encryption key changed). Enter the key again in Organization settings → Own model or API key.",
  },
  "err.aiVlastniDownAdmin": {
    cs: "Váš vlastní model neodpovídá: {msg} Zkontrolujte počítač s modelem a tunel, nebo vlastní model v administraci vypněte.",
    en: "Your own model is not responding: {msg} Check the machine running it and the tunnel, or turn the own model off in administration.",
  },
  "err.apexRequired": {
    cs: "Cíl projektu nejde odstranit — smazat lze jen celý projekt.",
    en: "The project goal cannot be removed — only the whole project can be deleted.",
  },
  "err.deadlineOwnerOnly": {
    cs: "Termín úkolu „{title}\" smí změnit jen zadavatel nebo vlastník projektu.",
    en: "Only the task assigner or project owner can change the due date of \"{title}\".",
  },
  "err.recurrenceAssignerOnly": {
    cs: "Opakování úkolu „{title}\" může zapnout nebo změnit jen ten, kdo zadal jeho termín, nebo vlastník projektu.",
    en: "Only the person who set the due date of \"{title}\" or the project owner can turn its repetition on or change it.",
  },
  "err.nodeDeleteAssignerOnly": {
    cs: "Úkol „{title}\" má zadání s termínem — odstranit ho smí jen zadavatel nebo vlastník projektu.",
    en: "\"{title}\" carries an assigned task with a due date — only the assigner or project owner can remove it.",
  },

  // fakturační údaje + objednávka členství (administrace)
  "err.billingAdminOnly": {
    cs: "Fakturační údaje a objednávky spravuje jen administrátor.",
    en: "Only an administrator can manage billing details and orders.",
  },
  "err.billingEmailInvalid": {
    cs: "E-mail pro faktury nemá platný tvar.",
    en: "The invoicing e-mail address is not valid.",
  },
  "err.billingRequired": {
    cs: "Před objednávkou vyplňte prosím fakturační údaje (název, ulice, město, PSČ).",
    en: "Please fill in the billing details first (name, street, city, ZIP).",
  },
  "err.orderTierInvalid": {
    cs: "Platba převodem je možná jen u ročního členství.",
    en: "Bank transfer is only available for yearly plans.",
  },
  "err.orderUnavailable": {
    cs: "Objednávku převodem tu nejde odeslat — napište nám na support@killbottleneck.com.",
    en: "Transfer orders are not available here — please contact support@killbottleneck.com.",
  },
  // oznámení o nové verzi (do zvonečku, nikdy mailem)
  "notify.newVersion": {
    cs: "Aplikace byla aktualizována na verzi {verze}.",
    en: "The app has been updated to version {verze}.",
  },
  "notify.newVersionBody": {
    cs: "Nová verze {verze} — co přibylo:\n{body}",
    en: "New version {verze} — what's new:\n{body}",
  },
  // hlášení chyb a nápadů (routa /report)
  "err.reportUnavailable": {
    cs: "Na této instanci není nastavené odesílání pošty, hlášení tudy poslat nejde.",
    en: "This instance has no outgoing e-mail set up, so reports cannot be sent from here.",
  },
  "err.reportRateLimited": {
    cs: "Hlášení jste právě poslali několikrát po sobě. Zkuste to prosím za hodinu.",
    en: "You have sent several reports in a row. Please try again in an hour.",
  },
  "err.reportEmpty": {
    cs: "Napište prosím, co se stalo nebo co navrhujete.",
    en: "Please describe what happened or what you suggest.",
  },
  "err.reportSendFailed": {
    cs: "Hlášení se nepodařilo odeslat, zkuste to prosím za chvíli.",
    en: "The report could not be sent, please try again shortly.",
  },
  "err.reportImageTooBig": {
    cs: "Přiložený obrázek je moc velký (limit {mb} MB).",
    en: "The attached image is too large (limit {mb} MB).",
  },
  "err.reportImageType": {
    cs: "Přiložit jde jen obrázek PNG, JPEG nebo WebP.",
    en: "Only PNG, JPEG or WebP images can be attached.",
  },
  "report.headingBug": {
    cs: "Hlášení chyby z killBottlenecku",
    en: "Bug report from killBottleneck",
  },
  "report.headingIdea": {
    cs: "Nápad na zlepšení killBottlenecku",
    en: "Improvement idea for killBottleneck",
  },
  "report.subjectBug": {
    cs: "Chyba: hlášení z killBottlenecku {verze}",
    en: "Bug: report from killBottleneck {verze}",
  },
  "report.subjectIdea": {
    cs: "Nápad: podnět ke killBottlenecku {verze}",
    en: "Idea: suggestion for killBottleneck {verze}",
  },
  "report.boxTitle": {
    cs: "Odkud hlášení přišlo",
    en: "Where the report came from",
  },
  "report.boxFrom": { cs: "Od", en: "From" },
  "report.boxVersion": { cs: "Verze", en: "Version" },
  "report.boxPage": { cs: "Stránka", en: "Page" },
  "report.boxImage": { cs: "Snímek", en: "Screenshot" },
  "report.boxImageAttached": { cs: "v příloze", en: "attached" },
  "report.boxBrowser": { cs: "Prohlížeč", en: "Browser" },
  "err.orderFailed": {
    cs: "Objednávku se nepodařilo odeslat, zkuste to prosím za chvíli.",
    en: "The order could not be submitted, please try again shortly.",
  },
  // instanční skin (administrace)
  "err.instanceSkinAdminOnly": {
    cs: "Výchozí vzhled instance může měnit jen administrátor.",
    en: "Only an administrator can change the instance skin.",
  },
  "err.invalidSkin": {
    cs: "Neplatný skin: {reason}",
    en: "Invalid skin: {reason}",
  },
  "err.aiTestDisabled": {
    cs: "AI je vypnuté — není co testovat.",
    en: "AI is disabled — nothing to test.",
  },
  "err.missingUrl": { cs: "Chybí adresa (URL).", en: "Missing address (URL)." },
  "err.ollamaHttp": {
    cs: "Ollama odpověděla HTTP {status} — zkontrolujte adresu.",
    en: "Ollama responded with HTTP {status} — check the address.",
  },
  "err.ollamaModelNotFound": {
    cs: "Ollama běží, ale model „{model}“ nenalezen. K dispozici: {list}. Stáhněte ho: ollama pull {model}",
    en: "Ollama is running, but model “{model}” was not found. Available: {list}. Pull it: ollama pull {model}",
  },
  "err.ollamaOkModel": {
    cs: "Ollama běží a model „{model}“ je k dispozici.",
    en: "Ollama is running and model “{model}” is available.",
  },
  "err.ollamaOkNoModel": {
    cs: "Ollama běží. Doplňte název modelu.",
    en: "Ollama is running. Add the model name.",
  },
  "err.aiKvotaCelek": {
    cs: "Týdenní kvóta AI asistenta organizace je vyčerpána ({pouzito} z {kvota} tahů). Obnoví se v pondělí; správce může kvótu upravit ve Správě organizace.",
    en: "The organization's weekly AI assistant quota is used up ({pouzito} of {kvota} turns). It resets on Monday; an administrator can change the quota in Organization admin.",
  },
  "err.aiKvotaOstatni": {
    cs: "Týdenní kvóta AI asistenta pro členy týmu je vyčerpána ({pouzito} z {kvota} tahů); zbytek je rezerva správců. Obnoví se v pondělí; správce může kvótu nebo rezervu upravit ve Správě organizace.",
    en: "The weekly AI assistant quota for team members is used up ({pouzito} of {kvota} turns); the rest is reserved for administrators. It resets on Monday; an administrator can change the quota or the reserve in Organization admin.",
  },
  "err.aiKvotaNeplatna": {
    cs: "Kvóta musí být celé číslo 0–1 000 000 kreditů a rezerva správců 0–100 %.",
    en: "The quota must be a whole number 0–1,000,000 credits and the administrators' reserve 0–100 %.",
  },
  "err.aiRateLimited": {
    cs: "Vyčerpali jste hodinový strop AI operací ({limit}). Zkuste to za chvíli — strop chrání kredit u vašeho poskytovatele.",
    en: "You have used up the hourly cap of AI operations ({limit}). Try again shortly — the cap protects your provider credit.",
  },
  "err.openaiModelMissing": {
    cs: "Služba odpovídá a klíč platí. Doplňte název modelu (např. gpt-4o-mini nebo openai/gpt-4o-mini).",
    en: "The service responds and the key is valid. Add the model name (e.g. gpt-4o-mini or openai/gpt-4o-mini).",
  },
  "err.openaiModelNotFound": {
    cs: "Klíč platí, ale model „{model}“ není mezi {count} nabízenými. Zkontrolujte přesný název u poskytovatele.",
    en: "The key is valid, but model “{model}” is not among the {count} offered. Check the exact name with your provider.",
  },
  "err.chatVoiceOff": {
    cs: "Hlasovky nejsou na téhle instanci zapnuté (chybí přepis řeči). Napište to prosím textem.",
    en: "Voice notes are not enabled on this instance (speech-to-text is missing). Please type it instead.",
  },
  "err.chatVoiceMix": {
    cs: "Hlasovku pošlete samostatně — bez obrázku a PDF v téže zprávě.",
    en: "Send the voice note on its own — without an image or PDF in the same message.",
  },
  "err.chatVoiceTooBig": {
    cs: "Hlasovka je moc dlouhá (nad {mb} MB). Rozdělte ji prosím na kratší.",
    en: "The voice note is too long (over {mb} MB). Please split it into shorter ones.",
  },
  "err.chatVoiceType": {
    cs: "Tohle není nahrávka, kterou umíme přepsat (WebM, Ogg/Opus, M4A, MP3 nebo WAV).",
    en: "This is not a recording we can transcribe (WebM, Ogg/Opus, M4A, MP3 or WAV).",
  },
  "err.chatBusy": { cs: "Rozhovor právě odpovídá — počkejte na odpověď a pak to zkuste znovu.", en: "This conversation is still answering — wait for the reply, then try again." },
  "err.chatFull": { cs: "Asistent teď odpovídá hodně lidem najednou. Zkuste to prosím za chvíli znovu.", en: "The assistant is answering many people at once right now. Please try again in a moment." },
  "err.chatSaveFailed": { cs: "Rozhovor se nepodařilo uložit — zprávu prosím pošlete znovu.", en: "The conversation could not be saved — please send your message again." },
  "err.chatVoiceFailed": {
    cs: "Hlasovku se teď nepodařilo přepsat — nahrávka zůstala v panelu, zkuste ji poslat znovu za chvíli.",
    en: "The voice note could not be transcribed right now — the recording stayed in the panel, try sending it again shortly.",
  },
  "err.chatVoiceEmpty": {
    cs: "V nahrávce nebyla slyšet žádná řeč. Zkuste to prosím znovu, blíž k mikrofonu.",
    en: "No speech could be heard in the recording. Please try again, closer to the microphone.",
  },
  "err.visionTestOk": {
    cs: "Obrázek přečten (model „{model}“) — asistent teď umí fotky poznámek.",
    en: "Image read (model “{model}”) — the assistant can now read photos of notes.",
  },
  "err.visionTestFail": {
    cs: "Model „{model}“ testovací obrázek nepřečetl (odpověď: „{text}“). Zvolte model, který umí obrázky — obrázky zůstávají vypnuté.",
    en: "Model “{model}” did not read the test image (reply: “{text}”). Pick a model that can see images — images stay off.",
  },
  "err.visionTestSettings": {
    cs: "Nejdřív uložte poskytovatele Ollama nebo OpenAI, adresu, model a zapněte čtení obrázků.",
    en: "First save an Ollama or OpenAI provider, the address and model, and turn image reading on.",
  },
  "err.visionTestError": {
    cs: "Test obrázku selhal: {text}",
    en: "The image test failed: {text}",
  },
  "err.openaiOkModel": {
    cs: "Připojeno. Model „{model}“ je k dispozici.",
    en: "Connected. Model “{model}” is available.",
  },
  "err.serviceInvalidToken": {
    cs: "Služba běží, ale token je neplatný.",
    en: "The service is running, but the token is invalid.",
  },
  "err.serviceHttp": { cs: "Služba odpověděla HTTP {status}.", en: "The service responded with HTTP {status}." },
  "err.connectedPlan": {
    cs: "Připojeno: tarif „{name}“, tento měsíc {used}/{quota} operací.",
    en: "Connected: plan “{name}”, this month {used}/{quota} operations.",
  },
  "err.endpointReachable": {
    cs: "Endpoint je dosažitelný (HTTP {status}).",
    en: "Endpoint is reachable (HTTP {status}).",
  },
  "err.testConnectFailed": {
    cs: "Nepodařilo se připojit — zkontrolujte adresu a že je služba z tohoto serveru dosažitelná.",
    en: "Could not connect — check the address and that the service is reachable from this server.",
  },

  // pozvánky + API klíče
  "err.inviteAdminManagerOnly": {
    cs: "Zvát uživatele může jen admin nebo manažer.",
    en: "Only an admin or manager can invite users.",
  },
  "err.teamMeetingManagerOnly": {
    cs: "Týmovou poradu může vést jen admin nebo manažer.",
    en: "Only an admin or manager can run the team meeting.",
  },
  "err.portfolioAdminManagerOnly": {
    cs: "Přehled organizace vidí jen admin nebo manažer.",
    en: "Only an admin or manager can see the organization overview.",
  },
  "err.userAlreadyExists": {
    cs: "Uživatel s tímto e-mailem už existuje.",
    en: "A user with this e-mail already exists.",
  },
  "err.tokenShownOnce": {
    cs: "Token se zobrazuje jen jednou — uložte si ho.",
    en: "The token is shown only once — save it.",
  },
  "err.keyNotFound": { cs: "Klíč nenalezen.", en: "Key not found." },
  "err.missingApiKey": {
    cs: "Chybí API klíč (Authorization: Bearer kb_user_...).",
    en: "Missing API key (Authorization: Bearer kb_user_...).",
  },
  "err.invalidApiKey": { cs: "Neplatný API klíč.", en: "Invalid API key." },
  "err.badExpiry": {
    cs: "Neplatná expirace — zadejte budoucí datum ve formátu RRRR-MM-DD.",
    en: "Invalid expiry — use a future date in YYYY-MM-DD format.",
  },
  "err.adminOnly": { cs: "Tohle smí jen administrátor.", en: "Administrators only." },
  // AI chat na boku (13. 9. 2026)
  "err.chatFailed": { cs: "Asistent neodpověděl: {msg}", en: "The assistant did not respond: {msg}" },
  // varianta bez detailu pro běžného člena (detail nese adresu AI brány — jen správci)
  "err.chatFailedShort": { cs: "Asistent neodpověděl. Zkuste to za chvíli znovu; když chyba trvá, dejte vědět správci.", en: "The assistant did not respond. Try again in a moment; if it keeps failing, let your administrator know." },
  "err.chatNoMessage": { cs: "Napište zprávu.", en: "Write a message." },
  "err.chatImageType": { cs: "Obrázek musí být PNG, JPEG nebo WebP.", en: "The image must be PNG, JPEG or WebP." },
  "err.chatImageTooBig": { cs: "Obrázek je větší než {mb} MB.", en: "The image is larger than {mb} MB." },
  "err.chatPdfShape": { cs: "Text z PDF má špatný tvar — zkuste soubor přiložit znovu.", en: "The PDF text has a wrong shape — try attaching the file again." },
  "err.chatPdfTooBig": { cs: "PDF je pro asistenta moc dlouhé (nejvýš {strany} stran a {max} znaků textu). V záložce PDF z něj vyjměte jen strany, které chcete opravit.", en: "The PDF is too long for the assistant (at most {strany} pages and {max} characters of text). In the PDF tab extract only the pages you want to correct." },
  "err.chatPdfEmpty": { cs: "V PDF není žádný text (nejspíš sken) — asistent umí opravovat jen PDF s textovou vrstvou.", en: "The PDF contains no text (probably a scan) — the assistant can only correct PDFs with a text layer." },
  "err.chatVisionOff": { cs: "Čtení obrázků není na téhle instanci zapnuté — řekněte to prosím správci.", en: "Reading images is not enabled on this instance — please tell your administrator." },
  "err.chatNotFound": { cs: "Rozhovor nenalezen.", en: "Conversation not found." },
  "err.chatEditNone": { cs: "Opravit jde jen přepis poslední hlasovky nebo fotky.", en: "Only the transcript of the last voice note or photo can be corrected." },
  "err.chatEditDone": { cs: "Z této zprávy už něco vzniklo (potvrzená změna, dokument nebo poznámka). Opravu napište jako další zprávu.", en: "Something was already created from this message (a confirmed change, a document or a note). Send the correction as a new message." },
  "err.chatActionNotFound": { cs: "Akce už nečeká na potvrzení.", en: "This action is no longer waiting for confirmation." },
  // a text the card rewrites is not the one it was drawn from any more (chat.js rewrittenMeanwhile)
  "err.chatTextChanged": { cs: "Text se od té doby změnil. Nic se nepřepsalo — požádejte o změnu znovu.", en: "The text has changed since then. Nothing was rewritten — ask for the change again." },
  // the card's target is gone by the time the user confirms (chat-targets.js); {what} = chat.target.*
  "err.chatThingChanged": { cs: "Mezitím se to změnilo, proto se nic neprovedlo — požádejte o to znovu.", en: "This has changed in the meantime, so nothing was done — ask for it again." },
  "err.chatTargetGone": { cs: "{what} už neexistuje, nebo k tomu už nemáte přístup. Nic se nezměnilo.", en: "{what} no longer exists, or you no longer have access to it. Nothing was changed." },
  "chat.target.map": { cs: "Projekt", en: "The project" },
  "chat.target.step": { cs: "Úkol", en: "The task" },
  "chat.target.rule": { cs: "Pravidlo", en: "The rule" },
  "chat.target.template": { cs: "Šablona pravidla", en: "The rule template" },
  "chat.target.event": { cs: "Událost", en: "The event" },
  "chat.target.calendar": { cs: "Kalendář", en: "The calendar" },
  "chat.target.reminder": { cs: "Připomínka", en: "The reminder" },
  "chat.target.idea": { cs: "Nápad", en: "The idea" },
  "chat.target.document": { cs: "Dokument", en: "The document" },
  "chat.target.page": { cs: "Stránka", en: "The page" },
  "chat.target.position": { cs: "Pozice", en: "The position" },
  "err.chatMemoryTooLong": { cs: "Paměť je příliš dlouhá (max {max} znaků).", en: "The memory is too long (max {max} characters)." },
  // dokumenty asistenta (30. 9. 2026)
  "err.docNotFound": { cs: "Dokument nenalezen.", en: "Document not found." },
  // faktury a klienti (9. 10. 2026) — faktury.js
  "err.invVatRate": { cs: "Sazba DPH musí být 0–100 % a mít nejvýš 3 desetinná místa.", en: "The VAT rate must be 0–100 % with at most 3 decimals." },
  "err.invDueDays": { cs: "Splatnost musí být 0–365 dní.", en: "Due days must be 0–365." },
  "err.invCurrency": { cs: "Měna musí být třípísmenný kód ISO (CZK, EUR, USD…).", en: "The currency must be a 3-letter ISO code (CZK, EUR, USD…)." },
  "err.invDraftChanged": { cs: "Návrh faktury se od zobrazení karty změnil — nic se nevystavilo. Potvrďte nový návrh.", en: "The invoice draft changed since the card was shown — nothing was issued. Confirm the new draft." },
  "err.invCountry": { cs: "Země musí být dvoupísmenný kód ISO (CZ, US, GB, DE…).", en: "The country must be a 2-letter ISO code (CZ, US, GB, DE…)." },
  "err.invBic": { cs: "BIC/SWIFT má 8 nebo 11 znaků.", en: "A BIC/SWIFT code has 8 or 11 characters." },
  "err.invEmail": { cs: "Neplatný e-mail.", en: "Invalid e-mail address." },
  "err.invIco": { cs: "Registrační číslo smí mít jen písmena, číslice a pomlčku (české IČO jen číslice).", en: "The registration number may contain only letters, digits and dashes (a Czech company ID digits only)." },
  "err.invDicRequired": { cs: "Kdo účtuje daň, musí mít daňové číslo (DIČ / VAT No.) — daňový doklad bez něj nelze vystavit.", en: "A supplier charging tax must have a tax ID (VAT No.) — a tax document cannot be issued without it." },
  "err.invPrefix": { cs: "Předpona čísel: 1–6 písmen nebo číslic.", en: "Number prefix: 1–6 letters or digits." },
  "err.invAccount": { cs: "Číslo účtu zadejte jako „předčíslí-číslo/kód banky“ (např. 19-2000145399/0800; slovenské dostane IBAN SK) nebo IBAN. Zahraniční účet (routing, sort code…) jde zadat volně po nastavení země.", en: "Enter the account as 'prefix-number/bank code' (e.g. 19-2000145399/0800) or an IBAN. A foreign account (routing number, sort code…) can be entered freely once the country is set." },
  "err.invAccountChecksum": { cs: "Číslo účtu nesedí (kontrolní číslice) — zkontrolujte ho.", en: "The account number is not valid (check digit) — please check it." },
  "err.invIban": { cs: "IBAN nesedí (kontrolní číslice).", en: "The IBAN is not valid (check digits)." },
  "err.invProfileIncomplete": { cs: "Údaje dodavatele nejsou vyplněné (chybí: {missing}).", en: "The supplier details are incomplete (missing: {missing})." },
  "err.invItems": { cs: "Položky faktury nejsou v pořádku: {detail}", en: "Invoice items are not valid: {detail}" },
  "err.invDueBeforeIssued": { cs: "Splatnost nemůže být před datem vystavení.", en: "The due date cannot be before the date of issue." },
  "err.invLimit": { cs: "Instance už má {max} faktur — strop.", en: "This instance already has {max} invoices — the limit." },
  "err.invNumbering": { cs: "Číslo faktury se nepodařilo přidělit, zkuste to znovu.", en: "The invoice number could not be assigned, please try again." },
  "err.invNotFound": { cs: "Faktura nenalezena.", en: "Invoice not found." },
  "err.invoicingAdminOnly": { cs: "Údaje dodavatele mění jen správce.", en: "Only an administrator changes the supplier details." },
  "err.clientNotFound": { cs: "Klient nenalezen.", en: "Client not found." },
  "err.clientNotEditable": { cs: "Klienta může upravit jen jeho autor nebo správce.", en: "Only the author or an administrator can edit this client." },
  "err.clientNameRequired": { cs: "Jméno klienta je povinné.", en: "The client name is required." },
  "err.docTooLong": { cs: "Text je příliš dlouhý (max {max} znaků).", en: "The text is too long (max {max} characters)." },
  "err.docEmpty": { cs: "Dokument je prázdný — napište název nebo text.", en: "The document is empty — write a title or some text." },
  "err.docLimit": { cs: "Máte už {max} dokumentů — staré smažte, ať se vejdou nové.", en: "You already have {max} documents — delete old ones to make room." },
  "err.docNoPrevious": { cs: "Předchozí verze není k dispozici.", en: "No previous version is available." },
  // stránky asistenta (14. 10. 2026)
  "err.pageNotFound": { cs: "Stránka nenalezena.", en: "Page not found." },
  "err.pageTooManyWriting": { cs: "Píše se už {max} vašich stránek naráz — počkejte, až některá doběhne.", en: "{max} of your pages are already being written — wait for one to finish." },
  "err.pageBudget": { cs: "Psaní stránky trvalo déle než {min} minut a bylo zastaveno; rozepsaná část zůstala, zkuste to znovu.", en: "Writing the page took longer than {min} minutes and was stopped; the partial page is kept, try again." },
  "err.imageWeekLimit": { cs: "Tento týden už je vyčerpáno všech {limit} obrázků instance. Další půjdou nakreslit od pondělí.", en: "All {limit} pictures of this instance for this week are used up. You can draw more from Monday." },
  "err.imageInterrupted": { cs: "Kreslení přerušil restart aplikace. Zkuste to znovu.", en: "Drawing was interrupted by an application restart. Try again." },
  "err.pageInterrupted": { cs: "Psaní přerušil restart aplikace. Zkuste to znovu.", en: "Writing was interrupted by an application restart. Try again." },
  "err.pageTooBigRewrite": { cs: "Stránka bez značek částí je na přepis asistentem příliš velká (nad {max} kB) — stáhněte ji a upravte ručně.", en: "A page without section markers is too large for the assistant to rewrite (over {max} kB) — download it and edit it by hand." },
  "err.pageTooLong": { cs: "Stránka je příliš velká (max {max} kB).", en: "The page is too large (max {max} kB)." },
  "err.pageLimit": { cs: "Máte už {max} stránek — staré smažte, ať se vejdou nové.", en: "You already have {max} pages — delete old ones to make room." },
  "err.pageNoHtml": { cs: "Model nevrátil použitelnou HTML stránku. Zkuste to znovu nebo zadání upřesněte.", en: "The model did not return a usable HTML page. Try again or refine the brief." },
  "err.pageNoTitle": { cs: "Stránka potřebuje název.", en: "The page needs a title." },
  "err.pageNoBrief": { cs: "Chybí zadání, co má stránka obsahovat.", en: "The brief (what the page should contain) is missing." },
  "err.pageWriting": { cs: "Stránka se právě píše — chvíli počkejte.", en: "The page is being written — please wait a moment." },
  "err.pageNoPrevious": { cs: "Předchozí verze není k dispozici.", en: "No previous version is available." },
  "err.pageBadAction": { cs: "Neznámá akce sdílení.", en: "Unknown sharing action." },
  "err.orgSettingsExist": { cs: "Nastavení organizace už existuje — upravte stávající.", en: "The organization settings already exist — edit the existing ones." },
  "err.bufferDateInvalid": { cs: "Termín a plán musí být datum ve tvaru RRRR-MM-DD.", en: "The deadline and the plan must be a date in the form YYYY-MM-DD." },
  "err.bufferColorLong": { cs: "Barva je příliš dlouhá.", en: "The colour is too long." },
  "err.pagesOff": { cs: "Stránky jsou na této instanci vypnuté.", en: "Pages are disabled on this instance." },
  "sumar.mailSubject": { cs: "Váš den – {date}", en: "Your day – {date}" },
  "sumar.mailCounts": { cs: "Po termínu: {overdue} · Dnes: {today} · Do týdne: {week}", en: "Overdue: {overdue} · Today: {today} · This week: {week}" },
  "sumar.mailMore": { cs: "…a dalších {n} v aplikaci.", en: "…and {n} more in the app." },
  "sumar.mailButton": { cs: "Otevřít Můj den", en: "Open My day" },
  "sumar.mailOff": { cs: "Ranní sumář e-mailem si vypnete v Nastavení → Notifikace.", en: "Turn off the morning summary e-mail in Settings → Notifications." },
  "sumar.bannerAlt": { cs: "Ilustrace dne", en: "Picture of the day" },
  "sumar.untitled": { cs: "(bez názvu)", en: "(untitled)" },
  "err.docImageKind": { cs: "Obrázek jde přidat jen do prezentace, přání, pozvánky nebo plakátu.", en: "A picture can only be added to a presentation, greeting card, invitation or poster." },
  "err.docImageSlot": { cs: "Takový snímek v prezentaci není.", en: "There is no such slide in the presentation." },
  "err.docImageMax": { cs: "Víc než {max} obrázky dokument mít nemůže — nejdřív jeden odeberte.", en: "A document can have at most {max} pictures — remove one first." },
  "err.imagesOff": { cs: "Obrázky jsou na této instanci vypnuté.", en: "Pictures are disabled on this instance." },
  "err.imageNotFound": { cs: "Obrázek nenalezen.", en: "Picture not found." },
  "err.imagePromptFailed": { cs: "Asistent teď nedokázal popis obrázku připravit — zkuste to za chvíli znovu.", en: "The assistant could not prepare the picture description right now — please try again in a moment." },
  "err.imageInPage": { cs: "Obrázek je ve stránce ({kde}) — nakreslením znovu by z ní zmizel. Nakreslete raději nový.", en: "The picture is on a page ({kde}) — redrawing it would remove it from there. Draw a new one instead." },
  "err.imageInUse": { cs: "Obrázek se používá ({kde}) — nejdřív ho odeberte tam.", en: "The picture is in use ({kde}) — remove it there first." },
  "err.imageDrawing": { cs: "Obrázek se právě kreslí — chvíli počkejte.", en: "The picture is being drawn — please wait a moment." },
  "err.imageBusy": { cs: "Obrázky jsou teď vytížené. Zkuste to za chvíli.", en: "Pictures are busy right now. Please try again in a moment." },
  "err.imageOpenaiFormat": { cs: "Služba obrázků vrátila jiný formát než JPEG. Nastavte model, který umí output_format jpeg (např. gpt-image-1).", en: "The picture service returned a format other than JPEG. Use a model that supports output_format jpeg (e.g. gpt-image-1)." },
  "err.imageOpenaiRefused": { cs: "Služba obrázků požadavek odmítla ({msg}).", en: "The picture service refused the request ({msg})." },
  "err.imageUnavailable": { cs: "Obrázky teď nejdou (služba je nedostupná). Zkuste to později.", en: "Pictures are not available right now (the service is down). Please try again later." },
  "err.imageTextOff": { cs: "Obrázky s textem jsou na této instanci vypnuté.", en: "Pictures with text are disabled on this instance." },
  "err.imagePromptMissing": { cs: "Chybí popis obrázku.", en: "The picture description is missing." },
  "err.imagePromptLong": { cs: "Popis obrázku je moc dlouhý (nejvýš {max} znaků).", en: "The picture description is too long (max {max} characters)." },
  "err.pageSectionFailed": { cs: "Část „{heading}“ se nepovedlo napsat. Zkuste to znovu.", en: "The section \"{heading}\" could not be written. Try again." },
  "err.pageUserNotFound": { cs: "Takový člen tu není — stránku jde nasdílet jen lidem s účtem v této organizaci.", en: "No such member — a page can be shared only with people who have an account in this organization." },
  "err.pageShareSelf": { cs: "Sami sobě stránku sdílet nemusíte.", en: "You do not need to share a page with yourself." },
  "err.badPurpose": {
    cs: "Neplatný účel — povolené hodnoty: team, family, solo.",
    en: "Invalid purpose — allowed values: team, family, solo.",
  },
  "err.badScope": {
    cs: "Neplatné oprávnění klíče — povolené hodnoty: read, read_write.",
    en: "Invalid key scope — allowed values: read, read_write.",
  },
  "err.ownerUnknown": {
    cs: "Neznámý řešitel „{owner}\" — v instanci není člen ani externí kontakt, práci by nikdo nedostal. {hint}",
    en: "Unknown owner \"{owner}\" — not a member or external contact of this instance; nobody would receive the work. {hint}",
  },
  "err.ownerHintSimilar": { cs: "Mysleli jste: {list}?", en: "Did you mean: {list}?" },
  "err.ownerHintList": {
    cs: "Seznam lidí: nástroj list_people (MCP) nebo GET /v1/members.",
    en: "List people with the list_people tool (MCP) or GET /v1/members.",
  },
  "err.apiKeyExpired": { cs: "API klíč vypršel.", en: "API key has expired." },
  "err.apiKeyScope": {
    cs: "Tento API klíč má oprávnění jen ke čtení.",
    en: "This API key is read-only.",
  },
  "err.connectionScope": {
    cs: "Toto připojení smí jen číst. Chcete-li měnit data, připojte aplikaci znovu a při schvalování zvolte „Čtení i zápis“.",
    en: "This connection is read-only. To make changes, reconnect the app and choose \"Read and write\" when you approve it.",
  },
  "err.connectionProfile": {
    cs: "Toto připojení je pro osobního asistenta: pracuje s úkoly, projekty, kalendářem a lidmi. Stránky, pravidla automatizace, zakládání a mazání kalendářů a obrázky přes něj nejdou — udělejte to přímo v killBottlenecku.",
    en: "This connection is for a personal assistant: it works with tasks, projects, the calendar and people. Pages, automation rules, creating or deleting calendars and images are not available through it — do that in killBottleneck itself.",
  },
  // the administrator's switch (helpers.js agentsForMembers); an assistant relays it word for word
  "err.agentsOffForMembers": {
    cs: "Správce této organizace vypnul AI agenty a API klíče pro členy. Připojení zůstává, jen teď neodpovídá — požádejte správce, ať je zapne (Správa organizace → AI).",
    en: "The administrator of this organization has turned off AI agents and API keys for members. The connection stays, it just does not answer now — ask the administrator to turn them on (Organization settings → AI).",
  },
  // the same switch where somebody tries to connect or create something NEW (the consent page,
  // "Connect your AI agent", a new key): there is no connection yet that could "stay"
  "err.agentsOffNew": {
    cs: "Správce této organizace vypnul AI agenty a API klíče pro členy, takže teď nejde nic nového připojit. Požádejte správce, ať je zapne (Správa organizace → AI).",
    en: "The administrator of this organization has turned off AI agents and API keys for members, so nothing new can be connected now. Ask the administrator to turn them on (Organization settings → AI).",
  },
  "err.agentsSwitchValue": {
    cs: "Hodnota vypínače musí být true nebo false.",
    en: "The value of the switch must be true or false.",
  },
  "err.apiRateLimited": {
    // an agent reads this as a tool error: it has to learn how long to wait, not just "shortly"
    cs: "Příliš mnoho požadavků — limit je {limit} za minutu. Počkejte do další minuty a pokračujte.",
    en: "Too many requests — the limit is {limit} a minute. Wait for the next minute and continue.",
  },
  "err.duplicateNodeId": { cs: "Duplicitní id uzlu: {id}.", en: "Duplicate node id: {id}." },
  "err.edgeUnknownNode": {
    cs: "Hrana {id} odkazuje na neexistující uzel.",
    en: "Edge {id} references a non-existent node.",
  },
  "err.nodeMultiParent": {
    cs: "Uzel {id} má více rodičů — mapa je strom.",
    en: "Node {id} has multiple parents — the map is a tree.",
  },
  "err.mapCycle": { cs: "Hrany tvoří cyklus — mapa je strom.", en: "Edges form a cycle — the map is a tree." },
  "err.badDeadline": {
    cs: "Neplatný termín u uzlu {id} — použijte formát RRRR-MM-DD.",
    en: "Invalid deadline on node {id} — use YYYY-MM-DD format.",
  },
  "err.bodyTooLarge": { cs: "Tělo požadavku je příliš velké.", en: "Request body is too large." },
  "err.nodeNotFound": { cs: "Úkol nebyl nalezen.", en: "Task not found." },
  // ── události a připomínky (events-api.js) ──
  "err.eventNotFound": { cs: "Událost nebyla nalezena.", en: "Event not found." },
  "err.eventOwnerCannotLeave": {
    cs: "Zakladatel se z události neodebírá — může ji smazat.",
    en: "The creator cannot leave the event — they can delete it instead.",
  },
  "err.eventNotOwner": {
    cs: "Událost smí měnit jen ten, kdo ji založil.",
    en: "Only the person who created the event can change it.",
  },
  // ── týmový kalendář (sdílené kalendáře, konec události, nepřítomnosti) ──
  "err.eventNotEditable": {
    cs: "Tuhle událost nesmíte měnit — jen ten, kdo ji založil, nebo správce či manažer u sdíleného kalendáře.",
    en: "You cannot change this event — only its creator, or an admin or manager for a shared calendar.",
  },
  "err.calendarDeleteFailed": { cs: "Kalendář „{name}“ se nepodařilo smazat — nic se nesmazalo, kalendář i jeho události zůstaly. Zkuste to znovu.", en: "Calendar \"{name}\" could not be deleted — nothing was deleted, the calendar and its events are kept. Try again." },
  "err.calendarNotFound": { cs: "Kalendář „{name}“ neexistuje. Seznam dá list_calendars.", en: "Calendar \"{name}\" does not exist. list_calendars gives the list." },
  "err.calendarArchived": { cs: "Kalendář „{name}“ je archivovaný — jen ke čtení, dokud ho neodarchivujete.", en: "Calendar \"{name}\" is archived — it is read-only until you unarchive it." },
  "err.calendarWriteDenied": {
    cs: "Do kalendáře „{name}“ zapisuje jen správce nebo manažer.",
    en: "Only an admin or manager can add to the calendar \"{name}\".",
  },
  "err.calendarAdminOnly": {
    cs: "Sdílené kalendáře zakládá a mění jen správce nebo manažer.",
    en: "Only an admin or manager can create or change shared calendars.",
  },
  "err.calendarNameRequired": { cs: "Kalendář potřebuje název.", en: "The calendar needs a name." },
  "err.calendarNameLong": { cs: "Název kalendáře je příliš dlouhý (max 80 znaků).", en: "Calendar name is too long (max 80 characters)." },
  "err.calendarNameTaken": { cs: "Kalendář „{name}“ už existuje.", en: "A calendar named \"{name}\" already exists." },
  "err.calendarKind": {
    cs: "Druh kalendáře musí být shared (společné akce), resource (místnost, auto) nebo absence (dovolené, nepřítomnosti).",
    en: "Calendar kind must be shared (common events), resource (room, car) or absence (vacations, time off).",
  },
  "err.calendarKindFixed": { cs: "Druh kalendáře se po založení nemění.", en: "Calendar kind cannot be changed after creation." },
  "err.calendarColor": { cs: "Barva musí být #RRGGBB.", en: "Color must be #RRGGBB." },
  "err.calendarDescriptionLong": { cs: "Popis kalendáře je příliš dlouhý (max 500 znaků).", en: "Calendar description is too long (max 500 characters)." },
  "err.calendarWriteAccess": { cs: "write_access musí být all nebo admins.", en: "write_access must be all or admins." },
  "err.calendarVisibility": { cs: "visibility musí být all (celý tým) nebo members (jen vybraní členové).", en: "visibility must be all (whole team) or members (selected members only)." },
  "err.badEndDay": {
    cs: "Konec „{value}“ není platné datum (RRRR-MM-DD).",
    en: "End day \"{value}\" is not a valid date (YYYY-MM-DD).",
  },
  "err.endBeforeStart": {
    cs: "Konec události ({end}) je před jejím začátkem ({start}).",
    en: "The event ends ({end}) before it starts ({start}).",
  },
  "err.endTimeNeedsTime": {
    cs: "Konec s časem (end_time) jde jen u události, která má čas začátku (time).",
    en: "An end time (end_time) requires a start time (time).",
  },
  "err.resourceNeedsTime": {
    cs: "Rezervace v kalendáři „{name}“ potřebuje čas začátku (time) — místnost se rezervuje na hodiny, ne na celý den.",
    en: "A booking in \"{name}\" needs a start time (time) — resources are booked by the hour, not for a whole day.",
  },
  "err.absenceCannotLeave": { cs: "Nepřítomnost nejde opustit — upravte ji nebo smažte.", en: "Time off cannot be left — edit or delete it instead." },
  "err.absenceNotAbsence": { cs: "Tohle není nepřítomnost — schvalují se jen záznamy v kalendáři nepřítomností.", en: "This is not time off — only entries in an absence calendar are approved." },
  "err.absenceNotPending": { cs: "Tahle nepřítomnost schválení nepotřebuje (kalendář má schvalování vypnuté).", en: "This time off needs no approval (the calendar has approval switched off)." },
  "err.absenceDecision": { cs: "Rozhodnutí musí být approved (schválit) nebo rejected (zamítnout).", en: "The decision must be approved or rejected." },
  "err.absenceDecideAdminOnly": { cs: "Nepřítomnost schvaluje jen správce nebo manažer.", en: "Only an admin or manager can approve time off." },
  "err.absenceNoteLong": { cs: "Poznámka k rozhodnutí je příliš dlouhá (max 500 znaků).", en: "The decision note is too long (max 500 characters)." },
  "err.eventCollision": {
    cs: "„{name}“ je v tu dobu obsazená: „{title}“ {from}–{to}.",
    en: "\"{name}\" is already booked then: \"{title}\" {from}–{to}.",
  },
  "err.eventTitleRequired": { cs: "Událost potřebuje název.", en: "The event needs a title." },
  "err.eventTitleLong": { cs: "Název události je příliš dlouhý (max 200 znaků).", en: "Event title is too long (max 200 characters)." },
  "err.eventNoteLong": { cs: "Poznámka je příliš dlouhá (max 2000 znaků).", en: "Note is too long (max 2000 characters)." },
  "err.eventPlaceLong": { cs: "Místo je příliš dlouhé (max 200 znaků).", en: "Place is too long (max 200 characters)." },
  // více událostí najednou (z pozvánky / rozpisu, 22. 10. 2026)
  "err.eventsBatchCount": { cs: "Najednou jde založit 1–{max} událostí.", en: "A batch takes 1–{max} events." },
  "err.eventsBatchItem": { cs: "Událost č. {n} („{title}“): {error}", en: "Event #{n} (\"{title}\"): {error}" },
  "err.eventsBatchAbsence": { cs: "Nepřítomnost se zapisuje po jedné (POST /v1/events), ne v dávce.", en: "Time off is recorded one at a time (POST /v1/events), not in a batch." },
  "err.seriesNotFound": { cs: "Série událostí nenalezena (nebo ji nesmíte měnit).", en: "Event series not found (or you may not change it)." },
  "err.badDay": {
    cs: "Den „{value}“ není platné datum (RRRR-MM-DD).",
    en: "Day \"{value}\" is not a valid date (YYYY-MM-DD).",
  },
  "err.badTime": {
    cs: "Čas „{value}“ není platný (HH:MM, 24 hodin).",
    en: "Time \"{value}\" is not valid (HH:MM, 24-hour).",
  },
  "err.badRemindMin": {
    cs: "Předstih připomínky musí být celé číslo minut 0–{max}.",
    en: "Reminder lead time must be a whole number of minutes 0–{max}.",
  },
  "err.badOffsetDays": {
    cs: "Předstih připomínky musí být 0–{max} dní před termínem.",
    en: "Reminder offset must be 0–{max} days before the deadline.",
  },
  "err.participantsArray": { cs: "Účastníci musí být seznam e-mailů.", en: "Participants must be a list of e-mails." },
  "err.participantsMany": { cs: "Příliš mnoho účastníků (max {max}).", en: "Too many participants (max {max})." },
  "err.participantUnknown": {
    cs: "Účastník „{email}“ není člen této instance. {hint}",
    en: "Participant \"{email}\" is not a member of this instance. {hint}",
  },
  "err.participantExternal": {
    cs: "Externí kontakt „{email}“ nelze pozvat na událost — pozvánka chodí jen členům instance.",
    en: "External contact \"{email}\" cannot be invited — invitations go to instance members only.",
  },
  "err.reminderNeedsDeadline": {
    cs: "Úkol nemá termín — připomínka se váže k termínu. Nejdřív termín nastavte (update_node deadline).",
    en: "The task has no deadline — a reminder is tied to the deadline. Set the deadline first (update_node deadline).",
  },
  "err.reminderInPast": {
    cs: "Připomínka by připadla na {at}, což už je pryč.",
    en: "The reminder would fall on {at}, which has already passed.",
  },
  "err.reminderNotFound": { cs: "Připomínka nebyla nalezena.", en: "Reminder not found." },
  "err.reminderNodeDone": {
    cs: "Úkol je hotový nebo je projekt archivovaný — připomínka by už nepřišla.",
    en: "The task is done or the project is archived — the reminder would never arrive.",
  },
  "err.calendarLimit": { cs: "Příliš mnoho sdílených kalendářů (strop {max}). Archivujte nebo smažte staré.", en: "Too many shared calendars (limit {max}). Archive or delete old ones." },
  "err.eventNotParticipant": { cs: "Na tuto událost nejste pozváni, není co opustit.", en: "You are not invited to this event, nothing to leave." },
  "err.absenceForOtherAdminOnly": { cs: "Nepřítomnost za kolegu zapisuje jen správce nebo manažer.", en: "Only an admin or manager can enter time off for a colleague." },
  "err.eventLimit": { cs: "Příliš mnoho událostí (strop {max}). Smažte staré.", en: "Too many events (limit {max}). Delete old ones." },
  "err.noWriteAccess": {
    cs: "K téhle mapě nemáte právo zápisu.",
    en: "You do not have write access to this map.",
  },
  "err.deadlineRequestNeedsDeadline": {
    cs: "Úkol nemá termín — bez dohody není o co žádat, termín si můžete nastavit sami.",
    en: "This task has no due date — there is nothing to renegotiate, you can set one yourself.",
  },
  "err.deadlineRequestAssignerOnly": {
    cs: "Žádost smí zamítnout jen zadavatel úkolu nebo vlastník projektu.",
    en: "Only the task assigner or the project owner can decline the request.",
  },
  "err.deadlineRequestPending": {
    cs: "Na tomhle úkolu už čeká žádost jiného žadatele — počkejte na její vyřízení.",
    en: "Another request is already pending on this task — wait until it is resolved.",
  },
  "err.deadlineRequestSameDate": {
    cs: "Termín už je {date} — vyberte jiný den, o který chcete požádat.",
    en: "The due date already is {date} — pick a different day to ask for.",
  },
  "err.deadlineRequestNone": {
    cs: "Na tomhle úkolu žádná žádost o změnu termínu nečeká.",
    en: "There is no pending due date change request on this task.",
  },
  "err.deadlineRequestRequesterOnly": {
    cs: "Žádost může stáhnout jen ten, kdo ji podal.",
    en: "Only the requester can withdraw the request.",
  },
  "err.nodeStatusOwnOnly": {
    cs: "Stav úkolu smí měnit jen ten, kdo na něm má svou práci (zodpovědná osoba nebo řešitel).",
    en: "Only someone with their own work on this task (responsible person or assignee) can change its status.",
  },
  "err.apiWorkStatusOnly": {
    cs: "Bez práva upravovat mapu lze přes API měnit jen stav (status) vlastního úkolu; ostatní pole mění vlastník nebo editor.",
    en: "Without edit rights the API lets you change only the status of your own task; other fields are for the map owner or an editor.",
  },
  // a collaborator ("work" share): own tasks added, own work planned (Richard 17 Dec 2026)
  "err.workUpdateScope": {
    cs: "Jako spolupracovník u své práce měníte stav a plán; úkol, který jste sami přidali, můžete i přejmenovat nebo smazat. Ostatní upravuje vlastník nebo editor projektu.",
    en: "As a collaborator you change the status and the plan of your own work; a task you added yourself you can also rename or delete. The rest is for the project's owner or an editor.",
  },
  // a collaborator renames / removes only a task they added themselves (Richard 23 Dec 2026)
  "err.workRenameOwnAddedOnly": {
    cs: "Jako spolupracovník smíte přejmenovat jen úkol, který jste sami přidali a je pořád váš.",
    en: "As a collaborator you can rename only a task you added yourself that is still yours.",
  },
  "err.workRemoveOwnAddedOnly": {
    cs: "Jako spolupracovník smíte smazat jen úkol, který jste sami přidali a je pořád váš.",
    en: "As a collaborator you can delete only a task you added yourself that is still yours.",
  },
  "err.workRemoveHasChildren": {
    cs: "Úkol má podúkoly — smazat ho smí vlastník nebo editor projektu.",
    en: "This task has subtasks — only the project's owner or an editor can delete it.",
  },
  "err.workAddScope": {
    cs: "Jako spolupracovník přidáváte úkoly sami sobě, bez termínu. Termín a předání jinému nastavuje vlastník nebo editor projektu.",
    en: "As a collaborator you add tasks for yourself, without a due date. A due date or handing a task to someone else is for the project's owner or an editor.",
  },
  "err.workAddParent": {
    cs: "Jako spolupracovník přidáváte úkol pod cíl projektu nebo pod svůj vlastní úkol. Pod cizí úkol ho přidá vlastník nebo editor projektu.",
    en: "As a collaborator you add a task under the project's goal or under a task of your own. Under someone else's task it is for the project's owner or an editor.",
  },
  "err.workAddRateLimited": {
    cs: "Jako spolupracovník přidáte do cizích projektů nejvýš {limit} úkolů za hodinu. Zkuste to znovu později.",
    en: "As a collaborator you can add at most {limit} tasks an hour to other people's projects. Try again later.",
  },
  "err.apiWorkAddParent": {
    cs: "Jako spolupracovník přidáváte úkoly pod cíl projektu (parent_id vynechte) nebo pod svůj vlastní úkol (owner = vy). Pod cizí úkol je přidá vlastník nebo editor mapy.",
    en: "As a collaborator you add tasks under the project's goal (leave parent_id out) or under a task of your own (owner = you). Under someone else's task they are for the map owner or an editor.",
  },
  "err.nodePlanOwnOnly": {
    cs: "Plán úkolu smí jako spolupracovník měnit jen ten, kdo na něm má svou práci (zodpovědná osoba nebo řešitel).",
    en: "As a collaborator only someone with their own work on this task (responsible person or assignee) can change its plan.",
  },
  "err.apiWorkScope": {
    cs: "Jako spolupracovník lze přes API u vlastního úkolu měnit jen stav (status) a plán (planned_on), u úkolu, který jste sami přidali, i název (title); ostatní pole mění vlastník nebo editor.",
    en: "As a collaborator the API lets you change only the status and the plan (planned_on) of your own task, and the title of a task you added yourself; other fields are for the map owner or an editor.",
  },
  "err.apiWorkAddScope": {
    cs: "Jako spolupracovník přidáváte úkoly sami sobě (owner = vy nebo prázdné) a bez termínu. Položka „{item}“ má navíc: {fields}. Povolená pole: {allowed}.",
    en: "As a collaborator you add tasks for yourself (owner = you or empty) and without a due date. Item \"{item}\" also has: {fields}. Allowed fields: {allowed}.",
  },
  "err.nothingToUpdateWork": {
    cs: "Není co změnit — pošlete status, planned_on, nebo u úkolu, který jste sami přidali, title.",
    en: "Nothing to update — send status, planned_on, or title for a task you added yourself.",
  },
  "err.statusRequired": {
    cs: "Chybí pole status (todo, in_progress, done).",
    en: "The status field is missing (todo, in_progress, done).",
  },
  "err.ownerAmbiguous": {
    cs: "Řešitel „{owner}“ je nejednoznačný — v instanci je víc účtů lišících se jen velikostí písmen: {list}. Zadejte e-mail přesně.",
    en: "Assignee \"{owner}\" is ambiguous - several accounts differ only in letter case: {list}. Use the exact e-mail.",
  },
  "err.nameShared": {
    cs: "Jméno „{name}“ má v instanci víc lidí: {list}. Zadejte e-mail; není-li jasné, o koho jde, zeptejte se.",
    en: "\"{name}\" is ambiguous — more members have this name: {list}. Use the e-mail; when it is not clear who is meant, ask.",
  },
  "err.parentNotFound": { cs: "Nadřazený úkol nebyl nalezen.", en: "Parent task not found." },
  "err.apexDeleteForbidden": {
    cs: "Cíl projektu nelze smazat.",
    en: "The project goal cannot be deleted.",
  },
  "err.titleMismatch": {
    cs: "Nic se nesmazalo: pod tímto id je „{actual}“, ne „{expected}“. Ověřte, co se má smazat, a pošlete přesný název.",
    en: "Nothing was deleted: this id belongs to \"{actual}\", not \"{expected}\". Check what should be deleted and send its exact title.",
  },
  "err.tooManyItems": {
    cs: "Příliš mnoho položek najednou (max {max}).",
    en: "Too many items at once (max {max}).",
  },
  "err.titleRequired": { cs: "Chybí název.", en: "Title is required." },
  "err.textTooLong": {
    cs: "Text v poli {field} je příliš dlouhý: {length} znaků, nejvýš {max}. Nic se neuložilo — zkraťte ho a pošlete znovu.",
    en: "The text in {field} is too long: {length} characters, at most {max}. Nothing was saved — shorten it and send again.",
  },
  "err.badStatus": {
    cs: "Neplatný stav — povolené: todo, in_progress, done.",
    en: "Invalid status — allowed: todo, in_progress, done.",
  },
  "err.badDate": {
    cs: "Neplatné datum — použijte formát RRRR-MM-DD.",
    en: "Invalid date — use YYYY-MM-DD format.",
  },
  "err.searchQuery": {
    cs: "Hledaný text musí mít 2 až 200 znaků.",
    en: "The search text must be 2 to 200 characters long.",
  },
  // the shape is right but the calendar has no such day (2026-13-45, 2027-02-31)
  "err.dateNotReal": {
    cs: "Datum {date} v kalendáři není — zadejte skutečný den ve tvaru RRRR-MM-DD.",
    en: "The date {date} is not a day of the calendar — use a real day in YYYY-MM-DD format.",
  },
  "err.dateNotRealItem": {
    cs: "Datum {date} u uzlu {id} v kalendáři není — zadejte skutečný den ve tvaru RRRR-MM-DD.",
    en: "The date {date} on node {id} is not a day of the calendar — use a real day in YYYY-MM-DD format.",
  },
  // v1/MCP: neznámá pole = chyba s výčtem, ne tiché ignorování (28. 8. 2026 —
  // agent poslal `priority`, dostal 200 a ohlásil „hotovo" nad nezměněnou mapou)
  "err.unknownFields": {
    cs: "Neznámá pole: {fields}. Povolená pole: {allowed}.{hint}",
    en: "Unknown fields: {fields}. Allowed fields: {allowed}.{hint}",
  },
  "err.unknownItemFields": {
    cs: "Položka „{item}“ má neznámá pole: {fields}. Povolená pole: {allowed}.{hint}",
    en: "Item \"{item}\" has unknown fields: {fields}. Allowed fields: {allowed}.{hint}",
  },
  // plán („kdy to chci řešit") přes API — priorita po killBottlenecku
  "err.badPlan": {
    cs: "Neplatný plán (planned_on) — datum RRRR-MM-DD od dneška nejvýš 7 dní dopředu; prázdný řetězec plán ruší. Plán říká, KDY na tom chcete pracovat; termín (deadline) se tím nemění.",
    en: "Invalid plan (planned_on) — a YYYY-MM-DD date from today up to 7 days ahead; an empty string clears the plan. The plan says WHEN you intend to work on it; the deadline stays as it is.",
  },
  "err.badPlanItem": {
    cs: "Položka „{id}“ má neplatný plán (planned_on) — použijte RRRR-MM-DD.",
    en: "Item \"{id}\" has an invalid plan (planned_on) — use YYYY-MM-DD.",
  },
  // nápovědy k cizím pojmům (Jira/Asana/Todoist), které agenti předpokládají
  "hint.priority": {
    cs: "Pole „{key}“ v killBottlenecku není — prioritu vyjadřuje plán planned_on (KDY na tom chcete pracovat, dnes až +7 dní). Termín (deadline) je dohoda, kvůli prioritě ho neposouvejte.",
    en: "There is no \"{key}\" in killBottleneck — priority is expressed by the plan planned_on (WHEN you intend to work on it, today to +7 days). The deadline is an agreement; do not move it to express priority.",
  },
  "hint.tags": {
    cs: "Štítky („{key}“) killBottleneck nemá — členění dělá struktura mapy (poduzly) a barva color.",
    en: "killBottleneck has no tags or labels (\"{key}\") — structure the map (sub-nodes) or use color.",
  },
  "hint.reminder": {
    cs: "Připomínka („{key}“) není pole uzlu a termín nemění. Připomínku s časem k uzlu založíte přes POST /v1/maps/{id}/nodes/{nodeId}/reminders (offset_days, time HH:MM) nebo MCP create_reminder; upozornění bez času pro celou mapu je pravidlo create_rule s trigger deadline_approaching.",
    en: "A reminder (\"{key}\") is not a node field and does not change the deadline. Create a timed reminder via POST /v1/maps/{id}/nodes/{nodeId}/reminders (offset_days, time HH:MM) or MCP create_reminder; an untimed alert for a whole map is a create_rule with trigger deadline_approaching.",
  },
  "hint.event": {
    cs: "Schůzka/událost („{key}“) není uzel mapy — založte ji přes POST /v1/events (title, day, time, end_time, participants, remind_before_min, calendar) nebo MCP create_event.",
    en: "A meeting/event (\"{key}\") is not a map node — create it via POST /v1/events (title, day, time, end_time, participants, remind_before_min, calendar) or MCP create_event.",
  },
  "hint.calendar": {
    cs: "Místnost, zdroj nebo dovolená („{key}“) = událost ve SDÍLENÉM kalendáři: pole calendar (název nebo id z GET /v1/calendars / MCP list_calendars); místnost potřebuje time (+ end_time), dovolená end_day pro rozsah dní a participants = kdo je pryč.",
    en: "A room, resource or vacation (\"{key}\") is an event in a SHARED calendar: field calendar (name or id from GET /v1/calendars / MCP list_calendars); a room needs time (+ end_time), time off takes end_day for a range and participants = who is away.",
  },
  "hint.place": {
    cs: "Místo konání („{key}“) se zapisuje jako place (text, max 200 znaků). Místnost k REZERVACI je sdílený kalendář (pole calendar).",
    en: "The venue (\"{key}\") is the field place (text, max 200 characters). A room to BOOK is a shared calendar (field calendar).",
  },
  "hint.end": {
    cs: "Konec události („{key}“) se zapisuje jako end_time (HH:MM, týž den) a end_day (RRRR-MM-DD, poslední den vícedenní události).",
    en: "The end of an event (\"{key}\") is end_time (HH:MM, same day) and end_day (YYYY-MM-DD, last day of a multi-day event).",
  },
  "hint.deadline": {
    cs: "Termín se jmenuje deadline (RRRR-MM-DD), ne „{key}“.",
    en: "The due date field is called deadline (YYYY-MM-DD), not \"{key}\".",
  },
  "hint.owner": {
    cs: "Řešitel se jmenuje owner (e-mail člena, viz list_people / GET /v1/members), ne „{key}“.",
    en: "The assignee field is called owner (member e-mail, see list_people / GET /v1/members), not \"{key}\".",
  },
  "hint.estimate": {
    cs: "Odhady pracnosti („{key}“) killBottleneck nevede — hlídá termín a to, jestli se práce hýbe.",
    en: "killBottleneck keeps no effort estimates (\"{key}\") — it watches the deadline and whether work is moving.",
  },
  "hint.snakeCase": {
    cs: "Pole se jmenuje {field}, ne {key}.",
    en: "The field is called {field}, not {key}.",
  },
  "err.itemsRequired": { cs: "Chybí položky k přidání.", en: "No items to add." },
  "err.tooManyKeys": {
    cs: "Příliš mnoho API klíčů — zrušte nejdřív některý starý (max 20).",
    en: "Too many API keys — revoke an old one first (max 20).",
  },
  "err.keyLabelReserved": {
    cs: "Popis klíče nesmí začínat „OAuth:“ — tak se jmenují aplikace připojené přihlášením.",
    en: "A key's label cannot start with \"OAuth:\" — that is the name of apps connected by sign-in.",
  },
  "err.baseVersionRequired": {
    cs: "Chybí base_updated — nejdřív si mapu načtěte (GET) a pošlete její verzi.",
    en: "Missing base_updated — read the map first (GET) and send its version.",
  },

  // vykonavatel uzlu (člověk / AI agent / cron)
  "err.badExecutorKind": {
    cs: "Neplatný vykonavatel — povolené: human, automation.",
    en: "Invalid executor — allowed: human, automation.",
  },

  // registr AI agentů + agentní běhy
  "err.aiManagerOnly": {
    cs: "Registr AI agentů může spravovat jen správce AI agentů nebo administrátor.",
    en: "Only an AI agent manager or an administrator can manage the AI agent registry.",
  },
  "err.agentNameRequired": { cs: "Chybí název agenta.", en: "Agent name is required." },
  "err.agentUrlRequired": {
    cs: "Chybí adresa webhooku (http:// nebo https://).",
    en: "Webhook address is required (http:// or https://).",
  },
  "err.agentNameTaken": {
    cs: "Agent s tímto názvem už existuje.",
    en: "An agent with this name already exists.",
  },
  "err.agentNotFound": { cs: "Agent nebyl nalezen.", en: "Agent not found." },
  "err.ruleInvalid": {
    cs: "Neplatné pravidlo: {reason}",
    en: "Invalid rule: {reason}",
  },
  "err.deputySelf": {
    cs: "Zástupcem nemůže být tentýž člověk.",
    en: "A member cannot be their own deputy.",
  },
  "err.deputyUnknown": {
    cs: "Zástupce musí být existující člen organizace.",
    en: "The deputy must be an existing member of the organization.",
  },
  "err.taskOnOrgMap": {
    cs: "Organizační struktura popisuje pozice, ne práci — úkoly a přílohy patří do běžné mapy.",
    en: "The org structure describes positions, not work — tasks and attachments belong in a regular map.",
  },
  "err.orgAdminOnly": {
    cs: "Organizační strukturu spravuje administrátor.",
    en: "Only an administrator manages the org structure.",
  },
  "err.deputyPrivilegedTarget": {
    cs: "Zástupce administrátora nebo jiného správce nastavuje jen administrátor.",
    en: "Only an administrator can set the deputy of an administrator or another manager.",
  },
  "err.orgApiReadOnly": {
    cs: "Organizační strukturu API jen čte — měnit ji lze v aplikaci.",
    en: "The API can only read the org structure — change it in the app.",
  },
  "err.orgManagerOnly": {
    cs: "Organizační strukturu smí měnit administrátor nebo správce struktury.",
    en: "Only an administrator or the structure manager can change the org structure.",
  },
  "err.orgMapMissing": {
    cs: "Organizační struktura zatím neexistuje — založí ji administrátor ve Správě organizace.",
    en: "The org structure does not exist yet — an administrator creates it in Organization settings.",
  },
  "err.orgPositionNotFound": {
    cs: "Pozice v organizační struktuře nenalezena.",
    en: "Position not found in the org structure.",
  },
  "orgMap.title": {
    cs: "Organizační struktura",
    en: "Organization structure",
  },
  "orgMap.newPosition": {
    cs: "Nová pozice",
    en: "New position",
  },
  "err.orgTitleRequired": {
    cs: "Název pozice nemůže být prázdný.",
    en: "The position name cannot be empty.",
  },
  "err.orgHasSubordinates": {
    cs: "Pozice má podřízené pozice — nejdřív je smažte nebo přesuňte (v mapě).",
    en: "The position has subordinates — delete or move them first (in the map).",
  },
  "err.ruleLimit": {
    cs: "Mapa už má nejvyšší povolený počet pravidel ({max})",
    en: "The map already has the maximum number of rules ({max})",
  },
  "err.ruleNotFound": {
    cs: "Pravidlo nenalezeno",
    en: "Rule not found",
  },
  "err.templateAuthorOnly": {
    cs: "Šablonu smí upravit nebo smazat jen její autor nebo admin",
    en: "Only its author or an admin may edit or delete a template",
  },
  "err.templateNameTaken": {
    cs: "Šablona s názvem „{name}\" už existuje",
    en: "A template named \"{name}\" already exists",
  },
  "err.templateLimit": {
    cs: "Máte uložený nejvyšší povolený počet šablon ({max}) — nějakou smažte",
    en: "You have the maximum number of templates ({max}) — delete one first",
  },
  "err.agentDisabled": {
    cs: "Agent „{name}\" je vypnutý v registru.",
    en: "Agent \"{name}\" is disabled in the registry.",
  },
  "err.agentUnreachable": {
    cs: "Webhook agenta neodpověděl (HTTP {status}).",
    en: "The agent webhook did not respond (HTTP {status}).",
  },
  "err.agentTimedOut": {
    cs: "Běh nedoběhl do {minutes} {minuteWord} — označen jako selhaný.",
    en: "The run did not finish within {minutes} {minuteWord} — marked as failed.",
  },
  "err.demoLocked": {
    cs: "V ukázce tohle nejde — ukázku sdílí všichni návštěvníci. Vyzkoušejte si vlastní verzi zdarma na killbottleneck.cz.",
    en: "Not available in the demo — all visitors share it. Try your own copy for free at killbottleneck.com.",
  },
  "err.agentPrivateHost": {
    cs: "Adresa webhooku míří do privátní sítě — ze serveru se tam volat nesmí. Použijte veřejnou adresu, nebo povolte FLOWMAP_ALLOW_PRIVATE_WEBHOOKS=1.",
    en: "The webhook address points into a private network — the server may not call it. Use a public address, or allow FLOWMAP_ALLOW_PRIVATE_WEBHOOKS=1.",
  },
  "err.aiHostPrivate": {
    cs: "Adresa AI služby míří do privátní sítě — na hostované instanci to nejde. Použijte veřejnou adresu služby.",
    en: "The AI service address points into a private network — not allowed on a hosted instance. Use a public service address.",
  },
  "err.agentNotAllowed": {
    cs: "Automatizaci „{name}\" nemáte povolenou — spouštět ji smí jen vybraní lidé.",
    en: "You are not allowed to use the automation \"{name}\" — only selected people may run it.",
  },
  "err.agentNoSecret": {
    cs: "Agent nemá tajný klíč pro podpis — doplňte ho v registru AI agentů.",
    en: "The agent has no signing secret — set one in the AI agent registry.",
  },
  "err.agentUnreachableGeneric": {
    cs: "Webhook agenta se nepodařilo zavolat.",
    en: "The agent webhook could not be reached.",
  },
  "err.invalidRunToken": { cs: "Neplatný token běhu.", en: "Invalid run token." },
  "err.fileNotFound": { cs: "Příloha nebyla nalezena.", en: "Attachment not found." },
  "err.tooManyFiles": {
    cs: "Projekt má už příliš mnoho příloh (max 200) — nepotřebné smažte.",
    en: "The project already has too many attachments (max 200) — delete some.",
  },
  "err.fileOrLink": {
    cs: "Příloha musí být soubor, nebo odkaz.",
    en: "An attachment must be either a file or a link.",
  },
  "err.linkNotWeb": {
    cs: "Odkaz musí začínat http:// nebo https://. Cestu na síťový disk prohlížeč z bezpečnostních důvodů neotevře — vložte ji do popisu.",
    en: "A link must start with http:// or https://. Browsers refuse to open network-drive paths for security reasons — put those in the description.",
  },
  "err.uploadsDisabled": {
    cs: "Nahrávání souborů je na této instanci vypnuté — přidejte přílohu jako odkaz (Disk, OneDrive, SharePoint…). Soubor tak zůstane u vás a pracuje se vždy na aktuální verzi.",
    en: "File uploads are disabled on this instance — add the attachment as a link (Drive, OneDrive, SharePoint…). The file stays with you and everyone works on the current version.",
  },
  "err.filesQuota": {
    cs: "Nahrané soubory by na této instanci přesáhly {mb} MB — nepotřebné smažte, nebo zvyšte KB_FILES_MB. Odkazy místo souborů místo nezabírají.",
    en: "Uploaded files would exceed {mb} MB on this instance — delete some, or raise KB_FILES_MB. Links take no space.",
  },
  "err.runAlreadyClosed": {
    cs: "Tento běh už byl uzavřen — token platí jen jednou.",
    en: "This run is already closed — the token is single-use.",
  },
  "err.badRunStatus": {
    cs: "Neplatný stav běhu — povolené: done, failed.",
    en: "Invalid run status — allowed: done, failed.",
  },

  // import mapy z JSON
  "err.badImportFormat": {
    cs: "Nerozpoznaný formát souboru — očekáván export killBottleneck (killbottleneck.map/1).",
    en: "Unrecognized file format — a killBottleneck export (killbottleneck.map/1) is expected.",
  },
  "err.importTooLarge": {
    cs: "Soubor je příliš velký (max 5 MB).",
    en: "The file is too large (max 5 MB).",
  },
  "err.importNoNodes": {
    cs: "Export neobsahuje žádné úkoly.",
    en: "The export contains no tasks.",
  },

  // konec zkušební doby — instance jede dál, ale jen pro čtení
  "err.trialExpired": {
    cs: "Zkušební doba skončila. Vaše data zůstávají a jdou vyexportovat; pro další úpravy stačí přejít na placený tarif — killbottleneck.cz/ceny.",
    en: "The trial has ended. Your data is safe and can be exported; to keep editing, move to a paid plan — killbottleneck.com/pricing.",
  },

  // předplatné skončilo (Stripe to vzdal / zákazník zrušil) — KB_PREDPLATNE_SKONCILO=1, jen pro čtení
  "err.predplatneSkoncilo": {
    cs: "Předplatné skončilo. Vaše data zůstávají a jdou vyexportovat; pro další úpravy stačí předplatné obnovit — killbottleneck.cz/ceny.",
    en: "The subscription has ended. Your data is safe and can be exported; to keep editing, renew the subscription — killbottleneck.com/pricing.",
  },

  // strop uživatelů (zkušebka a tarif Cloud Start mají 2 křesla)
  "err.userLimitReached": {
    cs: "Tenhle killBottleneck má obsazená všechna místa. Uvolněte místo smazáním účtu, nebo přejděte na tarif bez omezení počtu lidí — killbottleneck.cz/ceny.",
    en: "This killBottleneck has all its seats taken. Free one up by removing an account, or move to a plan without a seat limit — killbottleneck.com/pricing.",
  },

  // ── colourful mails (morning summary, digest, weekly overview — approved look of 9 Dec 2026) ──
  "fun.open": { cs: "Otevřít →", en: "Open →" },
  "day.short.1": { cs: "Po", en: "Mon" },
  "day.short.2": { cs: "Út", en: "Tue" },
  "day.short.3": { cs: "St", en: "Wed" },
  "day.short.4": { cs: "Čt", en: "Thu" },
  "day.short.5": { cs: "Pá", en: "Fri" },
  "day.short.6": { cs: "So", en: "Sat" },
  "day.short.7": { cs: "Ne", en: "Sun" },
  "day.full.1": { cs: "pondělí", en: "Monday" },
  "day.full.2": { cs: "úterý", en: "Tuesday" },
  "day.full.3": { cs: "středa", en: "Wednesday" },
  "day.full.4": { cs: "čtvrtek", en: "Thursday" },
  "day.full.5": { cs: "pátek", en: "Friday" },
  "day.full.6": { cs: "sobota", en: "Saturday" },
  "day.full.7": { cs: "neděle", en: "Sunday" },
  "day.best.1": { cs: "Nejsilnější bylo pondělí.", en: "Monday was the strongest." },
  "day.best.2": { cs: "Nejsilnější bylo úterý.", en: "Tuesday was the strongest." },
  "day.best.3": { cs: "Nejsilnější byla středa.", en: "Wednesday was the strongest." },
  "day.best.4": { cs: "Nejsilnější byl čtvrtek.", en: "Thursday was the strongest." },
  "day.best.5": { cs: "Nejsilnější byl pátek.", en: "Friday was the strongest." },
  "day.best.6": { cs: "Nejsilnější byla sobota.", en: "Saturday was the strongest." },
  "day.best.7": { cs: "Nejsilnější byla neděle.", en: "Sunday was the strongest." },
  "badge.record": { cs: "Rekordní den", en: "Record day" },
  "badge.zeroOverdue": { cs: "Nula po termínu", en: "Zero overdue" },
  "badge.allDue": { cs: "Vše na včera hotovo", en: "All of yesterday's done" },
  "badge.streak3": { cs: "Série 3 dny", en: "3-day streak" },
  "badge.streak7": { cs: "Týden v ohni (7 dní)", en: "Week on fire (7 days)" },
  "badge.streak14": { cs: "Dva týdny v ohni (14 dní)", en: "Two weeks on fire (14 days)" },
  "badge.streak30": { cs: "Měsíc v ohni (30 dní)", en: "Month on fire (30 days)" },
  "badge.name3": { cs: "Série 3 dny", en: "3-day streak" },
  "badge.name7": { cs: "Týden v ohni", en: "Week on fire" },
  "badge.name14": { cs: "Dva týdny v ohni", en: "Two weeks on fire" },
  "badge.name30": { cs: "Měsíc v ohni", en: "Month on fire" },
  "badge.brain": { cs: "Mozek {n}/{total}", en: "Brain {n}/{total}" },
  "badge.better": { cs: "Lepší než minulý týden", en: "Better than last week" },
  "badge.recordWeek": { cs: "Rekordní den: {n}", en: "Record day: {n}" },
  "sumar.funSubject": { cs: "☀️ Váš den – {weekday} {date}", en: "☀️ Your day – {weekday} {date}" },
  "sumar.greet": { cs: "Dobré ráno, {name}!", en: "Good morning, {name}!" },
  "sumar.greetNoName": { cs: "Dobré ráno!", en: "Good morning!" },
  "mood.fact.record": { cs: "Včera hotovo {n} {taskWord} — nejvíc za celý týden.", en: "{n} {taskWord} done yesterday — your best day this week." },
  "mood.fact.streak": { cs: "Série {n} {dayWord} v kuse — nový odznak!", en: "A streak of {n} {dayWord} in a row — a new badge!" },
  "mood.fact.catchup": { cs: "Pár věcí čeká po termínu.", en: "A few things are overdue." },
  "mood.fact.monday": { cs: "Nový týden začíná.", en: "A new week is starting." },
  "mood.fact.busy": { cs: "Na dnes máš {n} {taskWord}.", en: "{n} {taskWord} for today." },
  "sumar.aiTitle": { cs: "✨ Sumář dne", en: "✨ Today in short" },
  "sumar.st.overdue": { cs: "po termínu", en: "overdue" },
  "sumar.st.today": { cs: "na dnes", en: "today" },
  "sumar.st.week": { cs: "do týdne", en: "this week" },
  "sumar.st.done": { cs: "včera hotovo", en: "done yesterday" },
  "sumar.streak": { cs: "🔥 Série: {n} {dayWord} v kuse", en: "🔥 Streak: {n} {dayWord} in a row" },
  "sumar.streakNext": { cs: "Ještě {n} {dayWord} a máš odznak „{badge}“ 🔥🔥", en: "{n} more {dayWord} to earn the “{badge}” badge 🔥🔥" },
  "sumar.streakTop": { cs: "Nejvyšší odznak máš — jen tak dál! 🔥", en: "You hold the top badge — keep it up! 🔥" },
  "sumar.chart": { cs: "📊 Tvůj týden", en: "📊 Your week" },
  "sumar.chartNote": { cs: "Hotové úkoly po dnech. Včera rekord týdne!", en: "Tasks done per day. Yesterday was the best day of the week!" },
  "sumar.badgesTitle": { cs: "🏅 Odznaky", en: "🏅 Badges" },
  "sumar.sec.blocking": { cs: "⛔ Blokuje ostatní", en: "⛔ Blocking others" },
  "sumar.sec.overdue": { cs: "⏰ Po termínu", en: "⏰ Overdue" },
  "sumar.sec.today": { cs: "📌 Dnes", en: "📌 Today" },
  "sumar.waiting": { cs: "čeká na to „{goal}“", en: "“{goal}” is waiting for it" },
  "sumar.funButton": { cs: "Otevřít Můj den 🚀", en: "Open My day 🚀" },
  "digest.funSubject": { cs: "📬 Denní souhrn – {n} {updateWord}", en: "📬 Daily digest – {n} {updateWord}" },
  "digest.heroBusy": { cs: "Včera se toho dělo hodně!", en: "Lots happened yesterday!" },
  "digest.heroFew": { cs: "Pár novinek od včera", en: "A few updates since yesterday" },
  "digest.heroSub": { cs: "{n} {updateWord} v {m} {mapWord}. Tady je přehled na jedno kafe. ☕", en: "{n} {updateWord} across {m} {mapWord}. Here is the one-coffee overview. ☕" },
  "digest.heroSubNoMap": { cs: "{n} {updateWord}. Tady je přehled na jedno kafe. ☕", en: "{n} {updateWord}. Here is the one-coffee overview. ☕" },
  "digest.st.comments": { cs: "komentáře", en: "comments" },
  "digest.st.assigned": { cs: "přiřazeno", en: "assigned" },
  "digest.st.due": { cs: "termíny", en: "deadlines" },
  "digest.st.done": { cs: "hotovo", en: "done" },
  "digest.sec.comments": { cs: "💬 Komentáře", en: "💬 Comments" },
  "digest.sec.assigned": { cs: "👤 Přiřazeno tobě", en: "👤 Assigned to you" },
  "digest.sec.due": { cs: "⏰ Termíny", en: "⏰ Deadlines" },
  "digest.sec.done": { cs: "✅ Hotovo", en: "✅ Done" },
  "digest.sec.other": { cs: "📣 Ostatní", en: "📣 Other" },
  "digest.quoteDone": { cs: "Tým jede! Včera se {verb} {n} {taskWord}. 👏", en: "The team is on a roll! {n} {taskWord} {verb} yesterday. 👏" },
  "digest.funButton": { cs: "Všechna upozornění 🔔", en: "All notifications 🔔" },
  "digest.funOff": { cs: "Souhrn chodí, protože máte v Nastavení → Notifikace zvolený „Denní souhrn“.", en: "You get this digest because Settings → Notifications is set to “Daily digest”." },
  "weekly.subject": { cs: "🏆 Tvůj týden {range}: {n} hotovo", en: "🏆 Your week {range}: {n} done" },
  "weekly.subjectZero": { cs: "🌱 Tvůj týden {range}", en: "🌱 Your week {range}" },
  "weekly.heroTitle": { cs: "Tvůj týden: {n} hotovo!", en: "Your week: {n} done!" },
  "weekly.heroTitleZero": { cs: "Nový týden, nová šance!", en: "A new week, a fresh start!" },
  "weekly.subMore": { cs: "{range} · o {pct} % víc než minulý týden 🚀", en: "{range} · {pct} % more than last week 🚀" },
  "weekly.subLess": { cs: "{range} · minulý týden to bylo {last} — každý týden je jiný 😌", en: "{range} · last week it was {last} — every week is different 😌" },
  "weekly.subSame": { cs: "{range} · stejně jako minulý týden 👍", en: "{range} · the same as last week 👍" },
  "weekly.subFirst": { cs: "{range} · skvělý rozjezd 🚀", en: "{range} · a great start 🚀" },
  "weekly.subZero": { cs: "{range} · minulý týden byl klidnější", en: "{range} · last week was a quiet one" },
  "weekly.st.done": { cs: "hotovo", en: "done" },
  "weekly.st.vs": { cs: "vs. minulý týden", en: "vs. last week" },
  "weekly.st.streak": { cs: "dní série", en: "day streak" },
  "weekly.st.ontime": { cs: "včas", en: "on time" },
  "weekly.chart": { cs: "📊 Hotovo po dnech", en: "📊 Done per day" },
  "weekly.weekendRest": { cs: "Víkend odpočinek — správně! 😌", en: "Weekend rest — well deserved! 😌" },
  "weekly.badgesTitle": { cs: "🏅 Odznaky týdne", en: "🏅 Badges this week" },
  "weekly.topTitle": { cs: "🗺️ Kde se nejvíc dařilo", en: "🗺️ Where it went best" },
  "weekly.brain": { cs: "🧠 Trénink mozku: {n} z {total} her", en: "🧠 Brain training: {n} of {total} games" },
  "weekly.brainNext": { cs: "Ještě {n} {gameWord} do odznaku „Celý týden“ 🧠✨", en: "{n} more {gameWord} for the “Full week” badge 🧠✨" },
  "weekly.brainFull": { cs: "Celý týden splněný — klobouk dolů! 🧠✨", en: "The full week done — hats off! 🧠✨" },
  "weekly.aheadTitle": { cs: "🗓️ Tento týden tě čeká", en: "🗓️ Coming up this week" },
  "weekly.quoteTitle": { cs: "💬 Na tento týden", en: "💬 For this week" },
  "weekly.button": { cs: "Otevřít killBottleneck 🚀", en: "Open killBottleneck 🚀" },
  "weekly.off": { cs: "Týdenní přehled si vypnete v Nastavení → Notifikace.", en: "Turn off the weekly overview in Settings → Notifications." },
  "weekly.artAlt": { cs: "Ilustrace týdne", en: "Picture of the week" },
  "cheer.celebrate.0": { cs: "Paráda!", en: "Brilliant!" },
  "cheer.celebrate.1": { cs: "Tak se to dělá! 🙌", en: "That's how it's done! 🙌" },
  "cheer.celebrate.2": { cs: "Klobouk dolů! 🎩", en: "Hats off! 🎩" },
  "cheer.celebrate.3": { cs: "Skvělá práce, jen tak dál!", en: "Great work, keep it up!" },
  "cheer.celebrate.4": { cs: "To se povedlo! 🌟", en: "Nicely done! 🌟" },
  "cheer.celebrate.5": { cs: "Jedeš jak raketa! 🚀", en: "You're flying! 🚀" },
  "cheer.celebrate.6": { cs: "Zasloužíš si kafe navíc. ☕", en: "You've earned an extra coffee. ☕" },
  "cheer.celebrate.7": { cs: "Výborně, tohle se počítá!", en: "Excellent, that really counts!" },
  "cheer.celebrate.8": { cs: "Úkoly mizí jako sníh na slunci. ☀️", en: "Tasks are melting like snow in the sun. ☀️" },
  "cheer.celebrate.9": { cs: "Bravo! Tenhle den se vydařil.", en: "Bravo! That day went well." },
  "cheer.catchup.0": { cs: "Dnes je doženeme krok za krokem.", en: "Let's catch up step by step today." },
  "cheer.catchup.1": { cs: "Začni tou nejmenší — rozjezd je půl práce.", en: "Start with the smallest one — getting going is half the job." },
  "cheer.catchup.2": { cs: "Jedna věc po druhé a do večera bude líp. 💪", en: "One thing at a time and it'll look better by evening. 💪" },
  "cheer.catchup.3": { cs: "Nic, co by se nedalo dohnat.", en: "Nothing that can't be caught up." },
  "cheer.catchup.4": { cs: "Dnešek je dobrý den na úklid restů. 🧹", en: "Today is a good day to clear the backlog. 🧹" },
  "cheer.catchup.5": { cs: "Stačí první krok — zbytek se rozjede sám.", en: "Just take the first step — the rest will follow." },
  "cheer.catchup.6": { cs: "Co dnes nestihneš, přeplánuj — i to je pokrok.", en: "What won't fit today, reschedule — that's progress too." },
  "cheer.catchup.7": { cs: "Zhluboka se nadechni a jdeme na to.", en: "Take a deep breath and let's go." },
  "cheer.catchup.8": { cs: "Každý dokončený úkol uleví. 🌿", en: "Every finished task is a relief. 🌿" },
  "cheer.catchup.9": { cs: "Malými kroky se dojde daleko.", en: "Small steps go a long way." },
  "cheer.monday.0": { cs: "Ať se ti v něm daří! ☀️", en: "Have a great one! ☀️" },
  "cheer.monday.1": { cs: "Čistý stůl, nové možnosti.", en: "A clean desk and fresh possibilities." },
  "cheer.monday.2": { cs: "Co dotáhneš tento týden jako první?", en: "What will you finish first this week?" },
  "cheer.monday.3": { cs: "Pondělí je skvělé na velké plány i malé kroky.", en: "Monday is great for big plans and small steps." },
  "cheer.monday.4": { cs: "Hezký start do týdne! 🚀", en: "Have a good start to the week! 🚀" },
  "cheer.monday.5": { cs: "Pět dní, spousta příležitostí.", en: "Five days, plenty of chances." },
  "cheer.monday.6": { cs: "Nový týden, nová energie. ⚡", en: "New week, new energy. ⚡" },
  "cheer.monday.7": { cs: "Začni tím nejdůležitějším a zbytek půjde snáz.", en: "Start with what matters most and the rest gets easier." },
  "cheer.monday.8": { cs: "Ať je tenhle týden tvůj nejlepší!", en: "Make this week your best one!" },
  "cheer.monday.9": { cs: "Kafe v ruce a jdeme na to. ☕", en: "Coffee in hand, let's go. ☕" },
  "cheer.busy.0": { cs: "Nabitý den — ale ty to zvládneš! 💪", en: "A packed day — but you've got this! 💪" },
  "cheer.busy.1": { cs: "Začni tím nejdůležitějším, zbytek počká.", en: "Start with what matters most, the rest can wait." },
  "cheer.busy.2": { cs: "Hodně práce, ale krok za krokem to půjde.", en: "Lots to do, but step by step it'll work." },
  "cheer.busy.3": { cs: "Nezapomeň na pauzu — i ta je produktivní. ☕", en: "Don't forget a break — it's productive too. ☕" },
  "cheer.busy.4": { cs: "Velký den, velké výsledky. ⚡", en: "Big day, big results. ⚡" },
  "cheer.busy.5": { cs: "Co se dá delegovat, deleguj.", en: "Whatever you can delegate, delegate." },
  "cheer.busy.6": { cs: "Rozděl si den na kousky a odškrtávej jeden po druhém.", en: "Split the day into chunks and tick them off one by one." },
  "cheer.busy.7": { cs: "Tempo máš — tak hlavně s chutí do toho!", en: "You've got the pace — go for it!" },
  "cheer.busy.8": { cs: "Dnes se bude dít hodně. Drž se priorit. 🎯", en: "A lot will happen today. Stick to your priorities. 🎯" },
  "cheer.busy.9": { cs: "Zhluboka dýchat a jedeme! 🚀", en: "Breathe deep and let's go! 🚀" },
  "cheer.calm.0": { cs: "Klidný den — ideální chvíle dotáhnout, co čeká.", en: "A calm day — perfect for finishing what's waiting." },
  "cheer.calm.1": { cs: "Dnes je prostor i na to, na co jindy nezbývá čas.", en: "Today there's room for things that usually don't fit in." },
  "cheer.calm.2": { cs: "Pohodový den před tebou. ☀️", en: "An easy-going day ahead. ☀️" },
  "cheer.calm.3": { cs: "Ideální den na plánování dopředu. 🗺️", en: "A perfect day to plan ahead. 🗺️" },
  "cheer.calm.4": { cs: "Žádný spěch — tak ať se daří! 🌿", en: "No rush — have a good one! 🌿" },
  "cheer.calm.5": { cs: "Klid je taky produktivní. 🍵", en: "Calm is productive too. 🍵" },
  "cheer.calm.6": { cs: "Využij klidné chvíle na něco, co tě baví.", en: "Use the quiet time for something you enjoy." },
  "cheer.calm.7": { cs: "Hezký den a ať tě práce těší!", en: "Have a nice day and enjoy your work!" },
  "cheer.calm.8": { cs: "Dnes v pohodě — skvělá chvíle na nápady. 💡", en: "An easy day — a great time for ideas. 💡" },
  "cheer.calm.9": { cs: "Mírné tempo, jasná hlava.", en: "Steady pace, clear head." },
  "cheer.digest.0": { cs: "Ať se dnes daří! ☀️", en: "Have a great day! ☀️" },
  "cheer.digest.1": { cs: "Všechno důležité na jednom místě. 👌", en: "Everything important in one place. 👌" },
  "cheer.digest.2": { cs: "Tým nespí — a ty máš přehled. 👀", en: "The team is busy — and you're in the loop. 👀" },
  "cheer.digest.3": { cs: "Stačí jedno kafe a máš přehled. ☕", en: "One coffee and you're up to date. ☕" },
  "cheer.digest.4": { cs: "Spolupráce běží, jen tak dál! 🤝", en: "Teamwork is running, keep it up! 🤝" },
  "cheer.digest.5": { cs: "Hezký den a ať se práce daří!", en: "Have a nice day and good luck with your work!" },
  "cheer.weekly.0": { cs: "Velké věci se skládají z malých hotových kroků. Minulý týden jich bylo {n} — tak jen pokračuj! 💪", en: "Big things are made of small finished steps. Last week you had {n} of them — keep going! 💪" },
  "cheer.weekly.1": { cs: "{n} hotových věcí za týden — to je výsledek, který stojí za oslavu. 🌟", en: "{n} things finished in a week — a result worth celebrating. 🌟" },
  "cheer.weekly.2": { cs: "Minulý týden {n}× hotovo. Tento týden zase o kus dál! 🚀", en: "{n}× done last week. This week, another step forward! 🚀" },
  "cheer.weekly.3": { cs: "Každý hotový úkol posouvá celý tým — minulý týden jich bylo {n}. 🤝", en: "Every finished task moves the whole team — last week there were {n}. 🤝" },
  "cheer.weekly.4": { cs: "Tempo z minulého týdne ({n} hotovo) je super základ. Drž ho! ⚡", en: "Last week's pace ({n} done) is a great base. Keep it! ⚡" },
  "cheer.weekly.5": { cs: "Za týden {n} odškrtnutých úkolů. Nový týden, nové odškrtávání! ✅", en: "{n} tasks ticked off in a week. New week, more ticking! ✅" },
  "cheer.weekly.6": { cs: "Nejtěžší je začít — a minulý týden se to povedlo {n}×. 💪", en: "Starting is the hardest part — and last week it worked {n}×. 💪" },
  "cheer.weekly.7": { cs: "{n} hotovo minulý týden. Co bude tvůj první úspěch tohoto týdne? 🎯", en: "{n} done last week. What will be your first win this week? 🎯" },
  "cheer.weeklyZero.0": { cs: "Nový týden, nová šance. Začni jedním malým krokem. 🌱", en: "New week, new chance. Start with one small step. 🌱" },
  "cheer.weeklyZero.1": { cs: "Minulý týden byl klidnější — tento týden to rozjedeme! 🚀", en: "Last week was quieter — let's get going this week! 🚀" },
  "cheer.weeklyZero.2": { cs: "Každý velký výsledek začíná prvním hotovým úkolem. 💪", en: "Every big result starts with the first finished task. 💪" },
  "cheer.weeklyZero.3": { cs: "Čistý štít a celý týden před tebou. ☀️", en: "A clean slate and the whole week ahead. ☀️" },
};

// STRINGS/PLURALS exportované i kvůli paritnímu testu (product/tests/i18n-server-catalog.js);
// goja extra exporty ignoruje, pb_hooks používá jen t/plural/userLang/requestLang.
module.exports = { t, plural, userLang, requestLang, fmtDay, LANGS, STRINGS, PLURALS };
