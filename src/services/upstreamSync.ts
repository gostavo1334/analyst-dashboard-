import { tokenStore } from '../store/tokenStore.js';
import { snapshotStore } from '../store/snapshotStore.js';
import { getTodayDate } from '../utils/date.js';
import {
  streamParseNewCustomersXlsx,
  streamParsePickupRevenueXlsx,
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
 * Fetches Month-to-Date (1st of current month -> today) data from BOTH Metfone Express endpoints,
 * writes the .xlsx files to disk first (deleting old .xlsx files), then stream-parses them
 * with low memory (<120 MB RSS) so it runs safely inside 512 MB Railway containers.
 */
export async function syncTodayFromUpstream(opts: {
  bearerTokenId?: string;
  overrideUrl?: string;
  targetDate?: string;
} = {}): Promise<SyncResult> {
  const secret = tokenStore.resolveSecret(opts.bearerTokenId);
  if (!secret) {
    throw new Error(
      'No active (unexpired) Bearer token found. Store or rotate one via /api/admin/bearer-tokens.',
    );
  }

  const baseUrl = (opts.overrideUrl || secret.upstreamUrl || DEFAULT_METFONE_GW).replace(/\/+$/, '');
  const today = opts.targetDate || getTodayDate();
  const yyyymm = today.slice(0, 7);
  const fromDate = `${yyyymm}-01`;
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

  // Save .xlsx files to disk first (deletes previous .xlsx files)
  const excelSaved = snapshotStore.saveTodayExcelFiles({
    fromDate,
    exportDate: today,
    pickupRevenueBuffer: revBuf,
    newCustomersBuffer: newCustBuf,
  });

  // Stream-parse sequentially from disk to keep peak RAM minimal
  const pickup = await streamParsePickupRevenueXlsx(excelSaved.savedPaths.pickupRevenue, today, 1.1);
  const newCust = await streamParseNewCustomersXlsx(excelSaved.savedPaths.newCustomers, today, 1.1);

  const dailyExport: DailyMetfoneExport = {
    fromDate,
    exportDate: today,
    savedAt: new Date().toISOString(),
    bearerTokenId: secret.id,
    vatFactor: 1.1,
    sources: {
      pickupRevenueUrl,
      newCustomersUrl,
    },
    summary: {
      orders: pickup.totalOrders,
      ordersToday: pickup.ordersToday,
      revenueInclVat: pickup.revenueInclVat,
      revenueExVat: pickup.revenueExVat,
      revenueTodayExVat: pickup.revenueTodayExVat,
      baseFee: pickup.baseFee,
      vasFee: pickup.vasFee,
      discount: pickup.discount,
      codOrders: pickup.codOrders,
      codAmount: pickup.codAmount,
      weightKg: pickup.weightKg,
      newCustomersToday: newCust.todayCount,
      newCustomersInMonth: newCust.totalInMonth,
      newCustomersRevenueExVat: newCust.totalRevenueExVat,
    },
    byDay: pickup.byDay,
    byBranch: pickup.byBranch,
    byChannel: pickup.byChannel,
    byService: pickup.byService,
    byWeightTier: pickup.byWeightTier,
    topCustomers: pickup.topCustomers,
    orders: pickup.recentOrders,
    newCustomers: newCust.monthCustomers,
  };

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
