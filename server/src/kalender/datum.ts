// Rechnen mit Kalendertagen als 'YYYY-MM-DD', immer in UTC.

const MS_JE_TAG = 86_400_000;

function ms(isoDatum: string): number {
  return Date.UTC(Number(isoDatum.slice(0, 4)), Number(isoDatum.slice(5, 7)) - 1, Number(isoDatum.slice(8, 10)));
}

export function gtfsDatumZuIso(yyyymmdd: string): string {
  const t = yyyymmdd.trim();
  return `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`;
}

/** Tage seit `vonIso`; negativ, wenn das Datum davor liegt. */
export function tagIndex(vonIso: string, isoDatum: string): number {
  return Math.round((ms(isoDatum) - ms(vonIso)) / MS_JE_TAG);
}

export function datumAusIndex(vonIso: string, index: number): string {
  return new Date(ms(vonIso) + index * MS_JE_TAG).toISOString().slice(0, 10);
}

/** 0 = Montag … 6 = Sonntag. */
export function wochentag(isoDatum: string): number {
  return (new Date(ms(isoDatum)).getUTCDay() + 6) % 7;
}

/** Anzahl Tage von `vonIso` bis `bisIso`, beide eingeschlossen. */
export function zeitraumLaenge(vonIso: string, bisIso: string): number {
  return tagIndex(vonIso, bisIso) + 1;
}

/** Heutiges Datum in Deutschland. */
export function heuteIso(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
}
