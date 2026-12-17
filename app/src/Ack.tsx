// "Acknowledged by": Fulfillment (Sir Nice or Sir Lawrence) marks an order as checked for verification.
// Both the viewer PIN and the editor PIN can set it. Saved in the BTY workbook's ACKNOWLEDGEMENTS tab.

import { useState } from 'react';
import { ACK_PEOPLE, type Ack } from './api';

export function AckCell({ orderId, ack, onPick }: {
  orderId: string;
  ack: Ack | undefined;
  onPick: (orderId: string, by: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const pick = async (by: string) => {
    if (by === (ack?.by || '')) return;
    setBusy(true); setErr('');
    try { await onPick(orderId, by); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  return (
    <div className="ack">
      <select className={`ack-pick${ack ? ' on' : ''}`} value={ack?.by || ''} disabled={busy}
        aria-label={`Acknowledged by, order ${orderId}`} onChange={(e) => pick(e.target.value)}>
        <option value="">Not yet</option>
        {ACK_PEOPLE.map((p) => <option key={p} value={p}>{p}</option>)}
      </select>
      {busy && <span className="note"> Saving…</span>}
      {!busy && ack && <div className="note nowrap">{ack.at}</div>}
      {err && <div className="bad">Not saved: {err}</div>}
    </div>
  );
}
