import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDb } from '../setup/db';
import { hashPassword } from '../../src/auth/password';
import { kyivToday } from '../../src/domain/cards';
import { POST as login } from '../../app/api/auth/login/route';
import { POST as createCard, GET as listCards } from '../../app/api/cards/route';
import { POST as addMove } from '../../app/api/cards/[id]/moves/route';
import { GET as listMoves } from '../../app/api/card-moves/route';
import { DELETE as deleteMove } from '../../app/api/card-moves/[id]/route';
import { POST as inventory } from '../../app/api/cards/inventory/route';

const req = (url: string, init: RequestInit = {}, cookie = '') =>
  new Request(`http://localhost${url}`, { ...init, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) } });
const params = (id: string | number) => ({ params: Promise.resolve({ id: String(id) }) });
const post = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) });

async function signIn(loginName: string, role: 'admin' | 'manager') {
  await prisma.user.create({ data: { login: loginName, role, passwordHash: await hashPassword('pass1234') } });
  const res = await login(req('/api/auth/login', post({ login: loginName, password: 'pass1234' })));
  return (res.headers.get('set-cookie') ?? '').split(';')[0]!;
}

describe('card stock', () => {
  let m = '';
  const card = async (sku: string) => (await (await createCard(req('/api/cards', post({ sku, title: `Картка ${sku}` }), m))).json()).id as number;
  const move = (id: number, body: unknown) => addMove(req(`/api/cards/${id}/moves`, post(body), m), params(id));
  const balance = async (id: number) =>
    ((await (await listCards(req('/api/cards', {}, m))).json()) as { id: number; balance: number }[]).find(c => c.id === id)!.balance;

  beforeEach(async () => {
    await resetDb();
    m = await signIn('m', 'manager');
  });
  afterAll(() => prisma.$disconnect());

  it('requires a session', async () => {
    expect((await listMoves(req('/api/card-moves'))).status).toBe(401);
  });

  it('receipts, write-offs (balance may go negative) and adjustments', async () => {
    const c = await card('0001');
    expect((await move(c, { kind: 'IN', qty: 100, date: '2026-12-01', comment: 'типографія' })).status).toBe(201);
    expect(await balance(c)).toBe(100);
    await move(c, { kind: 'OUT', qty: 30, date: '2026-12-02' });
    expect(await balance(c)).toBe(70);
    await move(c, { kind: 'OUT', qty: 100, date: '2026-12-03' });
    expect(await balance(c)).toBe(-30);

    const adj = await move(c, { kind: 'ADJUST', fact: 50, date: '2026-12-04' });
    expect(adj.status).toBe(201);
    expect((await adj.json()).move).toMatchObject({ kind: 'ADJUST', qty: 80, factQty: 50, balanceAfter: 50 });
    expect(await balance(c)).toBe(50);

    const same = await move(c, { kind: 'ADJUST', fact: 50 });
    expect(same.status).toBe(200);
    expect(await same.json()).toEqual({ move: null });
  });

  it('rejects a zero quantity; the date defaults to today in Kyiv', async () => {
    const c = await card('0001');
    expect((await move(c, { kind: 'IN', qty: 0 })).status).toBe(400);
    const r = await (await move(c, { kind: 'IN', qty: 3 })).json();
    expect(r.move.date).toBe(kyivToday());
  });

  it('journal: newest first, running balance, filters; deleting recomputes the balance', async () => {
    const c = await card('0001');
    const other = await card('0002');
    await move(c, { kind: 'IN', qty: 100, date: '2026-12-01' });
    await move(c, { kind: 'OUT', qty: 30, date: '2026-12-02' });
    await move(c, { kind: 'OUT', qty: 100, date: '2026-12-03' });
    await move(c, { kind: 'ADJUST', fact: 50, date: '2026-12-04' });
    await move(other, { kind: 'IN', qty: 7, date: '2026-12-05' });

    const j = await (await listMoves(req(`/api/card-moves?cardId=${c}`, {}, m))).json();
    expect(j.map((r: { balanceAfter: number }) => r.balanceAfter)).toEqual([50, -30, 70, 100]);
    expect(j[0]).toMatchObject({ sku: '0001', title: 'Картка 0001', user: 'm', date: '2026-12-04' });
    const outs = await (await listMoves(req('/api/card-moves?kind=OUT', {}, m))).json();
    expect(outs).toHaveLength(2);
    const period = await (await listMoves(req('/api/card-moves?from=2026-12-02&to=2026-12-03', {}, m))).json();
    expect(period).toHaveLength(2);

    const last = j[0].id;
    expect((await deleteMove(req('/x', { method: 'DELETE' }, m), params(last))).status).toBe(200);
    expect(await balance(c)).toBe(-30);
  });

  it('inventory: empty fact skipped, 0 is a valid fact, equal fact makes no record', async () => {
    const c1 = await card('0001'), c2 = await card('0002'), c3 = await card('0003');
    await move(c1, { kind: 'IN', qty: 5 });
    await move(c2, { kind: 'IN', qty: 7 });
    await move(c3, { kind: 'IN', qty: 12 });
    const r = await inventory(req('/api/cards/inventory', post({ rows: [{ cardId: c1, fact: 0 }, { cardId: c2, fact: null }, { cardId: c3, fact: 12 }], comment: 'перерахунок' }), m));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ adjusted: 1 });
    expect([await balance(c1), await balance(c2), await balance(c3)]).toEqual([0, 7, 12]);
    const adj = await (await listMoves(req('/api/card-moves?kind=ADJUST', {}, m))).json();
    expect(adj).toHaveLength(1);
    expect(adj[0]).toMatchObject({ comment: 'перерахунок', factQty: 0, qty: -5 });
  });

  it('parallel adjustments of one card end at the counted fact (no lost update)', async () => {
    const c = await card('0001');
    await move(c, { kind: 'IN', qty: 5 });
    for (let i = 0; i < 5; i++) {
      await Promise.all([
        inventory(req('/api/cards/inventory', post({ rows: [{ cardId: c, fact: 10 + i }] }), m)),
        move(c, { kind: 'ADJUST', fact: 10 + i }),
      ]);
      expect(await balance(c)).toBe(10 + i);
    }
  });
});
