// Prezentace jako PPTX (PowerPoint / LibreOffice / Google Slides) — pptxgenjs (MIT), injektované kvůli node testu.
// 16:9 (10 × 5,625 in). Titulní snímek s pruhem v barvě, obsahové snímky: nadpis, odrážky, poznámky řečníka
// (`> řádky` z osnovy), patička název · číslo. Logo organizace (data URL) vpravo nahoře. Písmo Calibri (má každý
// PowerPoint; LibreOffice nahradí Carlito) — text zůstává upravitelný, uživatel si vzhled doladí v PowerPointu.
// AI obrázky (3. 11. 2026): `obrazky` = { '': titulní, '<nadpis>': obsahový } → data URL; rozložení jako PDF (prezentacePdf.js).
import { tmava, vyskaBloku } from './textPdf.js';
import { imageSize, logoBox } from './dokumentDocx.js';

const barvaHex = (b) => String(b || '#2563eb').replace('#', '').toUpperCase();

// The library works the shape of a picture out from the numbers it is given, not from the file. With the frame passed as
// the size of the picture a square logo came out 2.6× as wide and the pictures 14–18 % wider (code analysis 6, F3-02).
function bytesOf(dataUrl) {
  const s = atob(String(dataUrl).split(',')[1] || ''); const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}
// the logo fitted into its frame (as in the PDF: centred in height, to the left or to the right)
function logoIn({ data, bytes }, { x, y, w, h, right = false }) {
  const r = logoBox(bytes, w * 100, h * 100); // in hundredths of an inch
  return { data, x: right ? x + w - r.width / 100 : x, y: y + (h - r.height / 100) / 2, w: r.width / 100, h: r.height / 100 };
}
// a picture over the whole frame, the rest of it cropped
function pictureOver(dataUrl, { x, y, w, h }) {
  const r = imageSize(bytesOf(dataUrl)) || { w, h };
  return { data: dataUrl, x, y, w: r.w / r.h, h: 1, sizing: { type: 'cover', w, h } };
}

// `fit: 'shrink'` starts working only after somebody edits the text in PowerPoint, so the size at which the text fits
// into its box is worked out here, as in the PDF. There is no font to measure with: these are rough widths of Arial
// (in ems), which is wider than Calibri — the text also fits where another font stands in for Calibri.
const em = (c) => (/[ijlftrI.,:;!|'’()[\]/ -]/.test(c) ? 0.3 : /[mwMW@%…—]/.test(c) ? 0.88 : /[A-ZÀ-ÖØ-ÞĀ-Ž]/.test(c) && c !== c.toLowerCase() ? 0.7 : c > '\u2e80' ? 1 : 0.53);
const roughFont = { widthOfTextAtSize: (s, size) => { let w = 0; for (const c of s) w += em(c); return w * size; } };
function fitSize(texts, { w, h, from, min, indent = 0, after = 0, bold = false }) {
  const width = ((w - 0.2) * 72 - indent) / (bold ? 1.08 : 1); const height = (h - 0.1) * 72; // a text box has margins of 0.1 and 0.05 in
  let size = from;
  while (size > min && texts.reduce((a, s) => a + vyskaBloku(s, roughFont, size, width, 1.22) + after, 0) > height) size -= 1;
  return size;
}

export function sestavPrezentaciPptx(PptxGenJS, { osnova, barva = '#2563eb', logoDataUrl = '', lang = 'cs', autor = '', obrazky = {} }) {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9';
  const titul = osnova.titul || (lang === 'en' ? 'Presentation' : 'Prezentace');
  pptx.title = titul;
  if (autor) pptx.author = autor;
  pptx.lang = lang === 'en' ? 'en-US' : 'cs-CZ';
  const AK = barvaHex(barva);
  const naAkcentu = tmava(barva) ? 'FFFFFF' : '222222';
  const TEXT = '222226'; const SEDA = '73737F';
  const logo = logoDataUrl ? { data: logoDataUrl, bytes: bytesOf(logoDataUrl) } : null;

  // titulní snímek
  {
    const s = pptx.addSlide();
    s.background = { color: 'FFFFFF' };
    s.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 3.8, h: 5.625, fill: { color: AK }, line: { color: AK } });
    if (obrazky['']) s.addImage(pictureOver(obrazky[''], { x: 0, y: 0, w: 3.8, h: 5.625 }));
    else {
      s.addShape(pptx.ShapeType.ellipse, { x: 1.2, y: 2.05, w: 1.5, h: 1.5, line: { color: naAkcentu, width: 1.5, transparency: 55 }, fill: { type: 'none' } });
      s.addShape(pptx.ShapeType.ellipse, { x: 1.5, y: 2.35, w: 0.9, h: 0.9, line: { color: naAkcentu, width: 1.5, transparency: 35 }, fill: { type: 'none' } });
      s.addShape(pptx.ShapeType.ellipse, { x: 1.76, y: 2.61, w: 0.38, h: 0.38, fill: { color: naAkcentu, transparency: 20 }, line: { color: naAkcentu, transparency: 20 } });
    }
    s.addText(titul, { x: 4.3, y: 1.3, w: 5.3, h: 1.9, fontFace: 'Calibri', fontSize: fitSize([titul], { w: 5.3, h: 1.9, from: 34, min: 14, bold: true }), bold: true, color: TEXT, valign: 'bottom', fit: 'shrink' });
    if (osnova.podtitul) s.addText(osnova.podtitul, { x: 4.3, y: 3.25, w: 5.3, h: 0.9, fontFace: 'Calibri', fontSize: fitSize([osnova.podtitul], { w: 5.3, h: 0.9, from: 18, min: 10 }), color: SEDA, valign: 'top' });
    if (logo) s.addImage(logoIn(logo, { x: 4.3, y: 4.5, w: 1.6, h: 0.7 }));
  }
  osnova.snimky.forEach((sn, i) => {
    const s = pptx.addSlide();
    s.background = { color: 'FFFFFF' };
    const obr = obrazky[sn.nadpis] || '';
    const panel = obr ? 3.6 : 0; // pravý panel s obrázkem (36 % šířky jako v PDF)
    if (obr) s.addImage(pictureOver(obr, { x: 10 - panel, y: 0.1, w: panel, h: 5.525 }));
    s.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 10, h: 0.1, fill: { color: AK }, line: { color: AK } });
    if (logo) s.addImage(logoIn(logo, { x: 8.3 - panel, y: 0.25, w: 1.3, h: 0.5, right: true }));
    const sirkaNadpisu = (logo ? 7.5 : 8.9) - panel;
    s.addText(sn.nadpis, { x: 0.55, y: 0.3, w: sirkaNadpisu, h: 0.9, fontFace: 'Calibri', fontSize: fitSize([sn.nadpis], { w: sirkaNadpisu, h: 0.9, from: 28, min: 12, bold: true }), bold: true, color: TEXT, valign: 'middle', fit: 'shrink' });
    s.addShape(pptx.ShapeType.rect, { x: 0.55, y: 1.22, w: 0.75, h: 0.045, fill: { color: AK }, line: { color: AK } });
    if (sn.odrazky.length) {
      const velikost = fitSize(sn.odrazky, { w: 8.9 - panel, h: 3.55, from: sn.odrazky.length <= 3 ? 24 : sn.odrazky.length <= 5 ? 20 : 17, min: 10, indent: 18, after: 6 });
      s.addText(sn.odrazky.map((o) => ({ text: o, options: { bullet: { code: '25CF', indent: 18 }, breakLine: true, paraSpaceAfter: 6 } })),
        { x: 0.55, y: 1.45, w: 8.9 - panel, h: 3.55, fontFace: 'Calibri', fontSize: velikost, color: TEXT, valign: 'top', fit: 'shrink' });
    }
    if (sn.poznamky.length) s.addNotes(sn.poznamky.join('\n'));
    s.addText(`${titul}  ·  ${i + 1} / ${osnova.snimky.length}`, { x: 0.55, y: 5.15, w: 8.9 - panel, h: 0.3, fontFace: 'Calibri', fontSize: 9, color: SEDA });
  });
  return pptx;
}
