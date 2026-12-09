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

// ---------- Colourful blocks (morning summary, digest, weekly overview — approved look of 9 Dec 2026) ----------
// The design was approved on mock-ups (kb-barevne-maily/faze0) and is built 1:1 from them.
// ⚠️ Every coloured background sits on a TABLE CELL with `bgcolor` + `background-color`: the Gmail app on
// Android dropped backgrounds on <div> blocks (tiles, chart bars and badges were invisible; checked on a
// real phone on 9 Dec 2026). A <div> here is only for layout (inline-block wrapping 4 → 2×2 on a phone).
// A gradient is only an extra `background-image` on the cell — Gmail/Outlook ignore it and keep the colour.
const TONES = {
  done: { bg: "#dcfce7", fg: "#14532d", bar: "#16a34a" },
  today: { bg: "#ffedd5", fg: "#7c2d12", bar: "#ea580c" },
  overdue: { bg: "#fee2e2", fg: "#7f1d1d", bar: "#dc2626" },
  week: { bg: "#dbeafe", fg: "#1e3a8a", bar: "#2563eb" },
  streak: { bg: "#f3e8ff", fg: "#581c87", bar: "#9333ea" },
  badge: { bg: "#fef9c3", fg: "#713f12", bar: "#ca8a04" },
};
const MOOD_COLOURS = {
  celebrate: ["#be185d", "#7c3aed"], calm: ["#0369a1", "#4f46e5"], busy: ["#c2410c", "#be185d"],
  catchup: ["#047857", "#0369a1"], monday: ["#4f46e5", "#9333ea"], weekly: ["#7c3aed", "#db2777"], digest: ["#0f766e", "#4f46e5"],
};
const QUOTE_BG = "#eef2ff";
const tone = (k) => TONES[k] || TONES.week;

function blockHero(b) {
  const [a, c] = MOOD_COLOURS[b.mood] || MOOD_COLOURS.calm;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${a}" style="margin:0 0 20px;border-radius:12px;background-color:${a};">
    <tr><td bgcolor="${a}" style="padding:20px 22px;border-radius:12px;background-color:${a};background-image:linear-gradient(135deg,${a} 0%,${c} 100%);">
      <div style="font-size:38px;line-height:1;margin:0 0 8px;">${esc(b.emoji)}</div>
      <div style="font-size:23px;line-height:1.25;font-weight:800;color:#ffffff;">${esc(b.title)}</div>
      ${b.sub ? `<div style="margin:6px 0 0;font-size:14px;line-height:1.5;color:#ffffff;opacity:.92;">${esc(b.sub)}</div>` : ""}
    </td></tr></table>`;
}
function blockStats(b) {
  const tile = (s) => {
    const t = tone(s.tone);
    return `<div style="display:inline-block;vertical-align:top;width:116px;margin:0 6px 10px 0;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${t.bg}" style="background-color:${t.bg};border-radius:10px;"><tr>
      <td align="center" bgcolor="${t.bg}" style="padding:12px 10px;text-align:center;background-color:${t.bg};border-radius:10px;">
        <div style="font-size:20px;line-height:1;">${esc(s.emoji)}</div>
        <div style="margin:6px 0 2px;font-size:26px;line-height:1;font-weight:800;color:${t.fg};">${esc(s.value)}</div>
        <div style="font-size:12px;line-height:1.3;font-weight:600;color:${t.fg};">${esc(s.label)}</div>
      </td></tr></table></div>`;
  };
  return `<div style="margin:0 0 12px;font-size:0;">${(b.items || []).map(tile).join("")}</div>`;
}
function blockHeading(text) {
  return `<p style="margin:6px 0 10px;font-size:16px;font-weight:800;color:${BARVA_TEXT};">${esc(text)}</p>`;
}
function blockChart(b) {
  const bars = b.bars || [];
  const max = Math.max(1, ...bars.map((x) => Number(x.value) || 0));
  const best = bars.reduce((m, x, i) => ((Number(x.value) || 0) > (Number(bars[m].value) || 0) ? i : m), 0);
  const H = 84;
  const col = (x, i) => {
    const v = Number(x.value) || 0;
    const isBest = i === best && v > 0;
    const t = isBest ? TONES.badge : tone(b.tone || "done");
    const h = v ? Math.max(6, Math.round((v / max) * H)) : 3;
    const colour = v ? t.bar : "#e5e7eb";
    return `<td valign="bottom" align="center" style="padding:0 3px;">
      <div style="font-size:12px;font-weight:700;color:${BARVA_TEXT};margin:0 0 4px;">${isBest ? "🏆 " : ""}${v}</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td height="${h}" bgcolor="${colour}" style="height:${h}px;font-size:1px;line-height:1px;background-color:${colour};border-radius:6px 6px 0 0;">&nbsp;</td></tr></table>
      <div style="font-size:12px;color:${x.highlight ? BARVA_TEXT : BARVA_SEDA};font-weight:${x.highlight ? 800 : 600};margin:6px 0 0;">${esc(x.label)}</div>
    </td>`;
  };
  return `${b.title ? blockHeading(b.title) : ""}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f9fafb" style="margin:0 0 6px;background-color:#f9fafb;border-radius:10px;">
    <tr><td bgcolor="#f9fafb" style="padding:14px 12px 10px;background-color:#f9fafb;border-radius:10px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="table-layout:fixed;"><tr>${bars.map(col).join("")}</tr></table>
    </td></tr></table>
  ${b.note ? `<p style="margin:0 0 18px;font-size:13px;color:${BARVA_SEDA};">${esc(b.note)}</p>` : ""}`;
}
// emoji bar 🔥🔥🔥⚪⚪ — one cell per unit up to 12, otherwise ten cells
function progressCells(value, max) {
  const cells = max <= 12 ? max : 10;
  const full = Math.max(0, Math.min(cells, Math.round((value / Math.max(1, max)) * cells)));
  return { cells: cells, full: full, pct: Math.round((value / Math.max(1, max)) * 100) };
}
function blockProgress(b) {
  const p = progressCells(Number(b.value) || 0, Number(b.max) || 1);
  const t = tone(b.tone || "streak");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${t.bg}" style="margin:0 0 18px;background-color:${t.bg};border-radius:10px;">
    <tr><td bgcolor="${t.bg}" style="padding:12px 16px;background-color:${t.bg};border-radius:10px;">
      <div style="font-size:14px;font-weight:700;color:${t.fg};margin:0 0 6px;">${esc(b.label)}</div>
      <div style="font-size:18px;letter-spacing:1px;line-height:1.2;">${esc(b.on).repeat(p.full)}${esc(b.off).repeat(p.cells - p.full)} <span style="font-size:14px;font-weight:800;color:${t.fg};letter-spacing:0;">${p.pct} %</span></div>
      ${b.note ? `<div style="font-size:13px;color:${t.fg};margin:6px 0 0;">${esc(b.note)}</div>` : ""}
    </td></tr></table>`;
}
function blockBadges(b) {
  const t = TONES.badge;
  const one = (x) => {
    const bg = x.isNew ? t.bg : "#f3f4f6";
    return `<div style="display:inline-block;vertical-align:top;margin:0 6px 8px 0;"><table role="presentation" cellpadding="0" cellspacing="0" bgcolor="${bg}" style="background-color:${bg};border:1px solid ${x.isNew ? "#fde047" : "#e5e7eb"};border-radius:999px;"><tr><td bgcolor="${bg}" style="padding:7px 12px;background-color:${bg};border-radius:999px;font-size:13px;font-weight:700;color:${x.isNew ? t.fg : BARVA_SEDA};white-space:nowrap;">${esc(x.emoji)} ${esc(x.label)}${x.isNew ? " ✨" : ""}</td></tr></table></div>`;
  };
  return `${b.title ? blockHeading(b.title) : ""}<div style="margin:0 0 14px;font-size:0;">${(b.items || []).map(one).join("")}</div>`;
}
function blockQuote(b) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${QUOTE_BG}" style="margin:0 0 20px;background-color:${QUOTE_BG};border-left:5px solid ${BARVA_HLAVNI};border-radius:8px;">
    <tr><td bgcolor="${QUOTE_BG}" style="padding:14px 16px;background-color:${QUOTE_BG};">
      ${b.title ? `<div style="font-size:13px;font-weight:800;color:${BARVA_HLAVNI};margin:0 0 6px;">${esc(b.title)}</div>` : ""}
      ${(b.paragraphs || []).map((p) => `<p style="margin:0 0 8px;font-size:15px;line-height:1.6;color:${BARVA_TEXT};">${odkazuj(esc(p))}</p>`).join("")}
    </td></tr></table>`;
}
function blockSections(b) {
  return (b.items || []).map((s) => {
    const t = tone(s.tone);
    const rows = (s.items || []).map((i) => `<tr><td style="padding:7px 0;border-top:1px solid #f1f5f9;font-size:14px;line-height:1.45;color:${BARVA_TEXT};">
        ${esc(i.text)}${i.meta ? ` <span style="color:${BARVA_SEDA};font-size:13px;">· ${esc(i.meta)}</span>` : ""}${i.bar ? `<div style="margin:3px 0 0;font-size:11px;letter-spacing:0;line-height:1.2;">${esc(i.bar)}</div>` : ""}${i.url ? ` <a href="${esc(i.url)}" style="color:${BARVA_HLAVNI};font-size:13px;font-weight:600;white-space:nowrap;text-decoration:none;">${esc(i.urlText || "→")}</a>` : ""}
      </td></tr>`).join("");
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="margin:0 0 14px;border-left:5px solid ${t.bar};background-color:#ffffff;border-radius:6px;">
      <tr><td style="padding:2px 0 2px 14px;">
        ${s.title ? `<div style="font-size:14px;font-weight:800;color:${t.fg};margin:6px 0 4px;">${esc(s.title)} <span style="display:inline-block;background-color:${t.bg};color:${t.fg};border-radius:999px;padding:1px 8px;font-size:12px;">${esc(s.count != null ? s.count : (s.items || []).length)}</span></div>` : ""}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>
      </td></tr></table>`;
  }).join("");
}
function blockButton(b) {
  if (!b.url) return "";
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:14px 0 20px;">
    <tr><td bgcolor="${BARVA_HLAVNI}" style="border-radius:10px;background-color:${BARVA_HLAVNI};">
      <a href="${esc(b.url)}" style="display:inline-block;padding:13px 26px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;">${esc(b.text)}</a>
    </td></tr></table>`;
}
const BLOCKS = { hero: blockHero, stats: blockStats, heading: (b) => blockHeading(b.text), chart: blockChart,
  progress: blockProgress, badges: blockBadges, quote: blockQuote, sections: blockSections, button: blockButton };
function renderBlocks(list) {
  return (list || []).map((b) => (b && BLOCKS[b.type] ? BLOCKS[b.type](b) : "")).join("\n");
}
// plain-text twin of the blocks (the same order, no colours)
function blocksText(list) {
  const out = [];
  for (const b of list || []) {
    if (!b) continue;
    if (b.type === "hero") out.push(`${b.emoji ? b.emoji + " " : ""}${b.title}`, b.sub || "", "");
    else if (b.type === "quote") { if (b.title) out.push(b.title); out.push(...(b.paragraphs || []), ""); }
    else if (b.type === "stats") out.push((b.items || []).map((s) => `${s.emoji} ${s.label}: ${s.value}`).join(" · "), "");
    else if (b.type === "progress") { const p = progressCells(Number(b.value) || 0, Number(b.max) || 1); out.push(b.label, String(b.on).repeat(p.full) + String(b.off).repeat(p.cells - p.full) + ` ${p.pct} %`, b.note || "", ""); }
    else if (b.type === "chart") { if (b.title) out.push(b.title); out.push((b.bars || []).map((x) => `${x.label} ${Number(x.value) || 0}`).join(" · "), b.note || "", ""); }
    else if (b.type === "badges") { if (b.title) out.push(b.title); out.push((b.items || []).map((x) => `${x.emoji} ${x.label}`).join(" · "), ""); }
    else if (b.type === "heading") out.push(b.text);
    else if (b.type === "sections") {
      for (const s of b.items || []) {
        if (s.title) out.push(`${s.title} (${s.count != null ? s.count : (s.items || []).length})`);
        for (const i of s.items || []) out.push(`• ${i.text}${i.meta ? " · " + i.meta : ""}${i.url ? " — " + i.url : ""}`);
        out.push("");
      }
    } else if (b.type === "button" && b.url) out.push(`${b.text}: ${b.url}`, "");
  }
  return out;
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
 *   blocks     – optional list of colourful blocks (renderBlocks); when present they replace the heading,
 *                paragraphs, button and card, the mail asks to stay light (color-scheme) — the colourful
 *                morning summary, digest and weekly overview. Without it the output is byte-identical
 *                to the classic mail (tests/mail-bloky.js holds a snapshot).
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
  const sBloky = Array.isArray(o.blocks);
  // the colourful mails are designed for light mode only (Richard 9 Dec 2026): ask the clients that listen
  const hlava = sBloky
    ? `<html style="color-scheme:light only;"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"></head><body style="margin:0;padding:0;background:${BARVA_POZADI};">`
    : `<html><body style="margin:0;padding:0;background:${BARVA_POZADI};">`;
  const telo = sBloky
    ? `<tr><td style="padding:24px 28px 8px;">
        ${renderBlocks(o.blocks)}
      </td></tr>`
    : `<tr><td style="padding:28px;">
        <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:${BARVA_TEXT};">${esc(o.nadpis || "")}</h1>
        ${odstavce}
        ${tlacitko}
        ${karta}
        ${odstavcePo}
      </td></tr>`;

  return `<!doctype html>
${hlava}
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
      ${telo}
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
  if (Array.isArray(o.blocks)) {
    casti.push(...blocksText(o.blocks));
    for (const t of (o.paticka || [])) casti.push(String(t).replace(/<[^>]+>/g, ""));
    return casti.join("\n");
  }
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

module.exports = { mailHtml, mailText, renderBlocks, blocksText, progressCells, TONES, MOOD_COLOURS, patickaRadky, prepisSystemovyMail, instanceInfo, predmetOrg, orgProPredmet, nazevOrganizace, WEB, esc };
