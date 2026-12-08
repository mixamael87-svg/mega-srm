import { Prisma, type PrismaClient, type CardMoveKind } from '@prisma/client';
import { HttpError } from '../http/errors';
import { adjustDelta, kyivToday, moveDelta } from '../domain/cards';

export type MoveInput = { kind: CardMoveKind; qty?: number; fact?: number; date?: string; comment?: string };
export type MoveRow = {
  id: number; cardId: number; sku: string | null; title: string; kind: CardMoveKind; qty: number;
  factQty: number | null; date: string; comment: string; user: string; createdAt: string; balanceAfter: number;
};
export type MoveFilter = { cardId?: number; kind?: CardMoveKind; from?: string; to?: string };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function toDate(s: string | undefined): Date {
  const d = s ?? kyivToday();
  if (!DATE_RE.test(d) || Number.isNaN(Date.parse(d))) throw new HttpError(400, 'Невірна дата');
  return new Date(`${d}T00:00:00Z`);
}
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const include = { card: { select: { sku: true, title: true } }, createdBy: { select: { login: true } } } as const;
type MoveWith = Prisma.CardMovementGetPayload<{ include: typeof include }>;

export function createCardStockService(prisma: PrismaClient) {
  const balanceOf = async (tx: Prisma.TransactionClient, cardId: number) =>
    (await tx.cardMovement.aggregate({ where: { cardId }, _sum: { qty: true } }))._sum.qty ?? 0;

  /** balanceAfter for each move: running sum per card in (date, id) order. */
  async function withBalances(moves: MoveWith[]): Promise<MoveRow[]> {
    const cardIds = [...new Set(moves.map(m => m.cardId))];
    const all = await prisma.cardMovement.findMany({ where: { cardId: { in: cardIds } }, orderBy: [{ date: 'asc' }, { id: 'asc' }], select: { id: true, cardId: true, qty: true } });
    const run = new Map<number, number>(), after = new Map<number, number>();
    for (const r of all) { const b = (run.get(r.cardId) ?? 0) + r.qty; run.set(r.cardId, b); after.set(r.id, b); }
    return moves.map(m => ({
      id: m.id, cardId: m.cardId, sku: m.card.sku, title: m.card.title, kind: m.kind, qty: m.qty, factQty: m.factQty,
      date: ymd(m.date), comment: m.comment, user: m.createdBy.login, createdAt: m.createdAt.toISOString(), balanceAfter: after.get(m.id) ?? 0,
    }));
  }
  /** Locks the card row for the transaction: balance reads + inserts of one card are serialised (no lost update). */
  async function lockCard(tx: Prisma.TransactionClient, cardId: number) {
    const rows = await tx.$queryRaw<{ id: number }[]>`SELECT "id" FROM "Card" WHERE "id" = ${cardId} FOR UPDATE`;
    if (!rows.length) throw new HttpError(404, 'Картку не знайдено');
  }

  return {
    /** null when an adjustment changes nothing. */
    async addMove(cardId: number, userId: number, i: MoveInput): Promise<MoveRow | null> {
      const date = toDate(i.date);
      const comment = (i.comment ?? '').trim();
      const id = await prisma.$transaction(async tx => {
        await lockCard(tx, cardId);
        if (i.kind === 'ADJUST') {
          if (i.fact === undefined) throw new HttpError(400, 'Вкажіть фактичний залишок');
          const qty = adjustDelta(await balanceOf(tx, cardId), i.fact);
          if (qty === 0) return null;
          return (await tx.cardMovement.create({ data: { cardId, kind: 'ADJUST', qty, factQty: i.fact, date, comment, createdById: userId } })).id;
        }
        const qty = moveDelta(i.kind, i.qty ?? 0);
        return (await tx.cardMovement.create({ data: { cardId, kind: i.kind, qty, date, comment, createdById: userId } })).id;
      });
      if (id === null) return null;
      const m = await prisma.cardMovement.findUniqueOrThrow({ where: { id }, include });
      return (await withBalances([m]))[0]!;
    },
    /** Journal, newest first. */
    async listMoves(f: MoveFilter = {}): Promise<MoveRow[]> {
      const date: Prisma.DateTimeFilter = {};
      if (f.from) date.gte = toDate(f.from);
      if (f.to) date.lte = toDate(f.to);
      const moves = await prisma.cardMovement.findMany({
        where: { ...(f.cardId ? { cardId: f.cardId } : {}), ...(f.kind ? { kind: f.kind } : {}), ...(f.from || f.to ? { date } : {}) },
        orderBy: [{ date: 'desc' }, { id: 'desc' }], include, take: 2000,
      });
      return withBalances(moves);
    },
    async deleteMove(id: number): Promise<void> {
      try { await prisma.cardMovement.delete({ where: { id } }); }
      catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025') throw new HttpError(404, 'Операцію не знайдено');
        throw e;
      }
    },
    /** Mass adjustment: fact null → skipped; equal balance → no record. */
    async inventory(userId: number, rows: { cardId: number; fact: number | null }[], comment = ''): Promise<{ adjusted: number }> {
      const date = toDate(undefined);
      return prisma.$transaction(async tx => {
        let adjusted = 0;
        // ascending id order: two inventories never lock the same cards in opposite order
        for (const r of [...rows].sort((a, b) => a.cardId - b.cardId)) {
          if (r.fact === null) continue;
          await lockCard(tx, r.cardId);
          const qty = adjustDelta(await balanceOf(tx, r.cardId), r.fact);
          if (qty === 0) continue;
          await tx.cardMovement.create({ data: { cardId: r.cardId, kind: 'ADJUST', qty, factQty: r.fact, date, comment: comment.trim(), createdById: userId } });
          adjusted++;
        }
        return { adjusted };
      });
    },
  };
}
