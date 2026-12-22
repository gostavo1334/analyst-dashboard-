import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import type { DailySnapshotEnvelope, DashboardData } from '../types.js';
import type { DailyMetfoneExport } from '../services/metfoneExportParser.js';
import { getTodayDate, getYesterdayDate } from '../utils/date.js';

const SNAPSHOT_RE = /^(\d{4}-\d{2}-\d{2})\.json$/;
const DAILY_EXPORT_RE = /^daily-(\d{4}-\d{2}-\d{2})\.json$/;

function ensureDir(): void {
  fs.mkdirSync(config.snapshotsDir, { recursive: true });
  fs.mkdirSync(config.exportsDir, { recursive: true });
}

function makeTimestampTag(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${hh}${mm}${ss}`;
}

function listFilesByRegex(re: RegExp): Array<{ date: string; file: string; fullPath: string }> {
  ensureDir();
  return fs
    .readdirSync(config.snapshotsDir)
    .map((file) => {
      const m = re.exec(file);
      if (!m) return null;
      return {
        date: m[1],
        file,
        fullPath: path.join(config.snapshotsDir, file),
      };
    })
    .filter((x): x is { date: string; file: string; fullPath: string } => x !== null)
    .sort((a, b) => b.date.localeCompare(a.date));
}

function listAllDatedFiles(): Array<{ date: string; file: string; fullPath: string }> {
  return [...listFilesByRegex(SNAPSHOT_RE), ...listFilesByRegex(DAILY_EXPORT_RE)].sort((a, b) =>
    b.date.localeCompare(a.date),
  );
}

export const snapshotStore = {
  /**
   * Saves ONLY today's dashboard snapshot (YYYY-MM-DD.json) for tomorrow's viewing,
   * and immediately deletes yesterday's and any older snapshot files.
   */
  saveToday(
    data: DashboardData,
    opts: { source: DailySnapshotEnvelope['source']; bearerTokenId?: string; todayOnlyRows?: number },
  ): { snapshotDate: string; savedPath: string; deletedFiles: string[] } {
    ensureDir();
    const today = getTodayDate();
    const targetPath = path.join(config.snapshotsDir, `${today}.json`);
    const tmpPath = `${targetPath}.tmp`;

    const envelope: DailySnapshotEnvelope = {
      snapshotDate: today,
      savedAt: new Date().toISOString(),
      source: opts.source,
      bearerTokenId: opts.bearerTokenId,
      todayOnlyRows: opts.todayOnlyRows,
      data,
    };

    fs.writeFileSync(tmpPath, JSON.stringify(envelope), 'utf8');
    fs.renameSync(tmpPath, targetPath);

    const deletedFiles = this.purgeBefore(today);
    return { snapshotDate: today, savedPath: targetPath, deletedFiles };
  },

  /**
   * Saves ONLY today's live Metfone export (daily-YYYY-MM-DD.json) for tomorrow,
   * and immediately deletes yesterday's and any older export/snapshot files.
   */
  saveTodayExport(
    exportData: DailyMetfoneExport,
  ): { exportDate: string; savedPath: string; deletedFiles: string[] } {
    ensureDir();
    const today = exportData.exportDate || getTodayDate();
    const targetPath = path.join(config.snapshotsDir, `daily-${today}.json`);
    const tmpPath = `${targetPath}.tmp`;

    fs.writeFileSync(tmpPath, JSON.stringify(exportData), 'utf8');
    fs.renameSync(tmpPath, targetPath);

    // Delete yesterday's data and anything older than today
    const deletedFiles = this.purgeBefore(today);
    return { exportDate: today, savedPath: targetPath, deletedFiles };
  },

  /**
   * Deletes all snapshot & daily export files strictly older than `cutoffDate` (YYYY-MM-DD).
   */
  purgeBefore(cutoffDate: string = getTodayDate()): string[] {
    const deleted: string[] = [];
    for (const item of listAllDatedFiles()) {
      if (item.date < cutoffDate) {
        try {
          fs.unlinkSync(item.fullPath);
          deleted.push(item.file);
        } catch {
          // ignore if already removed
        }
      }
    }
    return deleted;
  },

  /**
   * Automatic retention sweep:
   * - If today's file exists, deletes yesterday and older (< today).
   * - Otherwise keeps yesterday's file ready for today ("for tmr") and deletes anything older (< yesterday).
   */
  runRetentionSweep(): { kept: string[]; deleted: string[] } {
    const today = getTodayDate();
    const yesterday = getYesterdayDate();
    const files = listAllDatedFiles();
    const hasToday = files.some((f) => f.date === today);
    const cutoff = hasToday ? today : yesterday;
    const deleted = this.purgeBefore(cutoff);
    const kept = listAllDatedFiles().map((f) => f.file);
    return { kept, deleted };
  },

  getActive(): DailySnapshotEnvelope | null {
    const files = listFilesByRegex(SNAPSHOT_RE);
    if (files.length === 0) return null;
    return JSON.parse(fs.readFileSync(files[0].fullPath, 'utf8')) as DailySnapshotEnvelope;
  },

  getActiveDailyExport(): DailyMetfoneExport | null {
    const files = listFilesByRegex(DAILY_EXPORT_RE);
    if (files.length === 0) return null;
    return JSON.parse(fs.readFileSync(files[0].fullPath, 'utf8')) as DailyMetfoneExport;
  },

  /**
   * Writes the new Excel files for today and immediately deletes all previous .xlsx files
   * in `data/exports/` so only the latest export files remain on disk.
   */
  saveTodayExcelFiles(params: {
    fromDate?: string;
    exportDate: string;
    pickupRevenueBuffer: Buffer;
    deliveryRevenueBuffer: Buffer;
    newCustomersBuffer: Buffer;
  }): {
    savedFiles: { pickupRevenue: string; deliveryRevenue: string; newCustomers: string };
    savedPaths: { pickupRevenue: string; deliveryRevenue: string; newCustomers: string };
    deletedFiles: string[];
  } {
    ensureDir();
    const tag = makeTimestampTag();
    const rangeTag = params.fromDate ? `${params.fromDate}_to_${params.exportDate}` : params.exportDate;
    const pickupName = `pickup-revenue-${rangeTag}_${tag}.xlsx`;
    const deliveryName = `delivery-revenue-${rangeTag}_${tag}.xlsx`;
    const newCustName = `new-customers-${rangeTag}_${tag}.xlsx`;

    const existing = fs
      .readdirSync(config.exportsDir)
      .filter((f) => f.endsWith('.xlsx'));

    // Write new files atomically first so we never lose data if a write fails
    const pickupPath = path.join(config.exportsDir, pickupName);
    const deliveryPath = path.join(config.exportsDir, deliveryName);
    const newCustPath = path.join(config.exportsDir, newCustName);
    fs.writeFileSync(`${pickupPath}.tmp`, params.pickupRevenueBuffer);
    fs.renameSync(`${pickupPath}.tmp`, pickupPath);
    fs.writeFileSync(`${deliveryPath}.tmp`, params.deliveryRevenueBuffer);
    fs.renameSync(`${deliveryPath}.tmp`, deliveryPath);
    fs.writeFileSync(`${newCustPath}.tmp`, params.newCustomersBuffer);
    fs.renameSync(`${newCustPath}.tmp`, newCustPath);

    // Delete all old .xlsx files
    const keep = new Set([pickupName, deliveryName, newCustName]);
    const deletedFiles: string[] = [];
    for (const oldFile of existing) {
      if (keep.has(oldFile)) continue;
      try {
        fs.unlinkSync(path.join(config.exportsDir, oldFile));
        deletedFiles.push(oldFile);
      } catch {
        // ignore if already removed
      }
    }

    return {
      savedFiles: { pickupRevenue: pickupName, deliveryRevenue: deliveryName, newCustomers: newCustName },
      savedPaths: { pickupRevenue: pickupPath, deliveryRevenue: deliveryPath, newCustomers: newCustPath },
      deletedFiles,
    };
  },

  getLatestExcelFiles(): {
    pickupRevenue: { file: string; fullPath: string; sizeBytes: number } | null;
    deliveryRevenue: { file: string; fullPath: string; sizeBytes: number } | null;
    newCustomers: { file: string; fullPath: string; sizeBytes: number } | null;
  } {
    ensureDir();
    const files = fs
      .readdirSync(config.exportsDir)
      .filter((f) => f.endsWith('.xlsx'))
      .sort()
      .reverse();

    const findOne = (prefix: string) => {
      const f = files.find((name) => name.startsWith(prefix));
      if (!f) return null;
      const fullPath = path.join(config.exportsDir, f);
      return { file: f, fullPath, sizeBytes: fs.statSync(fullPath).size };
    };

    return {
      pickupRevenue: findOne('pickup-revenue-'),
      deliveryRevenue: findOne('delivery-revenue-'),
      newCustomers: findOne('new-customers-'),
    };
  },

  status(): {
    today: string;
    yesterday: string;
    storedFiles: Array<{ date: string; file: string; sizeBytes: number }>;
    excelFiles: {
      pickupRevenue: { file: string; sizeBytes: number } | null;
      deliveryRevenue: { file: string; sizeBytes: number } | null;
      newCustomers: { file: string; sizeBytes: number } | null;
    };
  } {
    const files = listAllDatedFiles().map((f) => ({
      date: f.date,
      file: f.file,
      sizeBytes: fs.statSync(f.fullPath).size,
    }));
    const excel = this.getLatestExcelFiles();
    return {
      today: getTodayDate(),
      yesterday: getYesterdayDate(),
      storedFiles: files,
      excelFiles: {
        pickupRevenue: excel.pickupRevenue
          ? { file: excel.pickupRevenue.file, sizeBytes: excel.pickupRevenue.sizeBytes }
          : null,
        deliveryRevenue: excel.deliveryRevenue
          ? { file: excel.deliveryRevenue.file, sizeBytes: excel.deliveryRevenue.sizeBytes }
          : null,
        newCustomers: excel.newCustomers
          ? { file: excel.newCustomers.file, sizeBytes: excel.newCustomers.sizeBytes }
          : null,
      },
    };
  },
};
