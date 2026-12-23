import type { RohSpalte } from './zusammenfassen.js';

export interface SortierZeile {
  art: 'an' | 'ab' | 'beide';
  /** Nummer des Platzes (An-/Ab-Zeilen desselben Halts teilen sich einen). */
  platz: number;
  inSortierung: boolean;
}

const KEINE = -1;

/**
 * Topologische Spaltensortierung nach dem Verfahren des ScheduleViewer:
 * Je Spaltenpaar stimmt jede gemeinsame Zeile ab, wer früher ist. Die Mehrheit
 * ergibt eine Kante, Gleichstand entscheidet die Leitzeit (erste Zeit der Spalte).
 * Sortiert wird mit Kahn (kleinste Leitzeit zuerst); Zyklen werden an der
 * unsichersten Kante aufgetrennt.
 */
export function sortiereSpalten(zeilen: SortierZeile[], spalten: RohSpalte[]): RohSpalte[] {
  const n = spalten.length;
  if (n < 2) return [...spalten];
  const r = zeilen.length;

  // Vergleichszeit je Spalte und Zeile
  const zeitVon = (s: RohSpalte): Int32Array => {
    const werte = new Int32Array(r).fill(KEINE);
    let letzte = -1;
    for (let z = r - 1; z >= 0 && letzte < 0; z--) if (s.zeiten[z]) letzte = z;
    for (let z = 0; z < r; z++) {
      const zelle = s.zeiten[z];
      if (!zelle || !zeilen[z].inSortierung) continue;
      let wert: number | null;
      if (zeilen[z].art === 'an') wert = zelle.an;
      else if (zeilen[z].art === 'ab') wert = zelle.ab;
      else wert = z === letzte ? (zelle.an ?? zelle.ab) : (zelle.ab ?? zelle.an);
      if (wert !== null) werte[z] = wert;
    }
    return werte;
  };
  const leitzeit = (w: Int32Array, s: RohSpalte): number => {
    for (let z = 0; z < r; z++) if (w[z] !== KEINE) return w[z];
    for (const zelle of s.zeiten) if (zelle) return zelle.ab ?? zelle.an ?? Number.MAX_SAFE_INTEGER;
    return Number.MAX_SAFE_INTEGER;
  };

  const vorbereitet = spalten.map((s, i) => {
    const w = zeitVon(s);
    return { s, w, leit: leitzeit(w, s), i };
  });
  vorbereitet.sort((a, b) => a.leit - b.leit || a.i - b.i);
  const zeiten = vorbereitet.map((v) => v.w);

  // Zeilen je Platz, für den Vergleich „nur Ankunft“ gegen „nur Abfahrt“ desselben Halts
  const zeilenJePlatz = new Map<number, number[]>();
  zeilen.forEach((z, i) => {
    if (!z.inSortierung) return;
    const liste = zeilenJePlatz.get(z.platz);
    if (liste) liste.push(i);
    else zeilenJePlatz.set(z.platz, [i]);
  });
  const mehrzeilig = [...zeilenJePlatz.values()].filter((l) => l.length > 1);

  // kante[a*n+b] = 1: a steht vor b. zweifel = Stimmen der unterlegenen Seite.
  const kante = new Uint8Array(n * n);
  const zweifel = new Uint16Array(n * n);
  const eingang = new Int32Array(n);
  for (let a = 0; a < n; a++) {
    const wa = zeiten[a];
    for (let b = a + 1; b < n; b++) {
      const wb = zeiten[b];
      let vor = 0;
      let nach = 0;
      for (let z = 0; z < r; z++) {
        const ta = wa[z];
        const tb = wb[z];
        if (ta === KEINE || tb === KEINE) continue;
        if (ta < tb) vor++;
        else if (ta > tb) nach++;
      }
      for (const liste of mehrzeilig) {
        let gemeinsam = false;
        let ersteA = KEINE;
        let ersteB = KEINE;
        for (const z of liste) {
          if (wa[z] !== KEINE && wb[z] !== KEINE) gemeinsam = true;
          if (ersteA === KEINE) ersteA = wa[z];
          if (ersteB === KEINE) ersteB = wb[z];
        }
        if (gemeinsam || ersteA === KEINE || ersteB === KEINE) continue;
        if (ersteA < ersteB) vor++;
        else if (ersteA > ersteB) nach++;
      }
      if (vor === 0 && nach === 0) continue;
      // Gleichstand: a hat die frühere Leitzeit
      if (vor >= nach) {
        kante[a * n + b] = 1;
        zweifel[a * n + b] = nach;
        eingang[b]++;
      } else {
        kante[b * n + a] = 1;
        zweifel[b * n + a] = vor;
        eingang[a]++;
      }
    }
  }

  const erledigt = new Uint8Array(n);
  const reihenfolge: number[] = [];
  const nimm = (k: number) => {
    erledigt[k] = 1;
    reihenfolge.push(k);
    for (let b = 0; b < n; b++) if (kante[k * n + b]) eingang[b]--;
  };

  while (reihenfolge.length < n) {
    let naechste = -1;
    for (let k = 0; k < n; k++) {
      if (!erledigt[k] && eingang[k] === 0) {
        naechste = k;
        break;
      }
    }
    if (naechste >= 0) {
      nimm(naechste);
      continue;
    }
    // Zyklus: von einem offenen Knoten rückwärts laufen, bis sich ein Knoten wiederholt
    let start = 0;
    while (erledigt[start]) start++;
    const besuchtAn = new Map<number, number>();
    const pfad: number[] = [];
    let k = start;
    while (!besuchtAn.has(k)) {
      besuchtAn.set(k, pfad.length);
      pfad.push(k);
      let vorgaenger = -1;
      for (let a = 0; a < n; a++) {
        if (!erledigt[a] && kante[a * n + k]) {
          vorgaenger = a;
          break;
        }
      }
      k = vorgaenger;
    }
    const zyklus = pfad.slice(besuchtAn.get(k)!); // zyklus[i+1] → zyklus[i]
    let schwachVon = -1;
    let schwachNach = -1;
    let schwach = -1;
    for (let i = 0; i < zyklus.length; i++) {
      const nachKnoten = zyklus[i];
      const vonKnoten = zyklus[(i + 1) % zyklus.length];
      const wert = zweifel[vonKnoten * n + nachKnoten];
      if (wert > schwach) {
        schwach = wert;
        schwachVon = vonKnoten;
        schwachNach = nachKnoten;
      }
    }
    kante[schwachVon * n + schwachNach] = 0;
    eingang[schwachNach]--;
  }

  return reihenfolge.map((k) => vorbereitet[k].s);
}
