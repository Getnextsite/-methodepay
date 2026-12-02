'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

// Validated against #ffffff: accent vs context gray passes CVD (13.7) and
// normal-vision (18.7) separation. The gray sits under 3:1, so the chart keeps
// a legend and puts both values in the tooltip.
export const ACCENT = '#1f8a62';
export const CONTEXT = '#9aa4ae';
const GRID = '#eceff2';

function money(cents: number, currency: string, compact = false) {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      notation: compact ? 'compact' : 'standard',
      maximumFractionDigits: compact ? 1 : 2,
      minimumFractionDigits: compact ? 0 : 2,
    }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

function niceMax(v: number) {
  if (v <= 0) return 100;
  const exp = 10 ** Math.floor(Math.log10(v));
  const f = v / exp;
  const step = [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].find((s) => f <= s) ?? 10;
  return step * exp;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/* ------------------------------------------------------------ revenue chart */

type Point = { date: string; cents: number; previous: number; orders: number };

export function RevenueChart({ points, currency, label }: { points: Point[]; currency: string; label: string }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const height = 260;
  const pad = { top: 12, right: 12, bottom: 28, left: 52 };
  const innerW = Math.max(0, width - pad.left - pad.right);
  const innerH = height - pad.top - pad.bottom;

  const max = niceMax(Math.max(...points.map((p) => Math.max(p.cents, p.previous)), 0));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const x = (i: number) => pad.left + (points.length <= 1 ? innerW / 2 : (i / (points.length - 1)) * innerW);
  const y = (v: number) => pad.top + innerH - (v / max) * innerH;

  const line = (key: 'cents' | 'previous') => points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join('');
  const area = `${line('cents')}L${x(points.length - 1).toFixed(1)},${y(0)}L${x(0).toFixed(1)},${y(0)}Z`;

  const labelEvery = Math.ceil(points.length / Math.max(2, Math.floor(innerW / 72)));
  const fmtDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });

  function pick(clientX: number) {
    const rect = ref.current!.getBoundingClientRect();
    const rel = clientX - rect.left - pad.left;
    const i = Math.round((rel / Math.max(1, innerW)) * (points.length - 1));
    setHover(Math.min(points.length - 1, Math.max(0, i)));
  }

  const h = hover !== null ? points[hover] : null;
  const tipLeft = hover !== null ? Math.min(Math.max(x(hover) + 12, 8), width - 188) : 0;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-300">
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded-full" style={{ background: ACCENT }} />
          {label}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded-full" style={{ background: CONTEXT }} />
          Previous period
        </span>
      </div>
      <div
        ref={ref}
        className="relative touch-none select-none outline-none"
        tabIndex={0}
        role="img"
        aria-label={`${label}, daily. Use the arrow keys to read each day.`}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerLeave={() => setHover(null)}
        onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') setHover((v) => Math.min(points.length - 1, (v ?? -1) + 1));
          if (e.key === 'ArrowLeft') setHover((v) => Math.max(0, (v ?? points.length) - 1));
        }}
      >
        {width > 0 ? (
          <svg width={width} height={height} className="block">
            {ticks.map((t) => (
              <g key={t}>
                <line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
                <text x={pad.left - 10} y={y(t)} dy="0.32em" textAnchor="end" className="fill-ink-400 text-[11px] tabular-nums">
                  {money(t, currency, true)}
                </text>
              </g>
            ))}
            {points.map((p, i) =>
              i % labelEvery === 0 ? (
                <text
                  key={p.date}
                  x={x(i)}
                  y={height - 8}
                  textAnchor={i === 0 ? 'start' : i >= points.length - labelEvery ? 'end' : 'middle'}
                  className="fill-ink-400 text-[11px]"
                >
                  {fmtDay(p.date)}
                </text>
              ) : null,
            )}
            <path d={line('previous')} fill="none" stroke={CONTEXT} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
            <path d={area} fill={ACCENT} opacity={0.1} />
            <path d={line('cents')} fill="none" stroke={ACCENT} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            {h && hover !== null ? (
              <g>
                <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={pad.top + innerH} stroke="#c5ced6" strokeWidth={1} />
                <circle cx={x(hover)} cy={y(h.previous)} r={4} fill={CONTEXT} stroke="#fff" strokeWidth={2} />
                <circle cx={x(hover)} cy={y(h.cents)} r={4.5} fill={ACCENT} stroke="#fff" strokeWidth={2} />
              </g>
            ) : null}
          </svg>
        ) : (
          <div style={{ height }} />
        )}
        {h ? (
          <div
            className="pointer-events-none absolute top-2 w-[176px] rounded-xl border border-ink-600 bg-[#fff] px-3 py-2.5 text-xs shadow-[0_12px_32px_-12px_rgba(16,24,40,0.25)]"
            style={{ left: tipLeft }}
          >
            <p className="mb-1.5 font-medium text-ink-300">{fmtDay(h.date)}</p>
            <p className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-ink-300">
                <span className="h-0.5 w-3 rounded-full" style={{ background: ACCENT }} />
                This period
              </span>
              <span className="font-semibold tabular-nums text-white">{money(h.cents, currency)}</span>
            </p>
            <p className="mt-1 flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-ink-300">
                <span className="h-0.5 w-3 rounded-full" style={{ background: CONTEXT }} />
                Previous
              </span>
              <span className="font-semibold tabular-nums text-white">{money(h.previous, currency)}</span>
            </p>
            <p className="mt-1.5 border-t border-ink-600 pt-1.5 text-ink-400">
              {h.orders} paid order{h.orders === 1 ? '' : 's'}
            </p>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- sparkline */

export function Sparkline({ values, title }: { values: number[]; title: string }) {
  const w = 96;
  const hgt = 32;
  const max = Math.max(...values, 1);
  const d = values
    .map((v, i) => `${i ? 'L' : 'M'}${((i / Math.max(1, values.length - 1)) * (w - 4) + 2).toFixed(1)},${(hgt - 3 - (v / max) * (hgt - 6)).toFixed(1)}`)
    .join('');
  const lastX = w - 2;
  const lastY = hgt - 3 - ((values[values.length - 1] ?? 0) / max) * (hgt - 6);
  return (
    <svg width={w} height={hgt} viewBox={`0 0 ${w} ${hgt}`} role="img" aria-label={title} className="shrink-0">
      <title>{title}</title>
      <path d={d} fill="none" stroke={CONTEXT} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lastX} cy={lastY} r={3} fill={ACCENT} stroke="#fff" strokeWidth={1.5} />
    </svg>
  );
}

/* ------------------------------------------------------------- ranked bars */

export function RankedBars({
  rows,
  currency,
  empty,
}: {
  rows: { key: string; label: string; cents: number; orders: number }[];
  currency: string;
  empty: string;
}) {
  const total = useMemo(() => rows.reduce((s, r) => s + r.cents, 0), [rows]);
  const max = Math.max(...rows.map((r) => r.cents), 1);
  if (!rows.length) return <p className="py-6 text-sm text-ink-400">{empty}</p>;
  return (
    <ul className="space-y-3.5">
      {rows.map((r) => {
        const share = total ? Math.round((r.cents / total) * 100) : 0;
        return (
          <li
            key={r.key}
            className="group"
            tabIndex={0}
            title={`${r.label}: ${money(r.cents, currency)} from ${r.orders} order${r.orders === 1 ? '' : 's'} (${share}%)`}
          >
            <div className="mb-1.5 flex items-baseline justify-between gap-3 text-[13px]">
              <span className="truncate text-ink-200">{r.label}</span>
              <span className="shrink-0 tabular-nums">
                <span className="font-semibold text-white">{money(r.cents, currency)}</span>
                <span className="ml-1.5 text-xs text-ink-400">{share}%</span>
              </span>
            </div>
            <div className="h-2 rounded-full bg-ink-700">
              <div
                className="h-2 rounded-full transition-[filter] group-hover:brightness-110 group-focus-visible:brightness-110"
                style={{ width: `${Math.max(2, (r.cents / max) * 100)}%`, background: ACCENT }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
