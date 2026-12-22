import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import type { DashboardData } from '../types.js';
import { getTodayDate } from '../utils/date.js';

export function findSourceHtmlPath(): string | null {
  const entries = fs
    .readdirSync(config.rootDir)
    .filter((f) => f.endsWith('.html') && f.toLowerCase().includes('dashboard'))
    .sort()
    .reverse();
  const match = entries[0];
  return match ? path.join(config.rootDir, match) : null;
}

export function extractDataFromHtml(htmlPath?: string): { data: DashboardData; sourceFile: string } {
  const resolved = htmlPath || findSourceHtmlPath();
  if (!resolved || !fs.existsSync(resolved)) {
    throw new Error('Source dashboard HTML file not found in workspace.');
  }

  const html = fs.readFileSync(resolved, 'utf8');
  const match = html.match(/<script[^>]*>\s*const\s+DATA\s*=\s*(\{[\s\S]*?\});?\s*<\/script>/i);
  if (!match) {
    throw new Error('Could not find embedded `const DATA = {...}` script block in HTML file.');
  }

  const data = JSON.parse(match[1]) as DashboardData;
  return { data, sourceFile: path.basename(resolved) };
}

/**
 * Extracts a today-only export slice from DashboardData (based on DATA.days and DATA.core).
 * If today is not present in historical DATA.days and `fallbackLatestDay` is true, uses DATA.meta.last_day.
 */
export function buildTodayExportSlice(
  data: DashboardData,
  opts: { targetDate?: string; fallbackLatestDay?: boolean } = {},
) {
  const today = opts.targetDate || getTodayDate();
  let dayIndex = data.days.indexOf(today);
  let matchedDate = today;

  if (dayIndex === -1 && opts.fallbackLatestDay && data.days.length > 0) {
    dayIndex = data.days.length - 1;
    matchedDate = data.days[dayIndex];
  }

  if (dayIndex === -1) {
    return {
      exportDate: today,
      matchedDate: null,
      hasData: false,
      summary: { orders: 0, revenue: 0, base: 0, vas: 0, discount: 0, codOrders: 0, codAmount: 0, kg: 0 },
      rows: [],
      branches: data.br,
      channels: data.ch,
    };
  }

  const rows = data.core.filter((r) => r[0] === dayIndex);
  const summary = rows.reduce(
    (acc, r) => {
      acc.orders += r[4] || 0;
      acc.revenue += r[5] || 0;
      acc.base += r[6] || 0;
      acc.vas += r[7] || 0;
      acc.discount += r[8] || 0;
      acc.codOrders += r[9] || 0;
      acc.codAmount += r[10] || 0;
      acc.kg += r[11] || 0;
      return acc;
    },
    { orders: 0, revenue: 0, base: 0, vas: 0, discount: 0, codOrders: 0, codAmount: 0, kg: 0 },
  );

  // Round floating-point sums cleanly
  summary.revenue = Number(summary.revenue.toFixed(2));
  summary.base = Number(summary.base.toFixed(2));
  summary.vas = Number(summary.vas.toFixed(2));
  summary.discount = Number(summary.discount.toFixed(2));
  summary.codAmount = Number(summary.codAmount.toFixed(2));
  summary.kg = Number(summary.kg.toFixed(2));

  return {
    exportDate: today,
    matchedDate,
    hasData: rows.length > 0,
    rowCount: rows.length,
    summary,
    rows: rows.map((r) => ({
      date: matchedDate,
      branchCode: data.br[r[1]]?.c ?? 'OTH',
      branchName: data.br[r[1]]?.n ?? 'Other',
      channel: data.ch[r[2]] ?? 'OT',
      flag: r[3],
      orders: r[4],
      revenue: r[5],
      base: r[6],
      vas: r[7],
      discount: r[8],
      codOrders: r[9],
      codAmount: r[10],
      kg: r[11],
    })),
  };
}
