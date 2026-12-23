import { tagIndex, wochentag, zeitraumLaenge, datumAusIndex } from './datum.js';

export interface KalenderZeile {
  mo: boolean; di: boolean; mi: boolean; do: boolean; fr: boolean; sa: boolean; so: boolean;
  von: string;
  bis: string;
}

export interface KalenderAusnahme {
  datum: string;
  /** exception_type 1 → true, 2 → false */
  faehrt: boolean;
}

/** Ein Byte (0/1) je Tag des Feed-Zeitraums. */
export function dienstBitmaske(
  zeile: KalenderZeile | null,
  ausnahmen: KalenderAusnahme[],
  feedVon: string,
  feedBis: string,
): Uint8Array {
  const laenge = Math.max(0, zeitraumLaenge(feedVon, feedBis));
  const maske = new Uint8Array(laenge);
  if (zeile) {
    const tage = [zeile.mo, zeile.di, zeile.mi, zeile.do, zeile.fr, zeile.sa, zeile.so];
    const start = Math.max(0, tagIndex(feedVon, zeile.von));
    const ende = Math.min(laenge - 1, tagIndex(feedVon, zeile.bis));
    let wt = start <= ende ? wochentag(datumAusIndex(feedVon, start)) : 0;
    for (let i = start; i <= ende; i++) {
      if (tage[wt]) maske[i] = 1;
      wt = (wt + 1) % 7;
    }
  }
  for (const a of ausnahmen) {
    const i = tagIndex(feedVon, a.datum);
    if (i >= 0 && i < laenge) maske[i] = a.faehrt ? 1 : 0;
  }
  return maske;
}
