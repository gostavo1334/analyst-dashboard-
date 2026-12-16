import React, { useMemo, useState } from 'react';
import type { TodayExportResponse } from '../api';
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

export function BranchesView({ data }: { data: TodayExportResponse }) {
  const [search, setSearch] = useState('');
  const branches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.byBranch.filter((b) => !q || b.branch.toLowerCase().includes(q));
  }, [data.byBranch, search]);

  const totalRev = data.summary.revenueExVat || 0;

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Branches &amp; Channels</h1>
          <p className="page-desc">
            Month-to-Date ({data.fromDate || data.exportDate} → {data.exportDate}) · {data.byBranch.length} active branches
          </p>
        </div>
        <input
          className="input"
          placeholder="Filter branch code..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="split-col">
        <div className="card">
          <div className="card-head">
            <h3 className="card-title">Top 10 Branches by Revenue (MTD)</h3>
            <span className="card-hint">Total: {fmtCompactUsd(totalRev)}</span>
          </div>
          <HorizontalBars
            accentFirst
            items={data.byBranch.slice(0, 10).map((b) => ({
              label: b.branch,
              value: b.revenueExVat,
              sublabel: `${fmtPct(totalRev > 0 ? b.revenueExVat / totalRev : 0)} · ${fmtInt(b.orders)} orders`,
            }))}
            formatValue={(v) => fmtCompactUsd(v)}
          />
        </div>

        <div className="card">
          <div className="card-head">
            <h3 className="card-title">Channel Performance (MTD)</h3>
            <span className="card-hint">Revenue &amp; order share</span>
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
          <h3 className="card-title">All Active Branches ({branches.length})</h3>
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
                <tr key={b.branch}>
                  <td style={{ fontWeight: 500 }}>{b.branch}</td>
                  <td className="r num">{fmtInt(b.orders)}</td>
                  <td className="r num" style={{ fontWeight: 500 }}>{fmtUsd(b.revenueExVat)}</td>
                  <td className="r num">{fmtPct(totalRev > 0 ? b.revenueExVat / totalRev : 0)}</td>
                  <td className="r num">{fmtUsd(b.orders > 0 ? b.revenueExVat / b.orders : 0)}</td>
                  <td className="r num">{fmtKg(b.weightKg)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

export function ServicesView({ data }: { data: TodayExportResponse }) {
  const tiers = data.byWeightTier ?? [];
  const svcs = data.byService ?? [];

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Services &amp; Weight Tiers</h1>
          <p className="page-desc">
            Month-to-Date ({data.fromDate || data.exportDate} → {data.exportDate}) · Unit price, weight tiers, and discount rate
          </p>
        </div>
      </div>

      <div className="two-col">
        <div className="card">
          <div className="card-head">
            <h3 className="card-title">By Weight Tier (MTD)</h3>
            <span className="card-hint">Revenue &amp; unit price</span>
          </div>
          {tiers.length > 0 ? (
            <HorizontalBars
              accentFirst
              items={tiers.map((t) => ({
                label: t.tier,
                value: t.revenueExVat,
                sublabel: `${fmtInt(t.orders)} orders · ${fmtUsd(t.orders > 0 ? t.revenueExVat / t.orders : 0)}/order`,
              }))}
              formatValue={(v) => fmtCompactUsd(v)}
            />
          ) : (
            <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>Click Sync Now to populate weight tiers.</div>
          )}
        </div>

        <div className="card">
          <div className="card-head">
            <h3 className="card-title">By Delivery Service (MTD)</h3>
            <span className="card-hint">Base service breakdown</span>
          </div>
          <HorizontalBars
            items={svcs.map((s) => ({
              label: s.service,
              value: s.revenueExVat,
              sublabel: `${fmtInt(s.orders)} orders · ${fmtKg(s.weightKg)}`,
            }))}
            formatValue={(v) => fmtCompactUsd(v)}
          />
        </div>
      </div>

      {tiers.length > 0 && (
        <div className="card">
          <div className="card-head">
            <h3 className="card-title">Weight Tier Pricing &amp; Discount Matrix (MTD)</h3>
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
                {tiers.map((t) => {
                  const gross = t.baseFee + t.vasFee;
                  const discRate = gross > 0 ? t.discount / gross : 0;
                  return (
                    <tr key={t.tier}>
                      <td style={{ fontWeight: 500 }}>{t.tier}</td>
                      <td className="r num">{fmtInt(t.orders)}</td>
                      <td className="r num" style={{ fontWeight: 500 }}>{fmtUsd(t.revenueExVat)}</td>
                      <td className="r num">{fmtUsd(t.orders > 0 ? t.revenueExVat / t.orders : 0)}</td>
                      <td className="r num">{fmtUsd(t.weightKg > 0 ? t.revenueExVat / t.weightKg : 0, 3)}</td>
                      <td className="r num">{fmtPct(discRate)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}

export function CustomersView({ data }: { data: TodayExportResponse }) {
  const [subTab, setSubTab] = useState<'top' | 'new'>('top');
  const [search, setSearch] = useState('');

  const topCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data.topCustomers ?? []).filter((c) => {
      if (!q) return true;
      return c.customer.toLowerCase().includes(q) || c.branch.toLowerCase().includes(q);
    });
  }, [data.topCustomers, search]);

  const newCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.newCustomers
      .filter((c) => {
        if (!q) return true;
        return (
          c.customerId.toLowerCase().includes(q) ||
          c.customerName.toLowerCase().includes(q) ||
          c.owningBranch.toLowerCase().includes(q) ||
          c.phoneNumber.toLowerCase().includes(q)
        );
      })
      .slice(0, 120);
  }, [data.newCustomers, search]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Customers (MTD)</h1>
          <p className="page-desc">
            {data.fromDate || data.exportDate} → {data.exportDate} · {fmtInt(data.summary.newCustomersInMonth)} new customers ({fmtInt(data.summary.newCustomersToday)} today)
          </p>
        </div>
        <div className="table-tools">
          <div className="nav-tabs">
            <button
              className={`nav-tab${subTab === 'top' ? ' active' : ''}`}
              onClick={() => setSubTab('top')}
            >
              Top Accounts ({topCustomers.length})
            </button>
            <button
              className={`nav-tab${subTab === 'new' ? ' active' : ''}`}
              onClick={() => setSubTab('new')}
            >
              New Customers ({fmtInt(data.summary.newCustomersInMonth)})
            </button>
          </div>
          <input
            className="input"
            placeholder="Search customer, phone, branch..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <div className="card">
        <div className="table-wrap">
          {subTab === 'top' ? (
            <table className="minimal">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Customer</th>
                  <th>Branch</th>
                  <th className="r">Orders</th>
                  <th className="r">Weight</th>
                  <th className="r">Revenue (ex-VAT)</th>
                </tr>
              </thead>
              <tbody>
                {topCustomers.map((c, idx) => (
                  <tr key={`${c.customer}-${idx}`}>
                    <td className="num" style={{ color: 'var(--text-muted)' }}>{idx + 1}</td>
                    <td style={{ fontWeight: 500 }}>{c.customer}</td>
                    <td><span className="tag">{c.branch}</span></td>
                    <td className="r num">{fmtInt(c.orders)}</td>
                    <td className="r num">{fmtKg(c.weightKg)}</td>
                    <td className="r num" style={{ fontWeight: 500 }}>{fmtUsd(c.revenueExVat)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="minimal">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Customer ID</th>
                  <th>Name</th>
                  <th>Branch</th>
                  <th>Phone</th>
                  <th className="r">Rev (ex-VAT)</th>
                </tr>
              </thead>
              <tbody>
                {newCustomers.map((c) => (
                  <tr key={c.customerId}>
                    <td className="num" style={{ color: 'var(--text-muted)' }}>{c.revenueDate || '–'}</td>
                    <td className="num" style={{ fontWeight: 500 }}>{c.customerId}</td>
                    <td>{c.customerName || '–'}</td>
                    <td><span className="tag">{c.owningBranch}</span></td>
                    <td className="num" style={{ color: 'var(--text-muted)' }}>{c.phoneNumber || '–'}</td>
                    <td className="r num" style={{ fontWeight: 500 }}>{fmtUsd(c.totalRevenueExVat)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  );
}
