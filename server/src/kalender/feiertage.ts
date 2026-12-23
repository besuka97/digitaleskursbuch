import { datumAusIndex } from './datum.js';

export type FeiertagsGebiet =
  | 'DE' | 'BW' | 'BY' | 'BE' | 'BB' | 'HB' | 'HH' | 'HE' | 'MV' | 'NI' | 'NW' | 'RP' | 'SL' | 'SN' | 'ST' | 'SH' | 'TH';

export const FEIERTAGS_GEBIETE: FeiertagsGebiet[] = [
  'DE', 'BW', 'BY', 'BE', 'BB', 'HB', 'HH', 'HE', 'MV', 'NI', 'NW', 'RP', 'SL', 'SN', 'ST', 'SH', 'TH',
];

export const GEBIETS_NAME: Record<FeiertagsGebiet, string> = {
  DE: 'bundeseinheitlich', BW: 'Baden-Württemberg', BY: 'Bayern', BE: 'Berlin', BB: 'Brandenburg', HB: 'Bremen', HH: 'Hamburg',
  HE: 'Hessen', MV: 'Mecklenburg-Vorpommern', NI: 'Niedersachsen', NW: 'Nordrhein-Westfalen', RP: 'Rheinland-Pfalz', SL: 'Saarland',
  SN: 'Sachsen', ST: 'Sachsen-Anhalt', SH: 'Schleswig-Holstein', TH: 'Thüringen',
};

/** Ostersonntag (gregorianisch, Butcher). */
export function ostersonntag(jahr: number): string {
  const a = jahr % 19;
  const b = Math.floor(jahr / 100);
  const c = jahr % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const monat = Math.floor((h + l - 7 * m + 114) / 31);
  const tag = ((h + l - 7 * m + 114) % 31) + 1;
  return `${jahr}-${String(monat).padStart(2, '0')}-${String(tag).padStart(2, '0')}`;
}

function bussUndBettag(jahr: number): string {
  // Mittwoch vor dem 23. November
  for (let tag = 22; tag >= 16; tag--) {
    if (new Date(Date.UTC(jahr, 10, tag)).getUTCDay() === 3) return `${jahr}-11-${tag}`;
  }
  return `${jahr}-11-16`;
}

/** Gesetzliche Feiertage; `DE` = nur bundeseinheitliche. Nur landesweite, keine gemeindeweisen. */
export function feiertage(gebiet: FeiertagsGebiet, vonIso: string, bisIso: string): Set<string> {
  const alle = new Set<string>();
  const ist = (...laender: FeiertagsGebiet[]) => laender.includes(gebiet);
  for (let jahr = Number(vonIso.slice(0, 4)); jahr <= Number(bisIso.slice(0, 4)); jahr++) {
    const ostern = ostersonntag(jahr);
    const tage = [
      `${jahr}-01-01`,
      datumAusIndex(ostern, -2), // Karfreitag
      datumAusIndex(ostern, 1), // Ostermontag
      `${jahr}-05-01`,
      datumAusIndex(ostern, 39), // Christi Himmelfahrt
      datumAusIndex(ostern, 50), // Pfingstmontag
      `${jahr}-10-03`,
      `${jahr}-12-25`,
      `${jahr}-12-26`,
    ];
    if (ist('BW', 'BY', 'ST')) tage.push(`${jahr}-01-06`);
    if (ist('BE', 'MV')) tage.push(`${jahr}-03-08`);
    if (ist('BW', 'BY', 'HE', 'NW', 'RP', 'SL')) tage.push(datumAusIndex(ostern, 60)); // Fronleichnam
    if (ist('SL')) tage.push(`${jahr}-08-15`);
    if (ist('TH')) tage.push(`${jahr}-09-20`);
    if (ist('BB', 'HB', 'HH', 'MV', 'NI', 'SN', 'ST', 'SH', 'TH')) tage.push(`${jahr}-10-31`);
    if (ist('BW', 'BY', 'NW', 'RP', 'SL')) tage.push(`${jahr}-11-01`);
    if (ist('SN')) tage.push(bussUndBettag(jahr));
    for (const t of tage) if (t >= vonIso && t <= bisIso) alle.add(t);
  }
  return alle;
}
