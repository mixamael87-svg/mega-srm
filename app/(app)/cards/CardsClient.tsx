'use client';
import { useEffect, useState } from 'react';
import { cardName, send, type Card, type MoveKind } from './api';
import { CardForm } from './CardForm';
import { MoveDialog } from './MoveDialog';
import { MovesTab } from './MovesTab';
import { InventoryTab } from './InventoryTab';

type Tab = 'cards' | 'moves' | 'inventory';
const TABS: [Tab, string][] = [['cards', 'Картки'], ['moves', 'Журнал'], ['inventory', 'Інвентаризація']];

export function CardsClient({ isAdmin }: { isAdmin: boolean }) {
  const [tab, setTab] = useState<Tab>('cards');
  const [cards, setCards] = useState<Card[]>([]);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Card | 'new' | null>(null);
  const [move, setMove] = useState<{ card: Card; kind: MoveKind } | null>(null);
  const [error, setError] = useState('');

  const load = async (query = q) => {
    const res = await fetch(`/api/cards${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ''}`);
    if (res.ok) setCards(await res.json()); else setError((await res.json().catch(() => ({}))).error ?? 'Помилка');
  };
  useEffect(() => { if (tab === 'cards') void load(); }, [tab]);

  async function remove(c: Card) {
    if (!confirm(`Остаточно видалити картку «${cardName(c)}»? Це не можна скасувати.`)) return;
    const r = await send(`/api/cards/${c.id}`, 'DELETE');
    if (r.error) { setError(r.error); return; }
    setEdit(null);
    await load();
  }

  return (
    <>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 16 }}>
        <h1 style={{ margin: 0 }}>Картки</h1>
        {tab === 'cards' && <button className="primary" onClick={() => { setEdit('new'); setError(''); }}>+ Нова картка</button>}
      </div>

      <div className="tabs" role="tablist">
        {TABS.map(([t, name]) => <button key={t} role="tab" aria-selected={t === tab} onClick={() => { setTab(t); setError(''); }}>{name}</button>)}
      </div>
      {error && <div className="card error">{error}</div>}

      {tab === 'cards' && (
        <>
          <form className="card row" onSubmit={e => { e.preventDefault(); void load(); }}>
            <div style={{ flex: 1 }}><label htmlFor="cq">Пошук</label><input id="cq" style={{ width: '100%' }} value={q} onChange={e => setQ(e.target.value)} placeholder="артикул, назва або текст" /></div>
            <button>Знайти</button>
          </form>

          {edit && (
            <CardForm
              key={edit === 'new' ? 'new' : `${edit.id}-${edit.updatedAt}`}
              card={edit === 'new' ? null : edit} isAdmin={isAdmin}
              onSaved={async saved => { setError(''); await load(); setEdit(saved); }}
              onCancel={() => setEdit(null)} onError={setError} onDelete={remove}
            />
          )}

          <div className="card">
            <table>
              <thead><tr><th>Артикул</th><th>Назва</th><th>Вік</th><th>Штрихкод</th><th className="num">Залишок</th><th>Позначки</th><th></th></tr></thead>
              <tbody>
                {cards.length === 0 && <tr><td colSpan={7} className="muted">Карток немає</td></tr>}
                {cards.map(c => (
                  <tr key={c.id}>
                    <td>{c.sku ?? <span className="muted">універсальна</span>}</td>
                    <td>{c.title}</td>
                    <td>{c.age}</td>
                    <td>{c.barcode || <span className="muted">—</span>}</td>
                    <td className="num">{c.balance}</td>
                    <td>
                      {!c.text && <span className="pill warn">немає тексту</span>}{' '}
                      {c.sku && !c.barcode && <span className="pill warn">немає штрихкоду</span>}{' '}
                      {c.showMark && <span className="pill">знак</span>}{' '}
                      {c.fits === false && <span className="pill warn">⚠ не вміщається</span>}
                    </td>
                    <td className="num">
                      <button onClick={() => setMove({ card: c, kind: 'IN' })}>+ Оприходувати</button>{' '}
                      <button onClick={() => setMove({ card: c, kind: 'OUT' })}>− Списати</button>{' '}
                      <button onClick={() => setMove({ card: c, kind: 'ADJUST' })}>Коригування</button>{' '}
                      <button onClick={() => { setEdit(c); setError(''); }}>Змінити</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'moves' && <MovesTab onError={setError} />}
      {tab === 'inventory' && <InventoryTab onError={setError} />}

      {move && (
        <MoveDialog
          key={`${move.card.id}-${move.kind}`} card={move.card} kind={move.kind}
          onClose={() => setMove(null)} onDone={async () => { setMove(null); await load(); }}
        />
      )}
    </>
  );
}
