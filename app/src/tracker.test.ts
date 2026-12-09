import { describe, expect, it } from 'vitest';
import { allList, daily, freshness, needList, parseTracker, phDay, phTimestamp, summary } from './tracker';

// Synthetic rows only — never put real customer data in tests.
const H = ['Order ID', 'TikTok Username', 'Order Day (auto, for filtering)', 'Order Date', 'Customer Name', 'Contact Number', 'Affiliate',
  'Product / Quantity', 'Order Amount (PHP)', 'TikTok Order Status', 'Status Checked On', 'Chat Message Sent', 'Replied on Chat',
  'Customer Answer', 'Called', 'Call Date & Time', 'Call Result', 'Call Check (auto)', 'Next Action (auto)', 'Remarks', 'Verified By'];
const row = (id: string, date: string, status: string, called: boolean, result: string, next: string, checked = '12/9/2026 11:00 AM', verified = 'KENNEDY') =>
  [id, 'user', '', date, 'Test Buyer', '(+63)900*****00', 'aff', 'SKU x1 (1 unit)', '1,000.00', status, checked, '', 'FALSE', '', called ? 'TRUE' : 'FALSE', called ? '12/8/2026 1:20 PM' : '', result, '', next, '', verified];

const values = [
  H,
  row('100000000000000001', '12/1/2026 11:13 PM', 'Awaiting shipment', false, '', 'Call the customer'),
  row('100000000000000002', '12/8/2026 8:55 PM', 'Awaiting shipment', true, 'Confirmed', 'Confirmed: release for shipping'),
  row('100000000000000003', '12/8/2026 5:33 PM', 'Awaiting shipment', true, 'No Answer', 'Call again: No Answer', '12/7/2026 9:00 AM'),
  row('100000000000000004', '11/30/2026 6:54 PM', 'Canceled', true, 'Denied', 'None: order canceled', '12/9/2026 11:00 AM', ''),
  row('100000000000000005', '11/29/2026 7:10 PM', 'Delivered', false, '', 'None: already shipped'),
  ['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
];

describe('tracker', () => {
  const orders = parseTracker(values);

  it('parses rows and skips blanks', () => {
    expect(orders).toHaveLength(5);
    expect(orders[0].order_id).toBe('100000000000000001');
    expect(orders[1].amount).toBe(1000);
    expect(orders[1].called).toBe(true);
  });

  it('reads dates as Philippine time', () => {
    expect(phDay('12/1/2026 11:13 PM')).toBe('2026-12-01');
    expect(phTimestamp('12/1/2026 11:13 PM')).toBe(Date.UTC(2026, 11, 1, 15, 13));
  });

  it('counts the summary', () => {
    const s = summary(orders, { from: '', to: '' });
    expect(s).toMatchObject({ orders: 5, need_action: 3, need_call: 2, never_called_open: 1, called: 3, confirmed: 1, denied: 1, no_answer: 1, canceled: 1 });
    expect(summary(orders, { from: '2026-12-01', to: '2026-12-31' }).orders).toBe(3);
  });

  it('reports freshness', () => {
    const now = Date.UTC(2026, 11, 9, 5, 0); // Dec 9, 1:00 PM PHT
    const f = freshness(orders, 24, now);
    expect(f.is_updated).toBe(true);
    expect(f.stale_open).toBe(1);
    expect(f.new_not_called).toBe(1);
  });

  it('builds daily rows and the needs-action list', () => {
    const d = daily(orders, { from: '', to: '' });
    expect(d.map((x) => x.day)).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-08']);
    expect(d.find((x) => x.day === '2026-12-08')).toMatchObject({ total: 2, called: 2, confirmed: 1, no_answer: 1, coverage_pct: 100 });
    const n = needList(orders, { from: '', to: '' });
    expect(n[0].order_id).toBe('100000000000000001'); // never-called first
    expect(n).toHaveLength(3);
  });

  it('filters the full list', () => {
    const r = { from: '', to: '' };
    const base = { search: '', outcome: '', verifier: '', proof: '' };
    expect(allList(orders, r, { ...base, outcome: 'Denied' }, () => 0)).toHaveLength(1);
    expect(allList(orders, r, { ...base, verifier: 'none' }, () => 0)).toHaveLength(1);
    expect(allList(orders, r, { ...base, proof: 'with' }, (id) => (id.endsWith('2') ? 1 : 0))).toHaveLength(1);
    expect(allList(orders, r, { ...base, search: '0000003' }, () => 0)).toHaveLength(1);
  });
});
