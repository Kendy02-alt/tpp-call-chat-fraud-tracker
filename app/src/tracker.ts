// Parsing and calculations for the Chat_Call_Tracker tab.
// Same rules as the earlier Claude dashboard, so the numbers match.

export interface Order {
  order_id: string;
  order_day: string; // yyyy-mm-dd (Philippine time)
  order_date: string;
  order_ts: number | null;
  customer: string;
  contact: string;
  username: string;
  affiliate: string;
  product: string;
  amount: number | null;
  tiktok_status: string;
  status_checked: string;
  status_checked_ts: number | null;
  chat_sent: string;
  replied: boolean;
  answer: string;
  called: boolean;
  call_date: string;
  call_ts: number | null;
  call_result: string;
  call_check: string;
  next_action: string;
  remarks: string;
  verified_by: string;
}

const COLS = {
  order_id: 'order id', username: 'tiktok username', order_date: 'order date',
  customer: 'customer name', contact: 'contact number', affiliate: 'affiliate',
  product: 'product', amount: 'order amount', tiktok_status: 'tiktok order status',
  status_checked: 'status checked', chat_sent: 'chat message sent', replied: 'replied',
  answer: 'customer answer', called: 'called', call_date: 'call date',
  call_result: 'call result', call_check: 'call check', next_action: 'next action',
  remarks: 'remarks', verified_by: 'verified by',
} as const;

interface Parts { y: number; mo: number; d: number; h: number; mi: number }

export function dateParts(s: string): Parts | null {
  const m = String(s || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm]))?/);
  if (!m) return null;
  const h = m[4] ? (Number(m[4]) % 12) + (/p/i.test(m[6]) ? 12 : 0) : 0;
  return { y: Number(m[3]), mo: Number(m[1]), d: Number(m[2]), h, mi: m[5] ? Number(m[5]) : 0 };
}

/** Sheet dates are Philippine time (UTC+8). */
export function phTimestamp(s: string): number | null {
  const p = dateParts(s);
  return p ? Date.UTC(p.y, p.mo - 1, p.d, p.h - 8, p.mi) : null;
}

export function phDay(s: string): string {
  const p = dateParts(s);
  return p ? `${p.y}-${String(p.mo).padStart(2, '0')}-${String(p.d).padStart(2, '0')}` : '';
}

/** values = rows from the Sheets API, first row = headers. */
export function parseTracker(values: unknown[][]): Order[] {
  if (!values || !values.length) throw new Error('The Chat_Call_Tracker tab returned no rows.');
  const hdr = values[0].map((h) => String(h ?? '').trim().toLowerCase());
  const idx = Object.fromEntries(
    Object.entries(COLS).map(([k, name]) => [k, hdr.findIndex((h) => h.startsWith(name))]),
  ) as Record<keyof typeof COLS, number>;
  if (idx.order_id < 0) throw new Error('No "Order ID" column found in the Chat_Call_Tracker tab.');
  const cell = (r: unknown[], k: keyof typeof COLS) => (idx[k] >= 0 && r[idx[k]] != null ? String(r[idx[k]]).trim() : '');
  const out: Order[] = [];
  for (const r of values.slice(1)) {
    const id = cell(r, 'order_id');
    if (!/^\d{6,}$/.test(id)) continue;
    const amt = Number(cell(r, 'amount').replace(/[^0-9.-]/g, ''));
    const od = cell(r, 'order_date');
    const sc = cell(r, 'status_checked');
    const cd = cell(r, 'call_date');
    out.push({
      order_id: id, order_day: phDay(od), order_date: od, order_ts: phTimestamp(od),
      customer: cell(r, 'customer'), contact: cell(r, 'contact'), username: cell(r, 'username'),
      affiliate: cell(r, 'affiliate'), product: cell(r, 'product'),
      amount: cell(r, 'amount') !== '' && Number.isFinite(amt) ? amt : null,
      tiktok_status: cell(r, 'tiktok_status'), status_checked: sc, status_checked_ts: phTimestamp(sc),
      chat_sent: cell(r, 'chat_sent'), replied: cell(r, 'replied').toUpperCase() === 'TRUE',
      answer: cell(r, 'answer'), called: cell(r, 'called').toUpperCase() === 'TRUE',
      call_date: cd, call_ts: phTimestamp(cd), call_result: cell(r, 'call_result'),
      call_check: cell(r, 'call_check'), next_action: cell(r, 'next_action'),
      remarks: cell(r, 'remarks'), verified_by: cell(r, 'verified_by'),
    });
  }
  return out;
}

export const isOpen = (o: Order) => /^(awaiting shipment|awaiting collection|unpaid)/i.test(o.tiktok_status || '');
export const isCanceled = (o: Order) => /^cancel/i.test(o.tiktok_status || '');
export const isConfirmed = (o: Order) => o.call_result === 'Confirmed' || o.answer === 'YES';
export const isDenied = (o: Order) => o.call_result === 'Denied' || o.answer === 'NO';
export const isNoAnswer = (o: Order) => /^(no answer|cannot be reached|wrong number)$/i.test(o.call_result || '');
export const isNew = (o: Order) => isOpen(o) && !o.called;
export const isStale = (o: Order, staleHours: number, now = Date.now()) =>
  isOpen(o) && (!o.status_checked_ts || now - o.status_checked_ts > staleHours * 36e5);
export const needsAction = (o: Order) => isOpen(o) && !/^none/i.test(o.next_action || '');

export interface DateRange { from: string; to: string }
export const inRange = (o: Order, r: DateRange) => (!r.from || o.order_day >= r.from) && (!r.to || o.order_day <= r.to);

export function summary(orders: Order[], r: DateRange) {
  const rows = orders.filter((o) => inRange(o, r));
  return {
    orders: rows.length,
    need_action: rows.filter(needsAction).length,
    need_call: rows.filter((o) => isOpen(o) && /^call/i.test(o.next_action || '')).length,
    never_called_open: rows.filter(isNew).length,
    called: rows.filter((o) => o.called).length,
    confirmed: rows.filter(isConfirmed).length,
    denied: rows.filter(isDenied).length,
    no_answer: rows.filter(isNoAnswer).length,
    canceled: rows.filter(isCanceled).length,
  };
}

export function freshness(orders: Order[], staleHours: number, now = Date.now()) {
  const last = Math.max(0, ...orders.map((o) => o.status_checked_ts || 0));
  const lastCall = Math.max(0, ...orders.filter((o) => o.called).map((o) => o.call_ts || 0));
  const hours = last ? (now - last) / 36e5 : null;
  return {
    last_updated: last || null,
    hours_since_update: hours,
    is_updated: hours != null && hours <= staleHours,
    stale_open: orders.filter((o) => isStale(o, staleHours, now)).length,
    new_not_called: orders.filter(isNew).length,
    last_call: lastCall || null,
  };
}

export interface DayRow { day: string; confirmed: number; denied: number; no_answer: number; not_called: number; total: number; called: number; coverage_pct: number }

export function daily(orders: Order[], r: DateRange): DayRow[] {
  const by = new Map<string, DayRow>();
  for (const o of orders) {
    if (!o.order_day || !inRange(o, r)) continue;
    const d = by.get(o.order_day) || { day: o.order_day, confirmed: 0, denied: 0, no_answer: 0, not_called: 0, total: 0, called: 0, coverage_pct: 0 };
    d.total += 1;
    if (o.called) d.called += 1;
    if (isConfirmed(o)) d.confirmed += 1;
    else if (isDenied(o)) d.denied += 1;
    else if (o.called) d.no_answer += 1;
    else d.not_called += 1;
    by.set(o.order_day, d);
  }
  return [...by.values()]
    .sort((a, b) => a.day.localeCompare(b.day))
    .map((d) => ({ ...d, coverage_pct: d.total ? Math.round((d.called / d.total) * 1000) / 10 : 0 }));
}

export function needList(orders: Order[], r: DateRange): Order[] {
  return orders
    .filter((o) => inRange(o, r) && needsAction(o))
    .sort((a, b) => Number(isNew(b)) - Number(isNew(a)) || (b.order_ts || 0) - (a.order_ts || 0));
}

export interface ListFilter { search: string; outcome: string; verifier: string; proof: string }

export function allList(orders: Order[], r: DateRange, f: ListFilter, proofCount: (id: string) => number): Order[] {
  const s = f.search.trim().toLowerCase();
  return orders
    .filter((o) => {
      if (!inRange(o, r)) return false;
      if (s && ![o.order_id, o.customer, o.username, o.affiliate, o.contact].some((x) => String(x || '').toLowerCase().includes(s))) return false;
      switch (f.outcome) {
        case 'Confirmed': if (!isConfirmed(o)) return false; break;
        case 'Denied': if (!isDenied(o)) return false; break;
        case 'noanswer': if (!isNoAnswer(o)) return false; break;
        case 'notcalled': if (o.called) return false; break;
        case 'open': if (!isOpen(o)) return false; break;
        case 'canceled': if (!isCanceled(o)) return false; break;
      }
      if (f.verifier === 'none' && o.verified_by) return false;
      if (f.verifier && f.verifier !== 'none' && o.verified_by !== f.verifier) return false;
      if (f.proof === 'with' && proofCount(o.order_id) === 0) return false;
      if (f.proof === 'without' && proofCount(o.order_id) > 0) return false;
      return true;
    })
    .sort((a, b) => (b.order_ts || 0) - (a.order_ts || 0));
}

export const fmtPH = (t: number | null) =>
  t ? new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(t)) : 'none yet';

export const todayPH = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
export const shiftDay = (iso: string, days: number) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
