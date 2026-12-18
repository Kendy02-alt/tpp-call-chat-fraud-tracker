// Fulfillment New Orders Tracker page.
// Shows TikTok orders created today (PHT), kept current by the hourly Seller Center check.
// Acknowledged by and Fulfillment decision are saved per order in the BTY workbook, with history.
// Decisions update this tracker only; nothing is changed in TikTok Seller Center.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AckCell } from './Ack';
import { acknowledge, decide, fetchNewOrders, PinError, type Session } from './api';
import {
  applyFilters, buildOrders, DECISIONS, EXPORT_HEADER, exportRow, EXPORTS, phDay, QUICK, sortRows, summarize, syncStatus,
  type ExportKey, type Filters, type NewOrder, type NewOrdersPayload, type QuickKey, type SortKey,
} from './fulfillment';

const peso = (n: number | null, t: string) => (n != null ? `₱${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : t || '—');
const toInputDate = (d: string) => { const m = d.match(/^(\d+)\/(\d+)\/(\d{4})$/); return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : ''; };
const fromInputDate = (v: string) => { const m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${Number(m[2])}/${Number(m[3])}/${m[1]}` : ''; };

export function FulfillmentTracker({ session, reloadKey, onPinError }: { session: Session; reloadKey: number; onPinError: () => void }) {
  const [data, setData] = useState<NewOrdersPayload | null>(null);
  const [load, setLoad] = useState<{ status: 'idle' | 'loading' | 'error'; message?: string; at?: number }>({ status: 'idle' });
  const today = data?.today || phDay(Date.now());
  const [f, setF] = useState<Filters>({ day: '', quick: 'all', q: '', affiliate: '', watch: '', ackBy: '', decision: '' });
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'order_ts', dir: -1 });
  const [historyOf, setHistoryOf] = useState<NewOrder | null>(null);
  const [exportKey, setExportKey] = useState<ExportKey>('all');
  const [retryIn, setRetryIn] = useState(0);

  const reload = useCallback(async () => {
    setLoad((l) => ({ ...l, status: 'loading' }));
    try {
      const r = await fetchNewOrders(session.pin);
      setData(r.newOrders);
      setLoad({ status: 'idle', at: Date.now() });
      setRetryIn(0);
    } catch (e) {
      if (e instanceof PinError) { onPinError(); return; }
      setLoad({ status: 'error', message: e instanceof Error ? e.message : String(e) });
      setRetryIn(30);
    }
  }, [session.pin, onPinError]);

  useEffect(() => { reload(); }, [reload, reloadKey]);
  // Failed loads retry by themselves every 30 seconds.
  useEffect(() => {
    if (!retryIn) return;
    const t = setTimeout(() => (retryIn <= 1 ? reload() : setRetryIn(retryIn - 1)), 1000);
    return () => clearTimeout(t);
  }, [retryIn, reload]);

  const all = useMemo(() => (data ? buildOrders(data) : []), [data]);
  const day = f.day || today;
  const ofDay = useMemo(() => all.filter((o) => o.day === day), [all, day]);
  const sum = summarize(ofDay);
  const rows = useMemo(() => sortRows(applyFilters(all, { ...f, day }), sort.key, sort.dir), [all, f, day, sort]);
  const affiliates = useMemo(() => [...new Set(ofDay.map((o) => o.affiliate).filter(Boolean))].sort(), [ofDay]);
  const sync = syncStatus(data?.sync || {});
  const isToday = day === today;

  const pickAck = async (orderId: string, by: string) => {
    await acknowledge(session, orderId, by);
    await reload();
  };
  const setDecision = async (orderId: string, decision: string, reason: string) => {
    const r = await decide(session, orderId, decision, reason);
    setData(r.newOrders);
  };

  const doExport = async () => {
    const { default: writeXlsxFile } = await import('write-excel-file');
    const pick = ofDay.filter(EXPORTS[exportKey].test);
    const head = EXPORT_HEADER.map((h) => ({ value: h, fontWeight: 'bold' as const }));
    const body = pick.map((o) => exportRow(o).map((v) => (typeof v === 'number' ? { type: Number, value: v } : { type: String, value: v ?? '' })));
    const safeDay = day.replace(/\//g, '-');
    await writeXlsxFile([head, ...body] as never, { fileName: `New orders ${safeDay} - ${EXPORTS[exportKey].label}.xlsx` });
  };

  const th = (key: SortKey, label: string) => (
    <th>
      <button type="button" className="sort" onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === 'order_ts' || key === 'amount' || key === 'last_updated_ts' ? -1 : 1 }))}>
        {label}{sort.key === key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
      </button>
    </th>
  );

  return (
    <div className="ft">
      <header className="head">
        <div>
          <div className="eyebrow">Fulfillment · TikTok Shop</div>
          <h1>Fulfillment New Orders Tracker</h1>
        </div>
      </header>

      <section className={`sync sync-${sync.state.toLowerCase()}`} aria-live="polite">
        <span className="sync-dot" aria-hidden="true" />
        <b>{sync.state}</b>
        <span>· Last synced with TikTok Seller Center: <b>{sync.last || 'never'}</b>{sync.ageMin != null ? ` (${sync.ageMin} min ago)` : ''}</span>
        <span className="muted">· Every {sync.every} min{sync.found ? ` · ${sync.found} orders found today at the last sync` : ''}</span>
        <button type="button" className="btn" onClick={reload} disabled={load.status === 'loading'}>{load.status === 'loading' ? 'Syncing…' : 'Sync now'}</button>
        {sync.problem && <div className="sync-problem">{sync.problem}</div>}
        {load.status === 'error' && <div className="sync-problem">Could not load the tracker: {load.message} Trying again in {retryIn}s.</div>}
        <div className="muted small">Sync now loads the newest saved sync. New orders are pulled from Seller Center (read-only) every {sync.every} minutes.</div>
      </section>

      {!isToday && <div className="banner">Showing {day}, not today. <button type="button" className="linkbtn" onClick={() => setF({ ...f, day: '' })}>Back to today</button></div>}

      <section className="kpis ft-cards">
        <SumCard label={isToday ? 'Total new orders today' : `Total orders ${day}`} value={sum.total} onClick={() => setF({ ...f, quick: 'all' })} on={f.quick === 'all'} />
        <SumCard label="Pending acknowledgment" value={sum.pending_ack} tone="warn" onClick={() => setF({ ...f, quick: 'pending_ack' })} on={f.quick === 'pending_ack'} />
        <SumCard label="Watchlist alerts" value={sum.watchlist} tone="bad" onClick={() => setF({ ...f, quick: 'watchlist' })} on={f.quick === 'watchlist'} />
        <SumCard label="Orders on hold" value={sum.hold} tone="warn" onClick={() => setF({ ...f, quick: 'hold' })} on={f.quick === 'hold'} />
        <SumCard label="Canceled orders" value={sum.canceled} tone="muted" onClick={() => setF({ ...f, quick: 'canceled' })} on={f.quick === 'canceled'} />
        <SumCard label="Confirmed for shipout" value={sum.confirmed} tone="ok" onClick={() => setF({ ...f, quick: 'confirmed' })} on={f.quick === 'confirmed'} />
      </section>

      <section className="panel">
        <div className="chips" role="group" aria-label="Quick filter">
          {(Object.keys(QUICK) as QuickKey[]).map((k) => (
            <button key={k} type="button" className={`mini ${f.quick === k ? 'on' : ''}`} onClick={() => setF({ ...f, quick: k })}>{QUICK[k].label}</button>
          ))}
        </div>
        <div className="ft-filters">
          <input className="ft-search" type="search" placeholder="Search order ID, customer name or contact number" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
          <label>Affiliate
            <select value={f.affiliate} onChange={(e) => setF({ ...f, affiliate: e.target.value })}>
              <option value="">Any</option><option value="(none)">No affiliate</option>
              {affiliates.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
          <label>Watchlist
            <select value={f.watch} onChange={(e) => setF({ ...f, watch: e.target.value as Filters['watch'] })}>
              <option value="">Any</option><option value="watch">Watchlist only</option><option value="non">Non-watchlist</option>
            </select>
          </label>
          <label>Acknowledged by
            <select value={f.ackBy} onChange={(e) => setF({ ...f, ackBy: e.target.value })}>
              <option value="">Any</option><option value="(none)">Not yet</option><option>Sir Nice</option><option>Sir Lawrence</option>
            </select>
          </label>
          <label>Decision
            <select value={f.decision} onChange={(e) => setF({ ...f, decision: e.target.value })}>
              <option value="">Any</option><option value="(none)">No decision yet</option>
              {DECISIONS.map((d) => <option key={d}>{d}</option>)}
            </select>
          </label>
          <label>Order date
            <input type="date" value={toInputDate(day)} max={toInputDate(today)} onChange={(e) => { const v = fromInputDate(e.target.value); if (v) setF({ ...f, day: v === today ? '' : v }); }} />
          </label>
          <span className="ft-export">
            <select value={exportKey} onChange={(e) => setExportKey(e.target.value as ExportKey)} aria-label="What to export">
              {(Object.keys(EXPORTS) as ExportKey[]).map((k) => <option key={k} value={k}>{EXPORTS[k].label}</option>)}
            </select>
            <button type="button" className="btn primary" onClick={doExport} disabled={!ofDay.length}>Export to Excel</button>
          </span>
        </div>

        <p className="muted small">{rows.length} of {ofDay.length} orders shown. Red rows are orders from a watchlisted affiliate. Decisions here update this tracker only; nothing is changed in TikTok Seller Center.</p>

        <div className="tablewrap">
          <table className="ft-table">
            <thead>
              <tr>
                {th('order_ts', 'Order date')}{th('order_id', 'Order ID')}{th('name', 'Full name')}
                <th>Contact number</th><th>Order details</th>
                {th('amount', 'Total amount')}{th('affiliate', 'Affiliate')}
                <th>Watchlist warning</th>
                {th('ack', 'Acknowledged by')}{th('decision', 'Order action')}{th('last_updated_ts', 'Last updated (TikTok)')}
                <th>Last synced</th><th>History</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.order_id} className={o.watchlist ? 'wl' : ''}>
                  <td className="nowrap">{o.order_date || '—'}{o.tiktok_status && <div className="muted small">{o.tiktok_status}</div>}</td>
                  <td className="mono">{o.order_id}</td>
                  <td>{o.name || '—'}</td>
                  <td className="nowrap">{o.contact || '—'}{o.note && <div className="contact-why">{o.note}</div>}</td>
                  <td className="ft-details">{o.details || '—'}</td>
                  <td className="num nowrap">{peso(o.amount, o.amount_text)}{o.payment && <div className="muted small">{o.payment}</div>}</td>
                  <td>{o.affiliate || <span className="muted">No affiliate</span>}{o.affiliate_name && o.affiliate_name !== o.affiliate && <div className="muted small">{o.affiliate_name}</div>}</td>
                  <td>{o.watchlist ? <span className="wl-tag">WATCHLIST ALERT</span> : <span className="muted">—</span>}</td>
                  <td><AckCell orderId={o.order_id} ack={o.ack ? { by: o.ack.by, at: o.ack.at } : undefined} onPick={pickAck} /></td>
                  <td><DecisionCell o={o} onSave={setDecision} /></td>
                  <td className="nowrap small">{o.last_updated || '—'}{(o.tiktok_event || o.last_updated === o.order_date) && <div className="muted small">{o.tiktok_event || 'Customer created order'}</div>}</td>
                  <td className="nowrap small muted">{o.last_synced || '—'}</td>
                  <td><button type="button" className="linkbtn" onClick={() => setHistoryOf(o)}>{o.history.length ? `${o.history.length} change${o.history.length > 1 ? 's' : ''}` : 'None'}</button></td>
                </tr>
              ))}
              {!rows.length && (
                <tr><td colSpan={13} className="muted empty">
                  {load.status === 'loading' && !data ? 'Loading…' : ofDay.length ? 'No orders match these filters.' : `No orders${isToday ? ' yet today' : ` on ${day}`}.`}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {historyOf && <HistoryModal o={historyOf} onClose={() => setHistoryOf(null)} />}
    </div>
  );
}

function SumCard({ label, value, tone, on, onClick }: { label: string; value: number; tone?: 'ok' | 'warn' | 'bad' | 'muted'; on?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`card card-btn ft-card ${tone ? `ft-${tone}` : ''} ${on ? 'on' : ''}`} onClick={onClick}>
      <div className="card-label">{label}</div>
      <div className="card-num">{value.toLocaleString('en-US')}</div>
    </button>
  );
}

const DEC_CLASS: Record<string, string> = { HOLD: 'dec-hold', CANCELED: 'dec-cancel', 'CONFIRM FOR SHIPOUT': 'dec-ok' };

function DecisionCell({ o, onSave }: { o: NewOrder; onSave: (id: string, decision: string, reason: string) => Promise<void> }) {
  const cur = o.decision?.decision || '';
  const [pick, setPick] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const save = async (decision: string, why: string) => {
    if (decision === 'CANCELED' && !why.trim()) { setErr('A cancellation reason is required.'); return; }
    setBusy(true); setErr('');
    try { await onSave(o.order_id, decision, why.trim()); setPick(''); setReason(''); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const choose = (v: string) => {
    setErr('');
    if (v === 'HOLD' || v === 'CANCELED') { setPick(v); setReason(''); return; }
    if (v === '__clear') { save('', ''); return; }
    if (v) save(v, '');
  };

  return (
    <div className="dec">
      {cur && (
        <div className={`dec-chip ${DEC_CLASS[cur] || ''}`}>
          {cur}
          <div className="dec-meta">{o.decision?.who ? `${o.decision.who} · ` : ''}{o.decision?.at}</div>
          {o.decision?.reason && <div className="dec-meta">Reason: {o.decision.reason}</div>}
        </div>
      )}
      {!pick && (
        <select className="ack-pick" value="" disabled={busy} aria-label={`Fulfillment decision, order ${o.order_id}`} onChange={(e) => choose(e.target.value)}>
          <option value="">{cur ? 'Change decision…' : 'Fulfillment decision…'}</option>
          {DECISIONS.filter((d) => d !== cur).map((d) => <option key={d} value={d}>{d}</option>)}
          {cur && <option value="__clear">Clear decision</option>}
        </select>
      )}
      {pick && (
        <form className="dec-form" onSubmit={(e) => { e.preventDefault(); save(pick, reason); }}>
          <div className="small"><b>{pick}</b>: {pick === 'CANCELED' ? 'reason (required)' : 'reason for holding'}</div>
          <textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} required={pick === 'CANCELED'} maxLength={500} />
          <div className="row">
            <button type="submit" className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
            <button type="button" className="btn" onClick={() => { setPick(''); setErr(''); }} disabled={busy}>Cancel</button>
          </div>
        </form>
      )}
      {busy && !pick && <span className="note"> Saving…</span>}
      {err && <div className="bad small">Not saved: {err}</div>}
    </div>
  );
}

function HistoryModal({ o, onClose }: { o: NewOrder; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={`Activity log for order ${o.order_id}`} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-box">
        <div className="modal-head">
          <h2>Activity log · {o.order_id}</h2>
          <button type="button" className="btn" onClick={onClose}>Close</button>
        </div>
        {o.history.length ? (
          <div className="tablewrap">
            <table>
              <thead><tr><th>When</th><th>What</th><th>From</th><th>To</th><th>Reason</th><th>By (name on the site)</th><th>PIN</th></tr></thead>
              <tbody>
                {o.history.map((h, i) => (
                  <tr key={i}>
                    <td className="nowrap">{h.at}</td><td>{h.what}</td><td>{h.from || '—'}</td><td>{h.to || 'Cleared'}</td>
                    <td>{h.reason || '—'}</td><td>{h.who || '—'}</td><td>{h.pin}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="muted">No acknowledgment or decision has been recorded for this order yet.</p>}
      </div>
    </div>
  );
}
