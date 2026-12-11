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
/** Units in an order: the "(N units)" total if given, else the sum of each "xN". */
export function units(o: Pick<Order, 'product'>): number {
  const p = o.product || '';
  const t = p.match(/\((\d+)\s*units?\)/i);
  if (t) return Number(t[1]);
  let n = 0;
  for (const m of p.matchAll(/\bx\s*(\d+)/gi)) n += Number(m[1]);
  return n;
}
export const isHighVolume = (o: Order, minPhp = 8000, maxUnits = 5) => (o.amount ?? 0) >= minPhp || units(o) > maxUnits;
export const needsAction = (o: Order) => isOpen(o) && !/^none/i.test(o.next_action || '');

export interface DateRange { from: string; to: string }
export const inRange = (o: Order, r: DateRange) => (!r.from || o.order_day >= r.from) && (!r.to || o.order_day <= r.to);

/** What each summary card counts, so a card can list its orders. */
export const KPI_LISTS: Record<string, { title: string; test: (o: Order) => boolean }> = {
  need_call: { title: 'Need a call now', test: (o) => isOpen(o) && /^call/i.test(o.next_action || '') },
  never_called: { title: 'New – never called', test: isNew },
  confirmed: { title: 'Confirmed', test: isConfirmed },
  denied: { title: 'Denied', test: isDenied },
  no_answer: { title: 'No answer', test: isNoAnswer },
  high_volume: { title: 'High volume', test: (o) => isHighVolume(o) },
  orders: { title: 'Orders tracked', test: () => true },
};

export function kpiList<T extends Order>(orders: T[], r: DateRange, key: string): T[] {
  const k = KPI_LISTS[key];
  if (!k) return [];
  return orders.filter((o) => inRange(o, r) && k.test(o)).sort((a, b) => (b.order_ts || 0) - (a.order_ts || 0));
}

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
    high_volume: rows.filter((o) => isHighVolume(o)).length,
    canceled: rows.filter(isCanceled).length,
  };
}

export interface ReportStatus { generated: string; reportId?: string; session?: string }

/** "2026-12-10 08:40 PHT" (or "12/10/2026 8:40 AM") → epoch ms, read as Philippine time. */
export function reportTime(s?: string | null): number | null {
  if (!s) return null;
  let m = s.match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})/);
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 8, +m[5]);
  m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})\s*([AP]M)?/i);
  if (m) {
    let h = +m[4] % 12;
    if (m[6] && m[6].toUpperCase() === 'PM') h += 12;
    if (!m[6]) h = +m[4];
    return Date.UTC(+m[3], +m[1] - 1, +m[2], h - 8, +m[5]);
  }
  return null;
}

export function freshness(orders: Order[], staleHours: number, now = Date.now(), reportTs: number | null = null) {
  // The newest order that has come in counts as an update too: whichever is later, it or the report, sets the time.
  let newest: Order | null = null;
  for (const o of orders) if (o.order_ts && o.order_ts <= now && (!newest || o.order_ts > (newest.order_ts || 0))) newest = o;
  const orderTs = newest?.order_ts || 0;
  const fallback = Math.max(0, ...orders.map((o) => o.status_checked_ts || 0));
  const base = reportTs ?? fallback;
  const last = Math.max(base, orderTs);
  const basis: 'order' | 'report' | 'tracker' = last && last === orderTs && orderTs > base ? 'order' : reportTs != null ? 'report' : 'tracker';
  const lastCall = Math.max(0, ...orders.filter((o) => o.called).map((o) => o.call_ts || 0));
  const hours = last ? (now - last) / 36e5 : null;
  return {
    last_updated: last || null,
    basis,
    newest_order_id: newest?.order_id || '',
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

export function needList<T extends Order>(orders: T[], r: DateRange): T[] {
  return orders
    .filter((o) => inRange(o, r) && needsAction(o))
    .sort((a, b) => Number(isNew(b)) - Number(isNew(a)) || (b.order_ts || 0) - (a.order_ts || 0));
}

export interface ListFilter { search: string; outcome: string; verifier: string; proof: string }

export function allList<T extends Order>(orders: T[], r: DateRange, f: ListFilter, proofCount: (id: string) => number): T[] {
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

/* ---------------- BTY workbook (live) ---------------- */

export interface BtyTables { hold?: string[][]; register?: string[][] }

export interface BtyInfo {
  case_status: string;
  outcome: string;
  result: string;
  release: string;
  next: string;
  risk: string;
  verif_status: string;
  verified_by: string;
  verified_at: string;
  note: string;
  monitoring: string;
  tiktok_status: string;
  last_call: string;
  on_hold_list: boolean;
  conflict: string;
}

export interface MergedOrder extends Order {
  source: 'tracker' | 'bty' | 'proof';
  from_bty: boolean; // call result taken from BTY because the tracker had none or only "no answer"
  bty: BtyInfo | null;
}

const norm = (h: string) => String(h || '').replace(/[✎]/g, '').replace(/\(.*?\)/g, '').trim().toLowerCase();

function indexer(header: string[]) {
  const hs = header.map(norm);
  return (...names: string[]) => {
    for (const n of names) { const i = hs.findIndex((h) => h.startsWith(n)); if (i >= 0) return i; }
    return -1;
  };
}

function rowsById(table?: string[][]) {
  const m = new Map<string, (k: number) => string>();
  if (!table || table.length < 2) return { m, find: indexer([]) };
  const find = indexer(table[0]);
  for (const r of table.slice(1)) {
    const id = String(r[0] || '').trim();
    if (/^\d{15,}$/.test(id)) m.set(id, (k: number) => (k >= 0 && r[k] != null ? String(r[k]).trim() : ''));
  }
  return { m, find };
}

const OUTCOME_MAP: Record<string, string> = {
  'CUSTOMER CONFIRMED': 'Confirmed',
  'CUSTOMER DENIED': 'Denied',
  'NO ANSWER / UNREACHABLE': 'No Answer',
};

export function nextActionFor(o: Pick<Order, 'tiktok_status' | 'called' | 'call_result' | 'answer'>): string {
  if (/^cancel/i.test(o.tiktok_status || '')) return 'None: order canceled';
  if (/in transit|delivered|completed/i.test(o.tiktok_status || '')) return 'None: already shipped';
  if (o.call_result === 'Denied' || o.answer === 'NO') return 'Customer denied: cancel and document';
  if (o.call_result === 'Confirmed' || o.answer === 'YES') return 'Confirmed: release for shipping';
  if (o.called && !o.call_result) return 'Record the call result';
  if (o.called) return `Call again: ${o.call_result}`;
  return 'Call the customer';
}

function statusFromMonitoring(m: string, caseStatus: string): string {
  if (/cancel/i.test(m)) return 'Canceled';
  if (/delivered/i.test(m)) return 'Delivered';
  if (/in transit/i.test(m)) return 'In transit';
  if (/^closed - (canceled|denied)/i.test(caseStatus)) return 'Canceled';
  if (/unresolved|outstanding/i.test(m) || /^outstanding/i.test(caseStatus)) return 'Awaiting shipment';
  return '';
}

/**
 * Overlays the BTY workbook (live) on the tracker rows:
 * - attaches case status, call outcome, release authorization, risk flag, verifier and note;
 * - fills a missing call result, or replaces "no answer", with BTY's derived outcome;
 * - adds orders that are on BTY's hold list but not yet in the tracker.
 */
export function mergeBty(orders: Order[], bty?: BtyTables | null, opts: { all?: boolean } = {}): MergedOrder[] {
  const reg = rowsById(bty?.register);
  const hold = rowsById(bty?.hold);
  const R = {
    result: reg.find('latest call result'), verif: reg.find('verification status'), last: reg.find('last call date'),
    outcome: reg.find('call outcome'), tiktok: reg.find('current tiktok order status'), release: reg.find('release authorization'),
    caseS: reg.find('case status'), next: reg.find('next action'), risk: reg.find('risk flag'),
    name: reg.find('customer name'), contact: reg.find('contact number'), affiliate: reg.find('affiliate'), amount: reg.find('order amount'),
  };
  const H = {
    date: hold.find('order date'), user: hold.find('tiktok username'), name: hold.find('customer name'), contact: hold.find('contact number'),
    product: hold.find('product'), amount: hold.find('order amount'), affiliate: hold.find('affiliate'), risk: hold.find('risk flag'),
    verif: hold.find('verification status'), result: hold.find('call result'), by: hold.find('verified by'), at: hold.find('verification timestamp'),
    release: hold.find('release authorization'), monitoring: hold.find('current monitoring status'), note: hold.find('note'),
  };

  const info = (id: string): BtyInfo | null => {
    const r = reg.m.get(id);
    const h = hold.m.get(id);
    if (!r && !h) return null;
    const g = (fr: ((k: number) => string) | undefined, k: number) => (fr ? fr(k) : '');
    return {
      case_status: g(r, R.caseS), outcome: g(r, R.outcome), result: g(h, H.result) || g(r, R.result),
      release: g(h, H.release) || g(r, R.release), next: g(r, R.next), risk: g(h, H.risk) || g(r, R.risk),
      verif_status: g(h, H.verif) || g(r, R.verif), verified_by: g(h, H.by), verified_at: g(h, H.at), note: g(h, H.note),
      monitoring: g(h, H.monitoring), tiktok_status: g(r, R.tiktok), last_call: g(r, R.last), on_hold_list: !!h, conflict: '',
    };
  };

  const out: MergedOrder[] = orders.map((o) => {
    const b = info(o.order_id);
    const m: MergedOrder = { ...o, source: 'tracker', from_bty: false, bty: b };
    if (!b) return m;
    const mapped = OUTCOME_MAP[b.outcome.toUpperCase()] || '';
    const conclusive = (x: string) => x === 'Confirmed' || x === 'Denied';
    if (mapped && (!o.call_result || (isNoAnswer(o) && conclusive(mapped)))) {
      m.call_result = mapped;
      m.called = true;
      if (!m.call_date) m.call_date = b.verified_at || b.last_call;
      m.from_bty = true;
    } else if (mapped && conclusive(mapped) && conclusive(o.call_result) && mapped !== o.call_result) {
      b.conflict = `Tracker says ${o.call_result}; BTY says ${mapped}`;
    }
    if (!m.verified_by && b.verified_by) m.verified_by = b.verified_by;
    if (!m.tiktok_status) m.tiktok_status = b.tiktok_status || statusFromMonitoring(b.monitoring, b.case_status);
    if (m.from_bty || !o.next_action) m.next_action = nextActionFor(m);
    return m;
  });

  // Orders on BTY's hold list that the tracker doesn't have yet.
  const known = new Set(orders.map((o) => o.order_id));
  const minDay = orders.reduce((d, o) => (o.order_day && (!d || o.order_day < d) ? o.order_day : d), '');
  for (const [id, h] of hold.m) {
    if (known.has(id)) continue;
    const b = info(id)!;
    const r = reg.m.get(id);
    const od = h(H.date);
    const day = phDay(od);
    if (!opts.all && minDay && day && day < minDay) continue;
    const mapped = OUTCOME_MAP[b.outcome.toUpperCase()] || '';
    const amt = Number((h(H.amount) || (r ? r(R.amount) : '')).replace(/[^0-9.-]/g, ''));
    const o: MergedOrder = {
      order_id: id, order_day: day, order_date: od, order_ts: phTimestamp(od),
      customer: h(H.name) || (r ? r(R.name) : ''), contact: h(H.contact) || (r ? r(R.contact) : ''), username: h(H.user),
      affiliate: h(H.affiliate) || (r ? r(R.affiliate) : ''), product: h(H.product),
      amount: Number.isFinite(amt) && amt ? amt : null,
      tiktok_status: b.tiktok_status || statusFromMonitoring(b.monitoring, b.case_status),
      status_checked: '', status_checked_ts: null, chat_sent: '', replied: false, answer: '',
      called: !!mapped, call_date: mapped ? b.verified_at || b.last_call : '', call_ts: null, call_result: mapped,
      call_check: '', next_action: '', remarks: b.note ? `From BTY hold list. ${b.note}` : 'From BTY hold list (not yet in the tracker tab).',
      verified_by: b.verified_by, source: 'bty', from_bty: !!mapped, bty: b,
    };
    o.next_action = nextActionFor(o);
    out.push(o);
    known.add(id);
  }

  // For search only: every other order in BTY's call register (older cases included).
  if (opts.all) {
    for (const [id, r] of reg.m) {
      if (known.has(id)) continue;
      const b = info(id)!;
      const mapped = OUTCOME_MAP[b.outcome.toUpperCase()] || '';
      const amt = Number(r(R.amount).replace(/[^0-9.-]/g, ''));
      const o: MergedOrder = {
        order_id: id, order_day: '', order_date: '', order_ts: null,
        customer: r(R.name), contact: r(R.contact), username: '', affiliate: r(R.affiliate), product: '',
        amount: Number.isFinite(amt) && amt ? amt : null,
        tiktok_status: b.tiktok_status || statusFromMonitoring('', b.case_status),
        status_checked: '', status_checked_ts: null, chat_sent: '', replied: false, answer: '',
        called: !!mapped, call_date: mapped ? b.last_call : '', call_ts: null, call_result: mapped,
        call_check: '', next_action: '', remarks: 'From BTY call register only.',
        verified_by: '', source: 'bty', from_bty: !!mapped, bty: b,
      };
      o.next_action = nextActionFor(o);
      out.push(o);
    }
  }
  return out;
}

/** Splits pasted text into order-ID search terms (digits only, at least 4). */
export function orderTerms(q: string): string[] {
  return [...new Set((q.match(/\d{4,}/g) || []).map((t) => t.trim()))];
}

export function findOrders<T extends Order>(orders: T[], q: string, limit = 25): T[] {
  const terms = orderTerms(q);
  if (!terms.length) return [];
  const exact: T[] = [];
  const partial: T[] = [];
  for (const o of orders) {
    if (terms.includes(o.order_id)) exact.push(o);
    else if (terms.some((t) => o.order_id.includes(t))) partial.push(o);
  }
  const ord = (a: T, b: T) => (b.order_ts || 0) - (a.order_ts || 0);
  return [...exact.sort(ord), ...partial.sort(ord)].slice(0, limit);
}

/** Search-only stubs for orders that have proofs but are in neither the tracker nor the BTY workbook. */
export function proofOnlyOrders(known: { order_id: string }[], proofs: { order_id: string; note: string; uploaded_at: string }[]): MergedOrder[] {
  const have = new Set(known.map((o) => o.order_id));
  const byId = new Map<string, { note: string; uploaded_at: string }[]>();
  for (const p of proofs) {
    if (have.has(p.order_id) || !/^\d{15,}$/.test(p.order_id)) continue;
    if (!byId.has(p.order_id)) byId.set(p.order_id, []);
    byId.get(p.order_id)!.push(p);
  }
  const out: MergedOrder[] = [];
  for (const [id, list] of byId) {
    const note = (list.find((p) => p.note) || list[0]).note || '';
    const result = note.split(' · ')[0] || '';
    const mapped = /denied|did not order/i.test(result) ? 'Denied' : /confirm/i.test(result) ? 'Confirmed' : /no answer|unreachable|hang/i.test(result) ? 'No Answer' : '';
    out.push({
      order_id: id, order_day: '', order_date: '', order_ts: null, customer: '', contact: '', username: '', affiliate: '', product: '',
      amount: null, tiktok_status: '', status_checked: '', status_checked_ts: null, chat_sent: '', replied: false, answer: '',
      called: !!mapped, call_date: '', call_ts: null, call_result: mapped, call_check: '',
      next_action: mapped ? 'See proof note' : 'Check the order in Seller Center',
      remarks: `Only found in the proofs (not in the tracker or BTY workbook). Proof note: ${note.replace(/\s*\[msgr:[^\]]*\]/, '')}`,
      verified_by: '', source: 'proof', from_bty: false, bty: null,
    });
  }
  return out;
}

/* ---------------- Order outcome (status shown in the card lists) ---------------- */

export type Tone = 'ok' | 'info' | 'warn' | 'bad' | 'muted';
export interface Outcome { key: string; label: string; tone: Tone }

export const OUTCOMES: Outcome[] = [
  { key: 'sale', label: 'Converted to sale', tone: 'ok' },
  { key: 'transit', label: 'Shipped, in transit', tone: 'info' },
  { key: 'cleared', label: 'Cleared, awaiting shipment', tone: 'info' },
  { key: 'hold', label: 'On hold', tone: 'warn' },
  { key: 'pending', label: 'Awaiting shipment, not verified', tone: 'warn' },
  { key: 'fraud', label: 'Canceled: fraud (customer denied)', tone: 'bad' },
  { key: 'unverified', label: 'Canceled: not verified', tone: 'warn' },
  { key: 'canceled', label: 'Canceled', tone: 'muted' },
  { key: 'returned', label: 'Returned / failed delivery', tone: 'bad' },
  { key: 'other', label: 'Other', tone: 'muted' },
];
const OUT = Object.fromEntries(OUTCOMES.map((o) => [o.key, o]));

/** Where an order ended up: sale, canceled as fraud, on hold, and so on. */
export function orderOutcome(o: MergedOrder | Order): Outcome {
  const b = (o as MergedOrder).bty || null;
  const st = (o.tiktok_status || '').toLowerCase();
  const caseS = (b?.case_status || '').toUpperCase();
  const mon = (b?.monitoring || '').toUpperCase();
  const release = (b?.release || '').toUpperCase();
  if (/return|rts|failed deliver|undeliver/.test(st)) return OUT.returned;
  if (/completed|delivered/.test(st) || /DELIVERED/.test(mon)) return OUT.sale;
  if (/in transit|shipped|out for delivery/.test(st) || /IN TRANSIT/.test(mon)) return OUT.transit;
  if (/^cancel/.test(st) || /CANCEL/.test(mon) || /^CLOSED - (CANCELED|DENIED)/.test(caseS)) {
    if (isDenied(o) || /DENIED/.test(caseS)) return OUT.fraud;
    if (isConfirmed(o)) return OUT.canceled;
    if (/NOT VERIFIED/.test(caseS) || isNoAnswer(o)) return OUT.unverified;
    return OUT.canceled;
  }
  if (isOpen(o) || /UNRESOLVED|OUTSTANDING/.test(mon + ' ' + caseS)) {
    const released = /RELEASE AUTHORIZED/.test(caseS) || (/AUTHORI[SZ]ED|RELEASED|APPROVED/.test(release) && !/NOT/.test(release));
    if (isConfirmed(o) || released) return OUT.cleared;
    if (b?.on_hold_list || /HOLD/.test((b?.result || '').toUpperCase())) return OUT.hold;
    return OUT.pending;
  }
  return o.tiktok_status ? { key: 'other', label: o.tiktok_status, tone: 'muted' } : OUT.other;
}

/** Canceled orders (fraud, not verified or any other cancellation) take no new proof. */
export const isCanceledOrder = (o: MergedOrder | Order) => ['fraud', 'unverified', 'canceled'].includes(orderOutcome(o).key);
