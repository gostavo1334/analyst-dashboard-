import fs from 'node:fs';
import JSZip from 'jszip';
import { extractDataFromHtml } from './htmlExtractor.js';
import { snapshotStore } from '../store/snapshotStore.js';
import { config } from '../config.js';
import { getYesterdayDate } from '../utils/date.js';
import type { DashboardData } from '../types.js';

interface MergedCache {
  cacheKey: string;
  asof: string;
  partial: boolean;
  merged: boolean;
  addedDays: string[];
  addedOrders: number;
  addedDeliveryAgentOrders: number;
  data: DashboardData;
}

let baseCache: { sourceFile: string; data: DashboardData } | null = null;
let mergedCache: MergedCache | null = null;

function getBaseData(): { sourceFile: string; data: DashboardData } {
  if (!baseCache) {
    baseCache = extractDataFromHtml();
  }
  return baseCache;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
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
    if (code >= 65 && code <= 90) col = col * 26 + (code - 64);
    else break;
  }
  return col;
}

// Rule 2.2: Merged provincial branch codes
const BRANCH_ALIAS: Record<string, string> = {
  TBK: 'CHA',
  PAI: 'BAT',
  KEP: 'KAM',
};

function normalizeBranch(rawBranch: string, fromSource: string): string {
  if (fromSource.toUpperCase().includes('MEGA')) return 'MEC';
  const up = (rawBranch || 'OTH').trim().toUpperCase();
  if (up === 'MEC' || up === 'OTH') return 'MEC';
  return BRANCH_ALIAS[up] || up;
}

// Rule 3: 4th character of outlet code decides channel
function deriveChIdx(postCode: string, isMega: boolean): number {
  if (isMega) return 3; // OT (MEC)
  const ch = postCode.length >= 4 ? postCode[3].toUpperCase() : '';
  if (ch === 'P') return 0; // SP
  if (ch === 'A') return 1; // AG
  if (ch === 'S') return 2; // SR
  return 3; // OT
}

// Rule 6.1: Final weight = max(actualWeightKg, L*W*H / 6000)
function calcFinalWeightKg(actualWeightG: number, sizeCm: string): number {
  const actualKg = actualWeightG / 1000;
  if (!sizeCm) return actualKg;
  const parts = sizeCm
    .toLowerCase()
    .split(/[x*×]/)
    .map((p) => Number(p.trim()));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n) && n > 0)) {
    const volKg = (parts[0] * parts[1] * parts[2]) / 6000;
    return Math.max(actualKg, volKg);
  }
  return actualKg;
}

function parseDateTime(raw: string): { date: string; hour: number; hhmm: string } | null {
  const m = /^(\d{2})[/-](\d{2})[/-](\d{4})(?:\s+(\d{2}):(\d{2}))?/.exec(raw.trim());
  if (m) {
    const hh = m[4] || '00';
    const mm = m[5] || '00';
    return {
      date: `${m[3]}-${m[2]}-${m[1]}`,
      hour: Number(hh),
      hhmm: `${hh}:${mm}`,
    };
  }
  const iso = /^(\d{4}-\d{2}-\d{2})(?:[T\s](\d{2}):(\d{2}))?/.exec(raw.trim());
  if (iso) {
    const hh = iso[2] || '00';
    const mm = iso[3] || '00';
    return {
      date: iso[1],
      hour: Number(hh),
      hhmm: `${hh}:${mm}`,
    };
  }
  return null;
}

function formatAsofInTz(date: Date): string {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: config.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

interface ParsedExcelRow {
  date: string;
  hour: number;
  hhmm: string;
  customer: string;
  originBranch: string;
  originPost: string;
  destinationBranch: string;
  destinationPost: string;
  paymentTerm: string;
  baseFee: number;
  vasFee: number;
  discount: number;
  totalAmount: number;
  cod: number;
  finalWeightKg: number;
  baseService: string;
  vasService: string;
  cargoType: string;
  fromSource: string;
}

function svcToIdx(s: string): number {
  const u = s.toUpperCase();
  if (u === 'CLT') return 0;
  if (u === 'CHK') return 1;
  if (u === 'CCN') return 2;
  if (u === 'CNT') return 3;
  return 4;
}

function payToIdx(s: string): number {
  const l = s.toLowerCase();
  if (l.includes('sender') || l.includes('người gửi') || l.includes('gui')) return 0;
  if (l.includes('receiver') || l.includes('người nhận') || l.includes('nhan')) return 1;
  if (l.includes('month') || l.includes('post') || l.includes('trả sau') || l.includes('credit')) return 2;
  return 3;
}

function srcToIdx(s: string): number {
  const u = s.toUpperCase();
  if (u.includes('APP') && u.includes('OMS')) return 0;
  if (u.includes('APP') && u.includes('TMS')) return 1;
  if (u.includes('WEB') && u.includes('OMS')) return 2;
  if (u.includes('WEB') && u.includes('TMS')) return 3;
  if (u.includes('EXCEL')) return 4;
  return 5;
}

function cargoToIdx(s: string): number {
  const l = s.toLowerCase();
  if (l.includes('pack') || l.includes('parcel') || l.includes('hàng')) return 0;
  if (l.includes('doc') || l.includes('letter') || l.includes('thư')) return 1;
  return 2;
}

function wbToIdx(kg: number): number {
  if (kg <= 0.5) return 0;
  if (kg <= 1) return 1;
  if (kg <= 3) return 2;
  if (kg <= 5) return 3;
  if (kg <= 10) return 4;
  if (kg <= 20) return 5;
  if (kg <= 50) return 6;
  if (kg <= 100) return 7;
  return 8;
}

const VASC_LIST = ['VTT', 'NTN', 'VBP', 'VBH', 'VCT', 'GDK', 'GCH'];
function vasToIdxs(vasStr: string): number[] {
  const u = vasStr.toUpperCase();
  const out: number[] = [];
  for (let i = 0; i < VASC_LIST.length; i++) {
    if (u.includes(VASC_LIST[i])) out.push(i);
  }
  if (out.length === 0) out.push(7); // NONE
  return out;
}

async function streamRevenueXlsx(
  filePath: string,
  expectedA1: 'RECEIVED ORDERS REPORT' | 'DELIVERED ORDERS REPORT',
  onRow: (row: ParsedExcelRow) => void,
): Promise<void> {
  const buf = fs.readFileSync(filePath);
  const zip = await JSZip.loadAsync(buf);

  const sharedStrings: string[] = [];
  const ssFile = zip.file('xl/sharedStrings.xml');
  if (ssFile) {
    const ssXml = await ssFile.async('string');
    const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    let siMatch: RegExpExecArray | null;
    while ((siMatch = siRe.exec(ssXml)) !== null) {
      let text = '';
      tRe.lastIndex = 0;
      let tMatch: RegExpExecArray | null;
      while ((tMatch = tRe.exec(siMatch[1])) !== null) {
        text += decodeXml(tMatch[1]);
      }
      sharedStrings.push(text);
    }
  }

  const sheetPath =
    zip.file('xl/worksheets/sheet1.xml')?.name ||
    Object.keys(zip.files)
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort()[0];
  if (!sheetPath) return;
  const sheetFile = zip.file(sheetPath);
  if (!sheetFile) return;

  const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  const refRe = /\br="([A-Z]+)\d+"/;
  const typeRe = /\bt="([^"]+)"/;
  const valRe = /<v\b[^>]*>([\s\S]*?)<\/v>/;
  const inlineTRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
  let headerSeen = false;
  let a1Checked = false;
  let rowNum = 0;

  const parseRowXml = (rowXml: string) => {
    rowNum++;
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
    if (cells.length === 0) return;

    // Rule 1.3: Verify cell A1 before parsing so Received & Delivered files are never swapped
    if (!a1Checked && rowNum === 1) {
      a1Checked = true;
      const a1 = (cells[1] || '').toUpperCase();
      if (a1 && !a1.includes(expectedA1)) {
        throw new Error(`SAI FILE: Expected "${expectedA1}" in cell A1, got "${cells[1] || ''}".`);
      }
    }

    if (!headerSeen) {
      if (cells.some((v) => (v || '').toUpperCase() === 'ORDER_NUMBER')) headerSeen = true;
      return;
    }

    const orderNumber = cells[2] || '';
    if (!orderNumber) return;
    const dt = parseDateTime(cells[9] || '');
    if (!dt) return;

    const num = (s?: string) => {
      if (!s) return 0;
      const n = Number(s.replace(/,/g, ''));
      return Number.isFinite(n) ? n : 0;
    };

    const actualWeightG = num(cells[16]);
    const sizeCm = cells[17] || '';
    onRow({
      date: dt.date,
      hour: dt.hour,
      hhmm: dt.hhmm,
      customer: (cells[3] || '').trim(),
      originBranch: (cells[4] || 'OTH').trim().toUpperCase(),
      originPost: (cells[5] || '').trim().toUpperCase(),
      destinationBranch: (cells[6] || 'OTH').trim().toUpperCase(),
      destinationPost: (cells[7] || '').trim().toUpperCase(),
      paymentTerm: (cells[10] || '').trim(),
      baseFee: num(cells[11]),
      vasFee: num(cells[12]),
      discount: num(cells[13]),
      totalAmount: num(cells[14]),
      cod: num(cells[15]),
      finalWeightKg: calcFinalWeightKg(actualWeightG, sizeCm),
      baseService: (cells[18] || 'OTH').trim().toUpperCase(),
      vasService: (cells[19] || '').trim().toUpperCase(),
      cargoType: (cells[21] || '').trim(),
      fromSource: (cells[22] || '').trim(),
    });
  };

  await new Promise<void>((resolve, reject) => {
    let carry = '';
    let failed = false;
    const stream = sheetFile.nodeStream('nodebuffer');
    stream.on('data', (chunk: Buffer) => {
      if (failed) return;
      try {
        carry += chunk.toString('utf8');
        let endIdx = carry.indexOf('</row>');
        while (endIdx !== -1) {
          const startIdx = carry.lastIndexOf('<row', endIdx);
          if (startIdx !== -1) parseRowXml(carry.slice(startIdx, endIdx + 6));
          carry = carry.slice(endIdx + 6);
          endIdx = carry.indexOf('</row>');
        }
        if (carry.length > 2_000_000) {
          const lastRowStart = carry.lastIndexOf('<row');
          carry = lastRowStart !== -1 ? carry.slice(lastRowStart) : carry.slice(-1024);
        }
      } catch (err) {
        failed = true;
        reject(err);
      }
    });
    stream.on('end', () => {
      if (!failed) resolve();
    });
    stream.on('error', (err) => {
      if (!failed) {
        failed = true;
        reject(err);
      }
    });
  });
}

/**
 * Returns the full comprehensive DashboardData (historical baseline from the 2026.12.22 HTML
 * merged with live Metfone Express MTD exports following Dashboard Rules.md).
 */
export async function getMergedDashboardData(): Promise<MergedCache> {
  const { sourceFile, data: base } = getBaseData();
  const excel = snapshotStore.getLatestExcelFiles();
  const daily = snapshotStore.getActiveDailyExport();
  const cacheKey = `${sourceFile}|${excel.pickupRevenue?.file ?? 'none'}|${excel.deliveryRevenue?.file ?? 'none'}|${daily?.savedAt ?? 'none'}`;

  if (mergedCache && mergedCache.cacheKey === cacheKey) {
    return mergedCache;
  }

  if (!excel.pickupRevenue) {
    const res: MergedCache = {
      cacheKey,
      asof: base.meta.generated || base.meta.last_day,
      partial: false,
      merged: false,
      addedDays: [],
      addedOrders: 0,
      addedDeliveryAgentOrders: 0,
      data: base,
    };
    mergedCache = res;
    return res;
  }

  const baseLastDay = base.meta.last_day;
  const vat = Number(base.meta.vat) || 1.1;

  // Build branch lookup (Rule 2.1: 22 provincial branches + MEC at index 22)
  const brIdxMap = new Map<string, number>();
  base.br.forEach((b, i) => {
    const code = b.c.toUpperCase();
    brIdxMap.set(code, i);
    if (code === 'OTH') brIdxMap.set('MEC', i);
  });
  const mecIdx = base.br.length - 1;

  const months = [...base.months];
  const days = [...base.days];
  const dayM = [...base.dayM];
  const core = [...base.core];

  const baseTd = (base.td ?? {}) as {
    asof?: string;
    partial?: boolean;
    o?: Array<[string, string, number, number]>;
    x?: Array<[number, number, number, number]>;
    c?: Array<[number, number, number, number]>;
    hr?: Array<[number, number, number, number, number]>;
    ag?: {
      o: Array<[string, number]>;
      x: Array<[number, number, number, number]>;
      c: Array<[number, number, number, number]>;
      end: number;
      n: Record<string, number>;
    };
    [key: string]: unknown;
  };
  const tdO = baseTd.o ? [...baseTd.o] : [];
  const tdX = baseTd.x ? [...baseTd.x] : [];
  const tdHr = baseTd.hr ? [...baseTd.hr] : [];
  const baseAg = baseTd.ag;
  const agO = baseAg ? [...baseAg.o] : [];
  const agX = baseAg ? [...baseAg.x] : [];

  const outletIdxMap = new Map<string, number>();
  tdO.forEach((o, i) => outletIdxMap.set(o[0].toUpperCase(), i));

  const agOutletIdxMap = new Map<string, number>();
  agO.forEach((o, i) => agOutletIdxMap.set(o[0].toUpperCase(), i));

  // Pass 1: Stream RECEIVED ORDERS REPORT (Pickup Revenue)
  // Collect new-day aggregates + track latest HH:MM on newest day + keep minimal intraday bucket for Rule 4 partial cutoff
  const coreAgg = new Map<
    string,
    {
      date: string;
      brIdx: number;
      chIdx: number;
      flag: number;
      orders: number;
      revExVat: number;
      baseFee: number;
      vasFee: number;
      discount: number;
      codOrders: number;
      codAmount: number;
      kg: number;
    }
  >();
  const outletAgg = new Map<string, { date: string; outletIdx: number; orders: number; revExVat: number }>();
  const hrAgg = new Map<string, { date: string; hour: number; bc: number; orders: number; revExVat: number }>();
  // Keep lightweight (date, outletIdx, hhmm, revExVat) for ALL days in current month so Rule 4 td.c cutoff includes yesterday too!
  const allMonthRows: Array<{ date: string; outletIdx: number; hhmm: string; revExVat: number }> = [];
  const newDatesSet = new Set<string>();
  let addedOrders = 0;
  let latestNewDate = '';
  let latestNewHhmm = '00:00';

  // Month-to-Date through Yesterday (1st of month -> yesterday, excluding today's partial day)
  // Used for Overview, Trends, Price & Discount, Branches & Areas, Channels & Outlets, Products & Services, Customers
  const yestDate = getYesterdayDate();
  const yestMonthStart = `${yestDate.slice(0, 7)}-01`;
  const normPhone = (s: string) => s.replace(/\D/g, '').replace(/^855/, '0');
  const newCustPhones = new Set<string>();
  const yNewcMap = new Map<number, [number, number, number]>();
  const toIsoDate = (raw: string): string => {
    const m = /^(\d{2})[/-](\d{2})[/-](\d{4})/.exec((raw || '').trim());
    if (m) return `${m[3]}-${m[2]}-${m[1]}`;
    const iso = /^(\d{4}-\d{2}-\d{2})/.exec((raw || '').trim());
    return iso ? iso[1] : '';
  };
  if (daily?.newCustomers) {
    for (const nc of daily.newCustomers) {
      const p = normPhone(nc.phoneNumber || '');
      if (p.length >= 7) newCustPhones.add(p);
      const ncIso = toIsoDate(nc.revenueDate || nc.reportDate || '');
      if (ncIso && ncIso >= yestMonthStart && ncIso <= yestDate) {
        const nb = normalizeBranch(nc.owningBranch || 'OTH', '');
        const bIdx = nb === 'MEC' ? mecIdx : (brIdxMap.get(nb) ?? mecIdx);
        const cur = yNewcMap.get(bIdx) || [0, 0, 0];
        cur[0]++;
        cur[1] += nc.totalRevenueExVat || 0;
        if (nc.referrerEmployeeId) cur[2]++;
        yNewcMap.set(bIdx, cur);
      }
    }
  }

  const yCoreMap = new Map<string, { date: string; brIdx: number; chIdx: number; flag: number; orders: number; revExVat: number; baseFee: number; vasFee: number; discount: number; codOrders: number; codAmount: number; kg: number }>();
  const ySvcMap = new Map<string, [number, number, number, number, number, number, number]>();
  const yPayMap = new Map<string, [number, number, number, number, number, number]>();
  const ySrcMap = new Map<string, [number, number, number, number, number, number]>();
  const yCargoMap = new Map<string, [number, number, number, number, number, number, number]>();
  const yWbMap = new Map<string, [number, number, number, number, number, number, number]>();
  const yVasMap = new Map<string, [number, number, number, number, number]>();
  const yTodMap = new Map<string, [number, number, number, number]>();
  const yLaneMap = new Map<string, [number, number, number, number, number, number]>();
  const yProvMap = new Map<string, [number, number, number, number]>();
  const yNcoMap = new Map<string, [number, number, number, number, number]>();

  await streamRevenueXlsx(excel.pickupRevenue.fullPath, 'RECEIVED ORDERS REPORT', (r) => {
    const isCvt = r.baseService === 'CVT'; // Rule 1.5
    const normBr = normalizeBranch(r.originBranch, r.fromSource); // Rule 2.2 & 2.3
    const isMega = normBr === 'MEC';
    const brIdx = isMega ? mecIdx : (brIdxMap.get(normBr) ?? mecIdx);
    const chIdx = deriveChIdx(r.originPost, isMega); // Rule 3
    const revExVat = r.totalAmount / vat; // Rule 1.6
    const flag = isCvt ? 2 : 0;

    const postKey = isMega ? 'MEC' : (r.originPost || `${normBr}000`);
    let oIdx = outletIdxMap.get(postKey);
    if (oIdx === undefined) {
      oIdx = tdO.length;
      tdO.push([postKey, '', brIdx, chIdx]);
      outletIdxMap.set(postKey, oIdx);
    }

    if (!isCvt) {
      allMonthRows.push({ date: r.date, outletIdx: oIdx, hhmm: r.hhmm, revExVat });
    }

    // Populate Month-to-Date through Yesterday (1st of month -> yesterday) for the 7 analytical tabs
    if (r.date >= yestMonthStart && r.date <= yestDate) {
      const yck = `${r.date}|${brIdx}|${chIdx}|${flag}`;
      let yce = yCoreMap.get(yck);
      if (!yce) {
        yce = { date: r.date, brIdx, chIdx, flag, orders: 0, revExVat: 0, baseFee: 0, vasFee: 0, discount: 0, codOrders: 0, codAmount: 0, kg: 0 };
        yCoreMap.set(yck, yce);
      }
      yce.orders++;
      yce.revExVat += revExVat;
      yce.baseFee += r.baseFee / vat;
      yce.vasFee += r.vasFee / vat;
      yce.discount += r.discount / vat;
      if (r.cod > 0) { yce.codOrders++; yce.codAmount += r.cod; }
      yce.kg += r.finalWeightKg;

      const si = svcToIdx(r.baseService);
      const sk = `${brIdx}|${chIdx}|${flag}|${si}`;
      const se = ySvcMap.get(sk) || [brIdx, chIdx, flag, si, 0, 0, 0];
      se[4]++; se[5] += revExVat; se[6] += r.finalWeightKg;
      ySvcMap.set(sk, se);

      const pi = payToIdx(r.paymentTerm);
      const pk = `${brIdx}|${chIdx}|${flag}|${pi}`;
      const pe = yPayMap.get(pk) || [brIdx, chIdx, flag, pi, 0, 0];
      pe[4]++; pe[5] += revExVat;
      yPayMap.set(pk, pe);

      const srci = srcToIdx(r.fromSource);
      const srck = `${brIdx}|${chIdx}|${flag}|${srci}`;
      const srce = ySrcMap.get(srck) || [brIdx, chIdx, flag, srci, 0, 0];
      srce[4]++; srce[5] += revExVat;
      ySrcMap.set(srck, srce);

      const ci = cargoToIdx(r.cargoType);
      const cgk = `${brIdx}|${chIdx}|${flag}|${ci}`;
      const cge = yCargoMap.get(cgk) || [brIdx, chIdx, flag, ci, 0, 0, 0];
      cge[4]++; cge[5] += revExVat; cge[6] += r.finalWeightKg;
      yCargoMap.set(cgk, cge);

      const wbi = wbToIdx(r.finalWeightKg);
      const wbk = `${brIdx}|${chIdx}|${flag}|${wbi}`;
      const wbe = yWbMap.get(wbk) || [brIdx, chIdx, flag, wbi, 0, 0, 0];
      wbe[4]++; wbe[5] += revExVat; wbe[6] += r.finalWeightKg;
      yWbMap.set(wbk, wbe);

      for (const vi of vasToIdxs(r.vasService)) {
        const vk = `${brIdx}|${chIdx}|${flag}|${vi}`;
        const ve = yVasMap.get(vk) || [brIdx, chIdx, flag, vi, 0];
        ve[4]++;
        yVasMap.set(vk, ve);
      }

      const dow = (new Date(`${r.date}T00:00:00Z`).getUTCDay() + 6) % 7;
      const tk = `${dow}|${r.hour}|${chIdx}`;
      const te = yTodMap.get(tk) || [dow, r.hour, chIdx, 0];
      te[3]++;
      yTodMap.set(tk, te);

      const destNorm = normalizeBranch(r.destinationBranch, r.fromSource);
      const destBrIdx = destNorm === 'MEC' ? mecIdx : (brIdxMap.get(destNorm) ?? mecIdx);
      const lk = `${brIdx}|${destBrIdx}|${flag}`;
      const le = yLaneMap.get(lk) || [brIdx, destBrIdx, flag, 0, 0, 0];
      le[3]++; le[4] += revExVat; le[5] += r.finalWeightKg;
      yLaneMap.set(lk, le);

      const pvk = `${brIdx}|${flag}`;
      const pve = yProvMap.get(pvk) || [brIdx, flag, 0, 0];
      pve[2]++; pve[3] += revExVat;
      yProvMap.set(pvk, pve);

      // Rule 7.1 & 7.2: New-customer orders identified by sender phone on official New Customer list
      const senderPhone = normPhone(r.customer.split('-')[0] || r.customer);
      if (senderPhone.length >= 7 && newCustPhones.has(senderPhone)) {
        const nk = `${brIdx}|${chIdx}|${flag}`;
        const ne = yNcoMap.get(nk) || [brIdx, chIdx, flag, 0, 0];
        ne[3]++; ne[4] += revExVat;
        yNcoMap.set(nk, ne);
      }
    }

    if (r.date <= baseLastDay) {
      return;
    }

    newDatesSet.add(r.date);
    addedOrders++;
    if (r.date > latestNewDate || (r.date === latestNewDate && r.hhmm > latestNewHhmm)) {
      latestNewDate = r.date;
      latestNewHhmm = r.hhmm;
    }

    const ck = `${r.date}|${brIdx}|${chIdx}|${flag}`;
    let ce = coreAgg.get(ck);
    if (!ce) {
      ce = {
        date: r.date,
        brIdx,
        chIdx,
        flag,
        orders: 0,
        revExVat: 0,
        baseFee: 0,
        vasFee: 0,
        discount: 0,
        codOrders: 0,
        codAmount: 0,
        kg: 0,
      };
      coreAgg.set(ck, ce);
    }
    ce.orders++;
    ce.revExVat += revExVat;
    ce.baseFee += r.baseFee / vat;
    ce.vasFee += r.vasFee / vat;
    ce.discount += r.discount / vat;
    if (r.cod > 0) {
      ce.codOrders++;
      ce.codAmount += r.cod;
    }
    ce.kg += r.finalWeightKg; // Rule 6.1

    // Rule 1.5: Today tab excludes CVT
    if (!isCvt) {
      const ok = `${r.date}|${oIdx}`;
      let oe = outletAgg.get(ok);
      if (!oe) {
        oe = { date: r.date, outletIdx: oIdx, orders: 0, revExVat: 0 };
        outletAgg.set(ok, oe);
      }
      oe.orders++;
      oe.revExVat += revExVat;

      const bc = (brIdx << 2) | (chIdx & 3);
      const hk = `${r.date}|${r.hour}|${bc}`;
      let he = hrAgg.get(hk);
      if (!he) {
        he = { date: r.date, hour: r.hour, bc, orders: 0, revExVat: 0 };
        hrAgg.set(hk, he);
      }
      he.orders++;
      he.revExVat += revExVat;
    }
  });

  const addedDays = [...newDatesSet].sort();
  const dateToIdx = new Map<string, number>();
  days.forEach((d, i) => dateToIdx.set(d, i));

  for (const d of addedDays) {
    const ym = d.slice(0, 7);
    let mIdx = months.indexOf(ym);
    if (mIdx === -1) {
      mIdx = months.length;
      months.push(ym);
    }
    const dIdx = days.length;
    days.push(d);
    dayM.push(mIdx);
    dateToIdx.set(d, dIdx);
  }

  for (const ce of coreAgg.values()) {
    const dIdx = dateToIdx.get(ce.date);
    if (dIdx === undefined) continue;
    core.push([
      dIdx,
      ce.brIdx,
      ce.chIdx,
      ce.flag,
      ce.orders,
      round2(ce.revExVat),
      round2(ce.baseFee),
      round2(ce.vasFee),
      round2(ce.discount),
      ce.codOrders,
      round2(ce.codAmount),
      round2(ce.kg),
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
    ]);
  }

  for (const oe of outletAgg.values()) {
    const dIdx = dateToIdx.get(oe.date);
    if (dIdx === undefined) continue;
    tdX.push([dIdx, oe.outletIdx, oe.orders, round2(oe.revExVat)]);
  }

  for (const he of hrAgg.values()) {
    const dIdx = dateToIdx.get(he.date);
    if (dIdx === undefined) continue;
    tdHr.push([dIdx, he.hour, he.bc, he.orders, round2(he.revExVat)]);
  }

  // Rule 4: Partial intraday cutoff if last order on latest day is before 22:00
  const isPartial = addedDays.length > 0 && latestNewHhmm < '22:00';
  const tdC: Array<[number, number, number, number]> = [];
  let cutoffOrdFracByDay = new Map<number, number>();
  let cutoffRevFracByDay = new Map<number, number>();
  let defaultOrdFrac = 1;
  let defaultRevFrac = 1;

  if (isPartial) {
    const cutAgg = new Map<string, { dIdx: number; oIdx: number; orders: number; revExVat: number }>();
    const cutDaySet = new Set<number>();
    for (const r of allMonthRows) {
      if (r.date >= latestNewDate || r.hhmm > latestNewHhmm) continue;
      const dIdx = dateToIdx.get(r.date);
      if (dIdx === undefined) continue;
      cutDaySet.add(dIdx);
      const k = `${dIdx}|${r.outletIdx}`;
      let e = cutAgg.get(k);
      if (!e) {
        e = { dIdx, oIdx: r.outletIdx, orders: 0, revExVat: 0 };
        cutAgg.set(k, e);
      }
      e.orders++;
      e.revExVat += r.revExVat;
    }
    for (const e of cutAgg.values()) {
      tdC.push([e.dIdx, e.oIdx, e.orders, round2(e.revExVat)]);
    }

    // Also populate intraday-scaled prior-month rows in tdC (e.g. same date last month)
    // because allMonthRows only covers the current month's Excel export.
    const latestDayIdx = dateToIdx.get(latestNewDate) ?? days.length - 1;
    const [cutH, cutM] = latestNewHhmm.split(':').map(Number);
    const cutHourFloat = (Number.isFinite(cutH) ? cutH : 0) + (Number.isFinite(cutM) ? cutM : 0) / 60;

    const hrDayTotals = new Map<number, { totO: number; cutO: number; totR: number; cutR: number }>();
    let allTotO = 0;
    let allCutO = 0;
    let allTotR = 0;
    let allCutR = 0;
    for (const [dIdx, hr, _bc, ord, rev] of tdHr) {
      if (dIdx >= latestDayIdx) continue;
      const w = Math.max(0, Math.min(1, cutHourFloat - hr));
      let st = hrDayTotals.get(dIdx);
      if (!st) {
        st = { totO: 0, cutO: 0, totR: 0, cutR: 0 };
        hrDayTotals.set(dIdx, st);
      }
      st.totO += ord;
      st.cutO += ord * w;
      st.totR += rev;
      st.cutR += rev * w;
      allTotO += ord;
      allCutO += ord * w;
      allTotR += rev;
      allCutR += rev * w;
    }
    defaultOrdFrac = allTotO > 0 ? allCutO / allTotO : 1;
    defaultRevFrac = allTotR > 0 ? allCutR / allTotR : 1;
    for (const [dIdx, st] of hrDayTotals.entries()) {
      if (st.totO > 0) cutoffOrdFracByDay.set(dIdx, st.cutO / st.totO);
      if (st.totR > 0) cutoffRevFracByDay.set(dIdx, st.cutR / st.totR);
    }

    for (const [dIdx, oIdx, ord, rev] of tdX) {
      if (dIdx >= latestDayIdx || cutDaySet.has(dIdx)) continue;
      const oFrac = cutoffOrdFracByDay.get(dIdx) ?? defaultOrdFrac;
      const rFrac = cutoffRevFracByDay.get(dIdx) ?? defaultRevFrac;
      const scaledO = Math.round(ord * oFrac);
      const scaledR = round2(rev * rFrac);
      if (scaledO > 0 || scaledR > 0) {
        tdC.push([dIdx, oIdx, scaledO, scaledR]);
      }
    }
  }

  // Pass 2: Stream DELIVERED ORDERS REPORT (Rule 8: Agent delivery activity & commission)
  const agC: Array<[number, number, number, number]> = [];
  let addedDeliveryAgentOrders = 0;
  let agEnd = baseAg ? baseAg.end : days.length - 1;

  if (excel.deliveryRevenue && baseAg) {
    const agNewAgg = new Map<string, { dIdx: number; agIdx: number; n: number; vtt: number }>();
    const agCutAgg = new Map<string, { dIdx: number; agIdx: number; n: number; vtt: number }>();

    await streamRevenueXlsx(excel.deliveryRevenue.fullPath, 'DELIVERED ORDERS REPORT', (r) => {
      if (r.baseService === 'CVT') return; // Rule 1.5 & 8: exclude CVT
      const post = r.destinationPost;
      if (post.length < 4 || post[3].toUpperCase() !== 'A') return; // Rule 3 & 8: Agent receiving outlet only

      const dIdx = dateToIdx.get(r.date);
      if (dIdx === undefined) return;

      const normBr = normalizeBranch(r.destinationBranch, r.fromSource);
      const brIdx = normBr === 'MEC' ? mecIdx : (brIdxMap.get(normBr) ?? mecIdx);
      let agIdx = agOutletIdxMap.get(post);
      if (agIdx === undefined) {
        agIdx = agO.length;
        agO.push([post, brIdx]);
        agOutletIdxMap.set(post, agIdx);
      }

      const isVtt = r.vasService.includes('VTT') ? 1 : 0; // Rule 8: VTT = $0.40, counter = $0.25

      if (r.date > baseLastDay) {
        addedDeliveryAgentOrders++;
        if (dIdx > agEnd) agEnd = dIdx;
        const k = `${dIdx}|${agIdx}`;
        let e = agNewAgg.get(k);
        if (!e) {
          e = { dIdx, agIdx, n: 0, vtt: 0 };
          agNewAgg.set(k, e);
        }
        e.n++;
        e.vtt += isVtt;
      }
      if (isPartial && r.date < latestNewDate && r.hhmm <= latestNewHhmm) {
        const k = `${dIdx}|${agIdx}`;
        let e = agCutAgg.get(k);
        if (!e) {
          e = { dIdx, agIdx, n: 0, vtt: 0 };
          agCutAgg.set(k, e);
        }
        e.n++;
        e.vtt += isVtt;
      }
    });

    for (const e of agNewAgg.values()) {
      agX.push([e.dIdx, e.agIdx, e.n, e.vtt]);
    }
    for (const e of agCutAgg.values()) {
      agC.push([e.dIdx, e.agIdx, e.n, e.vtt]);
    }
    if (isPartial) {
      const agCutDaySet = new Set<number>();
      for (const e of agCutAgg.values()) agCutDaySet.add(e.dIdx);
      const latestDayIdx = dateToIdx.get(latestNewDate) ?? days.length - 1;
      for (const [dIdx, agIdx, n, vtt] of agX) {
        if (dIdx >= latestDayIdx || agCutDaySet.has(dIdx)) continue;
        const oFrac = cutoffOrdFracByDay.get(dIdx) ?? defaultOrdFrac;
        const sn = Math.round(n * oFrac);
        const sv = Math.round(vtt * oFrac);
        if (sn > 0) agC.push([dIdx, agIdx, sn, sv]);
      }
    }
  }

  const latestDay = addedDays.length > 0 ? addedDays[addedDays.length - 1] : baseLastDay;
  const asof =
    addedDays.length > 0
      ? `${latestNewDate} ${latestNewHhmm}`
      : daily?.savedAt
        ? formatAsofInTz(new Date(daily.savedAt))
        : formatAsofInTz(new Date());

  const recon = { ...(base.meta.recon as Record<string, Record<string, unknown>>) };
  if (daily) {
    const ym = daily.exportDate.slice(0, 7);
    const prev = recon[ym] || {};
    recon[ym] = {
      ...prev,
      orders: daily.summary.orders,
      revenue: daily.summary.revenueExVat,
      revenue_incl_vat: daily.summary.revenueInclVat,
      new_customers_official: daily.summary.newCustomersInMonth,
    };
  }

  const yestDayIdx = dateToIdx.get(yestDate) ?? Math.max(0, days.length - 2);
  const yestMIdx = dayM[yestDayIdx] ?? months.length - 1;
  const yestTables = {
    fromDate: yestMonthStart,
    date: yestDate,
    dayIdx: yestDayIdx,
    mIdx: yestMIdx,
    core: [...yCoreMap.values()]
      .map((c) => {
        const dIdx = dateToIdx.get(c.date);
        if (dIdx === undefined) return null;
        return [
          dIdx, c.brIdx, c.chIdx, c.flag, c.orders,
          round2(c.revExVat), round2(c.baseFee), round2(c.vasFee), round2(c.discount),
          c.codOrders, round2(c.codAmount), round2(c.kg),
          0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
        ];
      })
      .filter((x): x is number[] => x !== null),
    svcT: [...ySvcMap.values()].map((x) => [yestMIdx, x[0], x[1], x[2], x[3], x[4], round2(x[5]), round2(x[6])]),
    payT: [...yPayMap.values()].map((x) => [yestMIdx, x[0], x[1], x[2], x[3], x[4], round2(x[5])]),
    srcT: [...ySrcMap.values()].map((x) => [yestMIdx, x[0], x[1], x[2], x[3], x[4], round2(x[5])]),
    cargoT: [...yCargoMap.values()].map((x) => [yestMIdx, x[0], x[1], x[2], x[3], x[4], round2(x[5]), round2(x[6])]),
    wbT: [...yWbMap.values()].map((x) => [yestMIdx, x[0], x[1], x[2], x[3], x[4], round2(x[5]), round2(x[6])]),
    vasT: [...yVasMap.values()].map((x) => [yestMIdx, x[0], x[1], x[2], x[3], x[4]]),
    tod: [...yTodMap.values()].map((x) => [yestMIdx, x[0], x[1], x[2], x[3]]),
    lane: [...yLaneMap.values()].map((x) => [yestMIdx, x[0], x[1], x[2], x[3], round2(x[4]), round2(x[5])]),
    provT: [...yProvMap.values()].map((x) => [yestMIdx, x[0], x[1], x[2], round2(x[3])]),
    nco: [...yNcoMap.values()].map((x) => [yestMIdx, x[0], x[1], x[2], x[3], round2(x[4])]),
    newc: [...yNewcMap.entries()].map(([bIdx, x]) => [yestMIdx, bIdx, x[0], round2(x[1]), x[2]]),
  };

  const mergedData: DashboardData = {
    ...base,
    meta: {
      ...base.meta,
      generated: asof,
      last_day: latestDay,
      cut_dom: Number(latestDay.slice(8)),
      rows: (base.meta.rows || 0) + addedOrders,
      recon,
      ...(daily?.deliveryRevenue ? { delivery_revenue: daily.deliveryRevenue.summary } : {}),
    },
    months,
    days,
    dayM,
    core,
    yest: yestTables,
    td: {
      ...baseTd,
      asof,
      partial: isPartial,
      o: tdO,
      x: tdX,
      c: tdC,
      hr: tdHr,
      ...(baseAg
        ? {
            ag: {
              ...baseAg,
              o: agO,
              x: agX,
              c: agC,
              end: agEnd,
            },
          }
        : {}),
    },
  };

  const result: MergedCache = {
    cacheKey,
    asof,
    partial: isPartial,
    merged: addedDays.length > 0,
    addedDays,
    addedOrders,
    addedDeliveryAgentOrders,
    data: mergedData,
  };
  mergedCache = result;
  return result;
}
