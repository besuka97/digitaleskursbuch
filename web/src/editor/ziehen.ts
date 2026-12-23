/** Lage eines Abschnitts und seiner Zeilen auf dem Bildschirm (senkrecht, in Pixeln). */
export interface AbschnittLage {
  oben: number;
  unten: number;
  zeilen: { oben: number; unten: number }[];
}

/**
 * Wohin eine gezogene Zeile fällt, wenn der Zeiger auf Höhe `y` steht: im Abschnitt unter dem Zeiger (sonst im
 * nächstgelegenen) vor der ersten Zeile, deren Mitte unter dem Zeiger liegt – die obere Hälfte einer Zeile heißt
 * also „davor“, die untere „danach“. `index` gleich der Zeilenzahl: ans Ende des Abschnitts.
 */
export function zielStelle(y: number, abschnitte: AbschnittLage[]): { abschnitt: number; index: number } | null {
  let bester = -1;
  let abstand = Infinity;
  abschnitte.forEach((a, i) => {
    const d = y < a.oben ? a.oben - y : y > a.unten ? y - a.unten : 0;
    if (d < abstand) {
      abstand = d;
      bester = i;
    }
  });
  if (bester < 0) return null;
  const zeilen = abschnitte[bester]!.zeilen;
  const index = zeilen.findIndex((z) => y < (z.oben + z.unten) / 2);
  return { abschnitt: bester, index: index < 0 ? zeilen.length : index };
}
