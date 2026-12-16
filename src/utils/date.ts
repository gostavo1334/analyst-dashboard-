import { config } from '../config.js';

/**
 * Returns YYYY-MM-DD in the configured timezone (default Asia/Phnom_Penh, UTC+7).
 */
export function formatDateInTz(date: Date = new Date(), timeZone: string = config.timezone): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function getTodayDate(): string {
  return formatDateInTz(new Date());
}

export function getYesterdayDate(): string {
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
  return formatDateInTz(yesterday);
}
