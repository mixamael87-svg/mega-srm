/** Shared client types and fetch helper of the «Картки» page. */
export type Card = {
  id: number; sku: string | null; title: string; age: string; text: string; barcode: string;
  showMark: boolean; comment: string; updatedAt: string; balance: number; fits?: boolean | null;
};
export type MoveKind = 'IN' | 'OUT' | 'ADJUST';
export type Move = {
  id: number; cardId: number; sku: string | null; title: string; kind: MoveKind; qty: number;
  factQty: number | null; date: string; comment: string; user: string; balanceAfter: number;
};

export const KIND_NAME: Record<MoveKind, string> = { IN: 'Оприходування', OUT: 'Списання', ADJUST: 'Коригування' };
export const cardName = (c: Pick<Card, 'sku' | 'title'>) => (c.sku ? `${c.sku} ${c.title}` : c.title);

export async function send(url: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown): Promise<{ error: string | null; data?: unknown }> {
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  return res.ok ? { error: null, data: j } : { error: j.issues?.[0]?.message ?? j.error ?? 'Помилка' };
}

export function kyivToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
