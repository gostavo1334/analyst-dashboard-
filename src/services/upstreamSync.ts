import { tokenStore } from '../store/tokenStore.js';
import { snapshotStore } from '../store/snapshotStore.js';
import { getTodayDate } from '../utils/date.js';
import {
  aggregateDailyExport,
  parseNewCustomersXlsx,
  parsePickupRevenueXlsx,
  type DailyMetfoneExport,
} from './metfoneExportParser.js';

const DEFAULT_METFONE_GW = 'https://gw-express.metfone.com.kh';

export interface SyncResult {
  fromDate: string;
  exportDate: string;
  bearerTokenId: string;
  deletedSnapshots: string[];
  savedExcelFiles: { pickupRevenue: string; newCustomers: string };
  deletedExcelFiles: string[];
  summary: DailyMetfoneExport['summary'];
  sources: DailyMetfoneExport['sources'];
}

function buildMetfoneHeaders(bearerToken: string): Record<string, string> {
  return {
    accept: 'application/json, text/plain, */*',
    'accept-language': 'en-US',
    authorization: `Bearer ${bearerToken}`,
    'bms-domain-type': 'GLO_EXP',
    origin: 'https://mfenoc.metfone.com.kh',
    referer: 'https://mfenoc.metfone.com.kh/',
    'x-client-id': 'TMS_ANDROID',
  };
}

/**
 * Fetches Month-to-Date (1st of current month -> today) data from BOTH Metfone Express endpoints:
 *  1) /tms-report/api/v1/revenue/pickup-revenue/export-detail?from_date=YYYYMM01&to_date=YYYYMMDD&type=PICKUP_REVENUE
 *  2) /tms-report/api/v1/new-customers/export?month=YYYY-MM (all rows from 1st of month to today)
 *
 * Saves the new .xlsx files (immediately deleting old .xlsx files), stores today's JSON snapshot
 * for tomorrow (`data/snapshots/daily-YYYY-MM-DD.json`), and deletes yesterday's JSON snapshots.
 */
export async function syncTodayFromUpstream(opts: {
  bearerTokenId?: string;
  overrideUrl?: string;
  targetDate?: string; // optional YYYY-MM-DD override, defaults to today
} = {}): Promise<SyncResult> {
  const secret = tokenStore.resolveSecret(opts.bearerTokenId);
  if (!secret) {
    throw new Error(
      'No active (unexpired) Bearer token found. Store or rotate one via /api/admin/bearer-tokens.',
    );
  }

  const baseUrl = (opts.overrideUrl || secret.upstreamUrl || DEFAULT_METFONE_GW).replace(/\/+$/, '');
  const today = opts.targetDate || getTodayDate(); // YYYY-MM-DD
  const yyyymm = today.slice(0, 7); // YYYY-MM
  const fromDate = `${yyyymm}-01`; // Beginning of current month
  const fromYyyymmdd = fromDate.replace(/-/g, '');
  const toYyyymmdd = today.replace(/-/g, '');

  const pickupRevenueUrl = `${baseUrl}/tms-report/api/v1/revenue/pickup-revenue/export-detail?from_date=${fromYyyymmdd}&to_date=${toYyyymmdd}&type=PICKUP_REVENUE`;
  const newCustomersUrl = `${baseUrl}/tms-report/api/v1/new-customers/export?month=${yyyymm}`;

  const headers = buildMetfoneHeaders(secret.token);

  const [revRes, newCustRes] = await Promise.all([
    fetch(pickupRevenueUrl, { method: 'GET', headers }),
    fetch(newCustomersUrl, { method: 'GET', headers }),
  ]);

  if (!revRes.ok) {
    const text = await revRes.text().catch(() => '');
    throw new Error(
      `Metfone Pickup Revenue export failed (${revRes.status}): ${text.slice(0, 250)}`,
    );
  }
  if (!newCustRes.ok) {
    const text = await newCustRes.text().catch(() => '');
    throw new Error(
      `Metfone New Customer export failed (${newCustRes.status}): ${text.slice(0, 250)}`,
    );
  }

  const [revBuf, newCustBuf] = await Promise.all([
    revRes.arrayBuffer().then((ab) => Buffer.from(ab)),
    newCustRes.arrayBuffer().then((ab) => Buffer.from(ab)),
  ]);

  const [orders, { monthCustomers, todayCount, totalInMonth }] = await Promise.all([
    parsePickupRevenueXlsx(revBuf, 1.1),
    parseNewCustomersXlsx(newCustBuf, today, 1.1),
  ]);

  const dailyExport = aggregateDailyExport({
    fromDate,
    exportDate: today,
    bearerTokenId: secret.id,
    pickupRevenueUrl,
    newCustomersUrl,
    orders,
    newCustomers: monthCustomers,
    newCustomersTodayCount: todayCount,
    totalNewCustomersInMonth: totalInMonth,
    vatFactor: 1.1,
  });

  const excelSaved = snapshotStore.saveTodayExcelFiles({
    fromDate,
    exportDate: today,
    pickupRevenueBuffer: revBuf,
    newCustomersBuffer: newCustBuf,
  });

  const saved = snapshotStore.saveTodayExport(dailyExport);

  return {
    fromDate,
    exportDate: saved.exportDate,
    bearerTokenId: secret.id,
    deletedSnapshots: saved.deletedFiles,
    savedExcelFiles: excelSaved.savedFiles,
    deletedExcelFiles: excelSaved.deletedFiles,
    summary: dailyExport.summary,
    sources: dailyExport.sources,
  };
}
