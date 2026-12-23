export interface HaltDerFahrt {
  stopId: string;
  bahnhofId: string;
  an: number | null;
  ab: number | null;
  /** 1 = kein Einstieg, 2 = kein Ausstieg. */
  verbot?: number;
  /** Hinweistext zu diesem Halt der Fahrt (stop_note). */
  hinweis?: string | null;
}

/** Ein Platz = aufeinanderfolgende Vorlagenzeilen gleicher stationId. */
export interface Platz {
  treffer: (h: HaltDerFahrt) => boolean;
  /** Unter gleich vielen Treffern gewinnt die Zuordnung mit den meisten bevorzugten Halten (Grundsteig der Zeile). */
  bevorzugt?: (h: HaltDerFahrt) => boolean;
}

/** Ein Treffer wiegt mehr als alle Bevorzugungen zusammen (höchstens eine je Platz). */
const TREFFER = 4096;

/**
 * Ordnet die Halte einer Fahrt den Plätzen der Vorlage zu, in Reihenfolge.
 * Liefert je Platz den Index des Halts oder -1. Es gewinnt die Zuordnung mit
 * den meisten Treffern (längste gemeinsame Teilfolge), dann die mit den meisten bevorzugten Halten, sonst die früheste.
 */
export function ordneZu(plaetze: Platz[], halte: HaltDerFahrt[]): number[] {
  const p = plaetze.length;
  const n = halte.length;
  const breite = n + 1;
  // 0 = kein Treffer, sonst das Gewicht des Treffers
  const passt = new Uint16Array(p * n);
  for (let i = 0; i < p; i++) for (let j = 0; j < n; j++) if (plaetze[i].treffer(halte[j])) passt[i * n + j] = TREFFER + (plaetze[i].bevorzugt?.(halte[j]) ? 1 : 0);

  // beste[i][j] = höchstes Gewicht mit den Plätzen ab i und den Halten ab j
  const beste = new Uint32Array((p + 1) * breite);
  for (let i = p - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      let wert = Math.max(beste[(i + 1) * breite + j], beste[i * breite + j + 1]);
      if (passt[i * n + j]) wert = Math.max(wert, beste[(i + 1) * breite + j + 1] + passt[i * n + j]);
      beste[i * breite + j] = wert;
    }
  }

  const ergebnis = new Array<number>(p).fill(-1);
  let i = 0;
  let j = 0;
  while (i < p && j < n) {
    const ziel = beste[i * breite + j];
    if (passt[i * n + j] && beste[(i + 1) * breite + j + 1] + passt[i * n + j] === ziel) {
      ergebnis[i] = j;
      i++;
      j++;
    } else if (beste[i * breite + j + 1] === ziel) {
      j++;
    } else {
      i++;
    }
  }
  return ergebnis;
}
