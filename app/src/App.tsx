import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CONFIG } from './config';
import { PinError, acknowledge, fetchData, fetchProofs, fetchVersion, loadSession, saveSession, type Acks, type Proof, type Session } from './api';
import { AckCell } from './Ack';
import { FulfillmentTracker } from './Fulfillment';
import {
  allList, contactGap, daily, fmtPH, freshness, kpiList, KPI_LISTS, units, orderOutcome, OUTCOMES, isCanceledOrder, reportTime, type ReportStatus, isNew, isStale, mergeBty, proofOnlyOrders, needList, parseTracker, shiftDay, summary, todayPH,
  type BtyTables, type DateRange, type ListFilter, type MergedOrder, type Order,
} from './tracker';
import { OrderFinder } from './OrderFinder';
import { CoverageLine, OutcomeBars, SERIES } from './Charts';
import { ProofCell, ProofUpload, ProofViewer } from './Proofs';

const fmtNum = (n: number) => n.toLocaleString('en-US');
/** Contact number, or the reason it is missing (masked by TikTok, not extracted yet, …). */
function Contact({ o }: { o: MergedOrder }) {
  const why = contactGap(o);
  return (
    <span className="contact">
      <span className="nowrap">{o.contact || '—'}</span>
      {why && <span className="contact-why">{why}</span>}
    </span>
  );
}
/** Call Result exactly as typed in the Excel: HOLD_FOR_VERIFICATION first, then the call register, then the tracker tab. */
const excelCallResult = (o: MergedOrder) => o.bty?.result || o.call_result || '—';
const fmtAmt = (n: number | null) => (n == null ? '—' : n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

const RANGES: Record<string, { label: string; get: () => DateRange }> = {
  all: { label: 'All dates', get: () => ({ from: '', to: '' }) },
  today: { label: 'Today', get: () => ({ from: todayPH(), to: todayPH() }) },
  '7d': { label: 'Last 7 days', get: () => ({ from: shiftDay(todayPH(), -6), to: todayPH() }) },
  month: { label: 'This month', get: () => ({ from: todayPH().slice(0, 8) + '01', to: todayPH() }) },
  lastmonth: {
    label: 'Last month',
    get: () => { const end = shiftDay(todayPH().slice(0, 8) + '01', -1); return { from: end.slice(0, 8) + '01', to: end }; },
  },
};

type Load = { status: 'idle' | 'loading' | 'ok' | 'error'; message?: string; at?: number };

export default function App() {
  const [session, setSession] = useState<Session | null>(() => loadSession());
  const [signErr, setSignErr] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [nameInput, setNameInput] = useState(() => loadSession()?.name || '');
  const [checking, setChecking] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);
  const [bty, setBty] = useState<BtyTables | null>(null);
  const [report, setReport] = useState<ReportStatus | null>(null);
  const [kpiOpen, setKpiOpen] = useState<string | null>(null);
  const [query, setQuery] = useState(() => { try { return decodeURIComponent((location.hash.match(/order=([^&]*)/) || [])[1] || ''); } catch { return ''; } });
  const finderRef = useRef<HTMLInputElement>(null);
  const [proofs, setProofs] = useState<Proof[]>([]);
  const view = useView();
  const [ftKey, setFtKey] = useState(0);
  const [acks, setAcks] = useState<Acks>({});
  const [load, setLoad] = useState<Load>({ status: 'idle' });
  const [proofLoad, setProofLoad] = useState<Load>({ status: 'idle' });
  const [range, setRange] = useState<DateRange>({ from: '', to: '' });
  const [filter, setFilter] = useState<ListFilter>({ search: '', outcome: '', verifier: '', proof: '' });
  const [viewing, setViewing] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [, setTick] = useState(0);

  const handleErr = useCallback((e: unknown, set: (l: Load) => void) => {
    if (e instanceof PinError) { saveSession(null); setSession(null); setSignErr('Your PIN no longer works. Enter the current PIN.'); }
    set({ status: 'error', message: (e as Error).message });
  }, []);

  const refreshProofs = useCallback(async (s: Session) => {
    setProofLoad((l) => ({ ...l, status: 'loading' }));
    try { const r = await fetchProofs(s.pin); setProofs(r.proofs); setProofLoad({ status: 'ok', at: Date.now() }); }
    catch (e) { handleErr(e, setProofLoad); }
  }, [handleErr]);

  const pickAck = useCallback(async (orderId: string, by: string) => {
    if (!session) return;
    const r = await acknowledge(session, orderId, by);
    setAcks(r.acks || {});
  }, [session]);

  const refresh = useCallback(async (s: Session) => {
    setLoad((l) => ({ ...l, status: 'loading' }));
    try {
      const r = await fetchData(s.pin);
      setOrders(parseTracker(r.tracker));
      setBty(r.bty || null);
      setReport(r.report || null);
      setAcks(r.acks || {});
      setProofs(r.proofs);
      setLoad({ status: 'ok', at: Date.now() });
      setProofLoad({ status: 'ok', at: Date.now() });
      if (r.role !== s.role) { const next = { ...s, role: r.role }; saveSession(next); setSession(next); }
    } catch (e) { handleErr(e, setLoad); }
  }, [handleErr]);

  // Reload as soon as either sheet changes: a cheap version check every few seconds,
  // plus a full reload every few minutes and whenever the page comes back into view.
  const version = useRef('');
  useEffect(() => {
    if (!session) return;
    let busy = false;
    const check = async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const v = (await fetchVersion(session.pin)).version;
        if (version.current && v !== version.current) { setFtKey((k) => k + 1); await refresh(session); }
        version.current = v;
      } catch { /* the next check or full reload will catch up */ }
      finally { busy = false; }
    };
    refresh(session).then(check);
    const poll = setInterval(check, CONFIG.changeCheckSeconds * 1000);
    const t = setInterval(() => refresh(session), CONFIG.autoRefreshMinutes * 60_000);
    const clock = setInterval(() => setTick((n) => n + 1), 60_000); // keeps "hours since" current
    const onShow = () => { if (!document.hidden) check(); };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', onShow);
    return () => {
      clearInterval(poll); clearInterval(t); clearInterval(clock);
      document.removeEventListener('visibilitychange', onShow);
      window.removeEventListener('focus', onShow);
    };
  }, [session, refresh]);

  const doSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    const pin = pinInput.trim().toUpperCase();
    const name = nameInput.trim();
    if (!name) return setSignErr('Enter your name. It is saved with any proof you add.');
    if (!pin) return setSignErr('Enter the PIN.');
    setSignErr(''); setChecking(true);
    try {
      const r = await fetchData(pin);
      const s: Session = { pin, role: r.role, name };
      saveSession(s);
      setOrders(parseTracker(r.tracker));
      setBty(r.bty || null);
      setReport(r.report || null);
      setAcks(r.acks || {});
      setProofs(r.proofs);
      setLoad({ status: 'ok', at: Date.now() });
      setProofLoad({ status: 'ok', at: Date.now() });
      setSession(s);
      setPinInput('');
    } catch (err) { setSignErr((err as Error).message); }
    finally { setChecking(false); }
  };

  const proofsByOrder = useMemo(() => {
    const m = new Map<string, Proof[]>();
    for (const p of proofs) { if (!m.has(p.order_id)) m.set(p.order_id, []); m.get(p.order_id)!.push(p); }
    for (const list of m.values()) list.sort((a, b) => a.uploaded_at.localeCompare(b.uploaded_at));
    return m;
  }, [proofs]);
  const proofsFor = (id: string) => proofsByOrder.get(id) || [];

  const merged: MergedOrder[] = useMemo(() => mergeBty(orders, bty), [orders, bty]);
  const searchable: MergedOrder[] = useMemo(() => {
    const base = mergeBty(orders, bty, { all: true });
    return [...base, ...proofOnlyOrders(base, proofs)];
  }, [orders, bty, proofs]);
  const btyOnly = merged.filter((o) => o.source === 'bty').length;
  const btyFilled = merged.filter((o) => o.from_bty).length;
  const sum = useMemo(() => summary(merged, range), [merged, range]);
  const reportTs = reportTime(report?.generated);
  const fresh = freshness(merged, CONFIG.staleHours, Date.now(), reportTs, bty?.holdEditedAt ?? null);
  const reportLabel = fresh.basis === 'sheet'
    ? 'a call result was logged in HOLD_FOR_VERIFICATION'
    : fresh.basis === 'order'
    ? `new order ${fresh.newest_order_id} came in`
    : fresh.basis === 'report'
      ? `${report?.reportId ? report.reportId + ' · ' : ''}from FULFILLMENT_HOLD_REPORT`
      : 'no report time found, using the tracker';
  const days = useMemo(() => daily(merged, range), [merged, range]);
  const needs = useMemo(() => needList(merged, range), [merged, range]);
  const all = useMemo(() => allList(merged, range, filter, (id) => (proofsByOrder.get(id) || []).length), [merged, range, filter, proofsByOrder]);

  useEffect(() => {
    // Keeps the order search in the address (#order=…) on the TikTok page only, so a
    // bookmarked or reloaded #/fulfillment address stays on the tracker.
    if (view !== 'tiktok') return;
    const t = setTimeout(() => {
      const q = query.trim();
      const hash = q ? `#order=${encodeURIComponent(q)}` : (location.hash.startsWith('#/tiktok') ? location.hash : '');
      if (hash === location.hash) return;
      history.replaceState(null, '', location.pathname + location.search + hash);
    }, 300);
    return () => clearTimeout(t);
  }, [query, view]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) { e.preventDefault(); finderRef.current?.focus(); finderRef.current?.select(); }
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, []);

  const openOrder = (id: string) => {
    setQuery(id);
    requestAnimationFrame(() => document.getElementById('find-order')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const idButton = (id: string) => (
    <button type="button" className="idlink" onClick={() => openOrder(id)} title="Open order details">{id}</button>
  );
  const ready = load.status === 'ok' || (load.status === 'loading' && orders.length > 0);
  const n = (v: number) => (ready ? fmtNum(v) : '—');

  if (!CONFIG.scriptUrl) return <Setup />;
  if (!session) {
    return (
      <div className="page signin">
        <Header />
        <form className="panel narrow form" onSubmit={doSignIn}>
          <h2>Enter the tracker PIN</h2>
          <p className="note">Ask the Order Control team for the PIN. The viewer PIN shows the tracker and proof. The editor PIN can also add and remove proof.</p>
          <label className="field">Your name<input type="text" value={nameInput} maxLength={60} autoComplete="name" onChange={(e) => setNameInput(e.target.value)} placeholder="e.g. Kennedy" /></label>
          <label className="field">PIN<input type="password" value={pinInput} autoComplete="current-password" onChange={(e) => setPinInput(e.target.value)} /></label>
          <div className="toolbar"><button type="submit" className="btn primary" disabled={checking}>{checking ? 'Checking…' : 'Open tracker'}</button></div>
          {signErr && <p className="err">{signErr}</p>}
        </form>
      </div>
    );
  }
  const canEdit = session.role === 'edit';

  const activeRange = Object.entries(RANGES).find(([, r]) => { const g = r.get(); return g.from === range.from && g.to === range.to; })?.[0];

  const signOut = () => { saveSession(null); setSession(null); setOrders([]); setProofs([]); setLoad({ status: 'idle' }); };
  const tiktokPage = (
    <div className="page">
      <Header>
        <div className="who">
          <span>{session.name} · {canEdit ? 'Editor' : 'Viewer'}</span>
          <button type="button" className="btn" onClick={() => refresh(session)} disabled={load.status === 'loading'}>{load.status === 'loading' ? 'Refreshing…' : 'Refresh'}</button>
          <button type="button" className="btn" onClick={signOut}>Sign out</button>
        </div>
      </Header>

      <p className="lead">
        <b>{n(sum.need_action)}</b> open orders need action from our end; <b>{n(sum.need_call)}</b> of them need a call, and <b>{n(sum.never_called_open)}</b> have never been called.
      </p>

      <div className="status">
        {ready && (fresh.is_updated
          ? <div className="pill ok" title={reportLabel}><i className="dot" /><span><strong>Updated</strong> · last update <b>{fmtPH(fresh.last_updated)}</b></span></div>
          : <div className="pill bad" title={reportLabel}><i className="dot" /><span><strong>Not updated</strong> in over {CONFIG.staleHours} hours · last update <b>{fmtPH(fresh.last_updated)}</b></span></div>)}
        {ready && fresh.stale_open > 0 && <div className="pill warn"><i className="dot" /><span><b>{fresh.stale_open}</b> open orders not re-checked in the last {CONFIG.staleHours} hours</span></div>}
        {ready && fresh.new_not_called > 0 && <div className="pill bad"><i className="dot" /><span><b>{fresh.new_not_called}</b> new open orders still waiting for a first call</span></div>}
        {ready && <div className="pill"><i className="dot muted" /><span>Latest call logged: <b>{fmtPH(fresh.last_call)}</b></span></div>}
        {ready && bty && <div className="pill"><i className="dot ok-dot" /><span>BTY workbook read live{btyFilled ? <> · <b>{btyFilled}</b> call results taken from BTY</> : ''}{btyOnly ? <> · <b>{btyOnly}</b> hold-list orders not yet in the tracker tab</> : ''}</span></div>}
        {load.at && <div className="pill"><i className="dot muted" /><span>Data loaded {new Date(load.at).toLocaleTimeString('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })} · updates by itself when the sheets change</span></div>}
      </div>
      {load.status === 'error' && <p className="err">The tracker couldn't load: {load.message}</p>}

      <OrderFinder ref={finderRef} query={query} setQuery={setQuery} orders={searchable} ready={ready}
        proofsFor={proofsFor} canEdit={canEdit} acks={acks} onView={(id) => setViewing(id)} onAdd={(id) => setAdding(id)} />

      <section className="filters" aria-label="Order date filter">
        <label className="field">Order date from<input type="date" value={range.from} min="2025-01-01" max="2027-12-31" onChange={(e) => (e.target.value === '' || e.target.validity.valid) && setRange((r) => ({ ...r, from: e.target.value }))} /></label>
        <label className="field">to<input type="date" value={range.to} min="2025-01-01" max="2027-12-31" onChange={(e) => (e.target.value === '' || e.target.validity.valid) && setRange((r) => ({ ...r, to: e.target.value }))} /></label>
        {Object.entries(RANGES).map(([k, r]) => (
          <button key={k} type="button" className={`btn ${activeRange === k ? 'on' : ''}`} onClick={() => setRange(r.get())}>{r.label}</button>
        ))}
      </section>

      <section className="kpis">
        <Kpi hot label="Need a call now" value={n(sum.need_call)} sub="Open orders: never called or no answer yet" onOpen={() => setKpiOpen('need_call')} />
        <Kpi hot label="New – never called" value={n(sum.never_called_open)} sub="Open orders with no call logged" onOpen={() => setKpiOpen('never_called')} />
        <Kpi label="Confirmed" value={n(sum.confirmed)} sub="Customer confirmed by call or chat" onOpen={() => setKpiOpen('confirmed')} />
        <Kpi label="Denied" value={n(sum.denied)} sub="Customer said they did not order" onOpen={() => setKpiOpen('denied')} />
        <Kpi label="No answer" value={n(sum.no_answer)} sub="No answer, unreachable or wrong number" onOpen={() => setKpiOpen('no_answer')} />
        <Kpi label="High volume" value={n(sum.high_volume)} sub={`₱${CONFIG.highValuePhp.toLocaleString('en-US')}+ or more than ${CONFIG.highUnits} units, not canceled`} onOpen={() => setKpiOpen('high_volume')} />
        <Kpi label="Orders tracked" value={n(sum.orders)} sub={`${n(sum.called)} called · ${n(sum.canceled)} canceled`} onOpen={() => setKpiOpen('orders')} />
      </section>

      <section className="panel">
        <h2>Orders that need action from our end</h2>
        <p className="note">Open orders (awaiting shipment or collection) whose next step is not finished. <span className="tag new">NEW</span> = never called. <span className="tag stale">NOT UPDATED</span> = status not re-checked in the last {CONFIG.staleHours} hours.</p>
        {ready && needs.length === 0 && <p className="note">No open orders need action for the selected dates.</p>}
        <div className="tablewrap">
          <table>
            <thead><tr>
              <th>Flags</th><th>Order ID</th><th>Order date</th><th>Customer</th><th>Contact number</th><th>Product</th>
              <th className="num">Amount (₱)</th><th>Last call result</th><th>Call date</th><th>Call result</th><th>Acknowledged by</th><th>Verified by</th><th>Proof (photo / video)</th>
            </tr></thead>
            <tbody>
              {needs.map((o) => (
                <tr key={o.order_id}>
                  <td className="nowrap">
                    {isNew(o) && <span className="tag new">NEW</span>}
                    {isStale(o, CONFIG.staleHours) && <span className="tag stale">NOT UPDATED</span>}
                    {!isNew(o) && !isStale(o, CONFIG.staleHours) && <span className="tag ok">UPDATED</span>}
                    {o.source === 'bty' && <span className="tag bty">FROM BTY</span>}
                    {o.from_bty && o.source !== 'bty' && <span className="tag bty">BTY RESULT</span>}
                  </td>
                  <td className="nowrap">{idButton(o.order_id)}</td>
                  <td className="nowrap">{o.order_date}</td>
                  <td>{o.customer || '—'}</td>
                  <td><Contact o={o} /></td>
                  <td>{o.product}</td>
                  <td className="num">{fmtAmt(o.amount)}</td>
                  <td>{o.call_result || 'Not called'}{o.from_bty && <span className="note"> (BTY)</span>}</td>
                  <td className="nowrap">{o.call_date || '—'}</td>
                  <td className="remarks">{excelCallResult(o)}</td>
                  <td><AckCell orderId={o.order_id} ack={acks[o.order_id]} onPick={pickAck} /></td>
                  <td>{o.verified_by || '—'}</td>
                  <td><ProofCell orderId={o.order_id} proofs={proofsFor(o.order_id)} canEdit={canEdit} onView={() => setViewing(o.order_id)} onAdd={() => setAdding(o.order_id)} canceled={isCanceledOrder(o)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid2">
        <div className="panel">
          <h2>Orders per day by call outcome</h2>
          <div className="legend">{SERIES.map((s) => <span key={s.key}><i className="sw" style={{ background: s.color }} />{s.label}</span>)}</div>
          {ready ? <OutcomeBars data={days} /> : <p className="note">—</p>}
        </div>
        <div className="panel">
          <h2>Call coverage per day</h2>
          <p className="note">Share of each day's orders that received at least one call.</p>
          {ready ? <CoverageLine data={days} /> : <p className="note">—</p>}
        </div>
      </section>

      <section className="panel">
        <h2>All tracked orders</h2>
        <div className="toolbar">
          <input type="search" className="search" placeholder="Search order ID, customer, username, affiliate or number" aria-label="Search orders"
            value={filter.search} onChange={(e) => setFilter((f) => ({ ...f, search: e.target.value }))} />
          <select aria-label="Call outcome" value={filter.outcome} onChange={(e) => setFilter((f) => ({ ...f, outcome: e.target.value }))}>
            <option value="">All outcomes</option><option value="Confirmed">Confirmed</option><option value="Denied">Denied</option>
            <option value="noanswer">No answer / unreachable</option><option value="notcalled">Not called</option>
            <option value="open">Open orders only</option><option value="canceled">Canceled orders</option>
          </select>
          <select aria-label="Verified by" value={filter.verifier} onChange={(e) => setFilter((f) => ({ ...f, verifier: e.target.value }))}>
            <option value="">Any verifier</option><option value="KENNEDY">KENNEDY</option><option value="IAN">IAN</option><option value="none">Not verified</option>
          </select>
          <select aria-label="Proof" value={filter.proof} onChange={(e) => setFilter((f) => ({ ...f, proof: e.target.value }))}>
            <option value="">Any proof</option><option value="with">With proof</option><option value="without">No proof yet</option>
          </select>
        </div>
        <p className="note">Showing <b>{n(all.length)}</b> orders, newest first.
          {proofLoad.status === 'error' && <span className="bad"> Proof list couldn't load: {proofLoad.message}</span>}
        </p>
        <div className="tablewrap">
          <table>
            <thead><tr>
              <th>Order ID</th><th>Order date</th><th>Customer</th><th>Contact number</th><th>Affiliate</th><th className="num">Amount (₱)</th>
              <th>TikTok status</th><th>Chat sent</th><th>Last call result</th><th>Call date</th><th>Call result</th><th>Verified by</th>
              <th>Proof (photo / video)</th><th>Acknowledged by</th><th>Remarks</th>
            </tr></thead>
            <tbody>
              {all.map((o) => (
                <tr key={o.order_id}>
                  <td className="nowrap">{idButton(o.order_id)}{o.source === 'bty' && <span className="tag bty">FROM BTY</span>}</td>
                  <td className="nowrap">{o.order_date}</td>
                  <td>{o.customer || '—'}</td>
                  <td><Contact o={o} /></td>
                  <td>{o.affiliate || '—'}</td>
                  <td className="num">{fmtAmt(o.amount)}</td>
                  <td className="nowrap">{o.tiktok_status}</td>
                  <td className="nowrap">{o.chat_sent || '—'}</td>
                  <td>{o.call_result || 'Not called'}{o.from_bty && <span className="note"> (BTY)</span>}</td>
                  <td className="nowrap">{o.call_date || '—'}</td>
                  <td className="remarks">{excelCallResult(o)}</td>
                  <td>{o.verified_by || '—'}</td>
                  <td><ProofCell orderId={o.order_id} proofs={proofsFor(o.order_id)} canEdit={canEdit} onView={() => setViewing(o.order_id)} onAdd={() => setAdding(o.order_id)} canceled={isCanceledOrder(o)} /></td>
                  <td><AckCell orderId={o.order_id} ack={acks[o.order_id]} onPick={pickAck} /></td>
                  <td className="remarks">{o.remarks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <details className="notes">
        <summary>How these numbers are worked out</summary>
        <ul>
          <li>Source: the Chat_Call_Tracker tab of the Order Control Monitoring System Google Sheet, plus the BTY workbook's HOLD_FOR_VERIFICATION and CALL_RECON_REGISTER tabs, all read live through the tracker's Apps Script.</li>
          <li>BTY merge: when the tracker has no call result (or only "no answer") and BTY records Customer confirmed, Customer denied or No answer, BTY's result is used and marked "(BTY)". Orders on BTY's hold list that are not in the tracker tab yet are added and tagged FROM BTY. If the two disagree (confirmed vs denied), the order shows "CHECK: RESULTS DIFFER".</li>
          <li>Open order: TikTok status is Awaiting shipment, Awaiting collection or Unpaid.</li>
          <li>Need a call now: open orders whose next action is a call (never called, or called with no answer yet).</li>
          <li>Updated / Not updated: uses whichever is later, the "Report generated (PHT)" line of the FULFILLMENT_HOLD_REPORT tab in the BTY workbook or the newest order that has come in (tracker or BTY hold list). It turns to Not updated when both are older than {CONFIG.staleHours} hours. If the report time can't be read, the newest "Status Checked On" time in the tracker stands in for it.</li>
          <li>Proof: everything added here is saved in the BTY workbook ({CONFIG.proofs.tab} tab), with files in the proof folder on Google Drive.</li>
          <li>The date filter uses each order's creation date (Philippine time).</li>
        </ul>
      </details>

      {kpiOpen && KPI_LISTS[kpiOpen] && (
        <KpiOrders
          title={KPI_LISTS[kpiOpen].title}
          rows={kpiList(merged, range, kpiOpen)}
          rangeLabel={range.from || range.to ? `Orders dated ${range.from || 'the start'} to ${range.to || 'today'}` : 'All order dates'}
          onClose={() => setKpiOpen(null)}
          onOrder={(id) => { setKpiOpen(null); openOrder(id); }}
          extra={kpiOpen === 'high_volume'}
        />
      )}
      {viewing && (
        <ProofViewer orderId={viewing} proofs={proofsFor(viewing)} session={session} onClose={() => setViewing(null)} onChanged={() => refreshProofs(session)} />
      )}
      {adding && !searchable.some((o) => o.order_id === adding && isCanceledOrder(o)) && (
        <ProofUpload orderId={adding} session={session} onClose={() => setAdding(null)}
          onSaved={() => { const id = adding; setAdding(null); refreshProofs(session).then(() => setViewing(id)); }} />
      )}
    </div>
  );

  return (
    <Shell view={view} who={`${session.name} · ${canEdit ? 'Editor' : 'Viewer'}`} onSignOut={signOut}>
      {view === 'fulfillment'
        ? <div className="page"><FulfillmentTracker session={session} reloadKey={ftKey} onPinError={signOut} /></div>
        : tiktokPage}
    </Shell>
  );
}

type View = 'tiktok' | 'fulfillment';
const viewFromHash = (): View => (/^#\/?fulfillment/.test(window.location.hash) ? 'fulfillment' : 'tiktok');

/** Hash route (#/fulfillment), so GitHub Pages needs no server routing. */
function useView(): View {
  const [view, setView] = useState<View>(viewFromHash);
  useEffect(() => {
    const on = () => { setView(viewFromHash()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return view;
}

const NAV: { key: string; label: string; icon: string; href?: string; soon?: boolean }[] = [
  { key: 'tiktok', label: 'TikTok', icon: 'TT', href: '#/tiktok' },
  { key: 'shopee', label: 'Shopee', icon: 'SH', soon: true },
  { key: 'lazada', label: 'Lazada', icon: 'LZ', soon: true },
  { key: 'fulfillment', label: 'Fulfillment New Orders Tracker', icon: 'FT', href: '#/fulfillment' },
];

function Shell({ view, who, onSignOut, children }: { view: View; who: string; onSignOut: () => void; children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('tpp-side') === 'collapsed'; } catch { return false; } });
  const [open, setOpen] = useState(false);
  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    try { localStorage.setItem('tpp-side', next ? 'collapsed' : 'open'); } catch { /* private mode */ }
  };
  useEffect(() => { setOpen(false); }, [view]);
  return (
    <div className="layout">
      <button type="button" className="btn menu-btn" onClick={() => setOpen(true)} aria-label="Open menu">☰ Menu</button>
      {open && <div className="side-scrim" onClick={() => setOpen(false)} />}
      <nav className={`side ${collapsed ? 'collapsed' : ''} ${open ? 'open' : ''}`} aria-label="Platforms">
        <div className="side-top">
          <div className="side-brand">Third Party Platform<br />Order Control</div>
          <button type="button" className="side-toggle" onClick={() => (open ? setOpen(false) : toggle())}
            aria-label={open ? 'Close menu' : collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand' : 'Collapse'}>
            {open ? '×' : collapsed ? '»' : '«'}
          </button>
        </div>
        {NAV.map((n) => n.soon ? (
          <button key={n.key} type="button" className="nav" disabled title={`${n.label}: coming soon`}>
            <span className="nav-icon">{n.icon}</span><span className="nav-text">{n.label}</span><span className="soon">Soon</span>
          </button>
        ) : (
          <a key={n.key} className={`nav ${view === n.key ? 'active' : ''}`} href={n.href} aria-current={view === n.key ? 'page' : undefined} title={n.label}>
            <span className="nav-icon">{n.icon}</span><span className="nav-text">{n.label}</span>
          </a>
        ))}
        <div style={{ marginTop: 'auto' }} className="nav-text small muted">
          <div style={{ padding: '8px 10px' }}>{who}</div>
          <button type="button" className="btn" style={{ marginLeft: 10 }} onClick={onSignOut}>Sign out</button>
        </div>
      </nav>
      <div className="main">{children}</div>
    </div>
  );
}

function Header({ children }: { children?: React.ReactNode }) {
  return (
    <header className="head">
      <div>
        <div className="eyebrow">Third Party Platform · TikTok Shop · Order Control</div>
        <h1>Call &amp; Chat Tracker for Fraud Prevention</h1>
      </div>
      {children}
    </header>
  );
}

function Kpi({ label, value, sub, hot, onOpen }: { label: string; value: string; sub: string; hot?: boolean; onOpen?: () => void }) {
  return (
    <button type="button" className={`card card-btn ${hot ? 'hot' : ''}`} onClick={onOpen} title={`Show the ${label.toLowerCase()} orders`}>
      <div className="card-label">{label}</div>
      <div className="card-num">{value}</div>
      <div className="card-sub">{sub}</div>
    </button>
  );
}

function KpiOrders({ title, rows, rangeLabel, onClose, onOrder, extra }: {
  title: string; rows: MergedOrder[]; rangeLabel: string; onClose: () => void; onOrder: (id: string) => void; extra?: boolean;
}) {
  const [only, setOnly] = useState('');
  const withOutcome = rows.map((o) => ({ o, out: orderOutcome(o) }));
  const counts = new Map<string, { label: string; tone: string; n: number }>();
  for (const { out } of withOutcome) {
    const c = counts.get(out.label) || { label: out.label, tone: out.tone, n: 0 };
    c.n += 1; counts.set(out.label, c);
  }
  const order = OUTCOMES.map((x) => x.label);
  const chips = [...counts.values()].sort((a, b) => (order.indexOf(a.label) + 1 || 99) - (order.indexOf(b.label) + 1 || 99));
  const shown = only ? withOutcome.filter((x) => x.out.label === only) : withOutcome;
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-box">
        <div className="modal-head">
          <h2>{title} · {rows.length.toLocaleString('en-US')} order{rows.length === 1 ? '' : 's'}</h2>
          <button type="button" className="btn" onClick={onClose}>Close</button>
        </div>
        <p className="note">{rangeLabel}. Newest first. Click an order ID for its full details, or a status below to show only those orders.</p>
        {chips.length > 0 && (
          <div className="toolbar">
            <button type="button" className={`mini ${only ? '' : 'on'}`} onClick={() => setOnly('')}>All {rows.length}</button>
            {chips.map((c) => (
              <button key={c.label} type="button" className={`mini out-${c.tone} ${only === c.label ? 'on' : ''}`} onClick={() => setOnly(only === c.label ? '' : c.label)}>{c.label} {c.n}</button>
            ))}
          </div>
        )}
        {rows.length === 0 ? <p className="note">No orders here for the selected dates.</p> : (
          <div className="tablewrap">
            <table>
              <thead><tr><th>Order ID</th><th>Customer name</th><th>Contact number</th><th>Status</th>{extra && <><th className="num">Amount (₱)</th><th className="num">Units</th></>}</tr></thead>
              <tbody>
                {shown.map(({ o, out }) => (
                  <tr key={o.order_id}>
                    <td className="nowrap"><button type="button" className="idlink" onClick={() => onOrder(o.order_id)}>{o.order_id}</button></td>
                    <td>{o.customer || '—'}</td>
                    <td><Contact o={o} /></td>
                    <td><span className={`tag out-${out.tone}`}>{out.label}</span></td>
                    {extra && <><td className="num">{o.amount == null ? '—' : o.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td><td className="num">{units(o) || '—'}</td></>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Setup() {
  return (
    <div className="page">
      <Header />
      <div className="panel narrow">
        <h2>One setup step left</h2>
        <p>Deploy the Apps Script in the BTY workbook as a web app (see <code>apps-script/Code.gs</code>), then paste its URL into <code>scriptUrl</code> in <code>app/src/config.ts</code> and commit to main.</p>
      </div>
    </div>
  );
}
