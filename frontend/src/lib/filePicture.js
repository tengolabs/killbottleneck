// A picture for a file made in the browser (invoice, PDF, Word, PowerPoint): { png: bytes } or { jpg: bytes }, the only
// two formats those libraries can take. Whatever else the browser can show is redrawn as PNG — the organization may have
// its logo in WebP (or an old one in SVG) and it used to be missing from every document without a word (code analysis 6,
// F3-06). Null = the file is made without the picture: it is a bonus, never a reason to fail.
import { zmensiObrazek } from '@/lib/obrazek';

const MAX_EDGE = 1000; // a logo is printed about 5 cm wide; the picture goes into every invoice

export function pngOrJpg(b) {
  if (!b || !b.length) return null;
  if (b[0] === 0x89 && b[1] === 0x50) return { png: b };
  if (b[0] === 0xff && b[1] === 0xd8) return { jpg: b };
  return null;
}

export async function filePicture(url) {
  if (!url) return null;
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const blob = await r.blob();
    const ready = pngOrJpg(new Uint8Array(await blob.arrayBuffer()));
    if (ready) return ready;
    // a vector has no pixels of its own: drawn at the full size, a small one would come out blurred
    const png = await zmensiObrazek(blob, { maxHrana: MAX_EDGE, typ: 'image/png', zvetsit: /svg/.test(blob.type) });
    return pngOrJpg(new Uint8Array(await png.arrayBuffer()));
  } catch { return null; }
}
