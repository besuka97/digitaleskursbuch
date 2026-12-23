import { addCalendarDaysUtc } from './utcTage.js';

/**
 * Prüft ob alle Tage zwischen zwei Indizes nicht zum Template gehören.
 * Falls ja, können die Bereiche zusammengefasst werden.
 */
function canMergeOverGap(lastIdx: number, nextIdx: number, templateMask: number[]): boolean {
  for (let i = lastIdx + 1; i < nextIdx; i++) {
    if (templateMask[i] === 1) {
      return false; // Mindestens ein Template-Tag in der Lücke
    }
  }
  return true;
}

function formatUtcDayDotM(periodStart: Date, idx: number): string {
  const d = addCalendarDaysUtc(periodStart, idx);
  return `${d.getUTCDate()}.${d.getUTCMonth() + 1}.`;
}

/**
 * Komprimiert eine Liste von Tages-Indizes zu lesbarem Text.
 *
 * Die Indizes sind relativ zum periodStart (Index 0 = periodStart, UTC-Kalender).
 */
export function compressDateIndices(
  indices: number[],
  periodStart: Date,
  templateMask?: number[]
): string {
  if (indices.length === 0) return '';

  const sorted = [...indices].sort((a, b) => a - b);

  const ranges: { start: number; end: number }[] = [];
  let currentStart = sorted[0];
  let currentEnd = sorted[0];

  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === currentEnd + 1) {
      currentEnd = sorted[i];
    } else if (templateMask && canMergeOverGap(currentEnd, sorted[i], templateMask)) {
      currentEnd = sorted[i];
    } else {
      ranges.push({ start: currentStart, end: currentEnd });
      currentStart = sorted[i];
      currentEnd = sorted[i];
    }
  }
  ranges.push({ start: currentStart, end: currentEnd });

  return ranges.map((r) => formatRange(r.start, r.end, periodStart)).join('; ');
}

/**
 * Formatiert einen Datumsbereich (UTC-Kalender zu Bitmask-Indizes).
 */
function formatRange(startIdx: number, endIdx: number, periodStart: Date): string {
  const startDate = addCalendarDaysUtc(periodStart, startIdx);
  const endDate = addCalendarDaysUtc(periodStart, endIdx);
  const startStr = formatUtcDayDotM(periodStart, startIdx);

  if (startIdx === endIdx) {
    return startStr;
  }

  const endStr = formatUtcDayDotM(periodStart, endIdx);

  if (startDate.getUTCMonth() === endDate.getUTCMonth()) {
    const startDay = String(startDate.getUTCDate());
    return `${startDay}.-${endStr}`;
  }

  return `${startStr}-${endStr}`;
}

/**
 * Formatiert einen Zeitraum (nur Start und Ende).
 */
export function formatDateRange(startIdx: number, endIdx: number, periodStart: Date): string {
  const startDate = addCalendarDaysUtc(periodStart, startIdx);
  const startStr = formatUtcDayDotM(periodStart, startIdx);

  if (startIdx === endIdx) {
    return startStr;
  }

  const endDate = addCalendarDaysUtc(periodStart, endIdx);
  const endStr = formatUtcDayDotM(periodStart, endIdx);

  return `${startStr}-${endStr}`;
}
