'use client';
import { useState } from 'react';
import { cardName, KIND_NAME, kyivToday, send, type Card, type MoveKind } from './api';

/** Receipt / write-off / adjustment of one card. */
export function MoveDialog({ card, kind, onClose, onDone }: {
  card: Card; kind: MoveKind; onClose: () => void; onDone: () => Promise<void>;
}) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const n = Number(String(f.get('n') ?? '').trim());
    const body = { kind, ...(kind === 'ADJUST' ? { fact: n } : { qty: n }), date: String(f.get('date') ?? ''), comment: String(f.get('comment') ?? '') };
    setBusy(true);
    const r = await send(`/api/cards/${card.id}/moves`, 'POST', body);
    setBusy(false);
    if (r.error) { setError(r.error); return; }
    await onDone();
  }

  return (
    <div className="overlay" onClick={onClose}>
      <form className="card dialog" role="dialog" aria-label={KIND_NAME[kind]} onClick={e => e.stopPropagation()} onSubmit={submit}>
        <h2>{KIND_NAME[kind]}: {cardName(card)}</h2>
        <p className="muted">Зараз на залишку: {card.balance}</p>
        <div className="row">
          <div><label htmlFor="m-n">{kind === 'ADJUST' ? 'Фактичний залишок' : 'Кількість'}</label><input id="m-n" name="n" inputMode="numeric" autoFocus style={{ width: 120 }} /></div>
          <div><label htmlFor="m-date">Дата</label><input id="m-date" name="date" type="date" defaultValue={kyivToday()} /></div>
        </div>
        <label htmlFor="m-comment" style={{ marginTop: 10 }}>Коментар</label>
        <input id="m-comment" name="comment" style={{ width: '100%' }} placeholder={kind === 'IN' ? 'типографія, рах. №…' : kind === 'OUT' ? 'причина' : ''} />
        {error && <div className="error">{error}</div>}
        <div className="row" style={{ marginTop: 14 }}>
          <button className="primary" disabled={busy}>Зберегти</button>
          <button type="button" onClick={onClose}>Скасувати</button>
        </div>
      </form>
    </div>
  );
}
