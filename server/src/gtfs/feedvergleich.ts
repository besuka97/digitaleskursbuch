/**
 * Abgleich zweier Feeds auf Fahrtebene. Dieselbe Fahrt heißt hier nur: Abfahrt am ersten und Ankunft am letzten
 * Halt zur selben Minute, beide Endbahnhöfe höchstens `radius` Meter auseinander, am selben Tag. Linienname,
 * Unternehmen und Zwischenhalte zählen nicht; so fällt auch auf, was in beiden Feeds verschieden heißt.
 */
export interface VergleichsFahrt {
  /** Minuten seit Mitternacht des Betriebstags. */
  ab: number;
  an: number;
  von: Ort;
  nach: Ort;
  /** Je Tag des Zeitraums 1, solange die Fahrt dort noch kein Gegenstück hat. Wird beim Abgleich geleert. */
  rest: Uint8Array;
  /** Tage mit Gegenstück im anderen Feed. */
  gemeinsam: number;
}
export interface Ort {
  lat: number;
  lon: number;
}

const METER_JE_GRAD = 111_320;

export function abstand(a: Ort, b: Ort): number {
  const dy = (a.lat - b.lat) * METER_JE_GRAD;
  const dx = (a.lon - b.lon) * METER_JE_GRAD * Math.cos((a.lat * Math.PI) / 180);
  return Math.hypot(dx, dy);
}

/** Orte in einem Raster, für die Frage „liegt einer davon in der Nähe?“. */
export function ortsRaster(orte: Iterable<Ort>, radius: number): (o: Ort) => boolean {
  const schritt = radius / METER_JE_GRAD;
  // Ein Längengrad ist höchstens so lang wie ein Breitengrad: Mit dem doppelten Schritt reichen bis 60° Breite die Nachbarzellen.
  const zelle = (lat: number, lon: number) => `${Math.floor(lat / schritt)}|${Math.floor(lon / (2 * schritt))}`;
  const raster = new Map<string, Ort[]>();
  for (const o of orte) {
    const k = zelle(o.lat, o.lon);
    const liste = raster.get(k);
    if (liste) liste.push(o);
    else raster.set(k, [o]);
  }
  return (o) => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const liste = raster.get(zelle(o.lat + dy * schritt, o.lon + dx * 2 * schritt));
        if (liste?.some((x) => abstand(x, o) <= radius)) return true;
      }
    }
    return false;
  };
}

/**
 * Sucht zu jeder Fahrt aus `a` an jedem ihrer Tage ein Gegenstück in `b`; jede Fahrt deckt je Tag höchstens eine
 * andere. Erst die minutengleichen, dann mit wachsender Abweichung bis `toleranz` Minuten je Ende.
 */
export function gleicheFahrtenAb(a: VergleichsFahrt[], b: VergleichsFahrt[], o: { radius: number; toleranz: number }): void {
  const schluessel = (ab: number, an: number) => ab * 100_000 + an;
  const jeZeit = new Map<number, VergleichsFahrt[]>();
  for (const f of b) {
    const k = schluessel(f.ab, f.an);
    const liste = jeZeit.get(k);
    if (liste) liste.push(f);
    else jeZeit.set(k, [f]);
  }
  const versatz: [number, number][] = [];
  for (let x = -o.toleranz; x <= o.toleranz; x++) for (let y = -o.toleranz; y <= o.toleranz; y++) versatz.push([x, y]);
  versatz.sort((p, q) => Math.abs(p[0]) + Math.abs(p[1]) - (Math.abs(q[0]) + Math.abs(q[1])));
  for (const [dAb, dAn] of versatz) {
    for (const f of a) {
      if (!f.rest.includes(1)) continue;
      for (const g of jeZeit.get(schluessel(f.ab + dAb, f.an + dAn)) ?? []) {
        if (abstand(f.von, g.von) > o.radius || abstand(f.nach, g.nach) > o.radius) continue;
        for (let i = 0; i < f.rest.length; i++) {
          if (f.rest[i] && g.rest[i]) {
            f.rest[i] = g.rest[i] = 0;
            f.gemeinsam++;
            g.gemeinsam++;
          }
        }
      }
    }
  }
}
