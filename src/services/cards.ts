import { Prisma, type PrismaClient, type Card } from '@prisma/client';
import { HttpError } from '../http/errors';
import { normAge, normCardBarcode, normCardSku } from '../domain/cards';

export type CardInput = {
  sku?: string | null; title?: string; age?: string; text?: string;
  barcode?: string | null; showMark?: boolean; comment?: string;
};
export type CardRow = {
  id: number; sku: string | null; title: string; age: string; text: string; barcode: string;
  showMark: boolean; comment: string; updatedAt: string; balance: number;
};

const isUnique = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';
const isMissing = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025';
const isFk = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2003';
const DUP = 'Картка з таким артикулом вже є';

const normText = (t: string | undefined) => (t ?? '').replace(/\r\n/g, '\n').trim();
function normTitle(t: string | undefined): string {
  const s = (t ?? '').trim();
  if (!s) throw new HttpError(400, 'Вкажіть назву картки');
  return s;
}

/** Full card data for create/import. */
function fullData(i: CardInput) {
  const sku = normCardSku(i.sku);
  return {
    sku, title: normTitle(i.title), age: normAge(i.age), text: normText(i.text),
    barcode: normCardBarcode(i.barcode, sku), showMark: i.showMark ?? false, comment: (i.comment ?? '').trim(),
  };
}

export function createCardService(prisma: PrismaClient) {
  async function balances(ids?: number[]): Promise<Map<number, number>> {
    const g = await prisma.cardMovement.groupBy({ by: ['cardId'], _sum: { qty: true }, ...(ids ? { where: { cardId: { in: ids } } } : {}) });
    return new Map(g.map(r => [r.cardId, r._sum.qty ?? 0]));
  }
  const toRow = (c: Card, bal: Map<number, number>): CardRow => ({
    id: c.id, sku: c.sku, title: c.title, age: c.age, text: c.text, barcode: c.barcode,
    showMark: c.showMark, comment: c.comment, updatedAt: c.updatedAt.toISOString(), balance: bal.get(c.id) ?? 0,
  });
  async function rowOf(c: Card) { return toRow(c, await balances([c.id])); }
  async function findCard(id: number): Promise<Card> {
    const c = await prisma.card.findUnique({ where: { id } });
    if (!c) throw new HttpError(404, 'Картку не знайдено');
    return c;
  }

  return {
    async listCards(q?: string): Promise<CardRow[]> {
      const s = q?.trim();
      const where: Prisma.CardWhereInput = s ? { OR: ['sku', 'title', 'text'].map(f => ({ [f]: { contains: s, mode: 'insensitive' } })) } : {};
      const rows = await prisma.card.findMany({ where, orderBy: [{ sku: { sort: 'asc', nulls: 'last' } }, { title: 'asc' }, { id: 'asc' }] });
      const bal = await balances();
      return rows.map(c => toRow(c, bal));
    },
    async getCard(id: number): Promise<CardRow> { return rowOf(await findCard(id)); },
    async createCard(i: CardInput): Promise<CardRow> {
      try { return await rowOf(await prisma.card.create({ data: fullData(i) })); }
      catch (e) { if (isUnique(e)) throw new HttpError(409, DUP); throw e; }
    },
    async updateCard(id: number, i: CardInput): Promise<CardRow> {
      const cur = await findCard(id);
      const sku = i.sku === undefined ? cur.sku : normCardSku(i.sku);
      const data: Prisma.CardUpdateInput = {
        sku,
        ...(i.title !== undefined ? { title: normTitle(i.title) } : {}),
        ...(i.age !== undefined ? { age: normAge(i.age) } : {}),
        ...(i.text !== undefined ? { text: normText(i.text) } : {}),
        ...(i.showMark !== undefined ? { showMark: i.showMark } : {}),
        ...(i.comment !== undefined ? { comment: i.comment.trim() } : {}),
        // barcode: explicit value wins; a changed sku re-derives an auto barcode
        ...(i.barcode !== undefined ? { barcode: normCardBarcode(i.barcode, sku) } : sku !== cur.sku ? { barcode: normCardBarcode(undefined, sku) } : {}),
      };
      try { return await rowOf(await prisma.card.update({ where: { id }, data })); }
      catch (e) { if (isUnique(e)) throw new HttpError(409, DUP); throw e; }
    },
    async deleteCard(id: number): Promise<void> {
      if (await prisma.cardMovement.count({ where: { cardId: id } })) throw new HttpError(409, 'Картку з рухами не можна видалити', 'CARD_HAS_MOVES');
      try { await prisma.card.delete({ where: { id } }); }
      catch (e) {
        if (isMissing(e)) throw new HttpError(404, 'Картку не знайдено');
        if (isFk(e)) throw new HttpError(409, 'Картку з рухами не можна видалити', 'CARD_HAS_MOVES');
        throw e;
      }
    },
    /** Upsert by sku (by title for the universal card); one transaction. */
    async importCards(items: CardInput[]): Promise<{ created: number; updated: number }> {
      const data = items.map(fullData);
      return prisma.$transaction(async tx => {
        let created = 0, updated = 0;
        for (const d of data) {
          const ex = await tx.card.findFirst({ where: d.sku ? { sku: d.sku } : { sku: null, title: d.title } });
          if (ex) { await tx.card.update({ where: { id: ex.id }, data: d }); updated++; }
          else { await tx.card.create({ data: d }); created++; }
        }
        return { created, updated };
      });
    },
  };
}
