import { ANSCHLUSS_FENSTER, type Zelle } from '@kursbuch/shared';
import type { RohFahrt } from './zusammenfassen.js';

const TAG = 86_400;
const FENSTER = ANSCHLUSS_FENSTER * 60;

/** Eine Fahrt (oder mehrere gleiche), die als Anschluss einer Leiste in Frage kommt. */
export interface AnschlussKandidat {
  linie: string;
  linieSchluessel: string;
  /** Ein Byte (0/1) je Tag ab Feed-Beginn, passend zu `zeit`. */
  tage: Uint8Array;
  /** Sekunden an der Anschlussstation: die Abfahrt eines Abbringers, die Ankunft eines Zubringers. */
  zeit: number;
  /** Zeiten an den Zeilen der Leiste. */
  zellen: Zelle[];
  fahrten: RohFahrt[];
  /** Die Fahrt beginnt (Zubringer) bzw. endet (Abbringer) an einer Zeile der Leiste: Ihr Lauf steht dort ganz da. */
  ganz?: boolean;
}

export interface AnschlussFrage {
  richtung: 'von' | 'nach';
  /** Zeit der Spalte an der Bezugsstation: die Ankunft vor einem Abbringer, die Abfahrt nach einem Zubringer. */
  zeit: number;
  /** Gezeigte Tage, an denen die Spalte fährt. */
  tage: number[];
  /** Mindestübergang in Sekunden. */
  uebergang: number;
  /**
   * Fahrten der Spalte selbst, samt denen desselben Umlaufs davor und danach (Durchbindung), je mit ihrem
   * Kennzeichen (`RohFahrt.gleich`): Fährt eine davon die Leiste ab, ist die Spalte selbst ihr Anschluss – ohne
   * Umstieg, also ohne Mindestübergang.
   */
  ohne: Set<string>;
}

/**
 * Wählt den Anschluss einer Spalte: den frühesten Abbringer ab Ankunft plus Übergang bzw. den spätesten Zubringer
 * bis Abfahrt minus Übergang, höchstens `ANSCHLUSS_FENSTER` Minuten entfernt. Der Kandidat muss an allen Tagen
 * der Spalte fahren, damit gilt, was in der Leiste steht. `versatz`: Er fährt am Tag danach (+1) oder davor (−1),
 * von den Tagen der Spalte aus gezählt. Fährt die Spalte selbst die Leiste ab (dieselbe Fahrt oder ihre Durchbindung),
 * geht sie jedem Umstieg vor: `selbst`.
 */
export function waehleAnschluss(kandidaten: AnschlussKandidat[], f: AnschlussFrage): { kandidat: AnschlussKandidat; versatz: -1 | 0 | 1; selbst: boolean } | null {
  if (f.tage.length === 0) return null;
  let bester: { kandidat: AnschlussKandidat; versatz: -1 | 0 | 1; selbst: boolean } | null = null;
  let besterAbstand = Infinity;
  for (const k of kandidaten) {
    for (const versatz of [-1, 0, 1] as const) {
      const abstand = k.zeit + versatz * TAG - f.zeit;
      const warten = f.richtung === 'nach' ? abstand : -abstand;
      if (warten < 0 || warten > FENSTER) continue;
      if (!f.tage.every((t) => k.tage[t + versatz] === 1)) continue;
      const selbst = k.fahrten.some((x) => f.ohne.has(x.gleich) && f.tage.some((t) => x.tage[t + versatz] === 1));
      if (selbst ? bester?.selbst && warten >= besterAbstand : bester?.selbst || warten < f.uebergang || warten >= besterAbstand) continue;
      bester = { kandidat: k, versatz, selbst };
      besterAbstand = warten;
    }
  }
  return bester;
}

/** Die Zeiten des Kandidaten in der Zählung der Spalte. */
export function anschlussZellen(k: AnschlussKandidat, versatz: number): Zelle[] {
  return versatz === 0 ? k.zellen : k.zellen.map((z) => (typeof z === 'number' ? z + versatz * TAG : z));
}
