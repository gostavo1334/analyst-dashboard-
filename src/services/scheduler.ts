import { config } from '../config.js';
import { syncTodayFromUpstream } from './upstreamSync.js';

export interface SchedulerStatus {
  enabled: boolean;
  intervalMinutes: number;
  running: boolean;
  runCount: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastResult: {
    exportDate: string;
    orders: number;
    newCustomersToday: number;
    savedExcelFiles: { pickupRevenue: string; deliveryRevenue: string; newCustomers: string };
    deletedExcelFiles: string[];
    deletedSnapshots: string[];
  } | null;
  lastError: string | null;
}

let timer: NodeJS.Timeout | null = null;
let running = false;
let runCount = 0;
let lastRunAt: string | null = null;
let nextRunAt: string | null = null;
let lastResult: SchedulerStatus['lastResult'] = null;
let lastError: string | null = null;

const intervalMs = () => config.syncIntervalMinutes * 60 * 1000;

export async function runScheduledSync(trigger: 'startup' | 'interval' | 'manual' = 'interval'): Promise<void> {
  if (running) {
    console.log(`[scheduler] Skipping ${trigger} sync — previous run still in progress.`);
    return;
  }

  running = true;
  lastRunAt = new Date().toISOString();
  try {
    const res = await syncTodayFromUpstream();
    runCount++;
    lastError = null;
    lastResult = {
      exportDate: res.exportDate,
      orders: res.summary.orders,
      newCustomersToday: res.summary.newCustomersToday,
      savedExcelFiles: res.savedExcelFiles,
      deletedExcelFiles: res.deletedExcelFiles,
      deletedSnapshots: res.deletedSnapshots,
    };
    console.log(
      `[scheduler:${trigger}] Exported ${res.exportDate}: ${res.summary.orders} orders, ` +
        `${res.summary.newCustomersToday} new customers. ` +
        `Excel saved: ${res.savedExcelFiles.pickupRevenue}, ${res.savedExcelFiles.deliveryRevenue}, ${res.savedExcelFiles.newCustomers}. ` +
        `Old Excel deleted: ${res.deletedExcelFiles.length}.`,
    );
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
    console.error(`[scheduler:${trigger}] Sync failed: ${lastError}`);
  } finally {
    running = false;
    if (timer) {
      nextRunAt = new Date(Date.now() + intervalMs()).toISOString();
    }
  }
}

export function resetNextRunTimer(): void {
  if (!timer) return;
  clearInterval(timer);
  const ms = intervalMs();
  nextRunAt = new Date(Date.now() + ms).toISOString();
  timer = setInterval(() => {
    void runScheduledSync('interval');
  }, ms);
  timer.unref();
}

export function recordManualSyncSuccess(res: {
  exportDate: string;
  summary: { orders: number; newCustomersToday: number };
  savedExcelFiles: { pickupRevenue: string; deliveryRevenue: string; newCustomers: string };
  deletedExcelFiles: string[];
  deletedSnapshots: string[];
}): void {
  runCount++;
  lastRunAt = new Date().toISOString();
  lastError = null;
  lastResult = {
    exportDate: res.exportDate,
    orders: res.summary.orders,
    newCustomersToday: res.summary.newCustomersToday,
    savedExcelFiles: res.savedExcelFiles,
    deletedExcelFiles: res.deletedExcelFiles,
    deletedSnapshots: res.deletedSnapshots,
  };
  resetNextRunTimer();
}

export function startExportScheduler(): void {
  if (timer) return;
  const ms = intervalMs();
  nextRunAt = new Date(Date.now() + ms).toISOString();

  timer = setInterval(() => {
    void runScheduledSync('interval');
  }, ms);
  timer.unref();

  console.log(
    `[scheduler] Auto-export enabled: every ${config.syncIntervalMinutes} minute(s) (deletes old Excel files on each run).`,
  );

  if (config.syncOnStartup) {
    void runScheduledSync('startup');
  }
}

export function getSchedulerStatus(): SchedulerStatus {
  return {
    enabled: Boolean(timer),
    intervalMinutes: config.syncIntervalMinutes,
    running,
    runCount,
    lastRunAt,
    nextRunAt,
    lastResult,
    lastError,
  };
}
