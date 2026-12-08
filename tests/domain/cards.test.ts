import { describe, it, expect } from 'vitest';
import { adjustDelta, kyivToday, moveDelta, normAge, normCardBarcode, normCardSku } from '../../src/domain/cards';
import { HttpError } from '../../src/http/errors';

const status = (fn: () => unknown) => {
  try { fn(); } catch (e) { return e instanceof HttpError ? e.status : -1; }
  return 0;
};

describe('normCardSku', () => {
  it('trims a 4-digit sku, empty → null, otherwise 400', () => {
    expect(normCardSku(' 0001 ')).toBe('0001');
    expect(normCardSku('')).toBeNull();
    expect(normCardSku(null)).toBeNull();
    expect(status(() => normCardSku('12'))).toBe(400);
  });
});

describe('normCardBarcode', () => {
  it('defaults from the sku, empty means none, validates a manual code', () => {
    expect(normCardBarcode(undefined, '0001')).toBe('4826077000011');
    expect(normCardBarcode(null, null)).toBe('');
    expect(normCardBarcode('', '0001')).toBe('');
    expect(normCardBarcode(' 4826077000011 ', '0002')).toBe('4826077000011');
    expect(status(() => normCardBarcode('4826077000012', '0001'))).toBe(400);
  });
});

describe('normAge', () => {
  it('normalises months and keeps years', () => {
    expect(normAge('6+')).toBe('6м+');
    expect(normAge('6')).toBe('6м+');
    expect(normAge('0м +')).toBe('0м+');
    expect(normAge('12+')).toBe('12м+');
    expect(normAge('3р+')).toBe('3р+');
    expect(normAge(' ')).toBe('');
    expect(normAge(undefined)).toBe('');
  });
});

describe('moveDelta / adjustDelta', () => {
  it('signs receipts and write-offs, rejects non-positive or fractional qty', () => {
    expect(moveDelta('IN', 5)).toBe(5);
    expect(moveDelta('OUT', 5)).toBe(-5);
    expect(status(() => moveDelta('IN', 0))).toBe(400);
    expect(status(() => moveDelta('IN', 1.5))).toBe(400);
  });
  it('adjustment = fact − current, fact must be an integer ≥ 0', () => {
    expect(adjustDelta(10, 7)).toBe(-3);
    expect(adjustDelta(-4, 0)).toBe(4);
    expect(status(() => adjustDelta(3, -1))).toBe(400);
    expect(status(() => adjustDelta(3, 2.5))).toBe(400);
  });
});

describe('kyivToday', () => {
  it('uses the Kyiv calendar day', () => {
    expect(kyivToday(new Date('2026-12-08T22:30:00Z'))).toBe('2026-12-09');
    expect(kyivToday(new Date('2026-12-08T10:00:00Z'))).toBe('2026-12-08');
  });
});
