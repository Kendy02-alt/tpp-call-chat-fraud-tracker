import { describe, expect, it } from 'vitest';
import { applyFilters, buildOrders, phTime, summarize, syncStatus, type Filters, type NewOrdersPayload } from './fulfillment';

const row = (id: string, date: string, aff = '', extra: Partial<Record<number, string>> = {}) => {
  const r = [id, date, 'Ana Cruz', '(+63)9171234567', 'BTYTwinIG x1', '3176', 'Cash on delivery', aff, aff, 'Awaiting shipment', '12/18/2026 11:40 AM', '12/18/2026 11:40 AM', ''];
  for (const [k, v] of Object.entries(extra)) r[Number(k)] = v as string;
  return r;
};

const base = (over: Partial<NewOrdersPayload> = {}): NewOrdersPayload => ({
  header: [], sync: {}, watchlist: ['zmaticooph', 'iflyad03'], acks: [], decisions: [], today: '12/18/2026', serverTime: '',
  orders: [
    row('587875849428240091', '12/18/2026 11:30:46 AM', 'zmaticooph'),
    row('587875187134728178', '12/18/2026 10:56:36 AM', 'pinaybeautytrendshopuae'),
    row('587873101900318560', '12/18/2026 8:30:14 AM', ''),
    row('587868418138408026', '12/17/2026 11:16:00 PM', 'iflyad03'),
  ],
  ...over,
});

const F: Filters = { day: '12/18/2026', quick: 'all', q: '', affiliate: '', watch: '', ackBy: '', decision: '' };

describe('Fulfillment New Orders Tracker', () => {
  it('reads Philippine times', () => {
    expect(phTime('12/18/2026 11:30:46 AM')).toBe(Date.UTC(2026, 11, 18, 3, 30, 46));
    expect(phTime('2026-12-18 14:05 PHT')).toBe(Date.UTC(2026, 11, 18, 6, 5));
  });

  it('keeps one record per order ID (the last row wins)', () => {
    const p = base();
    p.orders.push(row('587875849428240091', '12/18/2026 11:30:46 AM', 'zmaticooph', { 9: 'Awaiting collection' }));
    const o = buildOrders(p);
    expect(o.filter((x) => x.order_id === '587875849428240091')).toHaveLength(1);
    expect(o.find((x) => x.order_id === '587875849428240091')!.tiktok_status).toBe('Awaiting collection');
  });

  it('flags watchlisted affiliates by exact username only, never orders without an affiliate', () => {
    const o = buildOrders(base({ watchlist: ['ZmaticooPH', 'pinaybeauty'] }));
    const by = (id: string) => o.find((x) => x.order_id === id)!;
    expect(by('587875849428240091').watchlist).toBe(true); // case-insensitive exact match
    expect(by('587875187134728178').watchlist).toBe(false); // "pinaybeauty" is only part of the username
    expect(by('587873101900318560').watchlist).toBe(false); // no affiliate
  });

  it('shows the newest acknowledgement and decision, and keeps the history', () => {
    const o = buildOrders(base({
      acks: [
        { order_id: '587875849428240091', by: 'Sir Nice', at: '2026-12-18 11:45 PHT', who: 'Nice', pin: 'Viewer' },
        { order_id: '587875849428240091', by: 'Sir Lawrence', at: '2026-12-18 11:50 PHT', who: 'Law', pin: 'Viewer' },
      ],
      decisions: [
        { order_id: '587875849428240091', decision: 'HOLD', reason: 'watchlist', who: 'Law', at: '2026-12-18 11:51 PHT', pin: 'Viewer', previous: '' },
        { order_id: '587875849428240091', decision: 'CONFIRM FOR SHIPOUT', reason: '', who: 'Law', at: '2026-12-18 12:10 PHT', pin: 'Viewer', previous: 'HOLD' },
      ],
    }));
    const x = o.find((r) => r.order_id === '587875849428240091')!;
    expect(x.ack?.by).toBe('Sir Lawrence');
    expect(x.decision?.decision).toBe('CONFIRM FOR SHIPOUT');
    expect(x.history).toHaveLength(4);
    expect(x.history[0].to).toBe('CONFIRM FOR SHIPOUT');
    expect(x.history.find((h) => h.what === 'Acknowledged by' && h.to === 'Sir Lawrence')!.from).toBe('Sir Nice');
    // Acknowledgements and decisions go to History; they never change the order's TikTok time.
    expect(x.last_updated).toBe('12/18/2026 11:30:46 AM');
    // A decision on one order leaves the others alone.
    expect(o.find((r) => r.order_id === '587875187134728178')!.decision).toBeNull();
  });

  it("uses TikTok's own timestamps, never the sync time", () => {
    const p = base();
    // Every row was synced at the same time, as happens on each sync.
    p.orders = p.orders.map((r) => { const c = [...r]; c[11] = '12/18/2026 3:05 PM'; return c; });
    p.orders[1] = [...p.orders[1], '12/18/2026 2:22:36 PM', 'Order ready to ship'];
    const o = buildOrders(p);
    const by = (id: string) => o.find((x) => x.order_id === id)!;
    expect(by('587875849428240091').last_updated).toBe('12/18/2026 11:30:46 AM'); // no newer TikTok event: creation time
    expect(by('587873101900318560').last_updated).toBe('12/18/2026 8:30:14 AM');
    expect(by('587875187134728178').last_updated).toBe('12/18/2026 2:22:36 PM'); // TikTok's own update
    expect(by('587875187134728178').tiktok_event).toBe('Order ready to ship');
    expect(new Set(o.map((x) => x.last_updated)).size).toBe(o.length); // each order keeps its own time
    expect(o.every((x) => x.last_synced === '12/18/2026 3:05 PM')).toBe(true); // sync time stays separate

    // A second sync later in the day changes Last Synced only.
    const p2 = { ...p, orders: p.orders.map((r) => { const c = [...r]; c[11] = '12/18/2026 4:05 PM'; return c; }) };
    const o2 = buildOrders(p2);
    expect(o2.map((x) => [x.order_id, x.last_updated, x.order_date])).toEqual(o.map((x) => [x.order_id, x.last_updated, x.order_date]));
    expect(o2.every((x) => x.last_synced === '12/18/2026 4:05 PM')).toBe(true);
  });

  it('shows today only by default, and the summary follows the records', () => {
    const o = buildOrders(base({
      decisions: [{ order_id: '587873101900318560', decision: 'CANCELED', reason: 'denied', who: 'x', at: '2026-12-18 12:00 PHT', pin: 'Editor', previous: '' }],
    }));
    const today = applyFilters(o, F);
    expect(today.map((r) => r.order_id)).not.toContain('587868418138408026');
    expect(summarize(today)).toEqual({ total: 3, pending_ack: 3, watchlist: 1, hold: 0, canceled: 1, confirmed: 0 });
    expect(applyFilters(o, { ...F, q: '1234567' })).toHaveLength(3);
    expect(applyFilters(o, { ...F, q: '240091' }).map((r) => r.order_id)).toEqual(['587875849428240091']);
    expect(applyFilters(o, { ...F, watch: 'non' })).toHaveLength(2);
    expect(applyFilters(o, { ...F, affiliate: '(none)' })).toHaveLength(1);
    expect(applyFilters(o, { ...F, quick: 'canceled' })).toHaveLength(1);
  });

  it('reports the sync state honestly', () => {
    const now = Date.UTC(2026, 11, 18, 4, 0); // 12:00 PHT
    expect(syncStatus({}, now).state).toBe('Disconnected');
    expect(syncStatus({ Status: 'Connected', 'Last synced (PHT)': '12/18/2026 11:40 AM', 'Sync every (minutes)': '60' }, now).state).toBe('Connected');
    const old = syncStatus({ Status: 'Connected', 'Last synced (PHT)': '12/18/2026 9:00 AM', 'Sync every (minutes)': '60' }, now);
    expect(old.state).toBe('Disconnected');
    expect(old.problem).toMatch(/180 minutes ago/);
    expect(syncStatus({ Status: 'Disconnected', Message: 'Chrome is not connected', 'Last synced (PHT)': '12/18/2026 11:40 AM' }, now).problem).toBe('Chrome is not connected');
    expect(syncStatus({ Status: 'Syncing', 'Last synced (PHT)': '12/18/2026 11:55 AM' }, now).state).toBe('Syncing');
  });
});
