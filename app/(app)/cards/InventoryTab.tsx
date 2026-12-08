'use client';
import { useEffect, useState } from 'react';
import { send, type Card } from './api';

/** Mass adjustment: type counted facts, empty fields are skipped. */
export function InventoryTab({ onError }: { onError: (e: string) => void }) {
  const [cards, setCards] = useState<Card[]>([]);
  const [facts, setFacts] = useState<Record<number, string>>({});
  const [comment, setComment] = useState('Інвентаризація');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await fetch('/api/cards');
    if (res.ok) setCards(await res.json()); else onError((await res.json().catch(() => ({}))).error ?? 'Помилка');
  };
  useEffect(() => { void load(); }, []);

  async function save() {
    const rows = Object.entries(facts).filter(([, v]) => v.trim() !== '').map(([id, v]) => ({ cardId: Number(id), fact: Number(v.trim()) }));
    if (rows.some(r => !Number.isInteger(r.fact) || r.fact < 0)) { onError('Факт — ціле число від 0'); return; }
    setBusy(true);
    const r = await send('/api/cards/inventory', 'POST', { rows, comment });
    setBusy(false);
    if (r.error) { onError(r.error); return; }
    onError('');
    setDone(`Скориговано: ${(r.data as { adjusted: number }).adjusted}`);
    setFacts({});
    await load();
  }

  return (
    <div className="card">
      <p className="muted">Введіть фактичну кількість там, де перерахували. Порожні рядки не змінюються; 0 — це теж факт.</p>
      <table>
        <thead><tr><th>Артикул</th><th>Назва</th><th className="num">Зараз</th><th>Факт</th></tr></thead>
        <tbody>
          {cards.map(c => (
            <tr key={c.id}>
              <td>{c.sku ?? <span className="muted">універсальна</span>}</td>
              <td>{c.title}</td>
              <td className="num">{c.balance}</td>
              <td><input aria-label="Факт" inputMode="numeric" style={{ width: 90 }} value={facts[c.id] ?? ''} onChange={e => { setDone(''); setFacts({ ...facts, [c.id]: e.target.value }); }} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row" style={{ marginTop: 14 }}>
        <div style={{ flex: 1 }}><label htmlFor="inv-c">Коментар</label><input id="inv-c" value={comment} onChange={e => setComment(e.target.value)} style={{ width: '100%' }} /></div>
        <button className="primary" disabled={busy} onClick={save}>Зберегти інвентаризацію</button>
      </div>
      {done && <p>{done}</p>}
    </div>
  );
}
