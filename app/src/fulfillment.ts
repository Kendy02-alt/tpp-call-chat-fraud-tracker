// Fulfillment New Orders Tracker: pure logic (no React), so it can be tested.
//
// Data comes from the backend action "newOrders":
//   - orders:    rows of the NEW_ORDERS tab (tracker sheet), filled every hour from TikTok Seller Center
//   - sync:      the NEW_ORDERS_SYNC tab (Status, Last synced (PHT), Orders found today, Message, Sync every (minutes))
//   - watchlist: ACTIVE creator usernames from AFFILIATE_WATCHLIST
//   - acks / decisions: every change, oldest first (ACKNOWLEDGEMENTS and FULFILLMENT_DECISIONS tabs)

export const DECISIONS = ['HOLD', 'CANCELED', 'CONFIRM FOR SHIPOUT'] as const;
export type Decision = (typeof DECISIONS)[number];

export interface AckRow { order_id: string; by: string; at: string; who: string; pin: string }
export interface DecisionRow { order_id: string; decision: string; reason: string; who: string; at: string; pin: string; previous: string }

export interface NewOrdersPayload {
  header: string[];
  orders: string[][];
  sync: Record<string, string>;
  watchlist: string[];
  acks: AckRow[];
  decisions: DecisionRow[];
  today: string; // M/d/yyyy in PHT, from the server
  serverTime: string;
}

export interface NewOrder {
  order_id: string;
  order_date: string;
  order_ts: number | null;
  day: string; // M/d/yyyy
  name: string;
  contact: string;
  details: string;
  amount: number | null;
  amount_text: string;
  payment: string;
  affiliate: string; // creator username (unique @handle)
  affiliate_name: string;
  tiktok_status: string;
  first_seen: string;
  /** When this tracker last read the order from Seller Center. Changes every sync; never used as the order's time. */
  last_synced: string;
  /** Newest timestamp in the order's TikTok "Order history" (column N), as TikTok shows it. */
  tiktok_updated: string;
  /** The TikTok Order history event at that time (column O), e.g. "Order ready to ship". */
  tiktok_event: string;
  note: string;
  watchlist: boolean;
  ack: AckRow | null;
  decision: DecisionRow | null;
  /** TikTok's own last update for the order: column N, or the order's creation time (column B) when TikTok shows nothing newer. Never the sync time. */
  last_updated: string;
  last_updated_ts: number | null;
  history: HistoryItem[];
}

export interface HistoryItem {
  at: string;
  ts: number | null;
  what: 'Acknowledged by' | 'Fulfillment decision';
  from: string;
  to: string;
  reason: string;
  who: string;
  pin: string;
}

const COL = {
  id: 0, date: 1, name: 2, contact: 3, details: 4, amount: 5, payment: 6,
  affiliate: 7, affiliateName: 8, status: 9, firstSeen: 10, lastSynced: 11, note: 12,
  tiktokUpdated: 13, tiktokEvent: 14,
};

const g = (r: string[], i: number) => (r[i] ?? '').toString().trim();

/** "12/18/2026 11:30:46 AM", "12/18/2026 11:30 AM" or "2026-12-18 11:30 PHT" (Philippine time) → epoch ms. */
export function phTime(s: string): number | null {
  const t = String(s || '').trim();
  let m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AaPp][Mm])?)?/);
  if (m) {
    let h = m[4] ? Number(m[4]) : 0;
    if (m[7]) h = (h % 12) + (/p/i.test(m[7]) ? 12 : 0);
    return Date.UTC(Number(m[3]), Number(m[1]) - 1, Number(m[2]), h - 8, m[5] ? Number(m[5]) : 0, m[6] ? Number(m[6]) : 0);
  }
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  if (m) return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), (m[4] ? Number(m[4]) : 0) - 8, m[5] ? Number(m[5]) : 0);
  return null;
}

/** M/d/yyyy of an epoch in Philippine time. */
export function phDay(ts: number): string {
  const d = new Date(ts + 8 * 36e5);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`;
}

export const normHandle = (s: string) => String(s || '').trim().replace(/^@/, '').toLowerCase();

export function buildOrders(p: NewOrdersPayload): NewOrder[] {
  const watch = new Set((p.watchlist || []).map(normHandle).filter(Boolean));
  const acksBy = new Map<string, AckRow[]>();
  for (const a of p.acks || []) acksBy.set(a.order_id, [...(acksBy.get(a.order_id) || []), a]);
  const decBy = new Map<string, DecisionRow[]>();
  for (const d of p.decisions || []) decBy.set(d.order_id, [...(decBy.get(d.order_id) || []), d]);

  const seen = new Set<string>();
  const out: NewOrder[] = [];
  // Last row for an ID wins (the sheet should hold one per ID; this guards against duplicates).
  for (const r of [...(p.orders || [])].reverse()) {
    const id = g(r, COL.id);
    if (!/^\d{15,}$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    const ts = phTime(g(r, COL.date));
    const amountText = g(r, COL.amount);
    const amount = amountText ? Number(amountText.replace(/[^0-9.-]/g, '')) : null;
    const aff = g(r, COL.affiliate);
    const acks = acksBy.get(id) || [];
    const decs = decBy.get(id) || [];
    const lastAck = acks.length ? acks[acks.length - 1] : null;
    const lastDec = decs.length ? decs[decs.length - 1] : null;

    const history: HistoryItem[] = [];
    let prevAck = '';
    for (const a of acks) {
      history.push({ at: a.at, ts: phTime(a.at), what: 'Acknowledged by', from: prevAck, to: a.by, reason: '', who: a.who, pin: a.pin });
      prevAck = a.by;
    }
    for (const d of decs) {
      history.push({ at: d.at, ts: phTime(d.at), what: 'Fulfillment decision', from: d.previous, to: d.decision, reason: d.reason, who: d.who, pin: d.pin });
    }
    history.sort((a, b) => (b.ts ?? 0) - (a.ts ?? 0));

    // "Last updated" is TikTok's time for the order, never the sync time or an acknowledgement/decision time
    // (those stay in History). Use the newest TikTok Order history timestamp; fall back to the order's creation time.
    const tkUpd = g(r, COL.tiktokUpdated);
    const tkUpdTs = phTime(tkUpd);
    const useTk = tkUpdTs != null && (ts == null || tkUpdTs >= ts);
    const lu = useTk ? tkUpd : g(r, COL.date);
    const luTs = useTk ? tkUpdTs : ts;

    out.push({
      order_id: id,
      order_date: g(r, COL.date),
      order_ts: ts,
      day: ts != null ? phDay(ts) : '',
      name: g(r, COL.name),
      contact: g(r, COL.contact),
      details: g(r, COL.details),
      amount: amount != null && !Number.isNaN(amount) ? amount : null,
      amount_text: amountText,
      payment: g(r, COL.payment),
      affiliate: aff,
      affiliate_name: g(r, COL.affiliateName),
      tiktok_status: g(r, COL.status),
      first_seen: g(r, COL.firstSeen),
      last_synced: g(r, COL.lastSynced),
      tiktok_updated: tkUpd,
      tiktok_event: g(r, COL.tiktokEvent),
      note: g(r, COL.note),
      // Missing affiliate → never flagged. Match on the exact creator username, not the display name.
      watchlist: !!aff && watch.has(normHandle(aff)),
      ack: lastAck && lastAck.by ? lastAck : null,
      decision: lastDec && lastDec.decision ? lastDec : null,
      last_updated: lu,
      last_updated_ts: luTs,
      history,
    });
  }
  return out.sort((a, b) => (b.order_ts ?? 0) - (a.order_ts ?? 0));
}

/* ---------------- sync status ---------------- */

export type SyncState = 'Connected' | 'Syncing' | 'Disconnected';

export function syncStatus(sync: Record<string, string>, now = Date.now()) {
  const status = (sync['Status'] || '').trim();
  const last = sync['Last synced (PHT)'] || '';
  const lastTs = phTime(last);
  const every = Math.max(5, Number(sync['Sync every (minutes)']) || 60);
  const ageMin = lastTs != null ? Math.round((now - lastTs) / 60000) : null;
  let state: SyncState;
  let problem = '';
  if (/^sync(ing)?\b/i.test(status) && ageMin != null && ageMin < 30) state = 'Syncing';
  else if (/disconnect|fail|error/i.test(status)) { state = 'Disconnected'; problem = sync['Message'] || status; }
  else if (lastTs == null) { state = 'Disconnected'; problem = 'No sync has run yet.'; }
  else if (ageMin! > every * 1.5 + 10) {
    state = 'Disconnected';
    problem = `The last sync was ${ageMin} minutes ago; one runs every ${every} minutes. The list may be missing newer orders.`;
  } else state = 'Connected';
  return { state, status, last, lastTs, ageMin, every, problem, message: sync['Message'] || '', found: sync['Orders found today'] || '' };
}

/* ---------------- summary, filters ---------------- */

export function summarize(rows: NewOrder[]) {
  return {
    total: rows.length,
    pending_ack: rows.filter((o) => !o.ack).length,
    watchlist: rows.filter((o) => o.watchlist).length,
    hold: rows.filter((o) => o.decision?.decision === 'HOLD').length,
    canceled: rows.filter((o) => o.decision?.decision === 'CANCELED').length,
    confirmed: rows.filter((o) => o.decision?.decision === 'CONFIRM FOR SHIPOUT').length,
  };
}

export const QUICK = {
  all: { label: 'All orders', test: (_o: NewOrder) => true },
  watchlist: { label: 'Watchlist alerts', test: (o: NewOrder) => o.watchlist },
  pending_ack: { label: 'Pending acknowledgment', test: (o: NewOrder) => !o.ack },
  hold: { label: 'On hold', test: (o: NewOrder) => o.decision?.decision === 'HOLD' },
  canceled: { label: 'Canceled', test: (o: NewOrder) => o.decision?.decision === 'CANCELED' },
  confirmed: { label: 'Confirmed for shipout', test: (o: NewOrder) => o.decision?.decision === 'CONFIRM FOR SHIPOUT' },
} as const;
export type QuickKey = keyof typeof QUICK;

export interface Filters {
  day: string; // M/d/yyyy
  quick: QuickKey;
  q: string; // order ID, customer name or contact number
  affiliate: string; // '' any, '(none)' no affiliate, else username
  watch: '' | 'watch' | 'non';
  ackBy: string; // '' any, '(none)' pending, else name
  decision: string; // '' any, '(none)' no decision, else decision
}

export function applyFilters(rows: NewOrder[], f: Filters): NewOrder[] {
  const q = f.q.trim().toLowerCase();
  const digits = q.replace(/\D/g, '');
  return rows.filter((o) => {
    if (f.day && o.day !== f.day) return false;
    if (!QUICK[f.quick].test(o)) return false;
    if (q) {
      const hit = o.order_id.includes(digits || q) || o.name.toLowerCase().includes(q)
        || (digits.length >= 4 && o.contact.replace(/\D/g, '').includes(digits));
      if (!hit) return false;
    }
    if (f.affiliate === '(none)' ? !!o.affiliate : f.affiliate && normHandle(o.affiliate) !== normHandle(f.affiliate)) return false;
    if (f.watch === 'watch' && !o.watchlist) return false;
    if (f.watch === 'non' && o.watchlist) return false;
    if (f.ackBy === '(none)' ? !!o.ack : f.ackBy && o.ack?.by !== f.ackBy) return false;
    if (f.decision === '(none)' ? !!o.decision : f.decision && o.decision?.decision !== f.decision) return false;
    return true;
  });
}

export type SortKey = 'order_ts' | 'order_id' | 'name' | 'amount' | 'affiliate' | 'ack' | 'decision' | 'last_updated_ts';

export function sortRows(rows: NewOrder[], key: SortKey, dir: 1 | -1): NewOrder[] {
  const v = (o: NewOrder): string | number => {
    switch (key) {
      case 'ack': return o.ack?.by || '';
      case 'decision': return o.decision?.decision || '';
      case 'amount': return o.amount ?? -1;
      case 'order_ts': return o.order_ts ?? 0;
      case 'last_updated_ts': return o.last_updated_ts ?? 0;
      default: return String(o[key] || '').toLowerCase();
    }
  };
  return [...rows].sort((a, b) => {
    const x = v(a), y = v(b);
    return (x < y ? -1 : x > y ? 1 : 0) * dir;
  });
}

/* ---------------- export ---------------- */

export const EXPORTS = {
  all: { label: 'All orders received today', test: (_o: NewOrder) => true },
  watchlist: { label: 'Watchlist orders only', test: (o: NewOrder) => o.watchlist },
  hold: { label: 'Orders on hold', test: (o: NewOrder) => o.decision?.decision === 'HOLD' },
  canceled: { label: 'Canceled orders', test: (o: NewOrder) => o.decision?.decision === 'CANCELED' },
  confirmed: { label: 'Confirmed for shipout', test: (o: NewOrder) => o.decision?.decision === 'CONFIRM FOR SHIPOUT' },
} as const;
export type ExportKey = keyof typeof EXPORTS;

export const EXPORT_HEADER = [
  'Order Date', 'Order ID', 'Full Name', 'Contact Number', 'Order Details', 'Total Amount (PHP)', 'Payment',
  'Affiliate (username)', 'Affiliate Name', 'Watchlist Warning', 'TikTok Status',
  'Acknowledged By', 'Acknowledged At', 'Fulfillment Decision', 'Decision Reason', 'Decided By', 'Decided At',
  'Last Updated (TikTok)', 'TikTok Last Event', 'Last Synced (tracker)', 'Note',
];

export function exportRow(o: NewOrder): (string | number | null)[] {
  return [
    o.order_date, o.order_id, o.name, o.contact, o.details, o.amount, o.payment,
    o.affiliate, o.affiliate_name, o.watchlist ? 'WATCHLIST ALERT' : '', o.tiktok_status,
    o.ack?.by || '', o.ack?.at || '', o.decision?.decision || '', o.decision?.reason || '', o.decision?.who || '', o.decision?.at || '',
    o.last_updated, o.tiktok_event || (o.last_updated === o.order_date ? 'Customer created order' : ''), o.last_synced, o.note,
  ];
}
