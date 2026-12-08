'use client';
import { useEffect, useState } from 'react';

type Info = { id: number; fileName: string; createdAt: string } | null;

/** Designer's blank card: shows the active one; admin uploads a new one (total ink is checked). */
export function TemplatePanel({ isAdmin, onChanged }: { isAdmin: boolean; onChanged: () => void }) {
  const [info, setInfo] = useState<Info>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const load = async () => { const r = await fetch('/api/card-template'); if (r.ok) setInfo(await r.json()); };
  useEffect(() => { void load(); }, []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setBusy(true); setMsg('');
    const r = await fetch('/api/card-template', { method: 'POST', body: fd });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setMsg(j.error ?? 'Помилка'); return; }
    setMsg(j.warning ? `⚠ ${j.warning}. Попросіть дизайнера зменшити суму фарб.` : j.maxTac !== null ? `Сума фарб до ${j.maxTac}% — в нормі.` : 'Завантажено.');
    await load();
    onChanged();
  }

  return (
    <div className="card">
      <p>{info ? <>Активний шаблон: {info.fileName} <span className="muted">({new Date(info.createdAt).toLocaleString('uk-UA')})</span></> : <span className="error">Шаблон ще не завантажено — PDF карток недоступні.</span>}</p>
      <p className="muted">Готовий PDF: 104 × 104 мм, вильоти 2 мм (якщо в шаблоні їх немає — добудовуються дзеркалом краю), CMYK, текст 100% K.</p>
      {isAdmin && (
        <form className="row" onSubmit={submit}>
          <div><label htmlFor="tpl-file">Файл шаблону (PDF)</label><input id="tpl-file" name="file" type="file" accept="application/pdf" required /></div>
          <button className="primary" disabled={busy}>Завантажити шаблон</button>
        </form>
      )}
      {msg && <p className={msg.startsWith('⚠') ? 'error' : ''}>{msg}</p>}
    </div>
  );
}
