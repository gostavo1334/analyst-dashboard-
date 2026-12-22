import fs from 'node:fs';
import JSZip from 'jszip';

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

export interface ParsedRevenueDataset {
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
  };
  byDay: Array<{ date: string; orders: number; revenueExVat: number; weightKg: number }>;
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
  orders: ParsedPickupOrder[];
}

export interface DailyMetfoneExport {
  fromDate: string;
  exportDate: string;
  savedAt: string;
  bearerTokenId: string;
  vatFactor: number;
  sources: {
    pickupRevenueUrl: string;
    deliveryRevenueUrl?: string;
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
  orders: ParsedPickupOrder[];
  deliveryRevenue?: ParsedRevenueDataset;
  newCustomers: ParsedNewCustomer[];
}

function decodeXml(s: string): string {
  if (!s.includes('&')) return s;
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function colRefToIndex(ref: string): number {
  let col = 0;
  for (let i = 0; i < ref.length; i++) {
    const code = ref.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      col = col * 26 + (code - 64);
    } else {
      break;
    }
  }
  return col; // 1-based
}

/**
 * Streams rows from the first worksheet of an .xlsx file using JSZip + chunked XML scanning.
 * Handles Java POI / LibreOffice / Excel .xlsx files in ~60-100 MB RAM for 50k+ rows.
 */
async function streamXlsxRows(
  filePath: string,
  onRow: (cells: string[]) => void,
): Promise<void> {
  const buf = fs.readFileSync(filePath);
  const zip = await JSZip.loadAsync(buf);

  // 1. Load sharedStrings.xml if present
  const sharedStrings: string[] = [];
  const ssFile = zip.file('xl/sharedStrings.xml');
  if (ssFile) {
    const ssXml = await ssFile.async('string');
    const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let siMatch: RegExpExecArray | null;
    while ((siMatch = siRe.exec(ssXml)) !== null) {
      const inner = siMatch[1];
      let text = '';
      let tMatch: RegExpExecArray | null;
      tRe.lastIndex = 0;
      while ((tMatch = tRe.exec(inner)) !== null) {
        text += decodeXml(tMatch[1]);
      }
      sharedStrings.push(text);
    }
  }

  // 2. Find first worksheet XML
  const sheetPath =
    zip.file('xl/worksheets/sheet1.xml')?.name ||
    Object.keys(zip.files)
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort()[0];

  if (!sheetPath) return;
  const sheetFile = zip.file(sheetPath);
  if (!sheetFile) return;

  // 3. Stream worksheet XML chunk by chunk, parsing each <row>...</row>
  const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  const refRe = /\br="([A-Z]+)\d+"/;
  const typeRe = /\bt="([^"]+)"/;
  const valRe = /<v\b[^>]*>([\s\S]*?)<\/v>/;
  const inlineTRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;

  const parseRowXml = (rowXml: string) => {
    const cells: string[] = [];
    let autoCol = 1;
    cellRe.lastIndex = 0;
    let cm: RegExpExecArray | null;
    while ((cm = cellRe.exec(rowXml)) !== null) {
      const attrs = cm[1];
      const body = cm[2] || '';
      const rm = refRe.exec(attrs);
      const colIdx = rm ? colRefToIndex(rm[1]) : autoCol;
      autoCol = colIdx + 1;

      if (!body) continue;
      const tm = typeRe.exec(attrs);
      const cellType = tm ? tm[1] : '';

      let value = '';
      if (cellType === 's') {
        const vm = valRe.exec(body);
        if (vm) value = sharedStrings[Number(vm[1])] ?? '';
      } else if (cellType === 'inlineStr') {
        inlineTRe.lastIndex = 0;
        let itm: RegExpExecArray | null;
        while ((itm = inlineTRe.exec(body)) !== null) {
          value += decodeXml(itm[1]);
        }
      } else {
        const vm = valRe.exec(body);
        if (vm) value = decodeXml(vm[1]);
      }
      cells[colIdx] = value.trim();
    }
    if (cells.length > 0) onRow(cells);
  };

  await new Promise<void>((resolve, reject) => {
    let carry = '';
    const stream = sheetFile.nodeStream('nodebuffer');
    stream.on('data', (chunk: Buffer) => {
      carry += chunk.toString('utf8');
      let endIdx = carry.indexOf('</row>');
      while (endIdx !== -1) {
        const startIdx = carry.lastIndexOf('<row', endIdx);
        if (startIdx !== -1) {
          parseRowXml(carry.slice(startIdx, endIdx + 6));
        }
        carry = carry.slice(endIdx + 6);
        endIdx = carry.indexOf('</row>');
      }
      // Prevent unbounded carry before <sheetData>
      if (carry.length > 2_000_000) {
        const lastRowStart = carry.lastIndexOf('<row');
        carry = lastRowStart !== -1 ? carry.slice(lastRowStart) : carry.slice(-1024);
      }
    });
    stream.on('end', () => resolve());
    stream.on('error', (err) => reject(err));
  });
}

function str(val: string | undefined): string {
  return (val ?? '').trim();
}

function num(val: string | undefined): number {
  const cleaned = str(val).replace(/,/g, '');
  if (!cleaned) return 0;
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

function extractIsoDate(createdAt: string): string {
  const m = /^(\d{2})[/-](\d{2})[/-](\d{4})/.exec(createdAt.trim());
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  const iso = /^(\d{4}-\d{2}-\d{2})/.exec(createdAt.trim());
  return iso ? iso[1] : 'unknown';
}

const MAX_ORDERS_IN_JSON = 1000;
const WEIGHT_TIERS = ['≤3 kg', '3–5 kg', '5–30 kg', '30–50 kg', '>50 kg'] as const;

function weightTierIndex(kg: number): number {
  if (kg <= 3) return 0;
  if (kg <= 5) return 1;
  if (kg <= 30) return 2;
  if (kg <= 50) return 3;
  return 4;
}

const BRANCH_ALIAS: Record<string, string> = {
  TBK: 'CHA',
  PAI: 'BAT',
  KEP: 'KAM',
};

function normalizeBranchCode(rawBranch: string, fromSource: string): string {
  if (fromSource.toUpperCase().includes('MEGA')) return 'MEC';
  const up = (rawBranch || 'OTH').trim().toUpperCase();
  if (up === 'MEC' || up === 'OTH') return 'MEC';
  return BRANCH_ALIAS[up] || up;
}

function calcFinalWeightKg(actualWeightG: number, sizeCm: string): number {
  const actualKg = actualWeightG / 1000;
  if (!sizeCm) return actualKg;
  const parts = sizeCm
    .toLowerCase()
    .split(/[x*×]/)
    .map((p) => Number(p.trim()));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n) && n > 0)) {
    return Math.max(actualKg, (parts[0] * parts[1] * parts[2]) / 6000);
  }
  return actualKg;
}

export async function streamParsePickupRevenueXlsx(
  filePath: string,
  exportDate: string,
  vatFactor = 1.1,
  branchMode: 'origin' | 'destination' = 'origin',
) {
  const dayMap = new Map<string, { date: string; orders: number; revenueExVat: number; weightKg: number }>();
  const branchMap = new Map<string, { branch: string; orders: number; revenueExVat: number; weightKg: number }>();
  const channelMap = new Map<string, { channel: string; orders: number; revenueExVat: number }>();
  const serviceMap = new Map<string, { service: string; orders: number; revenueExVat: number; weightKg: number }>();
  const tierArr = WEIGHT_TIERS.map((tier) => ({
    tier,
    orders: 0,
    revenueExVat: 0,
    weightKg: 0,
    baseFee: 0,
    vasFee: 0,
    discount: 0,
  }));
  const custMap = new Map<
    string,
    { customer: string; branch: string; orders: number; revenueExVat: number; weightKg: number }
  >();

  let totalOrders = 0;
  let ordersToday = 0;
  let revenueInclVat = 0;
  let revenueTodayInclVat = 0;
  let baseFee = 0;
  let vasFee = 0;
  let discount = 0;
  let codOrders = 0;
  let codAmount = 0;
  let weightKgTotal = 0;

  const recentOrders: ParsedPickupOrder[] = [];
  let headerSeen = false;
  let a1Checked = false;
  const expectedA1 = branchMode === 'destination' ? 'DELIVERED ORDERS REPORT' : 'RECEIVED ORDERS REPORT';

  await streamXlsxRows(filePath, (vals) => {
    if (!a1Checked) {
      a1Checked = true;
      const a1 = str(vals[1]).toUpperCase();
      if (a1 && !a1.includes(expectedA1)) {
        throw new Error(`SAI FILE: Expected "${expectedA1}" in cell A1, got "${str(vals[1])}".`);
      }
    }
    if (!headerSeen) {
      if (vals.some((v) => str(v).toUpperCase() === 'ORDER_NUMBER')) {
        headerSeen = true;
      }
      return;
    }

    const orderNumber = str(vals[2]);
    if (!orderNumber) return;

    const fromSource = str(vals[22]);
    const originBranch = normalizeBranchCode(str(vals[4]), fromSource);
    const originPost = str(vals[5]);
    const destinationBranch = normalizeBranchCode(str(vals[6]), fromSource);
    const destinationPost = str(vals[7]);
    const activeBranch = branchMode === 'destination' ? destinationBranch : originBranch;
    const activePost = branchMode === 'destination' ? destinationPost : originPost;
    const channel = activeBranch === 'MEC' ? 'OT' : deriveChannel(activePost);
    const createdAt = str(vals[9]);
    const rowBase = num(vals[11]);
    const rowVas = num(vals[12]);
    const rowDisc = num(vals[13]);
    const totalAmount = num(vals[14]);
    const rowCod = num(vals[15]);
    const actualWeightG = num(vals[16]);
    const sizeCm = str(vals[17]);
    const baseService = str(vals[18]) || 'OTH';

    const revExVat = totalAmount / vatFactor;
    const weightKg = calcFinalWeightKg(actualWeightG, sizeCm);

    totalOrders++;
    revenueInclVat += totalAmount;
    baseFee += rowBase;
    vasFee += rowVas;
    discount += rowDisc;
    if (rowCod > 0) {
      codOrders++;
      codAmount += rowCod;
    }
    weightKgTotal += weightKg;

    const orderDate = extractIsoDate(createdAt);
    if (orderDate === exportDate) {
      ordersToday++;
      revenueTodayInclVat += totalAmount;
    }
    if (orderDate !== 'unknown') {
      const d = dayMap.get(orderDate) || { date: orderDate, orders: 0, revenueExVat: 0, weightKg: 0 };
      d.orders++;
      d.revenueExVat += revExVat;
      d.weightKg += weightKg;
      dayMap.set(orderDate, d);
    }

    const br = branchMap.get(activeBranch) || { branch: activeBranch, orders: 0, revenueExVat: 0, weightKg: 0 };
    br.orders++;
    br.revenueExVat += revExVat;
    br.weightKg += weightKg;
    branchMap.set(activeBranch, br);

    const ch = channelMap.get(channel) || { channel, orders: 0, revenueExVat: 0 };
    ch.orders++;
    ch.revenueExVat += revExVat;
    channelMap.set(channel, ch);

    const sv = serviceMap.get(baseService) || { service: baseService, orders: 0, revenueExVat: 0, weightKg: 0 };
    sv.orders++;
    sv.revenueExVat += revExVat;
    sv.weightKg += weightKg;
    serviceMap.set(baseService, sv);

    const tierBucket = tierArr[weightTierIndex(weightKg)];
    tierBucket.orders++;
    tierBucket.revenueExVat += revExVat;
    tierBucket.weightKg += weightKg;
    tierBucket.baseFee += rowBase;
    tierBucket.vasFee += rowVas;
    tierBucket.discount += rowDisc;

    const custLabel = str(vals[3]);
    if (custLabel) {
      const ce = custMap.get(custLabel) || {
        customer: custLabel,
        branch: activeBranch,
        orders: 0,
        revenueExVat: 0,
        weightKg: 0,
      };
      ce.orders++;
      ce.revenueExVat += revExVat;
      ce.weightKg += weightKg;
      custMap.set(custLabel, ce);
    }

    if (orderDate === exportDate || recentOrders.length < MAX_ORDERS_IN_JSON) {
      const parsed: ParsedPickupOrder = {
        no: num(vals[1]),
        orderNumber,
        customer: str(vals[3]),
        originBranch,
        originPost,
        channel,
        destinationBranch: str(vals[6]),
        destinationPost: str(vals[7]),
        createdBy: str(vals[8]),
        createdAt,
        paymentTerm: str(vals[10]),
        baseFee: rowBase,
        vasFee: rowVas,
        discount: rowDisc,
        totalAmount,
        revenueExVat: round2(revExVat),
        cod: rowCod,
        actualWeightG,
        weightKg: round2(weightKg),
        sizeCm: str(vals[17]),
        baseService,
        vasService: str(vals[19]),
        vasInfo: str(vals[20]),
        cargoType: str(vals[21]),
        fromSource: str(vals[22]),
      };
      if (recentOrders.length >= MAX_ORDERS_IN_JSON) {
        recentOrders.shift();
      }
      recentOrders.push(parsed);
    }
  });

  return {
    totalOrders,
    ordersToday,
    revenueInclVat: round2(revenueInclVat),
    revenueExVat: round2(revenueInclVat / vatFactor),
    revenueTodayExVat: round2(revenueTodayInclVat / vatFactor),
    baseFee: round2(baseFee),
    vasFee: round2(vasFee),
    discount: round2(discount),
    codOrders,
    codAmount: round2(codAmount),
    weightKg: round2(weightKgTotal),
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
    byWeightTier: tierArr.map((x) => ({
      ...x,
      revenueExVat: round2(x.revenueExVat),
      weightKg: round2(x.weightKg),
      baseFee: round2(x.baseFee),
      vasFee: round2(x.vasFee),
      discount: round2(x.discount),
    })),
    topCustomers: [...custMap.values()]
      .sort((a, b) => b.revenueExVat - a.revenueExVat)
      .slice(0, 100)
      .map((x) => ({ ...x, revenueExVat: round2(x.revenueExVat), weightKg: round2(x.weightKg) })),
    recentOrders: recentOrders.reverse(),
  };
}

export async function streamParseNewCustomersXlsx(
  filePath: string,
  targetDateYmd: string,
  vatFactor = 1.1,
): Promise<{
  monthCustomers: ParsedNewCustomer[];
  todayCount: number;
  totalInMonth: number;
  totalRevenueExVat: number;
}> {
  const [yyyy, mm, dd] = targetDateYmd.split('-');
  const targetDash = `${dd}-${mm}-${yyyy}`;
  const targetSlash = `${dd}/${mm}/${yyyy}`;

  const monthCustomers: ParsedNewCustomer[] = [];
  let todayCount = 0;
  let totalRevenueExVat = 0;
  let headerSeen = false;

  await streamXlsxRows(filePath, (vals) => {
    if (!headerSeen) {
      if (vals.some((v) => str(v).toLowerCase().includes('customer id'))) {
        headerSeen = true;
      }
      return;
    }

    const customerId = str(vals[5]);
    if (!customerId) return;

    const revenueDate = str(vals[4]);
    const reportDate = str(vals[3]);
    if (
      revenueDate === targetDash ||
      revenueDate === targetSlash ||
      revenueDate === targetDateYmd ||
      reportDate === targetDash ||
      reportDate === targetSlash
    ) {
      todayCount++;
    }

    const totalRevenue = num(vals[12]);
    const revExVat = round2(totalRevenue / vatFactor);
    totalRevenueExVat += revExVat;

    monthCustomers.push({
      no: num(vals[1]),
      firstRevenueMonth: str(vals[2]),
      reportDate,
      revenueDate,
      customerId,
      referrerEmployeeId: str(vals[6]),
      referrerEmployeeName: str(vals[7]),
      owningBranch: str(vals[8]),
      owningPostOffice: str(vals[9]),
      revenueCnt: num(vals[10]),
      revenueCcn: num(vals[11]),
      totalRevenue,
      totalRevenueExVat: revExVat,
      customerName: str(vals[13]),
      email: str(vals[14]),
      phoneNumber: str(vals[15]),
      idCard: str(vals[16]),
      address: str(vals[17]),
      taxNumber: str(vals[18]),
      classification: str(vals[19]),
    });
  });

  return {
    monthCustomers,
    todayCount,
    totalInMonth: monthCustomers.length,
    totalRevenueExVat: round2(totalRevenueExVat),
  };
}
