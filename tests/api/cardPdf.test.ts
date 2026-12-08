import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { PDFDocument, cmyk } from 'pdf-lib';
import { prisma, resetDb } from '../setup/db';
import { hashPassword } from '../../src/auth/password';
import { POST as login } from '../../app/api/auth/login/route';
import { GET as listCards, POST as createCard } from '../../app/api/cards/route';
import { GET as cardPdf } from '../../app/api/cards/[id]/pdf/route';
import { POST as cardsPdf } from '../../app/api/cards/pdf/route';
import { GET as getTemplate, POST as uploadTemplate } from '../../app/api/card-template/route';

const MM = 72 / 25.4;
const req = (url: string, init: RequestInit = {}, cookie = '') =>
  new Request(`http://localhost${url}`, { ...init, headers: { ...(init.body instanceof FormData ? {} : { 'content-type': 'application/json' }), ...(cookie ? { cookie } : {}) } });
const params = (id: string | number) => ({ params: Promise.resolve({ id: String(id) }) });
const post = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) });

async function signIn(loginName: string, role: 'admin' | 'manager') {
  await prisma.user.create({ data: { login: loginName, role, passwordHash: await hashPassword('pass1234') } });
  const res = await login(req('/api/auth/login', post({ login: loginName, password: 'pass1234' })));
  return (res.headers.get('set-cookie') ?? '').split(';')[0]!;
}
async function pdfBytes(pages = 1, ink: [number, number, number, number] = [0.6, 0, 0.2, 0]): Promise<Uint8Array> {
  const d = await PDFDocument.create();
  for (let i = 0; i < pages; i++) d.addPage([100 * MM, 100 * MM]).drawRectangle({ x: 0, y: 0, width: 100 * MM, height: 100 * MM, color: cmyk(...ink) });
  return d.save();
}
const upload = (bytes: Uint8Array | string, cookie: string, name = 'Картки.pdf') => {
  const fd = new FormData();
  fd.append('file', new Blob([typeof bytes === 'string' ? bytes : new Uint8Array(bytes)]), name);
  return uploadTemplate(req('/api/card-template', { method: 'POST', body: fd }, cookie));
};
const hasGs = (() => { try { execFileSync('gs', ['-v'], { stdio: 'ignore' }); return true; } catch { return false; } })();

describe('card template and PDF', () => {
  let m = '', a = '', id1 = 0, id2 = 0;
  beforeEach(async () => {
    await resetDb();
    m = await signIn('m', 'manager');
    a = await signIn('a', 'admin');
    id1 = (await (await createCard(req('/api/cards', post({ sku: '0002', title: 'Ніблер Заєць', text: 'Текст' }), m))).json()).id;
    id2 = (await (await createCard(req('/api/cards', post({ sku: '0001', title: 'Ніблер', text: 'Текст' }), m))).json()).id;
  });
  afterAll(() => prisma.$disconnect());

  it('without a template the PDF endpoints answer 409 NO_TEMPLATE and fits is null', async () => {
    const r = await cardPdf(req(`/api/cards/${id1}/pdf`, {}, m), params(id1));
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ code: 'NO_TEMPLATE', error: 'Завантажте шаблон картки' });
    expect((await cardsPdf(req('/api/cards/pdf', post({ ids: [id1] }), m))).status).toBe(409);
    const list = await (await listCards(req('/api/cards', {}, m))).json();
    expect(list[0].fits).toBeNull();
    expect(await (await getTemplate(req('/api/card-template', {}, m))).json()).toBeNull();
  });

  it('only an admin uploads; a non-PDF or a multi-page PDF is rejected', async () => {
    expect((await upload(await pdfBytes(), m)).status).toBe(403);
    const txt = await upload('not a pdf', a);
    expect(txt.status).toBe(400);
    expect((await txt.json()).error).toBe('Шаблон — PDF з однією сторінкою');
    expect((await upload(await pdfBytes(2), a)).status).toBe(400);
    const ok = await upload(await pdfBytes(), a);
    expect(ok.status).toBe(201);
  });

  it('after upload: one card PDF, several cards in sku order, fits in the list', async () => {
    await upload(await pdfBytes(), a);
    const one = await cardPdf(req(`/api/cards/${id1}/pdf`, {}, m), params(id1));
    expect(one.status).toBe(200);
    expect(one.headers.get('content-type')).toBe('application/pdf');
    expect(decodeURIComponent(one.headers.get('content-disposition') ?? '')).toContain('Картка 0002 Ніблер Заєць.pdf');
    const many = await cardsPdf(req('/api/cards/pdf', post({ ids: [id1, id2] }), m));
    expect(many.status).toBe(200);
    const doc = await PDFDocument.load(new Uint8Array(await many.arrayBuffer()));
    expect(doc.getPageCount()).toBe(2);
    expect(decodeURIComponent(many.headers.get('content-disposition') ?? '')).toContain('Картки (2 шт).pdf');
    const list = await (await listCards(req('/api/cards', {}, m))).json();
    expect(list.map((c: { fits: boolean }) => c.fits)).toEqual([true, true]);
  });

  it('a new upload replaces the active template', async () => {
    await upload(await pdfBytes(), a, 'old.pdf');
    await upload(await pdfBytes(), a, 'new.pdf');
    expect(await prisma.cardTemplate.count({ where: { active: true } })).toBe(1);
    expect(await (await getTemplate(req('/api/card-template', {}, m))).json()).toMatchObject({ fileName: 'new.pdf' });
  });

  it.runIf(hasGs)('reports total ink of the template and warns above 250 %', async () => {
    const low = await (await upload(await pdfBytes(1, [0.6, 0, 0.2, 0]), a)).json();
    expect(low.maxTac).toBeGreaterThan(75);
    expect(low.maxTac).toBeLessThanOrEqual(85);
    expect(low.warning).toBeUndefined();
    const high = await (await upload(await pdfBytes(1, [1, 1, 1, 1]), a)).json();
    expect(high.maxTac).toBeGreaterThan(390);
    expect(high.warning).toMatch(/Сума фарб у шаблоні до 4\d\d% \(> 250%\)/);
  });
});
