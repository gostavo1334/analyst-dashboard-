import { snapshotStore } from '../store/snapshotStore.js';
import { getTodayDate } from '../utils/date.js';
import { ensureActiveBearerToken, isSsoAutoRenewConfigured } from './metfoneSso.js';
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
  savedExcelFiles: { pickupRevenue: string; deliveryRevenue: string; newCustomers: string };
  deletedExcelFiles: string[];
  summary: DailyMetfoneExport['summary'];
  deliverySummary?: NonNullable<DailyMetfoneExport['deliveryRevenue']>['summary'];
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
  let secret = await ensureActiveBearerToken(opts.bearerTokenId);

  const baseUrl = (opts.overrideUrl || secret.upstreamUrl || DEFAULT_METFONE_GW).replace(/\/+$/, '');
  const today = opts.targetDate || getTodayDate();
  const yyyymm = today.slice(0, 7);
  const fromDate = `${yyyymm}-01`;
  const fromYyyymmdd = fromDate.replace(/-/g, '');
  const toYyyymmdd = today.replace(/-/g, '');

  const pickupRevenueUrl = `${baseUrl}/tms-report/api/v1/revenue/pickup-revenue/export-detail?from_date=${fromYyyymmdd}&to_date=${toYyyymmdd}&type=PICKUP_REVENUE`;
  const deliveryRevenueUrl = `${baseUrl}/tms-report/api/v1/revenue/delivery-revenue/export-detail?from_date=${fromYyyymmdd}&to_date=${toYyyymmdd}&type=DELIVERY_REVENUE`;
  const newCustomersUrl = `${baseUrl}/tms-report/api/v1/new-customers/export?month=${yyyymm}`;

  const fetchAllReports = async (bearerToken: string) => {
    const headers = buildMetfoneHeaders(bearerToken);
    return Promise.all([
      fetch(pickupRevenueUrl, { method: 'GET', headers }),
      fetch(deliveryRevenueUrl, { method: 'GET', headers }),
      fetch(newCustomersUrl, { method: 'GET', headers }),
    ]);
  };

  let [revRes, delivRes, newCustRes] = await fetchAllReports(secret.token);

  // If Metfone returns 401 and SSO auto-renewal is configured, renew once and retry seamlessly
  if (
    (revRes.status === 401 || delivRes.status === 401 || newCustRes.status === 401) &&
    isSsoAutoRenewConfigured()
  ) {
    console.warn('[sync] Received 401 from Metfone Express — renewing Bearer token via SSO and retrying...');
    secret = await ensureActiveBearerToken(opts.bearerTokenId, { forceRefresh: true });
    [revRes, delivRes, newCustRes] = await fetchAllReports(secret.token);
  }

  if (!revRes.ok) {
    const text = await revRes.text().catch(() => '');
    throw new Error(
      `Metfone Pickup Revenue export failed (${revRes.status}): ${text.slice(0, 250)}`,
    );
  }
  if (!delivRes.ok) {
    const text = await delivRes.text().catch(() => '');
    throw new Error(
      `Metfone Delivery Revenue export failed (${delivRes.status}): ${text.slice(0, 250)}`,
    );
  }
  if (!newCustRes.ok) {
    const text = await newCustRes.text().catch(() => '');
    throw new Error(
      `Metfone New Customer export failed (${newCustRes.status}): ${text.slice(0, 250)}`,
    );
  }

  const [revBuf, delivBuf, newCustBuf] = await Promise.all([
    revRes.arrayBuffer().then((ab) => Buffer.from(ab)),
    delivRes.arrayBuffer().then((ab) => Buffer.from(ab)),
    newCustRes.arrayBuffer().then((ab) => Buffer.from(ab)),
  ]);

  // Save .xlsx files to disk first (deletes previous .xlsx files)
  const excelSaved = snapshotStore.saveTodayExcelFiles({
    fromDate,
    exportDate: today,
    pickupRevenueBuffer: revBuf,
    deliveryRevenueBuffer: delivBuf,
    newCustomersBuffer: newCustBuf,
  });

  // Stream-parse sequentially from disk to keep peak RAM minimal
  const pickup = await streamParsePickupRevenueXlsx(excelSaved.savedPaths.pickupRevenue, today, 1.1, 'origin');
  const delivery = await streamParsePickupRevenueXlsx(
    excelSaved.savedPaths.deliveryRevenue,
    today,
    1.1,
    'destination',
  );
  const newCust = await streamParseNewCustomersXlsx(excelSaved.savedPaths.newCustomers, today, 1.1);

  const dailyExport: DailyMetfoneExport = {
    fromDate,
    exportDate: today,
    savedAt: new Date().toISOString(),
    bearerTokenId: secret.id,
    vatFactor: 1.1,
    sources: {
      pickupRevenueUrl,
      deliveryRevenueUrl,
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
    deliveryRevenue: {
      summary: {
        orders: delivery.totalOrders,
        ordersToday: delivery.ordersToday,
        revenueInclVat: delivery.revenueInclVat,
        revenueExVat: delivery.revenueExVat,
        revenueTodayExVat: delivery.revenueTodayExVat,
        baseFee: delivery.baseFee,
        vasFee: delivery.vasFee,
        discount: delivery.discount,
        codOrders: delivery.codOrders,
        codAmount: delivery.codAmount,
        weightKg: delivery.weightKg,
      },
      byDay: delivery.byDay,
      byBranch: delivery.byBranch,
      byChannel: delivery.byChannel,
      byService: delivery.byService,
      byWeightTier: delivery.byWeightTier,
      topCustomers: delivery.topCustomers,
      orders: delivery.recentOrders,
    },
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
    deliverySummary: dailyExport.deliveryRevenue?.summary,
    sources: dailyExport.sources,
  };
}
