export interface TodaySummary {
  orders: number;
  ordersToday?: number;
  revenueInclVat: number;
  revenueExVat: number;
  revenueTodayExVat?: number;
  baseFee: number;
  vasFee: number;
  discount: number;
  codOrders: number;
  codAmount: number;
  weightKg: number;
  newCustomersToday: number;
  newCustomersInMonth: number;
  newCustomersRevenueExVat: number;
}

export interface TodayOrder {
  no: number;
  orderNumber: string;
  customer: string;
  originBranch: string;
  originPost: string;
  channel: string;
  destinationBranch: string;
  destinationPost: string;
  createdAt: string;
  paymentTerm: string;
  totalAmount: number;
  revenueExVat: number;
  cod: number;
  weightKg: number;
  baseService: string;
  cargoType: string;
  fromSource: string;
}

export interface TodayNewCustomer {
  no: number;
  customerId: string;
  revenueDate: string;
  owningBranch: string;
  owningPostOffice: string;
  customerName: string;
  phoneNumber: string;
  totalRevenue: number;
  totalRevenueExVat: number;
  referrerEmployeeName: string;
  classification: string;
}

export interface SchedulerInfo {
  enabled: boolean;
  intervalMinutes: number;
  running: boolean;
  runCount: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastError: string | null;
}

export interface RevenueDataset {
  summary: Omit<
    TodaySummary,
    'newCustomersToday' | 'newCustomersInMonth' | 'newCustomersRevenueExVat'
  >;
  byDay?: Array<{ date: string; orders: number; revenueExVat: number; weightKg: number }>;
  byBranch: Array<{ branch: string; orders: number; revenueExVat: number; weightKg: number }>;
  byChannel: Array<{ channel: string; orders: number; revenueExVat: number }>;
  byService: Array<{ service: string; orders: number; revenueExVat: number; weightKg: number }>;
  byWeightTier?: Array<{
    tier: string;
    orders: number;
    revenueExVat: number;
    weightKg: number;
    baseFee: number;
    vasFee: number;
    discount: number;
  }>;
  topCustomers?: Array<{
    customer: string;
    branch: string;
    orders: number;
    revenueExVat: number;
    weightKg: number;
  }>;
  orders: TodayOrder[];
}

export interface TodayExportResponse {
  fromDate?: string;
  exportDate: string;
  savedAt: string;
  vatFactor: number;
  scheduler?: SchedulerInfo;
  summary: TodaySummary;
  byDay?: Array<{ date: string; orders: number; revenueExVat: number; weightKg: number }>;
  byBranch: Array<{ branch: string; orders: number; revenueExVat: number; weightKg: number }>;
  byChannel: Array<{ channel: string; orders: number; revenueExVat: number }>;
  byService: Array<{ service: string; orders: number; revenueExVat: number; weightKg: number }>;
  byWeightTier?: Array<{
    tier: string;
    orders: number;
    revenueExVat: number;
    weightKg: number;
    baseFee: number;
    vasFee: number;
    discount: number;
  }>;
  topCustomers?: Array<{
    customer: string;
    branch: string;
    orders: number;
    revenueExVat: number;
    weightKg: number;
  }>;
  orders: TodayOrder[];
  deliveryRevenue?: RevenueDataset;
  newCustomers: TodayNewCustomer[];
}

export interface HistoricalDashboardData {
  meta: {
    generated: string;
    first_day: string;
    last_day: string;
    rows: number;
    vat: number;
    tier_label: string[];
    recon: Record<
      string,
      {
        orders: number;
        revenue: number;
        revenue_incl_vat: number;
        customers: number;
        outlets: number;
        new_customers_official: number;
      }
    >;
  };
  months: string[];
  days: string[];
  dayM: number[];
  br: Array<{ c: string; n: string; z: number }>;
  ch: string[];
  svc: string[];
  core: number[][];
  pft: number[][];
  top: [number, string, string, number, number, number, number][];
}

export interface DashboardDataResponse {
  snapshotDate: string;
  savedAt: string;
  source: string;
  data: HistoricalDashboardData;
}

async function apiFetch<T>(
  path: string,
  opts: { method?: string; body?: unknown } = {},
): Promise<T> {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    ...(opts.body ? { body: JSON.stringify(opts.body) } : {}),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((json as { message?: string }).message || `HTTP ${res.status}`);
  }
  return json as T;
}

export function fetchTodayExport() {
  return apiFetch<TodayExportResponse>('/ui-api/export/today');
}

export function fetchHistoricalData() {
  return apiFetch<DashboardDataResponse>('/ui-api/data');
}

export function fetchSchedulerStatus() {
  return apiFetch<{ scheduler: SchedulerInfo }>('/ui-api/status');
}

export function triggerTodaySync() {
  return apiFetch<{
    message: string;
    exportDate: string;
    deletedSnapshots: string[];
    summary: TodaySummary;
  }>('/ui-api/sync', {
    method: 'POST',
    body: {},
  });
}
