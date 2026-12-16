import ExcelJS from 'exceljs';

export interface ParsedPickupOrder {
  no: number;
  orderNumber: string;
  customer: string;
  originBranch: string;
  originPost: string;
  channel: 'SP' | 'AG' | 'SR' | 'OT';
  destinationBranch: string;
  destinationPost: string;
  createdBy: string;
  createdAt: string;
  paymentTerm: string;
  baseFee: number;
  vasFee: number;
  discount: number;
  totalAmount: number;
  revenueExVat: number;
  cod: number;
  actualWeightG: number;
  weightKg: number;
  sizeCm: string;
  baseService: string;
  vasService: string;
  vasInfo: string;
  cargoType: string;
  fromSource: string;
}

export interface ParsedNewCustomer {
  no: number;
  firstRevenueMonth: string;
  reportDate: string;
  revenueDate: string;
  customerId: string;
  referrerEmployeeId: string;
  referrerEmployeeName: string;
  owningBranch: string;
  owningPostOffice: string;
  revenueCnt: number;
  revenueCcn: number;
  totalRevenue: number;
  totalRevenueExVat: number;
  customerName: string;
  email: string;
  phoneNumber: string;
  idCard: string;
  address: string;
  taxNumber: string;
  classification: string;
}

export interface DailyMetfoneExport {
  fromDate: string; // YYYY-MM-01 (beginning of month)
  exportDate: string; // YYYY-MM-DD (today / current)
  savedAt: string;
  bearerTokenId: string;
  vatFactor: number;
  sources: {
    pickupRevenueUrl: string;
    newCustomersUrl: string;
  };
  summary: {
    orders: number;
    ordersToday: number;
    revenueInclVat: number;
    revenueExVat: number;
    revenueTodayExVat: number;
    baseFee: number;
    vasFee: number;
    discount: number;
    codOrders: number;
    codAmount: number;
    weightKg: number;
    newCustomersToday: number;
    newCustomersInMonth: number;
    newCustomersRevenueExVat: number;
  };
  byDay: Array<{ date: string; orders: number; revenueExVat: number; weightKg: number }>;
  byBranch: Array<{ branch: string; orders: number; revenueExVat: number; weightKg: number }>;
  byChannel: Array<{ channel: string; orders: number; revenueExVat: number }>;
  byService: Array<{ service: string; orders: number; revenueExVat: number; weightKg: number }>;
  orders: ParsedPickupOrder[];
  newCustomers: ParsedNewCustomer[];
}

function str(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object' && 'text' in (val as Record<string, unknown>)) {
    return String((val as { text: unknown }).text ?? '').trim();
  }
  return String(val).trim();
}

function num(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = str(val).replace(/,/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function deriveChannel(originPost: string): 'SP' | 'AG' | 'SR' | 'OT' {
  const ch = originPost.length >= 4 ? originPost[3].toUpperCase() : '';
  if (ch === 'P') return 'SP';
  if (ch === 'A') return 'AG';
  if (ch === 'S') return 'SR';
  return 'OT';
}

export async function parsePickupRevenueXlsx(buffer: Buffer, vatFactor = 1.1): Promise<ParsedPickupOrder[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  const ws = wb.worksheets[0];
  if (!ws) return [];

  // Locate header row containing ORDER_NUMBER
  let headerRowIdx = 5;
  for (let r = 1; r <= Math.min(15, ws.rowCount); r++) {
    const vals = ws.getRow(r).values;
    if (Array.isArray(vals) && vals.some((v) => str(v).toUpperCase() === 'ORDER_NUMBER')) {
      headerRowIdx = r;
      break;
    }
  }

  const orders: ParsedPickupOrder[] = [];
  for (let r = headerRowIdx + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const orderNumber = str(row.getCell(2).value);
    if (!orderNumber) continue;

    const originPost = str(row.getCell(5).value);
    const totalAmount = num(row.getCell(14).value);
    const actualWeightG = num(row.getCell(16).value);

    orders.push({
      no: num(row.getCell(1).value),
      orderNumber,
      customer: str(row.getCell(3).value),
      originBranch: str(row.getCell(4).value),
      originPost,
      channel: deriveChannel(originPost),
      destinationBranch: str(row.getCell(6).value),
      destinationPost: str(row.getCell(7).value),
      createdBy: str(row.getCell(8).value),
      createdAt: str(row.getCell(9).value),
      paymentTerm: str(row.getCell(10).value),
      baseFee: num(row.getCell(11).value),
      vasFee: num(row.getCell(12).value),
      discount: num(row.getCell(13).value),
      totalAmount,
      revenueExVat: round2(totalAmount / vatFactor),
      cod: num(row.getCell(15).value),
      actualWeightG,
      weightKg: round2(actualWeightG / 1000),
      sizeCm: str(row.getCell(17).value),
      baseService: str(row.getCell(18).value),
      vasService: str(row.getCell(19).value),
      vasInfo: str(row.getCell(20).value),
      cargoType: str(row.getCell(21).value),
      fromSource: str(row.getCell(22).value),
    });
  }

  return orders;
}

/**
 * Parses New Customer report for the whole month (beginning of month to current date),
 * while also counting how many were generated specifically today.
 */
export async function parseNewCustomersXlsx(
  buffer: Buffer,
  targetDateYmd: string,
  vatFactor = 1.1,
): Promise<{
  monthCustomers: ParsedNewCustomer[];
  todayCount: number;
  totalInMonth: number;
}> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  const ws = wb.worksheets[0];
  if (!ws) return { monthCustomers: [], todayCount: 0, totalInMonth: 0 };

  const [yyyy, mm, dd] = targetDateYmd.split('-');
  const targetDash = `${dd}-${mm}-${yyyy}`;
  const targetSlash = `${dd}/${mm}/${yyyy}`;

  let headerRowIdx = 1;
  for (let r = 1; r <= Math.min(10, ws.rowCount); r++) {
    const vals = ws.getRow(r).values;
    if (Array.isArray(vals) && vals.some((v) => str(v).toLowerCase().includes('customer id'))) {
      headerRowIdx = r;
      break;
    }
  }

  const monthCustomers: ParsedNewCustomer[] = [];
  let todayCount = 0;

  for (let r = headerRowIdx + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const customerId = str(row.getCell(5).value);
    if (!customerId) continue;

    const revenueDate = str(row.getCell(4).value);
    const reportDate = str(row.getCell(3).value);
    const isToday =
      revenueDate === targetDash ||
      revenueDate === targetSlash ||
      revenueDate === targetDateYmd ||
      reportDate === targetDash ||
      reportDate === targetSlash;

    if (isToday) todayCount++;

    const totalRevenue = num(row.getCell(12).value);
    monthCustomers.push({
      no: num(row.getCell(1).value),
      firstRevenueMonth: str(row.getCell(2).value),
      reportDate,
      revenueDate,
      customerId,
      referrerEmployeeId: str(row.getCell(6).value),
      referrerEmployeeName: str(row.getCell(7).value),
      owningBranch: str(row.getCell(8).value),
      owningPostOffice: str(row.getCell(9).value),
      revenueCnt: num(row.getCell(10).value),
      revenueCcn: num(row.getCell(11).value),
      totalRevenue,
      totalRevenueExVat: round2(totalRevenue / vatFactor),
      customerName: str(row.getCell(13).value),
      email: str(row.getCell(14).value),
      phoneNumber: str(row.getCell(15).value),
      idCard: str(row.getCell(16).value),
      address: str(row.getCell(17).value),
      taxNumber: str(row.getCell(18).value),
      classification: str(row.getCell(19).value),
    });
  }

  return { monthCustomers, todayCount, totalInMonth: monthCustomers.length };
}

function extractIsoDate(createdAt: string): string {
  // Expected format: "DD/MM/YYYY HH:mm:ss" or "DD-MM-YYYY ..."
  const m = /^(\d{2})[/-](\d{2})[/-](\d{4})/.exec(createdAt.trim());
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(createdAt.trim());
  return iso ? iso[1] : 'unknown';
}

export function aggregateDailyExport(params: {
  fromDate: string;
  exportDate: string;
  bearerTokenId: string;
  pickupRevenueUrl: string;
  newCustomersUrl: string;
  orders: ParsedPickupOrder[];
  newCustomers: ParsedNewCustomer[];
  newCustomersTodayCount: number;
  totalNewCustomersInMonth: number;
  vatFactor?: number;
}): DailyMetfoneExport {
  const vatFactor = params.vatFactor ?? 1.1;
  const dayMap = new Map<string, { date: string; orders: number; revenueExVat: number; weightKg: number }>();
  const branchMap = new Map<string, { branch: string; orders: number; revenueExVat: number; weightKg: number }>();
  const channelMap = new Map<string, { channel: string; orders: number; revenueExVat: number }>();
  const serviceMap = new Map<string, { service: string; orders: number; revenueExVat: number; weightKg: number }>();

  let revenueInclVat = 0;
  let ordersToday = 0;
  let revenueTodayInclVat = 0;
  let baseFee = 0;
  let vasFee = 0;
  let discount = 0;
  let codOrders = 0;
  let codAmount = 0;
  let weightKg = 0;

  for (const o of params.orders) {
    revenueInclVat += o.totalAmount;
    baseFee += o.baseFee;
    vasFee += o.vasFee;
    discount += o.discount;
    if (o.cod > 0) {
      codOrders++;
      codAmount += o.cod;
    }
    weightKg += o.weightKg;

    const orderDate = extractIsoDate(o.createdAt);
    if (orderDate === params.exportDate) {
      ordersToday++;
      revenueTodayInclVat += o.totalAmount;
    }
    if (orderDate !== 'unknown') {
      const d = dayMap.get(orderDate) || { date: orderDate, orders: 0, revenueExVat: 0, weightKg: 0 };
      d.orders++;
      d.revenueExVat += o.revenueExVat;
      d.weightKg += o.weightKg;
      dayMap.set(orderDate, d);
    }

    const brKey = o.originBranch || 'OTH';
    const br = branchMap.get(brKey) || { branch: brKey, orders: 0, revenueExVat: 0, weightKg: 0 };
    br.orders++;
    br.revenueExVat += o.revenueExVat;
    br.weightKg += o.weightKg;
    branchMap.set(brKey, br);

    const ch = channelMap.get(o.channel) || { channel: o.channel, orders: 0, revenueExVat: 0 };
    ch.orders++;
    ch.revenueExVat += o.revenueExVat;
    channelMap.set(o.channel, ch);

    const svKey = o.baseService || 'OTH';
    const sv = serviceMap.get(svKey) || { service: svKey, orders: 0, revenueExVat: 0, weightKg: 0 };
    sv.orders++;
    sv.revenueExVat += o.revenueExVat;
    sv.weightKg += o.weightKg;
    serviceMap.set(svKey, sv);
  }

  const newCustomersRevenueExVat = params.newCustomers.reduce(
    (sum, c) => sum + c.totalRevenueExVat,
    0,
  );

  return {
    fromDate: params.fromDate,
    exportDate: params.exportDate,
    savedAt: new Date().toISOString(),
    bearerTokenId: params.bearerTokenId,
    vatFactor,
    sources: {
      pickupRevenueUrl: params.pickupRevenueUrl,
      newCustomersUrl: params.newCustomersUrl,
    },
    summary: {
      orders: params.orders.length,
      ordersToday,
      revenueInclVat: round2(revenueInclVat),
      revenueExVat: round2(revenueInclVat / vatFactor),
      revenueTodayExVat: round2(revenueTodayInclVat / vatFactor),
      baseFee: round2(baseFee),
      vasFee: round2(vasFee),
      discount: round2(discount),
      codOrders,
      codAmount: round2(codAmount),
      weightKg: round2(weightKg),
      newCustomersToday: params.newCustomersTodayCount,
      newCustomersInMonth: params.totalNewCustomersInMonth,
      newCustomersRevenueExVat: round2(newCustomersRevenueExVat),
    },
    byDay: [...dayMap.values()]
      .map((x) => ({ ...x, revenueExVat: round2(x.revenueExVat), weightKg: round2(x.weightKg) }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    byBranch: [...branchMap.values()]
      .map((x) => ({ ...x, revenueExVat: round2(x.revenueExVat), weightKg: round2(x.weightKg) }))
      .sort((a, b) => b.revenueExVat - a.revenueExVat),
    byChannel: [...channelMap.values()]
      .map((x) => ({ ...x, revenueExVat: round2(x.revenueExVat) }))
      .sort((a, b) => b.orders - a.orders),
    byService: [...serviceMap.values()]
      .map((x) => ({ ...x, revenueExVat: round2(x.revenueExVat), weightKg: round2(x.weightKg) }))
      .sort((a, b) => b.orders - a.orders),
    orders: params.orders,
    newCustomers: params.newCustomers,
  };
}
