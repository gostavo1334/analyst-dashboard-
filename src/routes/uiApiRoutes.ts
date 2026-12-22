import { Router } from 'express';
import { snapshotStore } from '../store/snapshotStore.js';
import { syncTodayFromUpstream } from '../services/upstreamSync.js';
import { getSchedulerStatus, recordManualSyncSuccess } from '../services/scheduler.js';
import { getMergedDashboardData } from '../services/dashboardDataMerger.js';

/**
 * Same-origin Backend-for-Frontend (BFF) routes for the built-in React dashboard.
 * Keeps API keys and Bearer tokens 100% server-side (never exposed to browser JS).
 * External integrations continue using /api/dashboard/* with X-API-Key.
 */
export const uiApiRouter = Router();

uiApiRouter.get('/status', (_req, res) => {
  res.json({
    scheduler: getSchedulerStatus(),
    ...snapshotStore.status(),
  });
});

uiApiRouter.get('/export/today', (req, res) => {
  const daily = snapshotStore.getActiveDailyExport();
  if (!daily) {
    res.status(404).json({
      error: 'NoExport',
      message: 'No Month-to-Date export stored yet. Click Sync Now to pull from Metfone Express.',
    });
    return;
  }

  const includeRows = req.query.includeRows !== 'false';
  res.json({
    fromDate: daily.fromDate,
    exportDate: daily.exportDate,
    savedAt: daily.savedAt,
    vatFactor: daily.vatFactor,
    scheduler: getSchedulerStatus(),
    summary: daily.summary,
    byDay: daily.byDay ?? [],
    byBranch: daily.byBranch,
    byChannel: daily.byChannel,
    byService: daily.byService,
    byWeightTier: daily.byWeightTier ?? [],
    topCustomers: daily.topCustomers ?? [],
    ...(daily.deliveryRevenue
      ? {
          deliveryRevenue: includeRows
            ? daily.deliveryRevenue
            : { ...daily.deliveryRevenue, orders: [] },
        }
      : {}),
    ...(includeRows ? { orders: daily.orders, newCustomers: daily.newCustomers } : {}),
  });
});

uiApiRouter.get('/data', (_req, res) => {
  const snapshot = snapshotStore.getActive();
  if (!snapshot) {
    res.status(404).json({
      error: 'NoSnapshot',
      message: 'No historical snapshot seeded yet.',
    });
    return;
  }
  res.json({
    snapshotDate: snapshot.snapshotDate,
    savedAt: snapshot.savedAt,
    source: snapshot.source,
    data: snapshot.data,
  });
});

uiApiRouter.get('/full-data', async (_req, res) => {
  try {
    const merged = await getMergedDashboardData();
    res.json({
      live: {
        merged: merged.merged,
        partial: merged.partial,
        asof: merged.asof,
        addedDays: merged.addedDays,
        addedOrders: merged.addedOrders,
        addedDeliveryAgentOrders: merged.addedDeliveryAgentOrders,
      },
      scheduler: getSchedulerStatus(),
      data: merged.data,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load full dashboard data.';
    res.status(500).json({ error: 'FullDataError', message });
  }
});

uiApiRouter.post('/sync', async (_req, res) => {
  try {
    const result = await syncTodayFromUpstream();
    recordManualSyncSuccess(result);
    res.json({
      message: `Synced ${result.fromDate} → ${result.exportDate} and replaced old Excel files.`,
      scheduler: getSchedulerStatus(),
      ...result,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upstream sync failed.';
    res.status(502).json({ error: 'UpstreamSyncError', message });
  }
});
