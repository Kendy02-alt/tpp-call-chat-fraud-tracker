import { useEffect, useRef, useState } from 'react';
import { scaleBand, scaleLinear, scalePoint } from 'd3-scale';
import { stack, line } from 'd3-shape';
import { max } from 'd3-array';
import type { DayRow } from './tracker';

export const SERIES = [
  { key: 'confirmed', label: 'Confirmed', color: 'var(--c-confirmed)' },
  { key: 'denied', label: 'Denied', color: 'var(--c-denied)' },
  { key: 'no_answer', label: 'No answer', color: 'var(--c-noanswer)' },
  { key: 'not_called', label: 'Not called', color: 'var(--c-notcalled)' },
] as const;

const fmtDay = (iso: string, withYear = false) =>
  new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}) });

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(260, Math.floor(e.contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

interface Tip { x: number; y: number; title: string; lines: { color?: string; text: string }[] }

function Tooltip({ tip, width }: { tip: Tip | null; width: number }) {
  if (!tip) return null;
  const left = tip.x + 14 + 190 > width ? Math.max(0, tip.x - 200) : tip.x + 14;
  return (
    <div className="tip" style={{ left, top: Math.max(0, tip.y - 10) }}>
      <div className="tip-h">{tip.title}</div>
      {tip.lines.map((l, i) => (
        <div key={i} className="tip-row">
          {l.color && <i className="sw" style={{ background: l.color }} />}
          <span>{l.text}</span>
        </div>
      ))}
    </div>
  );
}

function tickDays(days: string[], width: number) {
  const every = Math.max(1, Math.ceil(days.length / Math.max(2, Math.floor(width / 60))));
  return days.filter((_, i) => i % every === 0);
}

export function OutcomeBars({ data }: { data: DayRow[] }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  if (!data.length) return <p className="note">No orders in the selected dates.</p>;
  const H = 260, m = { t: 10, r: 10, b: 28, l: 34 };
  const days = data.map((d) => d.day);
  const x = scaleBand<string>().domain(days).range([m.l, W - m.r]).padding(0.2);
  const y = scaleLinear().domain([0, max(data, (d) => d.total) || 1]).nice().range([H - m.b, m.t]);
  const layers = stack<DayRow>().keys(SERIES.map((s) => s.key))(data);
  return (
    <div className="chart" ref={ref}>
      <svg width={W} height={H} role="img" aria-label="Stacked bars of orders per order date by call outcome">
        {y.ticks(5).map((t) => (
          <g key={t}>
            <line className="grid" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} />
            <text className="axis" x={m.l - 6} y={y(t)} dy="0.32em" textAnchor="end">{t}</text>
          </g>
        ))}
        {layers.map((layer, i) => (
          <g key={layer.key} fill={SERIES[i].color}>
            {layer.map((s) => (
              <rect key={s.data.day} x={x(s.data.day)} width={x.bandwidth()} y={y(s[1])} height={Math.max(0, y(s[0]) - y(s[1]))} rx={1.5} />
            ))}
          </g>
        ))}
        {tickDays(days, W).map((d) => (
          <text key={d} className="axis" x={(x(d) || 0) + x.bandwidth() / 2} y={H - 8} textAnchor="middle">{fmtDay(d)}</text>
        ))}
        {data.map((d) => (
          <rect key={d.day} x={x(d.day)} width={x.bandwidth()} y={m.t} height={H - m.b - m.t} fill="transparent"
            onPointerMove={(e) => {
              const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
              setTip({ x: e.clientX - box.left, y: e.clientY - box.top, title: `${fmtDay(d.day, true)} · ${d.total} orders`,
                lines: SERIES.map((s) => ({ color: s.color, text: `${s.label}: ${d[s.key]}` })) });
            }}
            onPointerLeave={() => setTip(null)} />
        ))}
      </svg>
      <Tooltip tip={tip} width={W} />
    </div>
  );
}

export function CoverageLine({ data }: { data: DayRow[] }) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  if (!data.length) return <p className="note">No orders in the selected dates.</p>;
  const H = 260, m = { t: 10, r: 12, b: 28, l: 40 };
  const days = data.map((d) => d.day);
  const x = scalePoint<string>().domain(days).range([m.l + 6, W - m.r - 6]);
  const y = scaleLinear().domain([0, 100]).range([H - m.b, m.t]);
  const path = line<DayRow>().x((d) => x(d.day) || 0).y((d) => y(d.coverage_pct))(data) || '';
  const step = data.length > 1 ? (x(days[1]) || 0) - (x(days[0]) || 0) : W;
  return (
    <div className="chart" ref={ref}>
      <svg width={W} height={H} role="img" aria-label="Line of the share of orders called per order date">
        {y.ticks(5).map((t) => (
          <g key={t}>
            <line className="grid" x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} />
            <text className="axis" x={m.l - 6} y={y(t)} dy="0.32em" textAnchor="end">{t}%</text>
          </g>
        ))}
        <path d={path} fill="none" stroke="var(--c-confirmed)" strokeWidth={2} />
        {data.map((d) => <circle key={d.day} cx={x(d.day)} cy={y(d.coverage_pct)} r={3.5} fill="var(--c-confirmed)" stroke="var(--panel)" strokeWidth={1.5} />)}
        {tickDays(days, W).map((d) => (
          <text key={d} className="axis" x={x(d)} y={H - 8} textAnchor="middle">{fmtDay(d)}</text>
        ))}
        {data.map((d) => (
          <rect key={d.day} x={(x(d.day) || 0) - step / 2} width={step} y={m.t} height={H - m.b - m.t} fill="transparent"
            onPointerMove={(e) => {
              const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
              setTip({ x: e.clientX - box.left, y: e.clientY - box.top, title: fmtDay(d.day, true),
                lines: [{ text: `${d.coverage_pct}% called (${d.called} of ${d.total})` }] });
            }}
            onPointerLeave={() => setTip(null)} />
        ))}
      </svg>
      <Tooltip tip={tip} width={W} />
    </div>
  );
}
