import { useSyncExternalStore } from 'react';

/** Einstieg oder Ausstieg: Halt, Uhrzeit in Sekunden seit Mitternacht des Betriebstags (ab 86 400 am Folgetag), Steig. */
export interface Planhalt {
  name: string;
  zeit: number;
  steig: string | null;
  /** Kennungen der Bahnhöfe des Halts, für seine Abfahrtstafel. */
  bahnhoefe: string[];
}

/** Eine Mitfahrt in einem Zug: Momentaufnahme aus der Tabelle, in der sie gewählt wurde. */
export interface Abschnitt {
  linie: string;
  zugnummer: string | null;
  /** Kennungen für `GET /api/fahrt`; mehrere, wenn hinter der Spalte mehrere Fahrten stehen. */
  fahrten: string[];
  /** Betriebstag (JJJJ-MM-TT); null, wenn die Tabelle mehrere Tage zusammenfasst (etwa Mo–Fr). */
  datum: string | null;
  von: Planhalt;
  nach: Planhalt;
}

const SCHLUESSEL = 'kursbuch.reiseplan';
const LEER: Abschnitt[] = [];
const TAG = 86400;

/** Tage seit 1970 – nur zum Vergleichen. */
const tagNr = (datum: string) => Math.round(Date.parse(`${datum}T00:00:00Z`) / (TAG * 1000));

/** Zeitpunkt für die Reihenfolge: mit Datum durchlaufend über die Tage, sonst nur die Uhrzeit. */
const punkt = (a: Abschnitt, halt: Planhalt) => (a.datum === null ? halt.zeit : tagNr(a.datum) * TAG + halt.zeit);

/** Abschnitte mit Datum nach Tag und Zeit, danach die ohne Datum nach Uhrzeit. */
export function geordnet(plan: Abschnitt[]): Abschnitt[] {
  return [...plan].sort((a, b) => Number(a.datum === null) - Number(b.datum === null) || punkt(a, a.von) - punkt(b, b.von));
}

/**
 * Sekunden zwischen Ankunft mit `a` und Abfahrt mit `b`; negativ, wenn `b` schon weg ist. Null, wenn sich die beiden
 * nicht vergleichen lassen (nur einer trägt ein Datum).
 */
export function umstieg(a: Abschnitt, b: Abschnitt): number | null {
  if ((a.datum === null) !== (b.datum === null)) return null;
  return punkt(b, b.von) - punkt(a, a.nach);
}

const gleich = (a: Abschnitt, b: Abschnitt) =>
  a.datum === b.datum && a.fahrten.join() === b.fahrten.join() && a.von.name === b.von.name && a.von.zeit === b.von.zeit && a.nach.name === b.nach.name && a.nach.zeit === b.nach.zeit;

let roh: string | null = null;
let plan: Abschnitt[] = LEER;
const hoerer = new Set<() => void>();

function lies(): Abschnitt[] {
  let jetzt: string | null = null;
  try {
    jetzt = localStorage.getItem(SCHLUESSEL);
  } catch {
    // Ohne Speicher bleibt der Plan, solange die Seite offen ist.
    return plan;
  }
  if (jetzt === roh) return plan;
  roh = jetzt;
  try {
    const wert: unknown = jetzt ? JSON.parse(jetzt) : [];
    plan = Array.isArray(wert) && wert.length > 0 ? (wert as Abschnitt[]) : LEER;
  } catch {
    plan = LEER;
  }
  return plan;
}

function setze(neu: Abschnitt[]): void {
  plan = neu.length > 0 ? neu : LEER;
  roh = neu.length > 0 ? JSON.stringify(neu) : null;
  try {
    if (roh === null) localStorage.removeItem(SCHLUESSEL);
    else localStorage.setItem(SCHLUESSEL, roh);
  } catch {
    // siehe lies()
  }
  for (const h of hoerer) h();
}

function abonniere(h: () => void): () => void {
  hoerer.add(h);
  // Ein anderes Fenster hat den Plan geändert.
  window.addEventListener('storage', h);
  return () => {
    hoerer.delete(h);
    window.removeEventListener('storage', h);
  };
}

/** Nimmt die Mitfahrt in den Plan auf; dieselbe ein zweites Mal ändert nichts. */
export function merkeAbschnitt(a: Abschnitt): void {
  const bisher = lies();
  if (!bisher.some((b) => gleich(a, b))) setze(geordnet([...bisher, a]));
}

export function entferneAbschnitt(a: Abschnitt): void {
  setze(lies().filter((b) => b !== a && !gleich(a, b)));
}

export function leereReiseplan(): void {
  setze([]);
}

/** Der Reiseplan, geordnet; bleibt im Browser gespeichert und gilt für alle Seiten. */
export function useReiseplan(): Abschnitt[] {
  return useSyncExternalStore(abonniere, lies, () => LEER);
}
