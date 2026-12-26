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

/**
 * Ringlinie: Teilt die Halte einer Fahrt in Stücke, die jeweils von oben nach unten durch die Plätze laufen.
 * Ein neues Stück beginnt, wo ein Halt nur noch weiter oben steht. Der Halt davor steht an der Naht in beiden
 * Stücken (unten als Ankunft, oben als Abfahrt), wenn er auch oberhalb des nächsten Halts einen Platz hat.
 * Halte ohne Platz bleiben am Anfang des ersten und am Ende des letzten Stücks erhalten (Herkunft und Ziel).
 */
export function teileRing(plaetze: Platz[], halte: HaltDerFahrt[]): HaltDerFahrt[][] {
  const platzAb = (h: HaltDerFahrt, ab: number): number => {
    for (let i = ab; i < plaetze.length; i++) if (plaetze[i].treffer(h)) return i;
    return -1;
  };
  const stuecke: HaltDerFahrt[][] = [];
  let beginn = 0;
  /** Erster Platz, der im laufenden Stück noch frei ist. */
  let frei = 0;
  /** Letzter Halt des laufenden Stücks mit Platz. */
  let letzter = -1;
  /** Das laufende Stück beginnt mit dem Halt an der Naht: Er zählt dort nur als Abfahrt. */
  let mitNaht = false;
  const stueck = (bis: number, endetAnNaht: boolean): HaltDerFahrt[] => {
    const teil = halte.slice(beginn, bis);
    if (mitNaht && teil.length > 0) teil[0] = { ...teil[0], an: teil[0].ab ?? teil[0].an };
    if (endetAnNaht && teil.length > 0) teil[teil.length - 1] = { ...teil[teil.length - 1], ab: teil[teil.length - 1].an ?? teil[teil.length - 1].ab };
    return teil;
  };
  for (let j = 0; j < halte.length; j++) {
    const platz = platzAb(halte[j], frei);
    if (platz >= 0) {
      frei = platz + 1;
      letzter = j;
      continue;
    }
    const oben = platzAb(halte[j], 0);
    if (oben < 0 || letzter < beginn) continue;
    const naht = platzAb(halte[letzter], 0);
    const teilt = naht >= 0 && naht < oben;
    stuecke.push(stueck(letzter + 1, teilt));
    beginn = teilt ? letzter : j;
    mitNaht = teilt;
    frei = oben + 1;
    letzter = j;
  }
  stuecke.push(stueck(halte.length, false));
  return stuecke;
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
    } else if (beste[(i + 1) * breite + j] === ziel) {
      // Erst den Platz auslassen, nicht den Halt: Kommt die Fahrt später noch einmal am selben Bahnhof vorbei
      // (Durchbindung zurück), gehört der erste Halt in die Zeile.
      i++;
    } else {
      j++;
    }
  }
  return ergebnis;
}
