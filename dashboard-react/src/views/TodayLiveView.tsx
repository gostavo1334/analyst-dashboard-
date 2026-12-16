import React, { useMemo, useState } from 'react';
import type { TodayExportResponse } from '../api';
import { HorizontalBars, KpiCard, MinimalColumnChart } from '../components/Charts';
import { CHANNEL_LABEL, fmtCompactUsd, fmtInt, fmtKg, fmtPct, fmtUsd } from '../format';

export function TodayLiveView({ data }: { data: TodayExportResponse }) {
  const [tableTab, setTableTab] = useState<'orders' | 'customers'>('orders');
  const [dayMetric, setDayMetric] = useState<'revenue' | 'orders'>('revenue');
  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState('ALL');

  const s = data.summary;
  const avgOrder = s.orders > 0 ? s.revenueExVat / s.orders : 0;
  const codShare = s.orders > 0 ? s.codOrders / s.orders : 0;

  const branches = useMemo(() => {
    const set = new Set(data.byBranch.map((b) => b.branch));
    return ['ALL', ...Array.from(set).sort()];
  }, [data.byBranch]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.orders
      .filter((o) => {
        if (branchFilter !== 'ALL' && o.originBranch !== branchFilter) return false;
        if (!q) return true;
        return (
          o.orderNumber.toLowerCase().includes(q) ||
          o.customer.toLowerCase().includes(q) ||
          o.originBranch.toLowerCase().includes(q) ||
          o.destinationBranch.toLowerCase().includes(q) ||
          o.baseService.toLowerCase().includes(q)
        );
      })
      .slice(0, 100);
  }, [data.orders, search, branchFilter]);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.newCustomers
      .filter((c) => {
        if (branchFilter !== 'ALL' && c.owningBranch !== branchFilter) return false;
        if (!q) return true;
        return (
          c.customerId.toLowerCase().includes(q) ||
          c.customerName.toLowerCase().includes(q) ||
          c.owningBranch.toLowerCase().includes(q) ||
          c.phoneNumber.toLowerCase().includes(q)
        );
      })
      .slice(0, 100);
  }, [data.newCustomers, search, branchFilter]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Month-to-Date Live</h1>
          <p className="page-desc">
            {data.fromDate ? `${data.fromDate} → ${data.exportDate}` : data.exportDate} · Auto-exports every 30 min &amp; replaces old Excel files
          </p>
        </div>
        <span className="pill-badge num">
          <span className="pill-dot" />
          Synced {new Date(data.savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </span>
      </div>

      <div className="kpi-grid">
        <KpiCard
          label="Orders (MTD)"
          value={fmtInt(s.orders)}
          sub={
            s.ordersToday !== undefined
              ? `Today: ${fmtInt(s.ordersToday)} · COD: ${fmtPct(codShare)}`
              : `COD: ${fmtInt(s.codOrders)} (${fmtPct(codShare)})`
          }
        />
        <KpiCard
          label="Revenue (MTD, ex-VAT)"
          value={fmtUsd(s.revenueExVat)}
          sub={
            s.revenueTodayExVat !== undefined
              ? `Today: ${fmtUsd(s.revenueTodayExVat)} · ${fmtUsd(avgOrder)}/order`
              : `Incl. VAT: ${fmtUsd(s.revenueInclVat)} · ${fmtUsd(avgOrder)}/order`
          }
        />
        <KpiCard
          label="New Customers (MTD)"
          value={fmtInt(s.newCustomersInMonth)}
          sub={`Today: ${fmtInt(s.newCustomersToday)} · ${fmtUsd(s.newCustomersRevenueExVat)}`}
        />
        <KpiCard
          label="Total Weight & COD"
          value={fmtKg(s.weightKg)}
          sub={`COD collected: ${fmtUsd(s.codAmount)}`}
        />
      </div>

      {data.byDay && data.byDay.length > 1 && (
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="card-head">
            <div>
              <h3 className="card-title">
                Daily {dayMetric === 'revenue' ? 'Revenue (ex-VAT)' : 'Orders'} ({data.fromDate} → {data.exportDate})
              </h3>
            </div>
            <div className="nav-tabs">
              <button
                className={`nav-tab${dayMetric === 'revenue' ? ' active' : ''}`}
                onClick={() => setDayMetric('revenue')}
              >
                Revenue
              </button>
              <button
                className={`nav-tab${dayMetric === 'orders' ? ' active' : ''}`}
                onClick={() => setDayMetric('orders')}
              >
                Orders
              </button>
            </div>
          </div>
          <MinimalColumnChart
            data={data.byDay.map((d) => ({
              label: d.date.slice(8),
              value: dayMetric === 'revenue' ? d.revenueExVat : d.orders,
              highlight: d.date === data.exportDate,
            }))}
            formatValue={(v) => (dayMetric === 'revenue' ? fmtCompactUsd(v) : fmtInt(v))}
          />
        </div>
      )}

      <div className="split-col">
        <div className="card">
          <div className="card-head">
            <h3 className="card-title">Top Branches (ex-VAT Revenue)</h3>
            <span className="card-hint">Top 8 of {data.byBranch.length} active</span>
          </div>
          <HorizontalBars
            accentFirst
            items={data.byBranch.slice(0, 8).map((b) => ({
              label: b.branch,
              value: b.revenueExVat,
              sublabel: `${fmtInt(b.orders)} orders · ${fmtKg(b.weightKg)}`,
            }))}
            formatValue={(v) => fmtUsd(v)}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <div className="card-head">
              <h3 className="card-title">Channel Mix</h3>
              <span className="card-hint">By origin post code</span>
            </div>
            <HorizontalBars
              items={data.byChannel.map((c) => ({
                label: CHANNEL_LABEL[c.channel] || c.channel,
                value: c.orders,
                sublabel: fmtUsd(c.revenueExVat),
              }))}
              formatValue={(v) => `${fmtInt(v)} orders`}
            />
          </div>

          <div className="card">
            <div className="card-head">
              <h3 className="card-title">Service Mix</h3>
              <span className="card-hint">Base delivery service</span>
            </div>
            <HorizontalBars
              items={data.byService.map((sv) => ({
                label: sv.service,
                value: sv.revenueExVat,
                sublabel: `${fmtInt(sv.orders)} orders`,
              }))}
              formatValue={(v) => fmtUsd(v)}
            />
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <div className="nav-tabs">
            <button
              className={`nav-tab${tableTab === 'orders' ? ' active' : ''}`}
              onClick={() => setTableTab('orders')}
            >
              Pickup Orders ({fmtInt(data.orders.length)})
            </button>
            <button
              className={`nav-tab${tableTab === 'customers' ? ' active' : ''}`}
              onClick={() => setTableTab('customers')}
            >
              New Customers ({fmtInt(data.newCustomers.length)})
            </button>
          </div>
          <div className="table-tools">
            <select
              className="input"
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
            >
              {branches.map((b) => (
                <option key={b} value={b}>
                  {b === 'ALL' ? 'All Branches' : b}
                </option>
              ))}
            </select>
            <input
              className="input"
              placeholder={tableTab === 'orders' ? 'Search order, customer, service...' : 'Search customer, phone...'}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="table-wrap">
          {tableTab === 'orders' ? (
            <table className="minimal">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Time</th>
                  <th>Route</th>
                  <th>Channel</th>
                  <th>Service</th>
                  <th className="r">Weight</th>
                  <th className="r">Rev (ex-VAT)</th>
                  <th className="r">COD</th>
                </tr>
              </thead>
              <tbody>
                {filteredOrders.map((o) => (
                  <tr key={o.orderNumber}>
                    <td className="num" style={{ fontWeight: 500 }}>{o.orderNumber}</td>
                    <td className="num" style={{ color: 'var(--text-muted)' }}>{o.createdAt.split(' ')[1] || o.createdAt}</td>
                    <td>
                      {o.originBranch} → {o.destinationBranch}
                    </td>
                    <td><span className="tag">{o.channel}</span></td>
                    <td><span className="tag">{o.baseService}</span></td>
                    <td className="r num">{fmtKg(o.weightKg)}</td>
                    <td className="r num" style={{ fontWeight: 500 }}>{fmtUsd(o.revenueExVat)}</td>
                    <td className="r num" style={{ color: o.cod > 0 ? 'var(--text)' : 'var(--text-faint)' }}>
                      {o.cod > 0 ? fmtUsd(o.cod) : '–'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="minimal">
              <thead>
                <tr>
                  <th>Customer ID</th>
                  <th>Name</th>
                  <th>Branch / Post</th>
                  <th>Phone</th>
                  <th>Referrer</th>
                  <th className="r">Rev (ex-VAT)</th>
                </tr>
              </thead>
              <tbody>
                {filteredCustomers.map((c) => (
                  <tr key={c.customerId}>
                    <td className="num" style={{ fontWeight: 500 }}>{c.customerId}</td>
                    <td>{c.customerName || '–'}</td>
                    <td>{c.owningBranch} · <span style={{ color: 'var(--text-muted)' }}>{c.owningPostOffice}</span></td>
                    <td className="num" style={{ color: 'var(--text-muted)' }}>{c.phoneNumber || '–'}</td>
                    <td style={{ color: 'var(--text-muted)' }}>{c.referrerEmployeeName || '–'}</td>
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
