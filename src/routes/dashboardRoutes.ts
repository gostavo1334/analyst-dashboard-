import { Router } from 'express';
import { requireApiKey } from '../middleware/apiKeyAuth.js';
import { snapshotStore } from '../store/snapshotStore.js';
import { syncTodayFromUpstream } from '../services/upstreamSync.js';
import { getSchedulerStatus } from '../services/scheduler.js';
import { buildTodayExportSlice, extractDataFromHtml } from '../services/htmlExtractor.js';
import type { DashboardData } from '../types.js';
import { getTodayDate } from '../utils/date.js';

export const dashboardRouter = Router();

/**
 * GET /api/dashboard/status
 * Shows today's date, stored snapshot files, and active daily export summary.
 */
dashboardRouter.get('/status', requireApiKey('read:dashboard'), (_req, res) => {
  const status = snapshotStore.status();
  const activeDashboard = snapshotStore.getActive();
  const activeExport = snapshotStore.getActiveDailyExport();

  res.json({
    retentionPolicy: 'every-30m-replace-excel + today-only-for-tomorrow (deletes old Excel & yesterday JSON)',
    scheduler: getSchedulerStatus(),
    ...status,
    dailyExport: activeExport
      ? {
          exportDate: activeExport.exportDate,
          savedAt: activeExport.savedAt,
          summary: activeExport.summary,
        }
      : null,
    dashboardSnapshot: activeDashboard
      ? {
          snapshotDate: activeDashboard.snapshotDate,
          savedAt: activeDashboard.savedAt,
          source: activeDashboard.source,
          rows: activeDashboard.data.meta.rows,
        }
      : null,
  });
});

/**
 * GET /api/dashboard/data
 * Serves the full dashboard DATA payload for the live HTML dashboard.
 */
dashboardRouter.get('/data', requireApiKey('read:dashboard'), (_req, res) => {
  const snapshot = snapshotStore.getActive();
  if (!snapshot) {
    res.status(404).json({
      error: 'NoSnapshot',
      message:
        'No dashboard snapshot stored yet. Call POST /api/dashboard/seed-from-html or POST /api/dashboard/push.',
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

/**
 * GET /api/dashboard/meta
 * Lightweight metadata + reconciliation totals.
 */
dashboardRouter.get('/meta', requireApiKey('read:dashboard'), (_req, res) => {
  const snapshot = snapshotStore.getActive();
  if (!snapshot) {
    res.status(404).json({ error: 'NoSnapshot', message: 'No snapshot stored yet.' });
    return;
  }
  res.json({
    snapshotDate: snapshot.snapshotDate,
    savedAt: snapshot.savedAt,
    source: snapshot.source,
    meta: snapshot.data.meta,
    months: snapshot.data.months,
    daysCount: snapshot.data.days.length,
  });
});

/**
 * GET /api/dashboard/export/today
 * Returns today's stored Metfone Express export (Pickup Revenue + New Customers).
 * Query options:
 *   - ?includeRows=false (summary + breakdowns only, lightweight)
 *   - ?dataset=orders|newCustomers|all
 */
dashboardRouter.get('/export/today', requireApiKey('export:today'), (req, res) => {
  const daily = snapshotStore.getActiveDailyExport();
  if (daily) {
    const includeRows = req.query.includeRows !== 'false';
    const dataset = String(req.query.dataset || 'all');
    res.json({
      fromDate: daily.fromDate,
      exportDate: daily.exportDate,
      savedAt: daily.savedAt,
      vatFactor: daily.vatFactor,
      summary: daily.summary,
      byDay: daily.byDay ?? [],
      byBranch: daily.byBranch,
      byChannel: daily.byChannel,
      byService: daily.byService,
      byWeightTier: daily.byWeightTier ?? [],
      topCustomers: daily.topCustomers ?? [],
      ...(daily.deliveryRevenue
        ? {
            deliveryRevenue: {
              ...daily.deliveryRevenue,
              ...(includeRows && (dataset === 'all' || dataset === 'orders')
                ? { orders: daily.deliveryRevenue.orders }
                : { orders: [] }),
            },
          }
        : {}),
      ...(includeRows && (dataset === 'all' || dataset === 'orders') ? { orders: daily.orders } : {}),
      ...(includeRows && (dataset === 'all' || dataset === 'newCustomers')
        ? { newCustomers: daily.newCustomers }
        : {}),
    });
    return;
  }

  // Fallback to HTML-seeded snapshot if live sync hasn't been run yet
  const snapshot = snapshotStore.getActive();
  if (!snapshot) {
    res.status(404).json({
      error: 'NoExport',
      message: 'No today export stored yet. Run POST /api/dashboard/sync first.',
    });
    return;
  }

  const slice = buildTodayExportSlice(snapshot.data, {
    targetDate: getTodayDate(),
    fallbackLatestDay: req.query.fallbackLatest === 'true',
  });
  res.json({
    snapshotDate: snapshot.snapshotDate,
    savedAt: snapshot.savedAt,
    ...slice,
  });
});

/**
 * GET /api/dashboard/export/today/orders
 * Returns ONLY today's parsed Pickup Revenue order rows.
 */
dashboardRouter.get('/export/today/orders', requireApiKey('export:today'), (_req, res) => {
  const daily = snapshotStore.getActiveDailyExport();
  if (!daily) {
    res.status(404).json({
      error: 'NoExport',
      message: 'No live Metfone daily export found. Run POST /api/dashboard/sync first.',
    });
    return;
  }
  res.json({
    exportDate: daily.exportDate,
    savedAt: daily.savedAt,
    count: daily.orders.length,
    orders: daily.orders,
  });
});

/**
 * GET /api/dashboard/export/today/new-customers
 * Returns ONLY today's parsed New Customer rows.
 */
dashboardRouter.get('/export/today/new-customers', requireApiKey('export:today'), (_req, res) => {
  const daily = snapshotStore.getActiveDailyExport();
  if (!daily) {
    res.status(404).json({
      error: 'NoExport',
      message: 'No live Metfone daily export found. Run POST /api/dashboard/sync first.',
    });
    return;
  }
  res.json({
    exportDate: daily.exportDate,
    savedAt: daily.savedAt,
    count: daily.newCustomers.length,
    newCustomers: daily.newCustomers,
  });
});

/**
 * GET /api/dashboard/export/today/excel/pickup-revenue
 * Downloads the latest exported Pickup Revenue .xlsx file.
 */
dashboardRouter.get('/export/today/excel/pickup-revenue', requireApiKey('export:today'), (_req, res) => {
  const excel = snapshotStore.getLatestExcelFiles().pickupRevenue;
  if (!excel) {
    res.status(404).json({ error: 'NoExcelFile', message: 'No pickup revenue Excel file exported yet.' });
    return;
  }
  res.download(excel.fullPath, excel.file);
});

/**
 * GET /api/dashboard/export/today/excel/delivery-revenue
 * Downloads the latest exported Delivery Revenue .xlsx file.
 */
dashboardRouter.get('/export/today/excel/delivery-revenue', requireApiKey('export:today'), (_req, res) => {
  const excel = snapshotStore.getLatestExcelFiles().deliveryRevenue;
  if (!excel) {
    res.status(404).json({ error: 'NoExcelFile', message: 'No delivery revenue Excel file exported yet.' });
    return;
  }
  res.download(excel.fullPath, excel.file);
});

/**
 * GET /api/dashboard/export/today/excel/new-customers
 * Downloads the latest exported New Customers .xlsx file.
 */
dashboardRouter.get('/export/today/excel/new-customers', requireApiKey('export:today'), (_req, res) => {
  const excel = snapshotStore.getLatestExcelFiles().newCustomers;
  if (!excel) {
    res.status(404).json({ error: 'NoExcelFile', message: 'No new customers Excel file exported yet.' });
    return;
  }
  res.download(excel.fullPath, excel.file);
});

/**
 * POST /api/dashboard/sync
 * Pulls TODAY ONLY from both Metfone Express endpoints (Pickup Revenue + New Customers)
 * using the stored encrypted Bearer token, stores today's export for tomorrow,
 * and deletes yesterday's and older snapshot files.
 */
dashboardRouter.post('/sync', requireApiKey('sync:today'), async (req, res) => {
  try {
    const bearerTokenId = req.body?.bearerTokenId || req.apiKey?.bearerTokenId;
    const overrideUrl = req.body?.upstreamUrl;
    const result = await syncTodayFromUpstream({ bearerTokenId, overrideUrl });
    res.json({
      message: `Synced today (${result.exportDate}) from Metfone Express and deleted older snapshots.`,
      ...result,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upstream sync failed.';
    res.status(502).json({ error: 'UpstreamSyncError', message });
  }
});

/**
 * POST /api/dashboard/push
 * Allows an external ETL job to push DashboardData JSON directly (saves today, deletes yesterday).
 */
dashboardRouter.post('/push', requireApiKey('sync:today'), (req, res) => {
  const payload = (req.body?.data ?? req.body) as DashboardData;
  if (!payload || !payload.meta || !Array.isArray(payload.core)) {
    res.status(400).json({
      error: 'InvalidPayload',
      message: 'Body must be a valid DashboardData JSON object containing `meta` and `core`.',
    });
    return;
  }

  const todaySlice = buildTodayExportSlice(payload, { fallbackLatestDay: false });
  const saved = snapshotStore.saveToday(payload, {
    source: 'manual-push',
    todayOnlyRows: todaySlice.rows.length,
  });

  res.status(201).json({
    message: `Stored today's snapshot (${saved.snapshotDate}) and deleted older snapshots.`,
    snapshotDate: saved.snapshotDate,
    deletedSnapshots: saved.deletedFiles,
    todayRowCount: todaySlice.rows.length,
  });
});

/**
 * POST /api/dashboard/seed-from-html
 * Extracts DATA from the original HTML file for local dashboard UI testing.
 */
dashboardRouter.post('/seed-from-html', requireApiKey('sync:today'), (_req, res) => {
  try {
    const { data, sourceFile } = extractDataFromHtml();
    const todaySlice = buildTodayExportSlice(data, { fallbackLatestDay: true });
    const saved = snapshotStore.saveToday(data, {
      source: 'html-seed',
      todayOnlyRows: todaySlice.rows.length,
    });

    res.status(201).json({
      message: `Seeded today's snapshot (${saved.snapshotDate}) from ${sourceFile} and deleted older snapshots.`,
      sourceFile,
      snapshotDate: saved.snapshotDate,
      deletedSnapshots: saved.deletedFiles,
      totalOrders: data.meta.rows,
      latestDayInFile: data.meta.last_day,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to seed from HTML.';
    res.status(500).json({ error: 'SeedError', message });
  }
});

/**
 * DELETE /api/dashboard/cleanup
 * Deletes yesterday's and older snapshot/export files immediately.
 */
dashboardRouter.delete('/cleanup', requireApiKey('sync:today'), (req, res) => {
  const strict = req.query.strict !== 'false';
  const deleted = strict
    ? snapshotStore.purgeBefore(getTodayDate())
    : snapshotStore.runRetentionSweep().deleted;

  res.json({
    message: strict
      ? `Deleted all snapshots older than today (${getTodayDate()}).`
      : 'Ran retention sweep.',
    today: getTodayDate(),
    deletedSnapshots: deleted,
    remaining: snapshotStore.status().storedFiles,
  });
});
