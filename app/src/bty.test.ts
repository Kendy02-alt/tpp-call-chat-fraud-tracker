import { describe, expect, it } from 'vitest';
import { isCanceledOrder, orderOutcome, isHighVolume, units, freshness, reportTime, findOrders, mergeBty, orderTerms, parseTracker, proofOnlyOrders } from './tracker';

const H = ['Order ID','Order Date','Customer','Contact','TikTok Username','Affiliate','Product','Amount','TikTok Status','Status Checked','Chat Sent','Replied','Answer','Called','Call Date','Call Result','Call Check','Next Action','Remarks','Verified By','Proof'];
const row = (id: string, extra: Partial<Record<string, string>> = {}) => H.map((h) => extra[h] ?? (h === 'Order ID' ? id : h === 'Order Date' ? '12/05/2026 10:00 AM' : ''));
const tracker = [H, row('580000000000000001'), row('580000000000000002', { 'Call Result': 'No Answer', Called: 'TRUE' }), row('580000000000000003', { 'Call Result': 'Confirmed', Called: 'TRUE' })];
const REG = ['Order ID','Order Date','Affiliate Username','Order Amount','Risk Flag','Latest Call Result','Verification Status','Last Call Date','Call Outcome (derived)','Current TikTok Order Status','TikTok Status Last Checked','Release Authorization','Priority','Group','Case Status','Next Action','Record Check / Conflicts','Customer Name (restricted)','Contact Number (restricted)','First Seen','On HOLD_FOR_VERIFICATION?','Cancellation Initiator'];
const reg = (id: string, outcome: string, caseS = 'OUTSTANDING') => REG.map((h) => (h === 'Order ID' ? id : h.startsWith('Call Outcome') ? outcome : h === 'Case Status' ? caseS : ''));
const HOLD = ['Order ID','Order Date','TikTok Username','Customer Name','Contact Number','Product / Quantity','Order Amount','Affiliate','Risk Flag(s)','✎ Verification Status','Fulfillment Recommendation','✎ Call Result','✎ Verified By','✎ Verification Timestamp','✎ Release Authorization','✎ Fulfillment Status','Current Monitoring Status','✎ NOTE'];
const hold = (id: string, o: Partial<Record<string, string>>) => HOLD.map((h) => (h === 'Order ID' ? id : o[h] ?? ''));

describe('mergeBty', () => {
  const orders = parseTracker(tracker);
  const bty = {
    register: [REG, reg('580000000000000001', 'CUSTOMER DENIED'), reg('580000000000000002', 'CUSTOMER CONFIRMED'), reg('580000000000000003', 'CUSTOMER DENIED')],
    hold: [HOLD, hold('580000000000000009', { 'Order Date': '12/09/2026 09:00 AM', 'Customer Name': 'Juan', 'Order Amount': '₱1,299.00', 'Current Monitoring Status': 'UNRESOLVED: awaiting call' }),
      hold('580000000000000001', { '✎ Verified By': 'KENNEDY', '✎ Verification Timestamp': '11:50 AM' })],
  };
  const m = mergeBty(orders, bty);
  const by = (id: string) => m.find((o) => o.order_id === id)!;
  it('fills a missing result from BTY', () => {
    expect(by('580000000000000001').call_result).toBe('Denied');
    expect(by('580000000000000001').from_bty).toBe(true);
    expect(by('580000000000000001').verified_by).toBe('KENNEDY');
    expect(by('580000000000000001').next_action).toBe('Customer denied: cancel and document');
  });
  it('replaces no answer with a conclusive BTY result', () => {
    expect(by('580000000000000002').call_result).toBe('Confirmed');
  });
  it('flags a conflict instead of overwriting', () => {
    expect(by('580000000000000003').call_result).toBe('Confirmed');
    expect(by('580000000000000003').bty?.conflict).toMatch(/Denied/);
  });
  it('adds hold-list orders missing from the tracker', () => {
    const o = by('580000000000000009');
    expect(o.source).toBe('bty');
    expect(o.customer).toBe('Juan');
    expect(o.amount).toBe(1299);
    expect(o.next_action).toBe('Call the customer');
  });
  it('search mode also includes register-only and older orders', () => {
    const b2 = { ...bty, register: [...bty.register, reg('570000000000000077', 'NO ANSWER / UNREACHABLE', 'CLOSED - CANCELED, NOT VERIFIED')],
      hold: [...bty.hold, hold('570000000000000088', { 'Order Date': '10/01/2026 09:00 AM' })] };
    expect(mergeBty(orders, b2).some((o) => o.order_id.startsWith('5700'))).toBe(false);
    const all = mergeBty(orders, b2, { all: true });
    expect(all.find((o) => o.order_id === '570000000000000077')?.call_result).toBe('No Answer');
    expect(all.some((o) => o.order_id === '570000000000000088')).toBe(true);
  });
  it('works without BTY data', () => {
    expect(mergeBty(orders, null)).toHaveLength(3);
  });
});

describe('order search', () => {
  const orders = parseTracker(tracker);
  it('parses pasted lists', () => {
    expect(orderTerms('580000000000000001, 580000000000000002\n0003 ab 12')).toEqual(['580000000000000001', '580000000000000002', '0003']);
  });
  it('finds exact and partial matches', () => {
    expect(findOrders(orders, '580000000000000002').map((o) => o.order_id)).toEqual(['580000000000000002']);
    expect(findOrders(orders, '0003').map((o) => o.order_id)).toEqual(['580000000000000003']);
    expect(findOrders(orders, '12')).toEqual([]);
  });
});

describe('proof-only orders', () => {
  it('adds orders that only exist in the proofs', () => {
    const known = [{ order_id: '580000000000000001' }];
    const out = proofOnlyOrders(known, [
      { order_id: '580000000000000001', note: 'x', uploaded_at: '1' },
      { order_id: '586433883300332845', note: 'CUSTOMER DENIED, did not order · Messenger [msgr:a]', uploaded_at: '1' },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].call_result).toBe('Denied');
    expect(out[0].remarks).not.toMatch(/msgr:/);
  });
});

describe('report time', () => {
  it('reads the report time as Philippine time', () => {
    expect(new Date(reportTime('2026-12-10 08:40 PHT')!).toISOString()).toBe('2026-12-10T00:40:00.000Z');
    expect(new Date(reportTime('12/10/2026 8:40 PM')!).toISOString()).toBe('2026-12-10T12:40:00.000Z');
    expect(reportTime('')).toBeNull();
  });
});

describe('update badge', () => {
  const base = { order_ts: null, status_checked_ts: null, called: false, tiktok_status: '' } as any;
  const rep = reportTime('2026-12-10 08:40 PHT')!;
  it('a newer order counts as an update', () => {
    const later = rep + 3 * 36e5;
    const f = freshness([{ ...base, order_id: '1', order_ts: later }], 24, later + 60e3, rep);
    expect(f.last_updated).toBe(later);
    expect(f.basis).toBe('order');
    expect(f.newest_order_id).toBe('1');
  });
  it('the report wins when it is newer', () => {
    const f = freshness([{ ...base, order_id: '1', order_ts: rep - 36e5 }], 24, rep + 60e3, rep);
    expect(f.last_updated).toBe(rep);
    expect(f.basis).toBe('report');
  });
});

describe('high volume', () => {
  it('reads units and flags big orders', () => {
    expect(units({ product: 'BTYIGOM x3 (3 units)' })).toBe(3);
    expect(units({ product: 'A x2; B x5' })).toBe(7);
    expect(isHighVolume({ amount: 8000, product: 'A x1' } as any)).toBe(true);
    expect(isHighVolume({ amount: 7999, product: 'A x6 (6 units)' } as any)).toBe(true);
    expect(isHighVolume({ amount: 7999, product: 'A x5 (5 units)' } as any)).toBe(false);
  });
});

describe('order outcome', () => {
  const o = (x: any) => ({ order_id: '1', tiktok_status: '', call_result: '', answer: '', called: false, next_action: '', bty: null, ...x });
  it('labels each kind of order', () => {
    expect(orderOutcome(o({ tiktok_status: 'Completed' })).key).toBe('sale');
    expect(orderOutcome(o({ tiktok_status: 'Delivered' })).key).toBe('sale');
    expect(orderOutcome(o({ tiktok_status: 'In transit' })).key).toBe('transit');
    expect(orderOutcome(o({ tiktok_status: 'Canceled', call_result: 'Denied' })).key).toBe('fraud');
    expect(orderOutcome(o({ tiktok_status: 'Canceled', call_result: 'No Answer' })).key).toBe('unverified');
    expect(orderOutcome(o({ tiktok_status: 'Canceled' })).key).toBe('canceled');
    expect(orderOutcome(o({ tiktok_status: 'Canceled', call_result: 'Confirmed', bty: { case_status: 'CLOSED - CANCELED, NOT VERIFIED', monitoring: '', release: '', result: '' } })).key).toBe('canceled');
    expect(orderOutcome(o({ tiktok_status: 'Awaiting shipment', call_result: 'Confirmed' })).key).toBe('cleared');
    expect(orderOutcome(o({ tiktok_status: 'Awaiting shipment', bty: { on_hold_list: true, case_status: 'OUTSTANDING', monitoring: '', release: '', result: '' } })).key).toBe('hold');
    expect(orderOutcome(o({ tiktok_status: 'Awaiting shipment' })).key).toBe('pending');
  });
});

describe('canceled orders take no new proof', () => {
  const o = (x: any) => ({ order_id: '1', tiktok_status: '', call_result: '', answer: '', called: false, next_action: '', bty: null, ...x });
  it('flags canceled orders only', () => {
    expect(isCanceledOrder(o({ tiktok_status: 'Canceled' }))).toBe(true);
    expect(isCanceledOrder(o({ tiktok_status: 'Canceled', call_result: 'Denied' }))).toBe(true);
    expect(isCanceledOrder(o({ tiktok_status: 'Awaiting shipment', bty: { monitoring: 'CLOSED: CANCELLED', case_status: '', release: '', result: '' } }))).toBe(true);
    expect(isCanceledOrder(o({ tiktok_status: 'Awaiting shipment' }))).toBe(false);
    expect(isCanceledOrder(o({ tiktok_status: 'Completed' }))).toBe(false);
  });
});

describe('latest call logged', () => {
  it('reads the many call-date shapes in the BTY sheets', async () => {
    const { sheetTime, callDateText } = await import('./tracker');
    const ph = (y: number, mo: number, d: number, h = 0, mi = 0) => Date.UTC(y, mo - 1, d, h - 8, mi);
    expect(sheetTime('12/17/2026 11:23 AM')).toBe(ph(2026, 12, 17, 11, 23));
    expect(sheetTime('Oct 28, 2026')).toBe(ph(2026, 10, 28));
    expect(sheetTime('46323')).toBe(ph(2026, 10, 28));
    expect(sheetTime('12:56 pm\nNOVEMBER 24', 2026)).toBe(ph(2026, 11, 24, 12, 56));
    expect(sheetTime('Nov 9\ncalled 3:35pm', 2026)).toBe(ph(2026, 11, 9, 15, 35));
    expect(sheetTime('11:23 AM')).toBeNull();
    expect(sheetTime('0.474305555555556')).toBeNull();
    expect(callDateText('11:23 AM', null)).toBe('11:23 AM (date not recorded)');
    expect(callDateText('0.474305555555556', null)).toBe('11:23 AM (date not recorded)');
  });
  it('reads the typed call result', async () => {
    const { holdCallResult } = await import('./tracker');
    expect(holdCallResult('CONFIRMED, for SHIP OUT')).toBe('Confirmed');
    expect(holdCallResult('CUSTOMER DENIED, did not order')).toBe('Denied');
    expect(holdCallResult('NO ANSWER, call attempt')).toBe('No Answer');
    expect(holdCallResult('OUT OF COVERAGE')).toBe('Cannot Be Reached');
    expect(holdCallResult('WRONG NUMBER PROVIDED')).toBe('Wrong Number');
    expect(holdCallResult('CANCELED BY CUSTOMER')).toBe('');
  });
  it('takes the newer BTY call over an older tracker call, and moves the badge', () => {
    const t = [H, row('580000000000000005', { 'Call Result': 'No Answer', Called: 'TRUE', 'Call Date': '12/10/2026 11:00 AM' })];
    const typed = Date.UTC(2026, 11, 17, 11 - 8, 23);
    const bty = {
      register: [REG],
      hold: [HOLD, hold('580000000000000005', { '✎ Call Result': 'CONFIRMED, for SHIP OUT', '✎ Verification Timestamp': '11:23 AM' })],
      callTimes: { '580000000000000005': typed },
      holdEditedAt: typed,
    };
    const m = mergeBty(parseTracker(t), bty);
    expect(m[0].call_result).toBe('Confirmed');
    expect(m[0].call_ts).toBe(typed);
    expect(m[0].call_date).toMatch(/Dec 17, 2026/);
    const f = freshness(m, 24, typed + 60e3, Date.UTC(2026, 11, 10, 0, 40), typed);
    expect(f.last_call).toBe(typed);
    expect(f.last_updated).toBe(typed);
    expect(f.basis).toBe('sheet');
  });
  it('keeps the tracker call when it is the newer one', () => {
    const t = [H, row('580000000000000006', { 'Call Result': 'Confirmed', Called: 'TRUE', 'Call Date': '12/16/2026 3:00 PM' })];
    const bty = { register: [REG], hold: [HOLD, hold('580000000000000006', { '✎ Call Result': 'NO ANSWER', '✎ Verification Timestamp': '12/15/2026 10:00 AM' })] };
    const m = mergeBty(parseTracker(t), bty);
    expect(m[0].call_result).toBe('Confirmed');
    expect(m[0].call_date).toBe('12/16/2026 3:00 PM');
  });
});
