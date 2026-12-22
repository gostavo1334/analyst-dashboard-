import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock, RefreshCw } from 'lucide-react';
import {
  fetchSchedulerStatus,
  fetchTodayExport,
  triggerTodaySync,
  type SchedulerInfo,
  type TodayExportResponse,
} from './api';
import { TodayLiveView } from './views/TodayLiveView';
import {
  BranchesView,
  CustomersView,
  OverviewView,
  ServicesView,
} from './views/HistoricalViews';

type TabId = 'today' | 'overview' | 'branches' | 'services' | 'customers';

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'today', label: 'Live Records' },
  { id: 'branches', label: 'Branches' },
  { id: 'services', label: 'Services' },
  { id: 'customers', label: 'Customers' },
];

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function App() {
  const [tab, setTab] = useState<TabId>('overview');
  const [revenueMode, setRevenueMode] = useState<'pickup' | 'delivery'>('pickup');
  const [todayData, setTodayData] = useState<TodayExportResponse | null>(null);
  const [scheduler, setScheduler] = useState<SchedulerInfo | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const autoReloadedForRef = useRef<string | null>(null);

  const loadAll = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const res = await fetchTodayExport();
      setTodayData(res);
      if (res.scheduler) {
        setScheduler(res.scheduler);
      } else {
        fetchSchedulerStatus()
          .then((st) => setScheduler(st.scheduler))
          .catch(() => {});
      }
    } catch (e) {
      if (!silent) setTodayData(null);
      setError(e instanceof Error ? e.message : 'Failed to load Month-to-Date data.');
      fetchSchedulerStatus()
        .then((st) => setScheduler(st.scheduler))
        .catch(() => {});
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // 1-second tick for live NOC export countdown
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Auto-refresh dashboard shortly after the scheduled NOC export fires
  useEffect(() => {
    const nextIso = scheduler?.nextRunAt;
    if (!nextIso) return;
    const remaining = new Date(nextIso).getTime() - nowMs;
    if (remaining <= -8000 && autoReloadedForRef.current !== nextIso) {
      autoReloadedForRef.current = nextIso;
      void loadAll(true);
    }
  }, [nowMs, scheduler?.nextRunAt, loadAll]);

  const handleSyncToday = async () => {
    setSyncing(true);
    setError('');
    setNotice('');
    try {
      const res = await triggerTodaySync();
      setNotice(
        `Synced ${res.exportDate}: ${res.summary.orders.toLocaleString()} orders, ${res.summary.newCustomersInMonth.toLocaleString()} new customers (MTD).`,
      );
      await loadAll(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sync failed.');
    } finally {
      setSyncing(false);
    }
  };

  const activeData = useMemo<TodayExportResponse | null>(() => {
    if (!todayData) return null;
    if (revenueMode === 'delivery' && todayData.deliveryRevenue) {
      const d = todayData.deliveryRevenue;
      return {
        ...todayData,
        summary: {
          ...d.summary,
          newCustomersToday: todayData.summary.newCustomersToday,
          newCustomersInMonth: todayData.summary.newCustomersInMonth,
          newCustomersRevenueExVat: todayData.summary.newCustomersRevenueExVat,
        },
        byDay: d.byDay,
        byBranch: d.byBranch,
        byChannel: d.byChannel,
        byService: d.byService,
        byWeightTier: d.byWeightTier,
        topCustomers: d.topCustomers,
        orders: d.orders,
      };
    }
    return todayData;
  }, [todayData, revenueMode]);

  const remainingMs = scheduler?.nextRunAt
    ? new Date(scheduler.nextRunAt).getTime() - nowMs
    : null;
  const countdownText =
    syncing || scheduler?.running
      ? 'Exporting NOC...'
      : remainingMs !== null
        ? remainingMs > 0
          ? `Next NOC export ${formatCountdown(remainingMs)}`
          : 'Refreshing...'
        : null;

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-dot" />
            <span className="brand-title">Metfone Express</span>
            <span className="brand-sub">
              {todayData?.fromDate
                ? `${todayData.fromDate} → ${todayData.exportDate}`
                : todayData?.exportDate || 'Analytics'}
            </span>
          </div>

          <nav className="nav-tabs" aria-label="Dashboard sections">
            {TABS.map((t) => (
              <button
                key={t.id}
                className={`nav-tab${tab === t.id ? ' active' : ''}`}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </nav>

          <div className="actions">
            {todayData?.deliveryRevenue && (
              <div className="nav-tabs" role="group" aria-label="Revenue type">
                <button
                  className={`nav-tab${revenueMode === 'pickup' ? ' active' : ''}`}
                  onClick={() => setRevenueMode('pickup')}
                >
                  Pickup
                </button>
                <button
                  className={`nav-tab${revenueMode === 'delivery' ? ' active' : ''}`}
                  onClick={() => setRevenueMode('delivery')}
                >
                  Delivery
                </button>
              </div>
            )}
            {countdownText && (
              <span
                className="pill-badge num"
                title={
                  scheduler?.nextRunAt
                    ? `Scheduled NOC export at ${new Date(scheduler.nextRunAt).toLocaleTimeString()}`
                    : 'Scheduled NOC export'
                }
              >
                <Clock size={12} />
                {countdownText}
              </span>
            )}
            <button
              className="btn btn-primary"
              onClick={handleSyncToday}
              disabled={syncing}
            >
              <RefreshCw size={13} className={syncing ? 'spin' : ''} />
              {syncing ? 'Syncing...' : 'Sync Now'}
            </button>
          </div>
        </div>
      </header>

      <main className="container">
        {error && <div className="banner-err">{error}</div>}
        {notice && <div className="banner-ok">{notice}</div>}

        {loading && !todayData ? (
          <div className="card" style={{ textAlign: 'center', padding: 48, color: 'var(--text-muted)' }}>
            Loading dashboard data...
          </div>
        ) : !activeData ? (
          <div className="card" style={{ padding: 36, textAlign: 'center', color: 'var(--text-muted)' }}>
            No Month-to-Date export loaded yet. Click <strong>Sync Now</strong> to pull from Metfone Express.
          </div>
        ) : (
          <>
            {tab === 'overview' && <OverviewView data={activeData} />}
            {tab === 'today' && <TodayLiveView data={activeData} />}
            {tab === 'branches' && <BranchesView data={activeData} />}
            {tab === 'services' && <ServicesView data={activeData} />}
            {tab === 'customers' && <CustomersView data={activeData} />}
          </>
        )}
      </main>
    </>
  );
}
