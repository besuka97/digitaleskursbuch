import type { Tabelle, TabellenSpalte } from '@kursbuch/shared';
import type { LaufendeSpalte } from './laufend';

/** Eine Fahrt wechselt zwischen zwei Zeilen den Platz: von der Spalte `von` in die Spalte `nach`. */
export interface Platzwechsel {
  von: number;
  nach: number;
  /** Index der Linie der Fahrt in `Tabelle.linien`. */
  linieNr: number;
}

export interface MitUeberholungen<T extends Tabelle> {
  /** Die Tabelle, in der jede Spalte ein Platz ist: Unterhalb einer Überholung stehen dort die Zeiten der anderen Fahrt. */
  tabelle: T;
  /** Je Zeile die Platzwechsel unmittelbar über ihr; Zeilen ohne Wechsel fehlen. */
  wechsel: Map<number, Platzwechsel[]>;
  /** Je Zeile und Platz die Spalte der ursprünglichen Tabelle, deren Fahrt dort steht; null ohne Überholung. */
  quellen: number[][] | null;
}

/** Fahrten verschiedener Tage der fortlaufenden Ansicht tauschen nicht: Jede Spalte bleibt in ihrem Tag. */
function gleicherTag(a: TabellenSpalte, b: TabellenSpalte): boolean {
  const x = a as LaufendeSpalte;
  const y = b as LaufendeSpalte;
  return !x.leer && !y.leer && x.datum === y.datum && x.folgetag === y.folgetag;
}

/**
 * Dieselbe Fahrt in zwei Spalten: An mehreren Tagen zusammengefasst (Mo–Fr) steht ein Zug je Tagesvariante in einer
 * eigenen Spalte. Die Varianten fahren nie am selben Tag und können sich nicht überholen.
 */
function gleicheFahrt(a: TabellenSpalte, b: TabellenSpalte): boolean {
  if (a.zugnummer !== null && a.zugnummer === b.zugnummer && a.linie === b.linie) return true;
  return a.fahrten.some((f) => b.fahrten.some((g) => g.id === f.id));
}

const MINDESTENS = 30;
const OHNE_FAHRT = 120;

/**
 * Zeiten für die Reihenfolge: Wo eine Fahrt durchfährt (oder ohne Zeitangabe hält), steht die Zeit, zu der sie dort
 * etwa vorbeikommt – wie im Bildfahrplan auf der geraden Linie zwischen ihren Halten davor und danach. Der Weg
 * zwischen zwei Zeilen zählt dabei mit der mittleren Fahrzeit aller Fahrten; An und Ab desselben Halts liegen am
 * selben Ort.
 */
export function geschaetzteZeiten(tabelle: Tabelle): (number | null)[][] {
  const zeilen = tabelle.zeilen;
  const weg = zeilen.slice(1).map((z, i) => {
    if (z.name === zeilen[i]!.name) return 0;
    const dauern: number[] = [];
    for (const s of tabelle.spalten) {
      const a = s.zellen[i];
      const b = s.zellen[i + 1];
      if (typeof a === 'number' && typeof b === 'number' && b >= a) dauern.push(b - a);
    }
    if (dauern.length === 0) return OHNE_FAHRT;
    dauern.sort((x, y) => x - y);
    return Math.max(MINDESTENS, dauern[dauern.length >> 1]!);
  });
  return tabelle.spalten.map((s) => {
    const zeiten: (number | null)[] = s.zellen.map((c) => (typeof c === 'number' ? c : null));
    let davor = -1;
    for (let z = 0; z < zeiten.length; z++) {
      if (typeof s.zellen[z] !== 'number') continue;
      if (davor >= 0 && z - davor > 1) {
        // Lage jeder Zeile zwischen den beiden Halten; Zeilen, die die Fahrt nicht berührt, zählen nicht mit.
        const lage = [0];
        for (let i = davor + 1; i <= z; i++) lage.push(lage[lage.length - 1]! + (s.zellen[i] === null ? 0 : weg[i - 1]!));
        const ganz = lage[lage.length - 1]!;
        const von = zeiten[davor]!;
        for (let i = davor + 1; i < z; i++) {
          if (s.zellen[i] !== null) zeiten[i] = ganz > 0 ? von + ((zeiten[z]! - von) * lage[i - davor]!) / ganz : von;
        }
      }
      davor = z;
    }
    return zeiten;
  });
}

/**
 * Überholungen sichtbar machen, wie im Kursbuch üblich: Wo eine Fahrt eine andere überholt, tauschen die beiden von
 * dort an die Spalten, sodass die Zeiten jeder Zeile wieder von links nach rechts aufsteigen. Der Kopf einer Spalte
 * (Linie, Zugnummer, „kommt von“) gilt für die Fahrt, die oben in ihr steht, „weiter nach“ für die unten.
 *
 * Als Überholung zählt nur ein Wechsel der Reihenfolge: Zwei Nachbarn tauschen in einer Zeile, wenn dort die linke
 * Fahrt später ist als die rechte und es an der letzten Zeile davor, an der beide eine Zeit haben, umgekehrt war.
 * Durchfahrten zählen mit ihrer geschätzten Zeit (`geschaetzteZeiten`): So liegt der Tausch an dem Halt, an dem die
 * langsamere Fahrt wartet, und nicht erst am nächsten gemeinsamen Halt.
 * Fahrten, die schon von Anfang an „falsch herum“ stehen (etwa von verschiedenen Ästen), bleiben, wo sie sind.
 */
export function mitUeberholungen<T extends Tabelle>(tabelle: T): MitUeberholungen<T> {
  const spalten = tabelle.spalten;
  const zeilen = tabelle.zeilen.length;
  const wechsel = new Map<number, Platzwechsel[]>();
  /** Welche Spalte der Tabelle auf welchem Platz steht. */
  let ordnung = spalten.map((_, i) => i);
  const jeZeile: number[][] = [];
  const zeiten = geschaetzteZeiten(tabelle);
  const zeit = (spalte: number, zeile: number) => zeiten[spalte]![zeile]!;

  const echt = (spalte: number, zeile: number) => spalten[spalte]!.zellen[zeile];
  /**
   * Hat `rechts` die Fahrt `links` wirklich überholt? An der letzten Zeile vor `zeile`, an der beide eine Zeit
   * tragen, war `links` nicht später, an der nächsten ab `zeile` ist sie später. Geschätzte Zeiten bestimmen nur,
   * wo der Tausch liegt: Zwei Fahrten, die fast gleichauf fahren, kreuzen sonst allein durch die Schätzung.
   */
  const ueberholt = (links: number, rechts: number, zeile: number): boolean => {
    let davor = false;
    for (let z = zeile - 1; z >= 0; z--) {
      const a = echt(links, z);
      const b = echt(rechts, z);
      if (typeof a === 'number' && typeof b === 'number') {
        davor = a <= b;
        break;
      }
    }
    if (!davor) return false;
    for (let z = zeile; z < zeilen; z++) {
      const a = echt(links, z);
      const b = echt(rechts, z);
      if (typeof a === 'number' && typeof b === 'number') return a > b;
    }
    return false;
  };

  for (let z = 0; z < zeilen; z++) {
    if (z > 0) {
      // Die Plätze der Fahrten mit einer Zeit in dieser Zeile; alle anderen behalten ihren Platz.
      const plaetze = ordnung.map((_, p) => p).filter((p) => typeof zeit(ordnung[p]!, z) === 'number');
      let neu: number[] | null = null;
      for (let lauf = 0, getauscht = true; getauscht && lauf < plaetze.length; lauf++) {
        getauscht = false;
        for (let i = 0; i + 1 < plaetze.length; i++) {
          const jetzt: number[] = neu ?? ordnung;
          const links = jetzt[plaetze[i]!]!;
          const rechts = jetzt[plaetze[i + 1]!]!;
          if ((zeit(links, z) as number) <= (zeit(rechts, z) as number)) continue;
          if (!gleicherTag(spalten[links]!, spalten[rechts]!) || gleicheFahrt(spalten[links]!, spalten[rechts]!) || !ueberholt(links, rechts, z)) continue;
          neu ??= [...ordnung];
          neu[plaetze[i]!] = rechts;
          neu[plaetze[i + 1]!] = links;
          getauscht = true;
        }
      }
      if (neu) {
        const platzDavor = new Map(ordnung.map((s, p) => [s, p]));
        const liste: Platzwechsel[] = [];
        neu.forEach((s, p) => {
          const von = platzDavor.get(s)!;
          if (von !== p) liste.push({ von, nach: p, linieNr: spalten[s]!.linieNr });
        });
        wechsel.set(z, liste);
        ordnung = neu;
      }
    }
    jeZeile.push(ordnung);
  }
  if (wechsel.size === 0) return { tabelle, wechsel, quellen: null };

  const unten = jeZeile[zeilen - 1]!;
  const neueSpalten = spalten.map((kopf, p): TabellenSpalte => {
    const quelle = (z: number) => spalten[jeZeile[z]![p]!]!;
    const beteiligt = [...new Set(jeZeile.map((o) => o[p]!))].map((s) => spalten[s]!);
    if (beteiligt.length === 1) return kopf;
    const letzte = spalten[unten[p]!]!;
    return {
      ...kopf,
      nach: letzte.nach,
      durchNach: letzte.durchNach,
      zellen: kopf.zellen.map((_, z) => quelle(z).zellen[z]!),
      ...(beteiligt.some((s) => s.zellenHinweise) ? { zellenHinweise: kopf.zellen.map((_, z) => quelle(z).zellenHinweise?.[z] ?? null) } : {}),
      ...(beteiligt.some((s) => s.zellenSteige) ? { zellenSteige: kopf.zellen.map((_, z) => quelle(z).zellenSteige?.[z] ?? null) } : {}),
      ...(beteiligt.some((s) => s.zellenFluegel) ? { zellenFluegel: kopf.zellen.map((_, z) => quelle(z).zellenFluegel?.[z] ?? false) } : {}),
      ...(beteiligt.some((s) => s.zellenLinie) ? { zellenLinie: kopf.zellen.map((_, z) => quelle(z).zellenLinie?.[z] ?? (typeof quelle(z).zellen[z] === 'number' ? quelle(z).linieNr : null)) } : {}),
      ...(beteiligt.some((s) => s.zellenGegenzeit) ? { zellenGegenzeit: kopf.zellen.map((_, z) => quelle(z).zellenGegenzeit?.[z] ?? null) } : {}),
      // Der Anschluss einer Leiste gehört zur Fahrt, die in der Zeile ihrer Bezugsstation steht.
      ...(tabelle.leisten && beteiligt.some((s) => s.leisten) ? { leisten: tabelle.leisten.map((l, i) => quelle(l.zeile).leisten?.[i] ?? null) } : {}),
    };
  });
  return { tabelle: { ...tabelle, spalten: neueSpalten }, wechsel, quellen: jeZeile };
}

/** Zusammenhängende Gruppen von Plätzen, über die sich die Bahnen einer Zeile kreuzen: je `[erster, letzter]`. */
export function wechselGruppen(liste: Platzwechsel[]): [number, number][] {
  const bereiche = liste.map((w): [number, number] => [Math.min(w.von, w.nach), Math.max(w.von, w.nach)]).sort((a, b) => a[0] - b[0]);
  const gruppen: [number, number][] = [];
  for (const b of bereiche) {
    const letzte = gruppen[gruppen.length - 1];
    if (letzte && b[0] <= letzte[1]) letzte[1] = Math.max(letzte[1], b[1]);
    else gruppen.push([b[0], b[1]]);
  }
  return gruppen;
}
