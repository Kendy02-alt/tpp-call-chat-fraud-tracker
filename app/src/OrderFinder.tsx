import { forwardRef, useState } from 'react';
import type { Ack, Acks, Proof } from './api';
import { CONFIG } from './config';
import { contactGap, findOrders, isCanceledOrder, isNew, isStale, orderOutcome, orderTerms, type MergedOrder } from './tracker';
import { ProofCell } from './Proofs';

const fmtAmt = (n: number | null) => (n == null ? '—' : '₱' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const sellerCenterUrl = (id: string) => `https://seller-ph.tiktok.com/order/detail?order_no=${encodeURIComponent(id)}&shop_region=PH`;

function Field({ label, value, wide }: { label: string; value: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`kv ${wide ? 'wide' : ''}`}>
      <div className="kv-l">{label}</div>
      <div className="kv-v">{value === '' || value == null ? '—' : value}</div>
    </div>
  );
}

export function OrderCard({ o, proofs, canEdit, onView, onAdd, ack }: { o: MergedOrder; proofs: Proof[]; canEdit: boolean; onView: () => void; onAdd: () => void; ack?: Ack }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(o.order_id); setCopied(true); setTimeout(() => setCopied(false), 1200); } catch { /* clipboard blocked */ }
  };
  const b = o.bty;
  return (
    <article className="order-card" id={`order-${o.order_id}`}>
      <div className="order-card-head">
        <div>
          <div className="order-id">{o.order_id}</div>
          <div className="note">{o.order_date || 'Order date not recorded'} · {o.tiktok_status || 'TikTok status unknown'}</div>
        </div>
        <div className="toolbar">
          {(() => { const out = orderOutcome(o); return <span className={`tag out-${out.tone}`}>{out.label}</span>; })()}
          {isNew(o) && <span className="tag new">NEW</span>}
          {isStale(o, CONFIG.staleHours) && <span className="tag stale">NOT UPDATED</span>}
          {o.source === 'bty' && <span className="tag bty">FROM BTY ONLY</span>}
          {o.source === 'proof' && <span className="tag bty">PROOF ONLY</span>}
          {o.from_bty && <span className="tag bty">RESULT FROM BTY</span>}
          {b?.conflict && <span className="tag new">CHECK: RESULTS DIFFER</span>}
          <button type="button" className="mini" onClick={copy}>{copied ? 'Copied' : 'Copy ID'}</button>
          <a className="mini" href={sellerCenterUrl(o.order_id)} target="_blank" rel="noopener noreferrer">Open in Seller Center</a>
        </div>
      </div>

      <h3>Order &amp; customer</h3>
      <div className="kv-grid">
        <Field label="Customer" value={o.customer} />
        <Field label="Contact number" value={o.contact} />
        {contactGap(o) && <Field label="Why no number" value={contactGap(o)} />}
        <Field label="TikTok username" value={o.username} />
        <Field label="Affiliate" value={o.affiliate} />
        <Field label="Product / quantity" value={o.product} />
        <Field label="Amount" value={fmtAmt(o.amount)} />
        <Field label="TikTok status" value={o.tiktok_status} />
        <Field label="Status last checked" value={o.status_checked} />
        <Field label="Acknowledged by" value={ack ? `${ack.by} · ${ack.at}` : 'Not yet'} />
      </div>

      <h3>Chat &amp; call</h3>
      <div className="kv-grid">
        <Field label="Chat message sent" value={o.chat_sent} />
        <Field label="Replied on chat" value={o.replied ? 'Yes' : 'No'} />
        <Field label="Customer answer" value={o.answer} />
        <Field label="Called" value={o.called ? 'Yes' : 'No'} />
        <Field label="Call result" value={<>{o.call_result || 'Not called'}{o.from_bty && <span className="note"> (from BTY)</span>}</>} />
        <Field label="Call date" value={o.call_date} />
        <Field label="Next action" value={<b>{o.next_action}</b>} />
        <Field label="Verified by" value={o.verified_by} />
        <Field label="Remarks" value={o.remarks} wide />
      </div>

      {b && (
        <>
          <h3>BTY workbook (live)</h3>
          {b.conflict && <p className="err">{b.conflict}. Check the call log before acting.</p>}
          <div className="kv-grid">
            <Field label="Case status" value={b.case_status} />
            <Field label="Call outcome" value={b.outcome} />
            <Field label="Latest call result (as entered)" value={b.result} />
            <Field label="Verification status" value={b.verif_status} />
            <Field label="Verified by / time" value={[b.verified_by, b.verified_at].filter(Boolean).join(' · ')} />
            <Field label="Release authorization" value={b.release} />
            <Field label="On hold list" value={b.on_hold_list ? 'Yes (HOLD_FOR_VERIFICATION)' : 'No'} />
            <Field label="Monitoring status" value={b.monitoring} />
            <Field label="Risk flag" value={b.risk} wide />
            <Field label="BTY next action" value={b.next} wide />
            {b.note && <Field label="Note" value={b.note} wide />}
          </div>
        </>
      )}

      <h3>Proof</h3>
      <ProofCell orderId={o.order_id} proofs={proofs} canEdit={canEdit} onView={onView} onAdd={onAdd} canceled={isCanceledOrder(o)} />
      {canEdit && isCanceledOrder(o) && <p className="note">This order is canceled, so no new photo or video can be added. Proof saved earlier stays viewable.</p>}
    </article>
  );
}

export const OrderFinder = forwardRef<HTMLInputElement, {
  query: string; setQuery: (q: string) => void; orders: MergedOrder[]; ready: boolean;
  proofsFor: (id: string) => Proof[]; canEdit: boolean; onView: (id: string) => void; onAdd: (id: string) => void;
  acks?: Acks;
}>(function OrderFinder({ query, setQuery, orders, ready, proofsFor, canEdit, onView, onAdd, acks }, ref) {
  const terms = orderTerms(query);
  const results = ready ? findOrders(orders, query) : [];
  const missing = terms.filter((t) => t.length >= 15 && !orders.some((o) => o.order_id === t));
  return (
    <section className="panel finder" id="find-order">
      <div className="finder-head">
        <h2>Find an order</h2>
        <span className="note">Paste one or more order IDs, or type part of one. Searches the tracker, every order in the BTY workbook (older ones included) and every order that has a proof. Press <kbd>/</kbd> to jump here.</span>
      </div>
      <div className="toolbar">
        <input ref={ref} type="search" className="search big" inputMode="numeric" autoComplete="off"
          placeholder="e.g. 587509248800687946 or the last 6 digits" aria-label="Find order by ID"
          value={query} onChange={(e) => setQuery(e.target.value)} />
        {query && <button type="button" className="btn" onClick={() => setQuery('')}>Clear</button>}
      </div>
      {terms.length > 0 && ready && (
        <p className="note">
          {results.length ? `${results.length} order${results.length > 1 ? 's' : ''} found${results.length >= 25 ? ' (showing the first 25)' : ''}.` : 'No matching order in the tracker, the BTY workbook or the proofs.'}
          {missing.length > 0 && results.length > 0 && <> Not found: {missing.join(', ')}.</>}
        </p>
      )}
      {terms.length === 0 && query.trim() !== '' && <p className="note">Type at least 4 digits of an order ID.</p>}
      <div className="order-results">
        {results.map((o) => (
          <OrderCard key={o.order_id} o={o} proofs={proofsFor(o.order_id)} canEdit={canEdit} ack={acks?.[o.order_id]}
            onView={() => onView(o.order_id)} onAdd={() => onAdd(o.order_id)} />
        ))}
      </div>
    </section>
  );
});
