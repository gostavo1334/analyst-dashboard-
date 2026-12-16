export function fmtInt(n: number): string {
  if (!Number.isFinite(n)) return '–';
  return Math.round(n).toLocaleString('en-US');
}

export function fmtUsd(n: number, decimals = 2): string {
  if (!Number.isFinite(n)) return '–';
  return (
    '$' +
    n.toLocaleString('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })
  );
}

export function fmtCompactUsd(n: number): string {
  if (!Number.isFinite(n)) return '–';
  if (Math.abs(n) >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (Math.abs(n) >= 1_000) return `$${(n / 1_000).toFixed(1)}k`;
  return fmtUsd(n, 0);
}

export function fmtKg(n: number): string {
  if (!Number.isFinite(n)) return '–';
  if (n >= 1000) return `${(n / 1000).toFixed(2)} t`;
  return `${n.toLocaleString('en-US', { maximumFractionDigits: 1 })} kg`;
}

export function fmtPct(n: number, decimals = 1): string {
  if (!Number.isFinite(n)) return '–';
  return `${(n * 100).toFixed(decimals)}%`;
}

export function fmtDelta(cur: number, prev: number): { label: string; positive: boolean | null } {
  if (!Number.isFinite(prev) || prev <= 0) return { label: '–', positive: null };
  const pct = (cur - prev) / prev;
  const sign = pct > 0 ? '+' : '';
  return {
    label: `${sign}${(pct * 100).toFixed(1)}%`,
    positive: pct >= 0,
  };
}

export const CHANNEL_LABEL: Record<string, string> = {
  SP: 'Service Point',
  AG: 'Agent',
  SR: 'Showroom',
  OT: 'Other',
};
