import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PDFDocument, PDFName, PDFRawStream, cmyk } from 'pdf-lib';
import { randomBytes } from 'node:crypto';
import { cardFits, renderCardsPdf, wrapText, type CardContent } from '../../src/cards/renderCardPdf';
import { BACK_MIN_SIZE, CARD_COLORS, MM } from '../../src/cards/layout';

const CARD = 100 * MM; // 283.465
const PAGE = 104 * MM; // 294.803
const B = 2 * MM; // 5.669

/** Blank template like the designer's: 100 × 100 mm, no bleed, optionally filled with one CMYK colour. */
async function template(opts: { fill?: boolean; bleedMm?: number; pages?: number } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const bleed = (opts.bleedMm ?? 0) * MM;
  for (let i = 0; i < (opts.pages ?? 1); i++) {
    const p = doc.addPage([CARD + 2 * bleed, CARD + 2 * bleed]);
    // a real template always has content; white unless a solid fill is asked for
    p.drawRectangle({ x: 0, y: 0, width: p.getWidth(), height: p.getHeight(), color: opts.fill ? cmyk(0.6, 0, 0.2, 0) : cmyk(0, 0, 0, 0) });
    if (bleed) { p.setTrimBox(bleed, bleed, CARD, CARD); p.setBleedBox(0, 0, CARD + 2 * bleed, CARD + 2 * bleed); }
  }
  return doc.save();
}

const full = readFileSync(new URL('../fixtures/labels/0205.txt', import.meta.url), 'utf8').trim();
const card = (over: Partial<CardContent> = {}): CardContent => ({
  sku: '0001', title: 'Ніблер', age: '6м+', text: 'Призначення: для безпечного знайомства малюка з новими продуктами.',
  barcode: '4826077000011', showMark: false, ...over,
});
const box = (b: { x: number; y: number; width: number; height: number }) => [b.x, b.y, b.x + b.width, b.y + b.height].map(v => +v.toFixed(3));

describe('renderCardsPdf', () => {
  it('no-bleed template → 104 mm page, trim 100 mm inset by 2 mm, bleed = media', async () => {
    const { pdf } = await renderCardsPdf(await template(), [card()]);
    const p = (await PDFDocument.load(pdf)).getPage(0);
    expect(p.getWidth()).toBeCloseTo(PAGE, 2);
    expect(p.getHeight()).toBeCloseTo(PAGE, 2);
    expect(box(p.getTrimBox())).toEqual([B, B, B + CARD, B + CARD].map(v => +v.toFixed(3)));
    expect(box(p.getBleedBox())).toEqual([0, 0, PAGE, PAGE].map(v => +v.toFixed(3)));
  });

  it('a template with 3 mm bleed still gives a 104 mm page with the same trim box', async () => {
    const { pdf } = await renderCardsPdf(await template({ bleedMm: 3 }), [card()]);
    const p = (await PDFDocument.load(pdf)).getPage(0);
    expect(p.getWidth()).toBeCloseTo(PAGE, 2);
    expect(box(p.getTrimBox())).toEqual([B, B, B + CARD, B + CARD].map(v => +v.toFixed(3)));
  });

  it('one page per card', async () => {
    const { pdf, fits } = await renderCardsPdf(await template(), [card(), card({ sku: '0002' }), card({ sku: '0009' })]);
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(3);
    expect(fits).toEqual([true, true, true]);
  });

  it('embeds Carlito, draws in CMYK only and sets overprint for black', async () => {
    const { pdf } = await renderCardsPdf(await template(), [card({ showMark: true })]);
    const s = Buffer.from(await PDFDocument.load(pdf).then(d => d.save({ useObjectStreams: false }))).toString('latin1');
    expect(s).toMatch(/\/FontName \/Carlito-Regular/); // pdf-lib names subsets "Carlito-Regular-1234"
    expect(s).toMatch(/\/OP true/);
    expect(s).toMatch(/\/OPM 1/);
    expect(s).not.toMatch(/\/DeviceRGB/);
  });

  it('all colours we draw are CMYK with total ink ≤ 250 %', () => {
    for (const c of Object.values(CARD_COLORS)) {
      expect(c).toHaveLength(4);
      expect(c.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(2.5);
    }
    expect(CARD_COLORS.black).toEqual([0, 0, 0, 1]);
  });

  it('a short text fits; a very long one does not, but the PDF is still made', async () => {
    const t = await template();
    expect(await cardFits(t, card())).toBe(true);
    expect(await cardFits(t, card({ text: full }))).toBe(true);
    const long = card({ text: `${full}\n${full}\n${full}\n${full}` });
    expect(await cardFits(t, long)).toBe(false);
    const { pdf, fits } = await renderCardsPdf(t, [long]);
    expect(fits).toEqual([false]);
    expect(pdf.length).toBeGreaterThan(1000);
    expect(BACK_MIN_SIZE).toBe(4);
  });

  it('the universal card (no sku, no barcode, no age) renders', async () => {
    const { pdf } = await renderCardsPdf(await template(), [card({ sku: null, barcode: '', age: '', title: 'Універсальна' })]);
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
  });

  it('mirrored bleed: no white pixels in the 2 mm bleed of a solid template', async (ctx) => {
    try { execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' }); } catch { ctx.skip(); }
    const { pdf } = await renderCardsPdf(await template({ fill: true }), [card({ text: '', title: '', age: '', barcode: '', sku: null })]);
    const dir = mkdtempSync(path.join(tmpdir(), 'card-'));
    writeFileSync(path.join(dir, 'c.pdf'), pdf);
    execFileSync('pdftoppm', ['-r', '100', '-gray', '-cropbox', path.join(dir, 'c.pdf'), path.join(dir, 'p')]);
    // PGM (P5): find the header end, then pixels
    const raw = readFileSync(path.join(dir, 'p-1.pgm'));
    const header = raw.toString('latin1', 0, 40).match(/^P5\s+(\d+)\s+(\d+)\s+255\s/)!;
    const [w, h] = [Number(header[1]), Number(header[2])];
    const px = raw.subarray(header[0].length);
    const strip = Math.floor((2 / 104) * w) - 1;
    let white = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (x < strip || x >= w - strip || y < strip || y >= h - strip) if (px[y * w + x]! > 250) white++;
    }
    expect(white).toBe(0);
  });

  it('back text is really drawn (glyph outlines present, not just the text layer)', async (ctx) => {
    try { execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' }); } catch { ctx.skip(); }
    const { pdf } = await renderCardsPdf(await template(), [card({ text: full, age: '', barcode: '', sku: null, title: 'Пляшка' })]);
    const dir = mkdtempSync(path.join(tmpdir(), 'card-'));
    writeFileSync(path.join(dir, 'c.pdf'), pdf);
    execFileSync('pdftoppm', ['-r', '150', '-gray', '-cropbox', path.join(dir, 'c.pdf'), path.join(dir, 'p')]);
    const raw = readFileSync(path.join(dir, 'p-1.pgm'));
    const header = raw.toString('latin1', 0, 40).match(/^P5\s+(\d+)\s+(\d+)\s+255\s/)!;
    const [w] = [Number(header[1])];
    const px = raw.subarray(header[0].length);
    const k = w / 104; // px per mm
    // back text zone on the page (turned 180°): page x = 2 + 100 − (x + w), page y from top = 2 + 50 − (y + h)
    const x0 = Math.round((2 + 100 - (5.1 + 65)) * k), x1 = Math.round((2 + 100 - 5.1) * k);
    const y0 = Math.round((2 + 50 - (14 + 32)) * k), y1 = Math.round((2 + 50 - 14) * k);
    let dark = 0, all = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { all++; if (px[y * w + x]! < 128) dark++; }
    expect(dark / all).toBeGreaterThan(0.04);
  });

  it('drops Illustrator private data of the template (output stays small)', async () => {
    const doc = await PDFDocument.load(await template());
    const junk = PDFRawStream.of(doc.context.obj({}), new Uint8Array(randomBytes(3_000_000))); // like AIPrivateData
    const page = doc.getPage(0);
    page.node.set(PDFName.of('PieceInfo'), doc.context.obj({ Illustrator: doc.context.obj({ Private: doc.context.register(junk) }) }));
    const bloated = await doc.save();
    expect(bloated.length).toBeGreaterThan(1_000_000);
    const { pdf } = await renderCardsPdf(bloated, [card()]);
    expect(pdf.length).toBeLessThan(bloated.length / 2);
    expect(Buffer.from(pdf).toString('latin1')).not.toMatch(/PieceInfo/);
  });

  it('always keeps the «арт.» line, even with a long title next to the conformity mark', async (ctx) => {
    try { execFileSync('pdftotext', ['-v'], { stdio: 'ignore' }); } catch { ctx.skip(); }
    const { pdf } = await renderCardsPdf(await template(), [card({ sku: '0422', title: 'Прорізувач силіконовий «Фрукти» без футляра', showMark: true, barcode: '4826077004224' })]);
    const dir = mkdtempSync(path.join(tmpdir(), 'card-'));
    writeFileSync(path.join(dir, 'c.pdf'), pdf);
    const text = execFileSync('pdftotext', [path.join(dir, 'c.pdf'), '-'], { encoding: 'utf8' });
    // the back is turned 180°, so pdftotext reads it reversed: look for the digits and the word in either order
    expect(text.replace(/\s+/g, '')).toMatch(/арт\.0422|2240\.тра/);
  });

  it('a no-break space keeps a number with its unit on one line', async () => {
    const doc = await PDFDocument.create();
    doc.registerFontkit((await import('@pdf-lib/fontkit')).default);
    const font = await doc.embedFont(readFileSync(new URL('../../assets/fonts/Carlito-Regular.ttf', import.meta.url)));
    const text = 'від +5\u00a0°C до +25\u00a0°C у сухому місці, від +5\u00a0°C до +25\u00a0°C';
    for (const width of [40, 60, 80, 100]) {
      const lines = wrapText(text, font, 8, width);
      expect(lines.some(l => /^°C/.test(l))).toBe(false);
    }
  });
});
