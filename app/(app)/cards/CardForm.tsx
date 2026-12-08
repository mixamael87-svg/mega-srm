'use client';
import { useEffect, useState } from 'react';
import { send, type Card } from './api';

type BarcodeMode = 'auto' | 'manual' | 'none';

export function CardForm({ card, isAdmin, hasTemplate, onSaved, onCancel, onError, onDelete }: {
  card: Card | null; isAdmin: boolean; hasTemplate: boolean;
  onSaved: (c: Card) => Promise<void>; onCancel: () => void; onError: (e: string) => void; onDelete: (c: Card) => Promise<void>;
}) {
  const [sku, setSku] = useState(card?.sku ?? '');
  const [mode, setMode] = useState<BarcodeMode>(card ? (card.barcode === '' ? 'none' : 'auto') : 'auto');
  const [manual, setManual] = useState(card?.barcode ?? '');
  const [labelText, setLabelText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const s = sku.trim();
    if (!/^\d{4}$/.test(s)) { setLabelText(null); return; }
    let live = true;
    void fetch(`/api/labels/by-sku/${s}`).then(r => (r.ok ? r.json() : { text: null })).then(j => { if (live) setLabelText(j.text); });
    return () => { live = false; };
  }, [sku]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const body = {
      sku: sku.trim() || null,
      title: String(f.get('title') ?? ''),
      age: String(f.get('age') ?? ''),
      text: String(f.get('text') ?? ''),
      comment: String(f.get('comment') ?? ''),
      showMark: f.get('showMark') === 'on',
      barcode: mode === 'none' ? '' : mode === 'manual' ? manual.trim() : null,
    };
    setBusy(true);
    const r = card ? await send(`/api/cards/${card.id}`, 'PATCH', body) : await send('/api/cards', 'POST', body);
    setBusy(false);
    if (r.error) { onError(r.error); return; }
    await onSaved(r.data as Card);
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2>{card ? `Картка ${card.sku ?? `«${card.title}»`}` : 'Нова картка'}</h2>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 320 }}>
          <div className="row">
            <div><label htmlFor="c-sku">Артикул (4 цифри; порожньо — універсальна)</label><input id="c-sku" value={sku} onChange={e => setSku(e.target.value)} maxLength={4} style={{ width: 110 }} /></div>
            <div style={{ flex: 1 }}><label htmlFor="c-title">Назва</label><input id="c-title" name="title" defaultValue={card?.title ?? ''} style={{ width: '100%' }} /></div>
            <div><label htmlFor="c-age">Вік</label><input id="c-age" name="age" defaultValue={card?.age ?? ''} placeholder="6м+" style={{ width: 80 }} /></div>
          </div>
          <label htmlFor="c-text" style={{ marginTop: 10 }}>Текст картки</label>
          <textarea id="c-text" name="text" defaultValue={card?.text ?? ''} style={{ minHeight: 220 }} />
          <div className="row" style={{ marginTop: 10 }}>
            <div><label htmlFor="c-bc">Штрихкод</label>
              <select id="c-bc" value={mode} onChange={e => setMode(e.target.value as BarcodeMode)}>
                <option value="auto">за артикулом</option><option value="manual">вручну</option><option value="none">без штрихкоду</option>
              </select></div>
            {mode === 'manual' && <div><label htmlFor="c-bcv">EAN-13</label><input id="c-bcv" value={manual} onChange={e => setManual(e.target.value)} maxLength={13} /></div>}
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 14, color: 'inherit' }}><input type="checkbox" name="showMark" defaultChecked={card?.showMark ?? false} /> Знак відповідності</label>
          </div>
          <label htmlFor="c-comment" style={{ marginTop: 10 }}>Коментар (не друкується)</label>
          <input id="c-comment" name="comment" defaultValue={card?.comment ?? ''} style={{ width: '100%' }} />
          {card?.fits === false && <div className="error">Текст не вміщається на картку навіть шрифтом 5 pt — скоротіть його.</div>}
          <div className="row" style={{ marginTop: 14 }}>
            <button className="primary" disabled={busy}>Зберегти</button>
            <button type="button" onClick={onCancel}>Закрити</button>
            {card && isAdmin && <button type="button" onClick={() => onDelete(card)}>Видалити</button>}
          </div>
        </div>
        {card && hasTemplate && (
          <div>
            <label>Як буде надруковано</label>
            <iframe title="Перегляд картки" className="card-preview" src={`/api/cards/${card.id}/pdf?v=${encodeURIComponent(card.updatedAt)}#toolbar=0&view=Fit`} />
            <div><a href={`/api/cards/${card.id}/pdf?download=1`}>Завантажити PDF</a></div>
          </div>
        )}
        {labelText !== null && (
          <div style={{ width: 300 }}>
            <label>Текст наклейки цього артикулу</label>
            <pre className="muted" style={{ whiteSpace: 'pre-wrap', fontSize: 12, margin: 0 }}>{labelText}</pre>
          </div>
        )}
      </div>
    </form>
  );
}
