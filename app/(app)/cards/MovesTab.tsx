'use client';
import { useEffect, useState } from 'react';
import { KIND_NAME, send, type Move, type MoveKind } from './api';

/** Journal of all card movements with filters; any user may delete a movement. */
export function MovesTab({ onError }: { onError: (e: string) => void }) {
  const [moves, setMoves] = useState<Move[]>([]);
  const [sku, setSku] = useState('');
  const [kind, setKind] = useState<MoveKind | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const load = async () => {
    const p = new URLSearchParams();
    if (kind) p.set('kind', kind);
    if (from) p.set('from', from);
    if (to) p.set('to', to);
    const res = await fetch(`/api/card-moves?${p}`);
    if (!res.ok) { onError((await res.json().catch(() => ({}))).error ?? 'Помилка'); return; }
    setMoves(await res.json());
  };
  useEffect(() => { void load(); }, []);

  async function remove(m: Move) {
    if (!confirm(`Видалити операцію «${KIND_NAME[m.kind]}» ${m.sku ?? m.title} від ${m.date}? Залишок буде перераховано.`)) return;
    const r = await send(`/api/card-moves/${m.id}`, 'DELETE');
    if (r.error) { onError(r.error); return; }
    await load();
  }

  const s = sku.trim().toLowerCase();
  const shown = s ? moves.filter(m => (m.sku ?? '').includes(s) || m.title.toLowerCase().includes(s)) : moves;

  return (
    <>
      <form className="card row" onSubmit={e => { e.preventDefault(); void load(); }}>
        <div><label htmlFor="j-sku">Артикул або назва</label><input id="j-sku" value={sku} onChange={e => setSku(e.target.value)} style={{ width: 160 }} /></div>
        <div><label htmlFor="j-kind">Вид</label>
          <select id="j-kind" value={kind} onChange={e => setKind(e.target.value as MoveKind | '')}>
            <option value="">усі</option>
            {(Object.keys(KIND_NAME) as MoveKind[]).map(k => <option key={k} value={k}>{KIND_NAME[k]}</option>)}
          </select></div>
        <div><label htmlFor="j-from">З</label><input id="j-from" type="date" value={from} onChange={e => setFrom(e.target.value)} /></div>
        <div><label htmlFor="j-to">По</label><input id="j-to" type="date" value={to} onChange={e => setTo(e.target.value)} /></div>
        <button>Показати</button>
      </form>
      <div className="card">
        <table aria-label="Журнал руху карток">
          <thead><tr><th>Дата</th><th>Артикул</th><th>Назва</th><th>Вид</th><th className="num">К-ть</th><th className="num">Залишок після</th><th>Коментар</th><th>Хто</th><th></th></tr></thead>
          <tbody>
            {shown.map(m => (
              <tr key={m.id}>
                <td>{m.date.split('-').reverse().join('.')}</td>
                <td>{m.sku ?? <span className="muted">універсальна</span>}</td>
                <td>{m.title}</td>
                <td>{KIND_NAME[m.kind]}{m.kind === 'ADJUST' && m.factQty !== null && <span className="muted"> (факт {m.factQty})</span>}</td>
                <td className="num">{m.qty > 0 ? `+${m.qty}` : m.qty}</td>
                <td className="num">{m.balanceAfter}</td>
                <td>{m.comment}</td>
                <td>{m.user}</td>
                <td className="num"><button onClick={() => remove(m)}>Видалити</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <p className="muted">Операцій немає</p>}
      </div>
    </>
  );
}
