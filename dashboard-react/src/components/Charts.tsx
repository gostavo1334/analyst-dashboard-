import React from 'react';

export interface BarDatum {
  label: string;
  value: number;
  sublabel?: string;
}

export function HorizontalBars({
  items,
  formatValue,
  accentFirst = false,
}: {
  items: BarDatum[];
  formatValue: (v: number) => string;
  accentFirst?: boolean;
}) {
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <div className="hbar-list">
      {items.map((item, idx) => (
        <div className="hbar-item" key={item.label}>
          <div className="hbar-top">
            <span className="hbar-name">{item.label}</span>
            <span className="hbar-meta num">
              <strong style={{ color: 'var(--text)' }}>{formatValue(item.value)}</strong>
              {item.sublabel ? ` · ${item.sublabel}` : ''}
            </span>
          </div>
          <div className="hbar-track">
            <div
              className={`hbar-fill${accentFirst && idx === 0 ? ' accent' : ''}`}
              style={{ width: `${Math.max(2, (item.value / max) * 100)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

export function MinimalColumnChart({
  data,
  formatValue,
}: {
  data: Array<{ label: string; value: number; highlight?: boolean }>;
  formatValue: (v: number) => string;
}) {
  if (!data.length) return null;
  const max = Math.max(...data.map((d) => d.value), 1);
  const w = 640;
  const h = 200;
  const padTop = 24;
  const padBottom = 28;
  const chartH = h - padTop - padBottom;
  const colW = w / data.length;
  const barW = Math.min(44, colW * 0.56);

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
      role="img"
      aria-label="Monthly trend chart"
    >
      {[0, 0.5, 1].map((t) => {
        const y = padTop + chartH * (1 - t);
        return (
          <line
            key={t}
            x1={0}
            x2={w}
            y1={y}
            y2={y}
            stroke="#f1f1f3"
            strokeWidth={1}
          />
        );
      })}
      {data.map((d, i) => {
        const bh = Math.max(3, (d.value / max) * chartH);
        const x = i * colW + (colW - barW) / 2;
        const y = padTop + chartH - bh;
        return (
          <g key={d.label}>
            <rect
              x={x}
              y={y}
              width={barW}
              height={bh}
              rx={5}
              fill={d.highlight ? '#dc2626' : '#18181b'}
              opacity={d.highlight ? 0.92 : 0.85}
            />
            <text
              x={x + barW / 2}
              y={y - 7}
              textAnchor="middle"
              fontSize="10.5"
              fill="#6b7280"
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {formatValue(d.value)}
            </text>
            <text
              x={x + barW / 2}
              y={h - 8}
              textAnchor="middle"
              fontSize="11"
              fill="#6b7280"
            >
              {d.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function KpiCard({
  label,
  value,
  sub,
  delta,
}: {
  label: string;
  value: string;
  sub?: string;
  delta?: { label: string; positive: boolean | null };
}) {
  return (
    <div className="card">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value num">{value}</div>
      {(sub || delta) && (
        <div className="kpi-foot">
          <span>{sub || ''}</span>
          {delta && delta.positive !== null && (
            <span className={`delta ${delta.positive ? 'up' : 'dn'} num`}>{delta.label}</span>
          )}
        </div>
      )}
    </div>
  );
}
