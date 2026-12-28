import type { Tabelle, TabellenLinie, TabellenSpalte, TabellenZeile } from '@kursbuch/shared';
import type { LaufendeSpalte } from './laufend';

/** Ein Halt der Achse des Bildfahrplans: aufeinanderfolgende Zeilen gleichen Namens der gezeigten Tabelle. */
export interface Halt {
  name: string;
  zeilen: number[];
  /** Breite und Länge in Grad, soweit bekannt. */
  lage?: [number, number];
}

/**
 * Ankunft und Abfahrt desselben Halts stehen in der Tabelle untereinander und sind im Bild ein Halt.
 * `nur`: nur diese Zeilen (aufsteigend) zählen, etwa die, an denen eine Fahrt hält.
 */
export function halteAus(zeilen: TabellenZeile[], nur?: number[]): Halt[] {
  const halte: Halt[] = [];
  for (const i of nur ?? zeilen.keys()) {
    const z = zeilen[i]!;
    const letzter = halte[halte.length - 1];
    if (letzter && letzter.name === z.name) letzter.zeilen.push(i);
    else halte.push({ name: z.name, zeilen: [i], ...(z.lage ? { lage: z.lage } : {}) });
  }
  return halte;
}

/** Je Zeile der gezeigten Tabelle der Index ihres Halts. */
export function zeilenZuHalt(halte: Halt[], anzahlZeilen: number): number[] {
  const zu = new Array<number>(anzahlZeilen).fill(-1);
  halte.forEach((h, hi) => h.zeilen.forEach((z) => (zu[z] = hi)));
  return zu;
}

/**
 * Je Zeile der Gegenrichtung der Index ihres Halts oder -1. Zugeordnet wird über den Namen, in umgekehrter
 * Reihenfolge und ohne Überkreuzen: die längste gemeinsame Folge der Namen. Zeilen ohne Gegenstück fallen weg.
 */
export function ordneGegen(halte: Halt[], gegenZeilen: TabellenZeile[], nur?: number[]): number[] {
  // Rückwärts gelesen läuft die Gegenrichtung wie die Achse.
  const gegen = halteAus(gegenZeilen, nur).reverse();
  const n = halte.length;
  const m = gegen.length;
  // laenge[i][j]: längste gemeinsame Folge von halte[i..] und gegen[j..].
  const laenge = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      laenge[i]![j] = halte[i]!.name === gegen[j]!.name ? laenge[i + 1]![j + 1]! + 1 : Math.max(laenge[i + 1]![j]!, laenge[i]![j + 1]!);
    }
  }
  const zu = new Array<number>(gegenZeilen.length).fill(-1);
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (halte[i]!.name === gegen[j]!.name) {
      for (const z of gegen[j]!.zeilen) zu[z] = i;
      i++;
      j++;
    } else if (laenge[i + 1]![j]! >= laenge[i]![j + 1]!) i++;
    else j++;
  }
  return zu;
}

/**
 * Zuordnung der Gegenrichtung je Fahrt: Steht ein Bahnhof mehrmals in den Tabellen (Äste über verschiedene Strecken,
 * Schleifen), entscheidet erst der Laufweg der Fahrt, welcher Halt der Achse gemeint ist. Zugeordnet werden deshalb
 * nur die Zeilen, an denen die Fahrt hält. Fahrten mit denselben Haltezeilen teilen sich das Ergebnis.
 */
export function gegenJeFahrt(halte: Halt[], gegenZeilen: TabellenZeile[]): (spalte: TabellenSpalte) => number[] {
  const gemerkt = new Map<string, number[]>();
  return (spalte) => {
    const nur: number[] = [];
    spalte.zellen.forEach((z, i) => typeof z === 'number' && nur.push(i));
    const k = nur.join(',');
    let zu = gemerkt.get(k);
    if (!zu) gemerkt.set(k, (zu = ordneGegen(halte, gegenZeilen, nur)));
    return zu;
  };
}

export interface Punkt {
  halt: number;
  /** Sekunden seit 0 Uhr des Bezugstags. */
  zeit: number;
}

export interface Fahrtlinie {
  spalte: TabellenSpalte;
  richtung: 'hin' | 'gegen';
  linie: TabellenLinie;
  punkte: Punkt[];
  /** Fährt nicht an allen gewählten Tagen (Spalte mit Fußnote). */
  gestrichelt: boolean;
  /**
   * Durchbindung über mehrere Linien: je Linie ein Abschnitt der `punkte`, in Fahrtrichtung. Jeder Abschnitt beginnt
   * mit dem letzten Punkt des vorigen, damit der Linienzug nicht abreißt. Fehlt bei Fahrten einer einzigen Linie.
   */
  teile?: { linie: TabellenLinie; punkte: Punkt[] }[];
}

/**
 * Start und Ziel einer Fahrt außerhalb der Tabelle, für den Tipp im Bild: „von A · weiter nach B“; null, wenn die
 * Fahrt ganz in der Tabelle liegt. Bei einer Durchbindung als andere Linie steht diese dabei.
 */
export function laufAusserhalb(s: TabellenSpalte): string | null {
  const als = (linie: string) => (linie !== '' && linie !== s.linie ? ` als ${linie}` : '');
  const von = s.durchVon ? (s.durchVon.ort !== null ? `von ${s.durchVon.ort}${als(s.durchVon.linie)}` : null) : s.von ? `von ${s.von}` : null;
  const nach = s.durchNach ? (s.durchNach.ort !== null ? `weiter${als(s.durchNach.linie)} nach ${s.durchNach.ort}` : null) : s.nach ? `weiter nach ${s.nach}` : null;
  return [von, nach].filter((t) => t !== null).join(' · ') || null;
}

const TAG = 86_400;

function tagNr(iso: string): number {
  return Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86_400_000;
}

/** Tage von `von` bis `bis` (JJJJ-MM-TT). */
export function tageZwischen(von: string, bis: string): number {
  return Math.round(tagNr(bis) - tagNr(von));
}

/**
 * Je Spalte ein Linienzug durch ihre Zellen mit Zeit, je Halt mit Ankunft und Abfahrt, wo sie sich unterscheiden;
 * Durchfahrten und Halte ohne Zeit haben keinen Punkt.
 * `zuHalt`: je Zeile der Halt der Achse oder -1, für alle Spalten gleich oder je Spalte (`gegenJeFahrt`). `bezug`: der erste Tag der Zeitachse; null bei einzelner Auswahl,
 * dann zählt jede Spalte als Tag 0. Fahrten, die weniger als zwei Halte der Achse berühren, entfallen.
 */
export function fahrtlinien(tabelle: Tabelle, zuHalt: number[] | ((spalte: TabellenSpalte) => number[]), richtung: 'hin' | 'gegen', bezug: string | null): Fahrtlinie[] {
  const linien: Fahrtlinie[] = [];
  for (const spalte of tabelle.spalten) {
    const s = spalte as LaufendeSpalte;
    if (s.leer) continue;
    // Eine Folgetag-Spalte steht im Block des Tages davor; ihre Zeiten zählen dort schon ab 24 Uhr.
    const versatz = bezug !== null && s.datum ? tageZwischen(bezug, s.datum) * TAG : 0;
    const zu = typeof zuHalt === 'function' ? zuHalt(spalte) : zuHalt;
    const punkte: Punkt[] = [];
    /** Je Punkt die Linie (Index in `tabelle.linien`), unter der die Fahrt dort fährt. */
    const linieJePunkt: number[] = [];
    // Zeiten je Halt: Zellen desselben Halts (Ankunfts- und Abfahrtszeile) samt der Zeit, die die Tabelle nicht zeigt.
    // So hat ein Halt mit Aufenthalt zwei Punkte, auch wenn nur seine Abfahrt in der Tabelle steht.
    let halt = -1;
    let zeiten: number[] = [];
    /** Linie je Zeit des Halts: Bei gleicher Zeit gilt die der früheren Zeile. */
    let linieDerZeit = new Map<number, number>();
    const schliesse = () => {
      for (const zeit of [...new Set(zeiten)].sort((a, b) => a - b)) {
        punkte.push({ halt, zeit: versatz + zeit });
        linieJePunkt.push(linieDerZeit.get(zeit) ?? spalte.linieNr);
      }
      zeiten = [];
      linieDerZeit = new Map();
    };
    spalte.zellen.forEach((z, zi) => {
      const h = zu[zi] ?? -1;
      if (typeof z !== 'number' || h < 0) return;
      if (h !== halt) schliesse();
      halt = h;
      const linieNr = spalte.zellenLinie?.[zi] ?? spalte.linieNr;
      zeiten.push(z);
      if (!linieDerZeit.has(z)) linieDerZeit.set(z, linieNr);
      const gegen = spalte.zellenGegenzeit?.[zi];
      if (typeof gegen === 'number') {
        zeiten.push(gegen);
        if (!linieDerZeit.has(gegen)) linieDerZeit.set(gegen, linieNr);
      }
    });
    schliesse();
    if (new Set(punkte.map((p) => p.halt)).size < 2) continue;
    let teile: Fahrtlinie['teile'];
    if (spalte.zellenLinie && new Set(linieJePunkt).size > 1) {
      teile = [];
      punkte.forEach((p, i) => {
        if (i === 0 || linieJePunkt[i] !== linieJePunkt[i - 1]) teile!.push({ linie: tabelle.linien[linieJePunkt[i]!] ?? tabelle.linien[spalte.linieNr]!, punkte: i === 0 ? [p] : [punkte[i - 1]!, p] });
        else teile![teile!.length - 1]!.punkte.push(p);
      });
    }
    linien.push({ spalte, richtung, linie: tabelle.linien[spalte.linieNr]!, punkte, gestrichelt: spalte.fussnote !== null, ...(teile ? { teile } : {}) });
  }
  return linien;
}

/** Abstände, die über das Nachladen hinweg feststehen: je Haltepaar und der Ersatzwert für Paare ohne Fahrt. */
export interface FesteAbstaende {
  paare: Map<string, number>;
  median: number;
}

function median(werte: number[]): number {
  const s = [...werte].sort((a, b) => a - b);
  const mitte = s.length >> 1;
  return s.length % 2 ? s[mitte]! : (s[mitte - 1]! + s[mitte]!) / 2;
}

const paar = (a: Halt, b: Halt) => `${a.name}\u0000${b.name}`;
/** Kürzer zählt keine Fahrzeit: Sonst lägen zwei Halte aufeinander. */
const MINDESTENS = 30;
/** Abstand, wenn keine Fahrt zwei benachbarte Halte verbindet. */
const OHNE_FAHRT = 120;

/** Luftlinie zweier Orte in Kilometern (Großkreis). */
export function luftlinie([lat1, lon1]: [number, number], [lat2, lon2]: [number, number]): number {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lon2 - lon1) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

/**
 * Abstand je benachbartem Haltepaar in Kilometern: die Luftlinie zwischen den beiden Stationen. Kennt der Fahrplan
 * die Lage einer Station nicht, steht dafür die mittlere Fahrzeit (Median) der Fahrten, die an beiden nacheinander
 * halten, umgerechnet mit dem üblichen Tempo der übrigen Paare; ohne solche Fahrt der Median aller Abstände. Hat
 * kein Paar eine Lage, sind die Werte die Fahrzeiten in Sekunden – es zählt nur ihr Verhältnis. Mit `fest` gelten
 * dessen Werte; Paare, die es nicht kennt, bekommen `fest.median`.
 */
export function abstaende(halte: Halt[], linien: Fahrtlinie[], fest?: FesteAbstaende): { werte: number[]; fest: FesteAbstaende } {
  const paare = halte.slice(0, -1).map((h, i) => paar(h, halte[i + 1]!));
  if (fest) return { werte: paare.map((p) => fest.paare.get(p) ?? fest.median), fest };
  const zeiten: number[][] = paare.map(() => []);
  for (const l of linien) {
    for (let i = 1; i < l.punkte.length; i++) {
      const a = l.punkte[i - 1]!;
      const b = l.punkte[i]!;
      if (Math.abs(a.halt - b.halt) !== 1) continue;
      zeiten[Math.min(a.halt, b.halt)]!.push(Math.max(MINDESTENS, Math.abs(b.zeit - a.zeit)));
    }
  }
  const fahrzeit = zeiten.map((z) => (z.length > 0 ? median(z) : null));
  const km = paare.map((_, i) => {
    const a = halte[i]!.lage;
    const b = halte[i + 1]!.lage;
    return a && b ? luftlinie(a, b) : null;
  });
  // Kilometer je Sekunde aus den Paaren, die beides haben: So fügt sich ein Paar ohne Lage maßstäblich ein.
  const tempi = km.flatMap((k, i) => (k !== null && k > 0 && fahrzeit[i] !== null ? [k / fahrzeit[i]!] : []));
  const mitLage = km.some((k) => k !== null);
  const tempo = !mitLage ? 1 : tempi.length > 0 ? median(tempi) : null;
  const roh = km.map((k, i) => k ?? (tempo !== null && fahrzeit[i] !== null ? fahrzeit[i]! * tempo : null));
  const bekannt = roh.filter((w): w is number => w !== null);
  const ersatz = bekannt.length > 0 ? median(bekannt) : OHNE_FAHRT;
  const werte = roh.map((w) => w ?? ersatz);
  return { werte, fest: { paare: new Map(paare.map((p, i) => [p, werte[i]!])), median: ersatz } };
}

/** Lage jedes Halts in Pixeln längs der Halteachse: Anteil an `laenge`, aber je Paar mindestens `mindest`. */
export function haltLagen(werte: number[], laenge: number, mindest: number): number[] {
  const summe = werte.reduce((a, b) => a + b, 0) || 1;
  const lagen = [0];
  for (const w of werte) lagen.push(lagen[lagen.length - 1]! + Math.max(mindest, (w / summe) * laenge));
  return lagen;
}
