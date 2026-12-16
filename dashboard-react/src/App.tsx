import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  fetchHistoricalData,
  fetchTodayExport,
  triggerTodaySync,
  type DashboardDataResponse,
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
  { id: 'today', label: 'Today Live' },
  { id: 'overview', label: 'Overview' },
  { id: 'branches', label: 'Branches' },
  { id: 'services', label: 'Services' },
  { id: 'customers', label: 'Customers' },
];

export default function App() {
  const [tab, setTab] = useState<TabId>('overview');
  const [todayData, setTodayData] = useState<TodayExportResponse | null>(null);
  const [histData, setHistData] = useState<DashboardDataResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [todayRes, histRes] = await Promise.allSettled([
        fetchTodayExport(),
        fetchHistoricalData(),
      ]);

      if (todayRes.status === 'fulfilled') {
        setTodayData(todayRes.value);
      } else {
        setTodayData(null);
      }

      if (histRes.status === 'fulfilled') {
        setHistData(histRes.value);
      } else {
        setHistData(null);
      }

      if (todayRes.status === 'rejected' && histRes.status === 'rejected') {
        throw todayRes.reason;
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to connect to API server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSyncToday = async () => {
    setSyncing(true);
    setError('');
    setNotice('');
    try {
      const res = await triggerTodaySync();
      setNotice(
        `Synced ${res.exportDate}: ${res.summary.orders.toLocaleString()} orders, ${res.summary.newCustomersInMonth.toLocaleString()} new customers (MTD).`,
      );
      await loadAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sync failed.');
    } finally {
      setSyncing(false);
    }
  };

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
                : todayData?.exportDate || histData?.snapshotDate || 'Analytics'}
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

        {loading && !todayData && !histData ? (
          <div className="card" style={{ textAlign: 'center', padding: 48, color: 'var(--text-muted)' }}>
            Loading dashboard data...
          </div>
        ) : (
          <>
            {tab === 'today' &&
              (todayData ? (
                <TodayLiveView data={todayData} />
              ) : (
                <div className="card" style={{ padding: 36, textAlign: 'center', color: 'var(--text-muted)' }}>
                  No Month-to-Date export loaded yet. Click <strong>Sync Now</strong> to pull from Metfone Express.
                </div>
              ))}

            {tab === 'overview' &&
              (todayData ? (
                <OverviewView data={todayData} />
              ) : (
                <div className="card" style={{ padding: 36, textAlign: 'center', color: 'var(--text-muted)' }}>
                  No Month-to-Date export loaded yet. Click <strong>Sync Now</strong> to pull from Metfone Express.
                </div>
              ))}

            {tab === 'branches' && histData && <BranchesView data={histData.data} />}
            {tab === 'services' && histData && <ServicesView data={histData.data} />}
            {tab === 'customers' && histData && <CustomersView data={histData.data} />}
          </>
        )}
      </main>
    </>
  );
}
