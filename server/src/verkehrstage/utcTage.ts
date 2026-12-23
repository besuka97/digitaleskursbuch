// Hilfsfunktionen für den portierten Analyzer (aus ScheduleViewer, utils/operatingDaysFilter).

export function addCalendarDaysUtc(anchor: Date, days: number): Date {
  return new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), anchor.getUTCDate() + days));
}

/** 0 = Sonntag … 6 = Samstag (wie Date.getUTCDay). */
export function getUtcCalendarWeekday(utcCalendarDate: Date): number {
  return utcCalendarDate.getUTCDay();
}
