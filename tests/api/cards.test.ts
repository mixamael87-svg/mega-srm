import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma, resetDb } from '../setup/db';
import { hashPassword } from '../../src/auth/password';
import { POST as login } from '../../app/api/auth/login/route';
import { GET as listCards, POST as createCard } from '../../app/api/cards/route';
import { GET as getCard, PATCH as patchCard, DELETE as deleteCard } from '../../app/api/cards/[id]/route';
import { POST as importCards } from '../../app/api/cards/import/route';
import { GET as labelBySku } from '../../app/api/labels/by-sku/[sku]/route';

const req = (url: string, init: RequestInit = {}, cookie = '') =>
  new Request(`http://localhost${url}`, { ...init, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) } });
const params = (id: string | number) => ({ params: Promise.resolve({ id: String(id) }) });
const post = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) });
const patch = (body: unknown) => ({ method: 'PATCH', body: JSON.stringify(body) });
const del = { method: 'DELETE' };

async function signIn(loginName: string, role: 'admin' | 'manager') {
  await prisma.user.create({ data: { login: loginName, role, passwordHash: await hashPassword('pass1234') } });
  const res = await login(req('/api/auth/login', post({ login: loginName, password: 'pass1234' })));
  return (res.headers.get('set-cookie') ?? '').split(';')[0]!;
}

describe('cards API', () => {
  let m = '', a = '';
  beforeEach(async () => {
    await resetDb();
    m = await signIn('m', 'manager');
    a = await signIn('a', 'admin');
  });
  afterAll(() => prisma.$disconnect());

  it('requires a session', async () => {
    expect((await listCards(req('/api/cards'))).status).toBe(401);
  });

  it('a manager creates a card; barcode from the sku, age normalised, balance 0', async () => {
    const r = await createCard(req('/api/cards', post({ sku: '0001', title: 'Ніблер', age: '6+', text: 'Призначення: …' }), m));
    expect(r.status).toBe(201);
    const c = await r.json();
    expect(c).toMatchObject({ sku: '0001', title: 'Ніблер', age: '6м+', barcode: '4826077000011', balance: 0, showMark: false });
    const got = await (await getCard(req(`/api/cards/${c.id}`, {}, m), params(c.id))).json();
    expect(got.title).toBe('Ніблер');
  });

  it('the universal card has no sku and no barcode', async () => {
    const r = await createCard(req('/api/cards', post({ sku: null, title: 'Універсальна' }), m));
    expect(r.status).toBe(201);
    expect(await r.json()).toMatchObject({ sku: null, barcode: '' });
  });

  it('rejects a duplicate sku and an empty title', async () => {
    await createCard(req('/api/cards', post({ sku: '0001', title: 'A' }), m));
    expect((await createCard(req('/api/cards', post({ sku: '0001', title: 'B' }), m))).status).toBe(409);
    expect((await createCard(req('/api/cards', post({ sku: '0002', title: ' ' }), m))).status).toBe(400);
  });

  it('searches by sku, title and text; universal card last', async () => {
    await createCard(req('/api/cards', post({ sku: null, title: 'Універсальна' }), m));
    await createCard(req('/api/cards', post({ sku: '0100', title: 'Тарілка' }), m));
    await createCard(req('/api/cards', post({ sku: '0001', title: 'Ніблер', text: 'харчовий силікон' }), m));
    const all = await (await listCards(req('/api/cards', {}, m))).json();
    expect(all.map((c: { title: string }) => c.title)).toEqual(['Ніблер', 'Тарілка', 'Універсальна']);
    const found = await (await listCards(req('/api/cards?q=нібл', {}, m))).json();
    expect(found.map((c: { sku: string }) => c.sku)).toEqual(['0001']);
    const byText = await (await listCards(req('/api/cards?q=СИЛІКОН', {}, m))).json();
    expect(byText).toHaveLength(1);
  });

  it('PATCH changes text and the conformity mark', async () => {
    const c = await (await createCard(req('/api/cards', post({ sku: '0400', title: 'Прорізувач' }), m))).json();
    const r = await patchCard(req(`/api/cards/${c.id}`, patch({ text: 'Новий текст', showMark: true }), m), params(c.id));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ text: 'Новий текст', showMark: true, barcode: '4826077004002' });
  });

  it('only an admin deletes, and only a card without movements', async () => {
    const c = await (await createCard(req('/api/cards', post({ sku: '0001', title: 'A' }), m))).json();
    const c2 = await (await createCard(req('/api/cards', post({ sku: '0002', title: 'B' }), m))).json();
    expect((await deleteCard(req('/x', del, m), params(c.id))).status).toBe(403);
    const user = await prisma.user.findFirstOrThrow({ where: { login: 'm' } });
    await prisma.cardMovement.create({ data: { cardId: c2.id, kind: 'IN', qty: 5, date: new Date('2026-12-08'), createdById: user.id } });
    const blocked = await deleteCard(req('/x', del, a), params(c2.id));
    expect(blocked.status).toBe(409);
    expect((await blocked.json()).code).toBe('CARD_HAS_MOVES');
    expect((await deleteCard(req('/x', del, a), params(c.id))).status).toBe(200);
    expect(await prisma.card.count()).toBe(1);
  });

  it('import is admin-only and idempotent (sku, or title for the universal card)', async () => {
    const items = [{ sku: '0001', title: 'A' }, { sku: null, title: 'Універсальна' }];
    expect((await importCards(req('/api/cards/import', post(items), m))).status).toBe(403);
    expect(await (await importCards(req('/api/cards/import', post(items), a))).json()).toEqual({ created: 2, updated: 0 });
    expect(await (await importCards(req('/api/cards/import', post(items), a))).json()).toEqual({ created: 0, updated: 2 });
    expect(await prisma.card.count()).toBe(2);
  });

  it('shows the label text of the same sku from the "Загальна" set for comparison', async () => {
    const zag = await prisma.labelSet.findFirstOrThrow({ where: { name: 'Загальна' } });
    await prisma.label.create({ data: { setId: zag.id, sku: '0001', text: 'Ніблер\nАрт. 0001' } });
    const sku = (s: string) => ({ params: Promise.resolve({ sku: s }) });
    expect((await labelBySku(req('/x'), sku('0001'))).status).toBe(401);
    expect(await (await labelBySku(req('/x', {}, m), sku('0001'))).json()).toEqual({ text: 'Ніблер\nАрт. 0001' });
    expect(await (await labelBySku(req('/x', {}, m), sku('0002'))).json()).toEqual({ text: null });
  });
});
