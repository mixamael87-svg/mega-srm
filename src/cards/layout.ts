/**
 * Geometry and colours of the card (sample «Картки ніблер», 08.12.2026).
 * Card 100 × 100 mm folded in half; output page 104 × 104 mm (2 mm bleed, no crop marks).
 * Front = lower half, coordinates in mm from the TOP-LEFT of the trim.
 * Back  = upper half turned 180°: coordinates in mm from the top-left of the back panel as it is READ
 *         (its top edge is the fold, its bottom edge is the card's top edge).
 */
export const MM = 72 / 25.4;
export const CARD_MM = 100;
export const BLEED_MM = 2;
export const PAGE_MM = CARD_MM + 2 * BLEED_MM;

/** CMYK 0..1. Total ink of every colour we draw ≤ 250 % (owner, 08.12). Text and barcode 100 % K. */
export const CARD_COLORS = {
  black: [0, 0, 0, 1] as [number, number, number, number],
  /** title on the front — teal of the sample */
  title: [0.773, 0.176, 0.379, 0.023] as [number, number, number, number],
  /** age on the front — pink of the sample */
  age: [0.043, 0.929, 0.427, 0.004] as [number, number, number, number],
};

export const FRONT = {
  /** title in the cloud: centred on cx, baseline of one line at baseline, up to 2 lines */
  title: { cx: 50, baseline: 71.3, width: 40, maxSize: 9, minSize: 6, lines: 2 },
  /** age: right-aligned, baseline */
  age: { right: 93.6, baseline: 60.3, width: 15, size: 15, minSize: 9 },
};

export const BACK = {
  /** body text block: first line = title in bold, then the text */
  text: { x: 5.1, y: 14.0, w: 65.0, h: 32.0 },
  /** title + "арт. NNNN", bold */
  name: { x: 72.1, y: 13.1, w: 22.8, size: 5, minSize: 4, lead: 1.2, lines: 4 },
  /** EAN-13: bars from barsX, 95 modules over barsW; first digit left of the bars */
  barcode: { digitX: 73.1, barsX: 75.0, barsW: 19.9, top: 27.0, barsH: 7.9, guardExtra: 1.1, digitsSize: 6.5 },
  /** conformity mark: under the barcode, right-aligned; its bottom lines up with the text block (y 46) */
  mark: { right: 94.9, y: 39.0, w: 5.5 },
};

/** Body text: largest size in [BACK_MIN_SIZE, BACK_MAX_SIZE] that fits; sample uses 4 pt for full texts. */
export const BACK_MIN_SIZE = 4;
export const BACK_MAX_SIZE = 7;
export const BACK_LEAD = 1.125;
