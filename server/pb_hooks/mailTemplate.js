// Jednotný vzhled odchozí pošty — JEDNO místo pro všechny maily instance.
//
// Proč to má vlastní modul: maily chodí ze dvou úplně různých míst — systémové
// (ověření adresy, reset hesla; posílá je PocketBase a my je jen přepisujeme
// v mailer hoocích) a naše vlastní (notifikace, denní souhrn v helpers.js).
// Kdyby si každé místo kreslilo vlastní HTML, rozejdou se do měsíce.
//
// Pravidla, která drží čitelnost v poštovních klientech (ne v prohlížeči!):
// - tabulkový layout a INLINE styly; Gmail zahazuje <style> bloky i class
// - žádné externí obrázky ani fonty (blokované, dokud je příjemce nepovolí)
// - tlačítko je odkaz stylovaný jako tlačítko + tatáž adresa v textu pod ním,
//   protože část klientů tlačítka nevykreslí a slepá ulička je horší než ošklivý odkaz
// - vždy i textová verze (text), jinak filtry berou mail jako podezřelý
//
// LOGO (od 6. 8. 2026): HOSTOVANÝ obrázek z webu, NE data: URI, jak stálo
// v původní poznámce — Gmail (většina příjemců) obrázky s data: URI zahazuje
// úplně, zatímco hostované obrázky dnes zobrazuje bez ptaní (proxuje si je).
// Richardovo pravidlo (6. 8.): všude, kam se vejde, PLNÁ sestava K-had-B;
// zmenšené kolečko je nouzovka pro čtverce (favicon, PWA). Hlavička mailu je
// bílá → světlá verze značky jako JPEG (pozadí předlohy je čistě bílé; JPEG
// kvůli Outlooku, který neumí WebP, a je 8× menší než PNG). Při blokaci
// obrázků drží hlavičku stylovaný alt text. Soubor bydlí
// v product/docs/public/znacka/mail-znak.jpg (320 px = 120 px @2,6x)
// a na web se dostane s každým nasazením webu.

const BARVA_HLAVNI = "#4f46e5";   // stejná rodina jako primary v aplikaci
const BARVA_TEXT = "#1f2937";
const BARVA_SEDA = "#6b7280";
const BARVA_POZADI = "#f3f4f6";
const WEB = "https://killbottleneck.com";

function esc(s) {
  return String(s == null ? "" : s)
    .split("&").join("&amp;").split("<").join("&lt;").split(">").join("&gt;")
    .split('"').join("&quot;");
}

/**
 * Adresy uvnitř odstavce udělá klikací. Volá se AŽ NA ESCAPOVANÝ text, jinak by
 * `<a>` vzniklo z uživatelského vstupu.
 *
 * Proč vůbec: pozvaná kolegyně (nález 8. 8. 2026) se z aplikace omylem odklikala
 * a jediné, co jí zbylo, byl tenhle mail — kde ale žádná adresa k návratu nebyla.
 * Odkaz v textu odstavce je pro ten případ důležitější než tlačítko: tlačítko
 * nese jednorázový token a po pár dnech je z něj slepá ulička.
 *
 * Koncová interpunkce do adresy NEPATŘÍ („…otevřete https://x.cz/login." by jinak
 * vedlo na /login. a skončilo 404) — proto se z konce ořezává.
 */
function odkazuj(s) {
  // The text is already escaped here: an address followed by `>` or `"` arrives as `…&gt;` / `…&quot;`. The address
  // stops BEFORE such an entity (finding S7-03 — it used to swallow it and the link led to `…&gt`); `&amp;` inside
  // a query string stays part of the address.
  return String(s).replace(/https?:\/\/(?:(?!&(?:gt|lt|quot|#39);)[^\s<])+/g, (u) => {
    const orez = u.match(/[.,;:!?)“”]+$/);
    const cista = orez ? u.slice(0, -orez[0].length) : u;
    const zbytek = orez ? orez[0] : "";
    const popisek = cista.replace(/^https?:\/\//, "");
    return `<a href="${cista}" style="color:${BARVA_HLAVNI};text-decoration:underline;">${popisek}</a>${zbytek}`;
  });
}

/**
 * Šedá kartička POD tlačítkem — „kam se vrátit, až zavřete prohlížeč".
 *
 * Proč rámeček a proč až pod tlačítkem (Richard 17. 8. 2026, mění umístění
 * z 8. 8.): tyhle údaje nepotřebuje člověk TEĎ, ale za týden, až zavře okno
 * a nebude vědět, jak zpátky. Vevnitř běžného textu nad tlačítkem je nikdo
 * nečetl jako kartičku k uschování a zároveň odváděly pozornost od jediné
 * akce, kterou má příjemce udělat hned (nastavit heslo).
 *
 * @param {object} k { ikona, nadpis, radky: [{label, hodnota}], poznamka }
 */
function karticka(k) {
  if (!k || !((k.radky && k.radky.length) || k.poznamka)) return "";
  const radky = (k.radky || []).map((r) =>
    `<tr>
      <td style="padding:0 12px 6px 0;font-size:13px;line-height:1.5;color:${BARVA_SEDA};white-space:nowrap;vertical-align:top;">${esc(r.label)}</td>
      <td style="padding:0 0 6px;font-size:14px;line-height:1.5;color:${BARVA_TEXT};font-weight:600;word-break:break-word;">${odkazuj(esc(r.hodnota))}</td>
    </tr>`
  ).join("");
  const poznamka = k.poznamka
    ? `<p style="margin:${radky ? "12px" : "0"} 0 0;font-size:13px;line-height:1.6;color:${BARVA_SEDA};">${odkazuj(esc(k.poznamka))}</p>`
    : "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 18px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;">
    <tr><td style="padding:16px 18px;">
      ${k.nadpis ? `<p style="margin:0 0 12px;font-size:14px;font-weight:700;color:${BARVA_TEXT};">${esc((k.ikona ? k.ikona + " " : "") + k.nadpis)}</p>` : ""}
      ${radky ? `<table role="presentation" cellpadding="0" cellspacing="0">${radky}</table>` : ""}
      ${poznamka}
    </td></tr>
  </table>`;
}

/**
 * Složí HTML mail v jednotném vzhledu.
 * @param {object} o
 *   nadpis     – velký nadpis nad textem
 *   odstavce   – pole odstavců (prostý text, escapuje se; adresy se samy prokliknou)
 *   tlacitko   – { text, url } volitelně
 *   karta      – šedá kartička POD tlačítkem (viz karticka())
 *   odstavcePo – odstavce POD tlačítkem (kam se vrátit, až odkaz vyprší)
 *   paticka    – pole řádků do patičky (prostý text)
 *   znacka     – název produktu v hlavičce (default killBottleneck)
 *   domov      – kam vede logo v hlavičce (adresa instance; default web)
 *   obrazek    – { url, alt, width, height } volitelně: banner NAD nadpisem (denní sumář, 29. 10. 2026);
 *                jen hostovaná absolutní adresa (Outlook ani Gmail data: URI neukážou), JPEG
 */
function mailHtml(o) {
  const znacka = o.znacka || "killBottleneck";
  // Název organizace HNED NAHOŘE (Richard 24. 10. 2026): „mnoho lidí nezná náš
  // program nebo si ho nepamatuje, ale když uvidí svoji organizaci, zpozorní."
  // Proto je organizace v hlavičce velká a značka pod ní menší; bez známé
  // organizace (self-host bez názvu) zůstává hlavička jako dřív.
  const org = String(o.org || "").trim();
  const hlavicka = org
    ? `<div style="margin:6px 0 0;font-size:19px;font-weight:700;letter-spacing:-0.01em;color:${BARVA_TEXT};">${esc(org)}</div>
          <div style="margin:2px 0 0;font-size:13px;font-weight:600;color:${BARVA_SEDA};">${esc(znacka)}</div>`
    : `<div style="margin:6px 0 0;font-size:17px;font-weight:700;letter-spacing:-0.01em;color:${BARVA_TEXT};">${esc(znacka)}</div>`;
  // a paragraph is plain text, or { text, url, urlText } — the text followed by a short link to the
  // thing it talks about (a line of the daily digest)
  const odstavec = (t) => {
    const veta = t && typeof t === "object" ? t.text : t;
    const odkaz = t && typeof t === "object" && t.url
      ? ` <a href="${esc(t.url)}" style="color:${BARVA_HLAVNI};text-decoration:underline;white-space:nowrap;">${esc(t.urlText || t.url)}</a>`
      : "";
    return `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:${BARVA_TEXT};">${odkazuj(esc(veta))}${odkaz}</p>`;
  };
  const odstavce = (o.odstavce || []).map(odstavec).join("");
  const odstavcePo = (o.odstavcePo || []).map(odstavec).join("");
  const karta = karticka(o.karta);

  let tlacitko = "";
  if (o.tlacitko && o.tlacitko.url) {
    tlacitko =
      `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 20px;">
        <tr><td style="border-radius:8px;background:${BARVA_HLAVNI};">
          <a href="${esc(o.tlacitko.url)}" style="display:inline-block;padding:12px 24px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">${esc(o.tlacitko.text)}</a>
        </td></tr>
      </table>
      <p style="margin:0 0 20px;font-size:13px;line-height:1.5;color:${BARVA_SEDA};">
        ${esc(o.tlacitkoNahrada || "")}<br>
        <a href="${esc(o.tlacitko.url)}" style="color:${BARVA_HLAVNI};word-break:break-all;">${esc(o.tlacitko.url)}</a>
      </p>`;
  }

  const paticka = (o.paticka || []).map(
    (t) => `<p style="margin:0 0 6px;font-size:12px;line-height:1.5;color:${BARVA_SEDA};">${t}</p>`
  ).join("");

  return `<!doctype html>
<html><body style="margin:0;padding:0;background:${BARVA_POZADI};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BARVA_POZADI};padding:24px 12px;">
  <tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
      <tr><td style="padding:18px 28px;border-bottom:1px solid #e5e7eb;">
        <a href="${esc(o.domov || WEB)}" style="text-decoration:none;color:${BARVA_TEXT};">
          <img src="${WEB}/znacka/mail-znak.jpg" width="120" height="78" alt="${esc(org || znacka)}" style="display:block;border:0;font-size:17px;font-weight:700;color:${BARVA_HLAVNI};">
          ${hlavicka}
        </a>
      </td></tr>
      ${o.obrazek && o.obrazek.url ? `<tr><td style="padding:0;line-height:0;">
        <img src="${esc(o.obrazek.url)}" width="560" alt="${esc(o.obrazek.alt || "")}" style="display:block;width:100%;max-width:560px;height:auto;border:0;">
      </td></tr>` : ""}
      <tr><td style="padding:28px;">
        <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:${BARVA_TEXT};">${esc(o.nadpis || "")}</h1>
        ${odstavce}
        ${tlacitko}
        ${karta}
        ${odstavcePo}
      </td></tr>
      <tr><td style="padding:18px 28px;background:#fafafa;border-top:1px solid #e5e7eb;">
        ${paticka}
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`;
}

/** Textová verze téhož — poštovní filtry ji čekají a starší klienti ji čtou. */
function mailText(o) {
  const org = String(o.org || "").trim();
  const casti = [];
  if (org) casti.push(org + " · " + (o.znacka || "killBottleneck"), ""); // organizace nahoře jako v HTML
  casti.push(o.nadpis || "", "");
  for (const t of (o.odstavce || [])) casti.push(t && typeof t === "object" ? t.text + (t.url ? " — " + t.url : "") : t, "");
  if (o.tlacitko && o.tlacitko.url) casti.push(o.tlacitko.text + ": " + o.tlacitko.url, "");
  if (o.karta) {
    if (o.karta.nadpis) casti.push((o.karta.ikona ? o.karta.ikona + " " : "") + o.karta.nadpis);
    for (const r of (o.karta.radky || [])) casti.push(r.label + " " + r.hodnota);
    if (o.karta.poznamka) casti.push("", o.karta.poznamka);
    casti.push("");
  }
  for (const t of (o.odstavcePo || [])) casti.push(t, "");
  for (const t of (o.paticka || [])) casti.push(String(t).replace(/<[^>]+>/g, ""));
  return casti.join("\n");
}

/**
 * Patička: adresa instance + odkaz na web + kam psát + proč mail přišel.
 * `t` je i18n funkce, `base` adresa instance (volitelně), `odpovedNa` adresa,
 * které dorazí odpověď (pozvánka má Reply-To na zvoucího).
 *
 * Adresa instance je v patičce ZÁMĚRNĚ i u mailů, které ji mají v těle: patička
 * je jediné místo, které vypadá stejně ve všech zprávách, takže se v ní dá hledat.
 *
 * ⚠️ Poslední řádek se řídí Reply-To: u pozvánky odpověď DORAZÍ (zvoucímu), takže
 * by věta „na tuto adresu neodpovídejte" lhala a rozbila přesně tu důvěru, kvůli
 * které se Reply-To přidávalo.
 */
function patickaRadky(t, lang, base, odpovedNa) {
  const radky = [];
  if (base) {
    radky.push(
      `${esc(t(lang, "mail.footerInstance"))} <a href="${esc(base)}" style="color:${BARVA_HLAVNI};text-decoration:none;">${esc(String(base).replace(/^https?:\/\//, ""))}</a>`
    );
  }
  radky.push(
    `<a href="${WEB}" style="color:${BARVA_HLAVNI};text-decoration:none;">${WEB.replace("https://", "")}</a>`,
    esc(t(lang, "mail.footerSupport")),
    odpovedNa
      ? esc(t(lang, "mail.footerReplyGoesTo", { email: odpovedNa }))
      : esc(t(lang, "mail.footerNoReply")),
  );
  return radky;
}

/**
 * Adresa instance + jméno organizace pro maily.
 *
 * Jméno organizace se bere VŽDY ze subdomény (Richard 8. 8. 2026), ne z názvu
 * vyplněného ve Správě organizace: do rozcestníku na killbottleneck.com i na
 * první obrazovku mobilní appky se píše právě tohle slovo. Název z nastavení
 * může být „Tengo s.r.o." a takové slovo instanci nenajde.
 *
 * Self-host (vlastní doména, IP, localhost) jméno organizace NEMÁ — rozcestník
 * na killbottleneck.com o něm neví a poslat ho tam by byla lež. Zůstane adresa.
 */
function instanceInfo(app, zalozniOdkaz) {
  let base = "";
  try { base = String(app.settings().meta.appURL || "").replace(/\/+$/, ""); } catch (err) { base = ""; }
  if (!base && zalozniOdkaz) base = String(zalozniOdkaz).split("/_/")[0].replace(/\/+$/, "");
  const host = (String(base).match(/^https?:\/\/([^/:]+)/) || [])[1] || "";
  let org = "";
  if (/^[^.]+\.killbottleneck\.com$/i.test(host)) {
    const slovo = host.split(".")[0].toLowerCase();
    if (slovo !== "www") org = slovo;
  }
  // Hostovaná instance na VLASTNÍ doméně zákazníka (ukoly.firma.cz): adresa je jeho,
  // ale slovo do rozcestníku je pořád slug u provozovatele — nese ho provisioning
  // (KB_ORG_SLUG). Self-host ho nemá, takže tam se nic nemění.
  if (!org) {
    const slug = String($os.getenv("KB_ORG_SLUG") || "").trim().toLowerCase();
    if (/^[a-z0-9][a-z0-9-]{2,29}$/.test(slug)) org = slug;
  }
  return { base: base, org: org, host: host };
}

/**
 * Název organizace pro PŘEDMĚT e-mailu (Richard 24. 10. 2026: „všechny e-maily
 * musí začít v předmětu názvem organizace"). Pořadí: slovo ze subdomény
 * (`tengo` — stejné rozhodnutí jako u pozvánky, 8. 8. 2026), jinak název ze
 * Správy organizace (self-host na vlastní doméně), jinak nic.
 */
function orgProPredmet(app, info) {
  const i = info || instanceInfo(app, "");
  if (i.org) return i.org;
  try {
    const { orgSettingsName } = require(`${__hooks}/helpers.js`);
    return String(orgSettingsName(app) || "").replace(/[\r\n\t]+/g, " ").trim().slice(0, 60);
  } catch (err) { return ""; }
}

/**
 * Předmět s názvem organizace na ZAČÁTKU: „Tengo: Vítejte v killBottlenecku".
 * První písmeno názvu velké (Richard 24. 10. 2026: „ať to začíná velkým písmenem,
 * příklad: Tengo") — slug ze subdomény je malými písmeny.
 * Jediné místo, kde se tvar skládá — každý odesílatel (systémové maily, notify,
 * digest, uvítací, pozvánka ke sdílení, hlášení chyb, návratové) jde tudy.
 * `bezOrg` = co předřadit, když organizace není známá (notify má „killBottleneck: ").
 */
function velkePrvni(s) {
  s = String(s || "");
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}
/**
 * Název organizace pro HLAVIČKU mailu — tentýž zdroj a tvar jako v předmětu
 * (Richard 24. 10. 2026: organizaci chce vidět i v těle „hned nahoře").
 * Předává se do mailHtml/mailText jako `org`; bez známé organizace prázdné.
 */
function nazevOrganizace(app, info) {
  return velkePrvni(orgProPredmet(app, info));
}
function predmetOrg(app, predmet, o) {
  const org = nazevOrganizace(app, o && o.info);
  if (org) return org + ": " + predmet;
  return ((o && o.bezOrg) || "") + predmet;
}

/** „24. 10. 2026 18:42 (UTC+2)" z razítka PocketBase; neznámý tvar vrací beze změny. */
function formatujCas(s) {
  const d = new Date(String(s).trim().replace(" ", "T"));
  if (isNaN(d.getTime())) return String(s);
  const p = (n) => (n < 10 ? "0" : "") + n;
  const posun = -d.getTimezoneOffset();
  const zona = posun === 0 ? "UTC" : "UTC" + (posun > 0 ? "+" : "-") + (Math.abs(posun) % 60 === 0 ? Math.abs(posun) / 60 : (Math.abs(posun) / 60).toFixed(1));
  return d.getDate() + ". " + (d.getMonth() + 1) + ". " + d.getFullYear() + " " + p(d.getHours()) + ":" + p(d.getMinutes()) + " (" + zona + ")";
}

/**
 * Přepíše systémový mail PocketBase do jazyka příjemce a jednotného vzhledu.
 *
 * ⚠️ MUSÍ bydlet v modulu, ne v main.pb.js: handlery hooků běží v PocketBase
 * izolovaně a NEVIDÍ funkce definované vedle nich v témže souboru. Když se
 * tohle poruší, hook tiše spadne a mail se neodešle VŮBEC — což vypadá jako
 * rozbité SMTP, ne jako chyba v kódu (naraženo 4. 8. 2026).
 *
 * Odkaz z původní zprávy PŘEBÍRÁME, negenerujeme: nese jednorázový token a jeho
 * ruční skládání by duplikovalo kus PocketBase, který se mění mezi verzemi.
 * Když ho nenajdeme, necháme původní zprávu být — mail bez odkazu je horší než
 * mail ve špatném jazyce.
 */
function prepisSystemovyMail(e, klice) {
  try {
    const { t, userLang } = require(`${__hooks}/i18n.js`);
    const lang = userLang(e.record);
    const puvodni = String(e.message.html || "");
    const odkaz = (puvodni.match(/href="([^"]+)"/) || [])[1] || "";
    const kod = klice.kod ? (puvodni.match(/<(?:strong|b)>\s*([A-Za-z0-9]{4,})\s*</) || [])[1] || "" : "";
    // U zprávy s kódem (OTP) je kód JEDINÝ obsah, který dává smysl. Dřív stačilo,
    // aby se v původní zprávě našel jakýkoli odkaz, a mail odešel s textem
    // „Zadejte tento kód" — ale bez kódu, zato s tlačítkem bez popisku.
    if (klice.kod && !kod) return;
    // `bezOdkazu`: zpráva bez odkazu i kódu je v pořádku (upozornění na přihlášení)
    if (!odkaz && !kod && !klice.bezOdkazu) return;

    // Odkaz z PocketBase míří do jeho ADMIN konzole (/_/#/auth/…), která je jen
    // anglicky — český příjemce tak dostal český mail a přistál na anglické
    // stránce (nález ověření 4. 8. 2026). Produkt má vlastní lokalizovanou
    // stránku, takže token přesměrujeme na ni. Token se jen PŘENÁŠÍ, negeneruje.
    const naVlastniStranku = (url) => {
      if (!klice.cesta) return url;
      const m = String(url).match(/\/_\/#\/auth\/[a-z-]+\/([^/?#]+)/);
      if (!m) return url; // neznámý tvar → nechat původní, ať odkaz funguje
      const base = String(url).split("/_/")[0];
      return base + klice.cesta + "?token=" + m[1];
    };
    const cilovyOdkaz = odkaz ? naVlastniStranku(odkaz) : "";

    // Klíč smí přijít i jako { key, params } — texty pozvánky do sebe doplňují
    // jméno organizace a adresu instance.
    const text = (spec) => (spec && spec.key ? t(lang, spec.key, spec.params) : t(lang, spec));

    const info = instanceInfo(e.app, odkaz);

    // Upozornění na přihlášení z nového místa: PocketBase dává čas, IP a prohlížeč
    // do <em>…</em> („2026-10-24 16:42:43.373Z - 172.17.0.1 Mozilla/5.0 …").
    // Rozložíme do kartičky; když tvar nepoznáme, jde celý řádek jako poznámka —
    // raději syrový údaj než žádný.
    let kartaUdalosti = null;
    if (klice.udalost) {
      const em = (puvodni.match(/<em>\s*([\s\S]*?)\s*<\/em>/) || [])[1] || "";
      const cisty = em.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim();
      const m = cisty.match(/^(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)\s+-\s+(\S+)\s*(.*)$/);
      const radky = [];
      if (m) {
        radky.push({ label: text(klice.udalost.kdy), hodnota: formatujCas(m[1]) });
        radky.push({ label: text(klice.udalost.odkud), hodnota: m[2] });
        if (m[3]) radky.push({ label: text(klice.udalost.cim), hodnota: m[3].slice(0, 200) });
      }
      if (radky.length || cisty) kartaUdalosti = { ikona: "🔐", nadpis: text(klice.udalost.nadpis), radky: radky, poznamka: m ? "" : cisty };
    }

    const odstavce = [];
    // volitelný úvodní odstavec s parametry (např. KDO posílá pozvánku)
    if (klice.uvod) odstavce.push(text(klice.uvod));
    odstavce.push(text(klice.body));
    if (kod) odstavce.push(kod);
    if (klice.ignore) odstavce.push(text(klice.ignore));

    const podklad = {
      nadpis: text(klice.heading),
      odstavce: odstavce,
      paticka: patickaRadky(t, lang, info.base, klice.replyTo),
      domov: info.base || WEB,
      org: nazevOrganizace(e.app, info),
    };
    if (kartaUdalosti) podklad.karta = kartaUdalosti;
    // „kam se vrátit" jde do šedé kartičky POD tlačítko (Richard 17. 8. 2026):
    // nad tlačítkem to odvádělo od jediné akce, kterou má příjemce udělat hned.
    if (klice.karta) {
      podklad.karta = {
        ikona: klice.karta.ikona || "",
        nadpis: klice.karta.nadpis ? text(klice.karta.nadpis) : "",
        radky: (klice.karta.radky || [])
          .filter((r) => r && r.hodnota)
          .map((r) => ({ label: text(r.label), hodnota: r.hodnota })),
        poznamka: klice.karta.poznamka ? text(klice.karta.poznamka) : "",
      };
    }
    if (cilovyOdkaz) {
      podklad.tlacitko = { text: text(klice.button), url: cilovyOdkaz };
      podklad.tlacitkoNahrada = t(lang, "mail.linkFallback");
    } else if (klice.tlacitkoCesta && info.base) {
      // zpráva bez tokenu (přihlášení z nového místa): tlačítko na vlastní stránku instance
      podklad.tlacitko = { text: text(klice.button), url: info.base + klice.tlacitkoCesta };
      podklad.tlacitkoNahrada = t(lang, "mail.linkFallback");
    }
    // návrat POD tlačítko: platí i tehdy, když jednorázový odkaz nad ním vyprší
    if (klice.navrat) podklad.odstavcePo = [text(klice.navrat)];
    e.message.subject = predmetOrg(e.app, text(klice.subject), { info: info });
    e.message.html = mailHtml(podklad);
    e.message.text = mailText(podklad);
    // Odpověď na pozvánku má dorazit ZVOUCÍMU, ne do prázdna (Richard 17. 8. 2026):
    // kdo pozvánce nevěří, klikne „Odpovědět" a zeptá se člověka, kterého zná.
    // Odesílatel zůstává noreply@ — měnit From by rozbilo SPF/DKIM domény.
    if (klice.replyTo) e.message.headers = { "Reply-To": klice.replyTo };
  } catch (err) {
    // přepis je vylepšení, ne podmínka — při chybě odejde původní zpráva
    try { e.app.logger().warn("systémový mail: přepis selhal", "error", String(err)); } catch (e2) { /* log je bonus */ }
  }
}

module.exports = { mailHtml, mailText, patickaRadky, prepisSystemovyMail, instanceInfo, predmetOrg, orgProPredmet, nazevOrganizace, WEB, esc };
