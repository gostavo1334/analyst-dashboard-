import React, { useMemo, useState } from 'react';
import type { HistoricalDashboardData, TodayExportResponse } from '../api';
import { HorizontalBars, KpiCard, MinimalColumnChart } from '../components/Charts';
import { CHANNEL_LABEL, fmtCompactUsd, fmtDelta, fmtInt, fmtKg, fmtPct, fmtUsd } from '../format';

export function OverviewView({ data }: { data: TodayExportResponse }) {
  const [metric, setMetric] = useState<'revenue' | 'orders'>('revenue');

  const s = data.summary;
  const days = data.byDay ?? [];
  const activeDays = Math.max(days.length, 1);
  const avgOrdersPerDay = s.orders / activeDays;
  const avgRevPerDay = s.revenueExVat / activeDays;
  const avgPricePerOrder = s.orders > 0 ? s.revenueExVat / s.orders : 0;
  const avgKgPerOrder = s.orders > 0 ? s.weightKg / s.orders : 0;
  const grossBeforeDisc = s.baseFee + s.vasFee;
  const discRate = grossBeforeDisc > 0 ? s.discount / grossBeforeDisc : 0;

  const lastFullDay = days.length >= 2 ? days[days.length - 2] : days[0];
  const prevFullDay = days.length >= 3 ? days[days.length - 3] : undefined;

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Overview</h1>
          <p className="page-desc">
            Month-to-Date ({data.fromDate || data.exportDate} → {data.exportDate}) · {activeDays} active days · Revenue ex-VAT (÷{data.vatFactor})
          </p>
        </div>
        <div className="nav-tabs">
          <button
            className={`nav-tab${metric === 'revenue' ? ' active' : ''}`}
            onClick={() => setMetric('revenue')}
          >
            Revenue
          </button>
          <button
            className={`nav-tab${metric === 'orders' ? ' active' : ''}`}
            onClick={() => setMetric('orders')}
          >
            Orders
          </button>
        </div>
      </div>

      <div className="kpi-grid">
        <KpiCard
          label="MTD Orders"
          value={fmtInt(s.orders)}
          sub={`Avg ${fmtInt(avgOrdersPerDay)}/day · Today: ${fmtInt(s.ordersToday ?? 0)}`}
          delta={lastFullDay && prevFullDay ? fmtDelta(lastFullDay.orders, prevFullDay.orders) : undefined}
        />
        <KpiCard
          label="MTD Revenue (ex-VAT)"
          value={fmtCompactUsd(s.revenueExVat)}
          sub={`Avg ${fmtCompactUsd(avgRevPerDay)}/day · Today: ${fmtUsd(s.revenueTodayExVat ?? 0)}`}
          delta={
            lastFullDay && prevFullDay
              ? fmtDelta(lastFullDay.revenueExVat, prevFullDay.revenueExVat)
              : undefined
          }
        />
        <KpiCard
          label="Avg Price / Order"
          value={fmtUsd(avgPricePerOrder)}
          sub={`${avgKgPerOrder.toFixed(1)} kg/order · Disc ${fmtPct(discRate)}`}
        />
        <KpiCard
          label="New Customers (MTD)"
          value={fmtInt(s.newCustomersInMonth)}
          sub={`Today: ${fmtInt(s.newCustomersToday)} · ${fmtCompactUsd(s.newCustomersRevenueExVat)}`}
        />
      </div>

      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-head">
          <h3 className="card-title">
            Daily {metric === 'revenue' ? 'Revenue (ex-VAT)' : 'Orders'} ({data.fromDate || data.exportDate} → {data.exportDate})
          </h3>
          <span className="card-hint">Current day highlighted in crimson</span>
        </div>
        <MinimalColumnChart
          data={days.map((d) => ({
            label: d.date.slice(8),
            value: metric === 'revenue' ? d.revenueExVat : d.orders,
            highlight: d.date === data.exportDate,
          }))}
          formatValue={(v) => (metric === 'revenue' ? fmtCompactUsd(v) : fmtInt(v))}
        />
      </div>

      <div className="two-col">
        <div className="card">
          <div className="card-head">
            <h3 className="card-title">Top 6 Branches (MTD)</h3>
            <span className="card-hint">Revenue ex-VAT</span>
          </div>
          <HorizontalBars
            accentFirst
            items={data.byBranch.slice(0, 6).map((b) => ({
              label: b.branch,
              value: b.revenueExVat,
              sublabel: `${fmtPct(s.revenueExVat > 0 ? b.revenueExVat / s.revenueExVat : 0)} · ${fmtInt(b.orders)} orders`,
            }))}
            formatValue={(v) => fmtCompactUsd(v)}
          />
        </div>

        <div className="card">
          <div className="card-head">
            <h3 className="card-title">Channel &amp; Service Snapshot (MTD)</h3>
            <span className="card-hint">By ex-VAT revenue</span>
          </div>
          <HorizontalBars
            items={data.byChannel.map((c) => ({
              label: CHANNEL_LABEL[c.channel] || c.channel,
              value: c.revenueExVat,
              sublabel: `${fmtInt(c.orders)} orders`,
            }))}
            formatValue={(v) => fmtCompactUsd(v)}
          />
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3 className="card-title">Daily Breakdown (Month-to-Date)</h3>
          <span className="card-hint">From {data.fromDate || data.exportDate} to {data.exportDate}</span>
        </div>
        <div className="table-wrap">
          <table className="minimal">
            <thead>
              <tr>
                <th>Date</th>
                <th className="r">Orders</th>
                <th className="r">Revenue (ex-VAT)</th>
                <th className="r">Rev / Order</th>
                <th className="r">Weight</th>
                <th className="r">DoD Rev</th>
              </tr>
            </thead>
            <tbody>
              {[...days].reverse().map((d) => {
                const origIdx = days.findIndex((x) => x.date === d.date);
                const prev = origIdx > 0 ? days[origIdx - 1] : undefined;
                const dod = prev ? fmtDelta(d.revenueExVat, prev.revenueExVat) : { label: '–', positive: null };
                return (
                  <tr key={d.date}>
                    <td className="num" style={{ fontWeight: 500 }}>
                      {d.date}
                      {d.date === data.exportDate && (
                        <span className="tag" style={{ marginLeft: 8 }}>Today</span>
                      )}
                    </td>
                    <td className="r num">{fmtInt(d.orders)}</td>
                    <td className="r num" style={{ fontWeight: 500 }}>{fmtUsd(d.revenueExVat)}</td>
                    <td className="r num">{fmtUsd(d.orders > 0 ? d.revenueExVat / d.orders : 0)}</td>
                    <td className="r num">{fmtKg(d.weightKg)}</td>
                    <td className="r num">
                      {dod.positive !== null ? (
                        <span className={`delta ${dod.positive ? 'up' : 'dn'}`}>{dod.label}</span>
                      ) : (
                        '–'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

export function BranchesView({ data }: { data: HistoricalDashboardData }) {
  const { branches, channels } = useMemo(() => {
    const bArr = data.br.map((b) => ({ code: b.c, name: b.n, orders: 0, rev: 0, kg: 0 }));
    const cArr = data.ch.map((c) => ({ code: c, orders: 0, rev: 0 }));
    for (const r of data.core) {
      if (r[3] === 2) continue; // exclude CVT by default, matching original dashboard
      const b = bArr[r[1]];
      if (b) {
        b.orders += r[4];
        b.rev += r[5];
        b.kg += r[11];
      }
      const c = cArr[r[2]];
      if (c) {
        c.orders += r[4];
        c.rev += r[5];
      }
    }
    bArr.sort((a, b) => b.rev - a.rev);
    cArr.sort((a, b) => b.rev - a.rev);
    return { branches: bArr, channels: cArr };
  }, [data]);

  const totalRev = branches.reduce((s, b) => s + b.rev, 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Branches &amp; Channels</h1>
          <p className="page-desc">22 branches and 4 sales channels · Excludes CVT transport orders</p>
        </div>
      </div>

      <div className="split-col">
        <div className="card">
          <div className="card-head">
            <h3 className="card-title">Top 10 Branches by Revenue</h3>
            <span className="card-hint">Total: {fmtCompactUsd(totalRev)}</span>
          </div>
          <HorizontalBars
            accentFirst
            items={branches.slice(0, 10).map((b) => ({
              label: `${b.code} · ${b.name}`,
              value: b.rev,
              sublabel: `${fmtPct(totalRev > 0 ? b.rev / totalRev : 0)} · ${fmtInt(b.orders)} orders`,
            }))}
            formatValue={(v) => fmtCompactUsd(v)}
          />
        </div>

        <div className="card">
          <div className="card-head">
            <h3 className="card-title">Channel Performance</h3>
            <span className="card-hint">Revenue &amp; order share</span>
          </div>
          <HorizontalBars
            items={channels.map((c) => ({
              label: CHANNEL_LABEL[c.code] || c.code,
              value: c.rev,
              sublabel: `${fmtInt(c.orders)} orders`,
            }))}
            formatValue={(v) => fmtCompactUsd(v)}
          />
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3 className="card-title">All Branches</h3>
        </div>
        <div className="table-wrap">
          <table className="minimal">
            <thead>
              <tr>
                <th>Branch</th>
                <th className="r">Orders</th>
                <th className="r">Revenue (ex-VAT)</th>
                <th className="r">Share</th>
                <th className="r">Rev / Order</th>
                <th className="r">Weight</th>
              </tr>
            </thead>
            <tbody>
              {branches.map((b) => (
                <tr key={b.code}>
                  <td style={{ fontWeight: 500 }}>
                    {b.code} <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>· {b.name}</span>
                  </td>
                  <td className="r num">{fmtInt(b.orders)}</td>
                  <td className="r num" style={{ fontWeight: 500 }}>{fmtUsd(b.rev)}</td>
                  <td className="r num">{fmtPct(totalRev > 0 ? b.rev / totalRev : 0)}</td>
                  <td className="r num">{fmtUsd(b.orders > 0 ? b.rev / b.orders : 0)}</td>
                  <td className="r num">{fmtKg(b.kg)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

export function ServicesView({ data }: { data: HistoricalDashboardData }) {
  const { byTier, bySvc } = useMemo(() => {
    const tiers = (data.meta.tier_label || ['≤3 kg', '3–5 kg', '5–30 kg', '30–50 kg', '>50 kg']).map(
      (label) => ({ label, n: 0, kg: 0, ct: 0, cb: 0, cd: 0, lp: 0 }),
    );
    const svcs = ['CCN', 'CHK', 'CLT', 'CNT'].map((label) => ({
      label,
      n: 0,
      kg: 0,
      ct: 0,
      cb: 0,
      cd: 0,
      lp: 0,
    }));

    const NM = data.months.length;
    for (const r of data.pft) {
      if (r[0] >= NM) continue; // skip cut copies
      const s = svcs[r[3]];
      const t = tiers[r[4]];
      for (const bucket of [s, t]) {
        if (!bucket) continue;
        bucket.n += r[5];
        bucket.kg += r[7];
        bucket.cb += r[8];
        bucket.cd += r[10];
        bucket.ct += r[11];
        bucket.lp += r[16];
      }
    }
    return { byTier: tiers, bySvc: svcs };
  }, [data]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Services &amp; Pricing</h1>
          <p className="page-desc">Unit price, weight tiers, and effective discount vs list price</p>
        </div>
      </div>

      <div className="two-col">
        <div className="card">
          <div className="card-head">
            <h3 className="card-title">By Weight Tier</h3>
            <span className="card-hint">Revenue &amp; unit price</span>
          </div>
          <HorizontalBars
            accentFirst
            items={byTier.map((t) => ({
              label: t.label,
              value: t.ct,
              sublabel: `${fmtInt(t.n)} orders · ${fmtUsd(t.n > 0 ? t.ct / t.n : 0)}/order`,
            }))}
            formatValue={(v) => fmtCompactUsd(v)}
          />
        </div>

        <div className="card">
          <div className="card-head">
            <h3 className="card-title">By Delivery Service</h3>
            <span className="card-hint">CCN · CHK · CLT · CNT</span>
          </div>
          <HorizontalBars
            items={bySvc.map((s) => ({
              label: s.label,
              value: s.ct,
              sublabel: `${fmtInt(s.n)} orders · disc ${fmtPct(s.lp > 0 ? 1 - (s.cb - s.cd) / s.lp : 0)}`,
            }))}
            formatValue={(v) => fmtCompactUsd(v)}
          />
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <h3 className="card-title">Pricing &amp; Discount Matrix</h3>
        </div>
        <div className="table-wrap">
          <table className="minimal">
            <thead>
              <tr>
                <th>Weight Tier</th>
                <th className="r">Orders</th>
                <th className="r">Revenue (ex-VAT)</th>
                <th className="r">Price / Order</th>
                <th className="r">Price / kg</th>
                <th className="r">Discount Rate</th>
              </tr>
            </thead>
            <tbody>
              {byTier.map((t) => (
                <tr key={t.label}>
                  <td style={{ fontWeight: 500 }}>{t.label}</td>
                  <td className="r num">{fmtInt(t.n)}</td>
                  <td className="r num" style={{ fontWeight: 500 }}>{fmtUsd(t.ct)}</td>
                  <td className="r num">{fmtUsd(t.n > 0 ? t.ct / t.n : 0)}</td>
                  <td className="r num">{fmtUsd(t.kg > 0 ? t.ct / t.kg : 0, 3)}</td>
                  <td className="r num">{fmtPct(t.lp > 0 ? 1 - (t.cb - t.cd) / t.lp : 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

export function CustomersView({ data }: { data: HistoricalDashboardData }) {
  const [search, setSearch] = useState('');

  const topCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.top
      .map((r) => ({
        id: r[0],
        phone: r[1],
        name: r[2],
        branch: data.br[r[3]]?.c || 'OTH',
        orders: r[5],
        rev: r[6],
      }))
      .filter((c) => {
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          c.branch.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.rev - a.rev)
      .slice(0, 60);
  }, [data, search]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Top Customers</h1>
          <p className="page-desc">Highest-revenue accounts across the dashboard period</p>
        </div>
        <input
          className="input"
          placeholder="Search customer, phone, branch..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="minimal">
            <thead>
              <tr>
                <th>#</th>
                <th>Customer</th>
                <th>Phone</th>
                <th>Branch</th>
                <th className="r">Revenue (ex-VAT)</th>
              </tr>
            </thead>
            <tbody>
              {topCustomers.map((c, idx) => (
                <tr key={`${c.id}-${idx}`}>
                  <td className="num" style={{ color: 'var(--text-muted)' }}>{idx + 1}</td>
                  <td style={{ fontWeight: 500 }}>{c.name || '–'}</td>
                  <td className="num" style={{ color: 'var(--text-muted)' }}>{c.phone}</td>
                  <td><span className="tag">{c.branch}</span></td>
                  <td className="r num" style={{ fontWeight: 500 }}>{fmtUsd(c.rev)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
