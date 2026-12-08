import { readFile } from 'node:fs/promises';
import path from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import {
  PDFDocument, PDFName, cmyk, type PDFFont, type PDFPage, type PDFEmbeddedPage,
  pushGraphicsState, popGraphicsState, setGraphicsState, concatTransformationMatrix, rectangle, clip, endPath,
  setFillingCmykColor, drawObject, PDFRawStream, type PDFRef,
} from 'pdf-lib';
import { ean13Modules } from '../labels/renderLabelsPdf';
import {
  BACK, BACK_LEAD, BACK_MAX_SIZE, BACK_MIN_SIZE, BLEED_MM, CARD_COLORS, CARD_MM, FRONT, MM, PAGE_MM,
} from './layout';

export type CardContent = { sku: string | null; title: string; age: string; text: string; barcode: string; showMark: boolean };

const C = CARD_MM * MM;
const B = BLEED_MM * MM;
const P = PAGE_MM * MM;

const ASSETS = path.join(process.cwd(), 'assets');
type FontBytes = { regular: Buffer; bold: Buffer; titleFont: Buffer; ageFont: Buffer; digits: Buffer; mark: Buffer };
let bytes: Promise<FontBytes> | undefined;
const loadBytes = () =>
  (bytes ??= Promise.all(
    ['fonts/Carlito-Regular.ttf', 'fonts/Carlito-Bold.ttf', 'fonts/PTSansNarrow-Bold.ttf', 'fonts/PTSans-Bold.ttf', 'fonts/Arimo-Bold.ttf', 'cards/conformity-mark-mask.bin']
      .map(f => readFile(path.join(ASSETS, f))),
  ).then(([regular, bold, titleFont, ageFont, digits, mark]) => ({ regular: regular!, bold: bold!, titleFont: titleFont!, ageFont: ageFont!, digits: digits!, mark: mark! })));

type Fonts = { regular: PDFFont; bold: PDFFont; titleFont: PDFFont; ageFont: PDFFont; digits: PDFFont };
/** Conformity mark as a 1-bit stencil (338 × 430, row-packed, 0 = paint): painted in 100 % K, no RGB image. */
const MARK_PX = { w: 338, h: 430 };
type Mark = { ref: PDFRef; width: number; height: number };
function embedMark(doc: PDFDocument, bits: Buffer): Mark {
  const dict = doc.context.obj({ Type: 'XObject', Subtype: 'Image', Width: MARK_PX.w, Height: MARK_PX.h, ImageMask: true, BitsPerComponent: 1 });
  return { ref: doc.context.register(PDFRawStream.of(dict, new Uint8Array(bits))), width: MARK_PX.w, height: MARK_PX.h };
}
async function embedFonts(doc: PDFDocument): Promise<Fonts & { mark: Mark }> {
  doc.registerFontkit(fontkit);
  const b = await loadBytes();
  const [regular, bold, titleFont, ageFont, digits] = await Promise.all(
    // full fonts: pdf-lib subsetting drops Carlito / Arimo glyph outlines (seen 08.12)
    [b.regular, b.bold, b.titleFont, b.ageFont, b.digits].map(f => doc.embedFont(f)),
  );
  return { regular: regular!, bold: bold!, titleFont: titleFont!, ageFont: ageFont!, digits: digits!, mark: embedMark(doc, b.mark) };
}

// ---------- template ----------
/** Page keys that carry editor data, not artwork (Illustrator keeps ~14 MB of AIPrivateData in /PieceInfo). */
const PRIVATE_KEYS = ['PieceInfo', 'Metadata', 'LastModified', 'Thumb'];
function stripPage(page: PDFPage) {
  for (const k of PRIVATE_KEYS) page.node.delete(PDFName.of(k));
}
/** Template bytes without editor-private data: only page 1 and the objects it really uses. */
export async function stripTemplate(bytes: Uint8Array): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes, { updateMetadata: false });
  stripPage(src.getPage(0));
  const out = await PDFDocument.create({ updateMetadata: false });
  const [page] = await out.copyPages(src, [0]);
  out.addPage(page!);
  return out.save();
}

// ---------- text layout ----------
/** Width at 1 pt, cached per font (fontkit layout is slow and wrapping is retried for many sizes). */
const widthCache = new WeakMap<PDFFont, Map<string, number>>();
function unitWidth(font: PDFFont, s: string): number {
  let m = widthCache.get(font);
  if (!m) widthCache.set(font, (m = new Map()));
  let w = m.get(s);
  if (w === undefined) m.set(s, (w = font.widthOfTextAtSize(s, 1)));
  return w;
}
/** Greedy word wrap of one paragraph; a word wider than the line is split by characters. */
function wrapParagraph(par: string, font: PDFFont, size: number, width: number): string[] {
  const words = par.split(/[ \t]+/).filter(Boolean); // a no-break space (U+00A0) keeps «25 °C» together
  const space = unitWidth(font, ' ');
  const wordsW = (s: string) => s.split(' ').reduce((a, w, i) => a + unitWidth(font, w) + (i ? space : 0), 0);
  const fits = (s: string) => wordsW(s) * size <= width;
  const lines: string[] = [];
  let line = '';
  for (let w of words) {
    const cand = line ? `${line} ${w}` : w;
    if (fits(cand)) { line = cand; continue; }
    if (line) lines.push(line);
    while (!fits(w)) {
      let i = w.length - 1;
      while (i > 1 && !fits(w.slice(0, i))) i--;
      lines.push(w.slice(0, i));
      w = w.slice(i);
    }
    line = w;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}
export function wrapText(text: string, font: PDFFont, size: number, width: number): string[] {
  return text.split('\n').flatMap(p => wrapParagraph(p, font, size, width));
}

type BackText = { size: number; title: string[]; body: string[]; fits: boolean };
/** Body block on the back: bold title line(s) then the text, largest size that fits. */
function layoutBack(c: CardContent, f: Fonts): BackText {
  const w = BACK.text.w * MM, h = BACK.text.h * MM;
  let last: BackText | null = null;
  for (let size = BACK_MAX_SIZE; size >= BACK_MIN_SIZE - 1e-9; size -= 0.25) {
    const title = c.title.trim() ? wrapText(c.title.trim(), f.bold, size, w) : [];
    const body = c.text.trim() ? wrapText(c.text.trim(), f.regular, size, w) : [];
    const height = (title.length + body.length) * size * BACK_LEAD;
    last = { size, title, body, fits: height <= h + 1e-6 };
    if (last.fits) return last;
  }
  return last!;
}

let measureFonts: Promise<Fonts> | undefined;
/** Does the back text fit at ≥ BACK_MIN_SIZE? (the template does not affect the text zones) */
export async function cardFits(_template: Uint8Array, card: CardContent): Promise<boolean> {
  measureFonts ??= PDFDocument.create().then(embedFonts);
  return layoutBack(card, await measureFonts).fits;
}

// ---------- drawing ----------
const color = (c: [number, number, number, number]) => cmyk(...c);
const BLACK = color(CARD_COLORS.black);

/** Front: mm from the top-left of the trim → page points. */
const fx = (x: number) => B + x * MM;
const fy = (y: number) => B + (CARD_MM - y) * MM;

function drawFront(page: PDFPage, c: CardContent, f: Fonts) {
  const t = FRONT.title;
  const title = c.title.trim();
  if (title) {
    let size = t.maxSize, lines = wrapText(title, f.titleFont, size, t.width * MM);
    while ((lines.length > t.lines) && size > t.minSize) { size -= 0.25; lines = wrapText(title, f.titleFont, size, t.width * MM); }
    lines = lines.slice(0, t.lines);
    const lead = size * 1.1 / MM;
    lines.forEach((line, i) => {
      const base = t.baseline + (i - (lines.length - 1) / 2) * lead;
      const w = f.titleFont.widthOfTextAtSize(line, size);
      page.drawText(line, { x: fx(t.cx) - w / 2, y: fy(base), size, font: f.titleFont, color: color(CARD_COLORS.title) });
    });
  }
  const a = FRONT.age;
  const age = c.age.trim();
  if (age) {
    let size = a.size;
    while (f.ageFont.widthOfTextAtSize(age, size) > a.width * MM && size > a.minSize) size -= 0.5;
    const w = f.ageFont.widthOfTextAtSize(age, size);
    page.drawText(age, { x: fx(a.right) - w, y: fy(a.baseline), size, font: f.ageFont, color: color(CARD_COLORS.age) });
  }
}

/** Back, drawn in a frame turned 180°: local (u, v) in pt, origin bottom-left of the panel as read. */
const bu = (x: number) => x * MM;
const bv = (y: number) => (CARD_MM / 2 - y) * MM;

function drawBack(page: PDFPage, c: CardContent, f: Fonts & { mark: Mark }, overprint: PDFName) {
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(-1, 0, 0, -1, B + C, B + C), setGraphicsState(overprint));

  // body text
  const lay = layoutBack(c, f);
  const lead = lay.size * BACK_LEAD;
  const maxLines = Math.floor((BACK.text.h * MM) / lead + 1e-6);
  const asc = lay.size * 0.78;
  let y = bv(BACK.text.y) - asc;
  const lines = [...lay.title.map(s => ({ s, font: f.bold })), ...lay.body.map(s => ({ s, font: f.regular }))].slice(0, maxLines);
  for (const l of lines) {
    if (l.s) page.drawText(l.s, { x: bu(BACK.text.x), y, size: lay.size, font: l.font, color: BLACK });
    y -= lead;
  }

  // title + "арт. NNNN" on the right
  const n = BACK.name;
  const nameW = n.w * MM; // the mark sits under the barcode, so the name gets the whole column
  // the «арт.» line is never dropped: the title gets at most the remaining lines (smaller size, then an ellipsis)
  const maxTitle = n.lines - (c.sku ? 1 : 0);
  const title = c.title.trim();
  let nsize = n.size;
  let tl = title ? wrapText(title, f.bold, nsize, nameW) : [];
  while (tl.length > maxTitle && nsize > n.minSize) { nsize -= 0.25; tl = wrapText(title, f.bold, nsize, nameW); }
  if (tl.length > maxTitle) { tl = tl.slice(0, maxTitle); tl[maxTitle - 1] = `${tl[maxTitle - 1]!.replace(/\s*\S$/, '')}…`; }
  const nameLines = [...tl, ...(c.sku ? [`арт. ${c.sku}`] : [])];
  let ny = bv(n.y) - nsize * 0.78;
  for (const l of nameLines) { page.drawText(l, { x: bu(n.x), y: ny, size: nsize, font: f.bold, color: BLACK }); ny -= nsize * n.lead; }

  // conformity mark
  if (c.showMark) {
    const m = BACK.mark;
    const w = m.w * MM, h = (w * f.mark.height) / f.mark.width;
    const name = page.node.newXObject('Mark', f.mark.ref);
    page.pushOperators(pushGraphicsState(), setFillingCmykColor(...CARD_COLORS.black), concatTransformationMatrix(w, 0, 0, h, bu(m.right) - w, bv(m.y) - h), drawObject(name), popGraphicsState());
  }

  // EAN-13
  if (c.barcode) drawBarcode(page, c.barcode, f.digits);

  page.pushOperators(popGraphicsState());
}

function drawBarcode(page: PDFPage, code: string, digits: PDFFont) {
  const bc = BACK.barcode;
  const mods = ean13Modules(code);
  const mw = (bc.barsW / 95) * MM;
  const guard = (i: number) => i < 3 || (i >= 45 && i < 50) || i >= 92;
  const top = bv(bc.top);
  for (let i = 0; i < 95; ) {
    if (mods[i] !== '1') { i++; continue; }
    let j = i;
    while (j < 95 && mods[j] === '1' && guard(j) === guard(i)) j++;
    const h = (bc.barsH + (guard(i) ? bc.guardExtra : 0)) * MM;
    page.drawRectangle({ x: bu(bc.barsX) + i * mw, y: top - h, width: (j - i) * mw, height: h, color: BLACK });
    i = j;
  }
  const size = bc.digitsSize;
  const base = top - bc.barsH * MM - size * 0.85;
  const put = (s: string, centre: number) => page.drawText(s, { x: centre - digits.widthOfTextAtSize(s, size) / 2, y: base, size, font: digits, color: BLACK });
  put(code[0]!, bu(bc.digitX) + digits.widthOfTextAtSize(code[0]!, size) / 2);
  put(code.slice(1, 7), bu(bc.barsX) + 24 * mw);
  put(code.slice(7), bu(bc.barsX) + 71 * mw);
}

/** Template page with the bleed: from the template if it has ≥ 2 mm, otherwise mirrored edges. */
function drawTemplate(page: PDFPage, tpl: { emb: PDFEmbeddedPage; mirrored: boolean; scale: number }) {
  const s = tpl.scale;
  if (!tpl.mirrored) { page.drawPage(tpl.emb, { x: 0, y: 0, xScale: s, yScale: s }); return; }
  page.drawPage(tpl.emb, { x: B, y: B, xScale: s, yScale: s });
  const E = B + C;
  // mirror across the trim line: across x = B the origin stays at B; across x = E it moves to 2E − B
  const R = 2 * E - B;
  // [clip x, y, w, h, draw x, y, xScale sign, yScale sign]
  const parts: [number, number, number, number, number, number, number, number][] = [
    [0, B, B, C, B, B, -1, 1], [E, B, B, C, R, B, -1, 1],
    [B, 0, C, B, B, B, 1, -1], [B, E, C, B, B, R, 1, -1],
    [0, 0, B, B, B, B, -1, -1], [E, 0, B, B, R, B, -1, -1],
    [0, E, B, B, B, R, -1, -1], [E, E, B, B, R, R, -1, -1],
  ];
  for (const [cx, cy, cw, ch, x, y, sx, sy] of parts) {
    page.pushOperators(pushGraphicsState(), rectangle(cx, cy, cw, ch), clip(), endPath());
    page.drawPage(tpl.emb, { x, y, xScale: sx * s, yScale: sy * s });
    page.pushOperators(popGraphicsState());
  }
}

/** One page per card: template + variable data; `fits[i]` = back text fits at ≥ 4 pt. */
export async function renderCardsPdf(template: Uint8Array, cards: CardContent[]): Promise<{ pdf: Buffer; fits: boolean[] }> {
  const src = await PDFDocument.load(template);
  const sp = src.getPage(0);
  stripPage(sp); // embedPage copies the whole page node; private data would ride along into every card PDF
  const trim = sp.getTrimBox(), bleed = sp.getBleedBox();
  const scale = C / trim.width;
  const eps = 0.01;
  const hasBleed = trim.x - bleed.x >= B / scale - eps && trim.y - bleed.y >= B / scale - eps
    && bleed.x + bleed.width - (trim.x + trim.width) >= B / scale - eps && bleed.y + bleed.height - (trim.y + trim.height) >= B / scale - eps;
  const pad = hasBleed ? B / scale : 0;

  const doc = await PDFDocument.create();
  doc.setTitle(cards.length === 1 ? `Картка ${cards[0]!.sku ?? cards[0]!.title}` : `Картки (${cards.length} шт)`);
  doc.setProducer('MEGA SRM');
  const f = await embedFonts(doc);
  const emb = await doc.embedPage(sp, { left: trim.x - pad, bottom: trim.y - pad, right: trim.x + trim.width + pad, top: trim.y + trim.height + pad });
  const gs = doc.context.register(doc.context.obj({ Type: 'ExtGState', OP: true, op: true, OPM: 1 }));

  const fits: boolean[] = [];
  for (const c of cards) {
    const page = doc.addPage([P, P]);
    page.setTrimBox(B, B, C, C);
    page.setBleedBox(0, 0, P, P);
    drawTemplate(page, { emb, mirrored: !hasBleed, scale });
    drawFront(page, c, f);
    drawBack(page, c, f, page.node.newExtGState('GSop', gs));
    fits.push(layoutBack(c, f).fits);
  }
  return { pdf: Buffer.from(await doc.save()), fits };
}
