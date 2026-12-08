import { HttpError } from '../http/errors';
import { ean13FromSku, isValidEan13 } from './barcode';

/** 4-digit sku; empty → null (the universal card). */
export function normCardSku(sku: string | null | undefined): string | null {
  const s = (sku ?? '').trim();
  if (!s) return null;
  if (!/^\d{4}$/.test(s)) throw new HttpError(400, 'Артикул — 4 цифри');
  return s;
}

/** undefined/null → from the sku ('' without a sku); '' → no barcode; otherwise a valid EAN-13. */
export function normCardBarcode(barcode: string | null | undefined, sku: string | null): string {
  if (barcode === undefined || barcode === null) return sku ? ean13FromSku(sku) : '';
  const b = barcode.trim();
  if (b && !isValidEan13(b)) throw new HttpError(400, 'Невірний штрихкод');
  return b;
}

/** "6+", "6", "6м +" → "6м+"; years ("3р+") kept; empty → "". */
export function normAge(age: string | undefined): string {
  const a = (age ?? '').replace(/\s+/g, '');
  if (!a) return '';
  const m = /^(\d+)(м|р)?\+?$/i.exec(a);
  if (!m) return a;
  return `${m[1]}${(m[2] ?? 'м').toLowerCase()}+`;
}

const isPosInt = (n: number) => Number.isInteger(n) && n > 0;

/** Signed balance change of a receipt (IN) or a write-off (OUT). */
export function moveDelta(kind: 'IN' | 'OUT', qty: number): number {
  if (!isPosInt(qty)) throw new HttpError(400, 'Кількість — ціле число більше 0');
  return kind === 'IN' ? qty : -qty;
}

/** Adjustment to a counted fact: fact − current. */
export function adjustDelta(current: number, fact: number): number {
  if (!Number.isInteger(fact) || fact < 0) throw new HttpError(400, 'Факт — ціле число від 0');
  return fact - current;
}

/** YYYY-MM-DD of `now` in Europe/Kyiv. */
export function kyivToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
