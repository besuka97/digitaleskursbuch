import type { Tabelle, TabellenSpalte } from '@kursbuch/shared';
import type { LaufendeSpalte } from './laufend';

/** Der Takt auf einem Stück der Tabelle: Zeilen `von` bis `bis`, an denen die Fahrten im selben Abstand halten. */
export interface TaktAbschnitt {
  von: number;
  bis: number;
  /** Abstand von einer Fahrt zur nächsten in Minuten, gleich welcher Linie; null, wo keine der Fahrten hält. */
  minuten: number | null;
  /** Nur bei ungleichen Abständen (etwa 7, 7 und 6 Minuten): der größte; `minuten` ist dann der kleinste. */
  bisMinuten?: number;
}

/** Platzhalter für Fahrten im Takt, die die Tabelle nicht einzeln zeigt. */
export interface TaktSpalte extends TabellenSpalte {
  takt: {
    /** So viele Fahrten stehen hinter dem Platzhalter. */
    fahrten: number;
    /** Alle Zeilen der Tabelle, lückenlos: Wo nur ein Teil der Fahrten hält, ist der Takt ein anderer. */
    abschnitte: TaktAbschnitt[];
    /** So viele Spalten vor und nach dem Platzhalter bilden die Gruppe, die sich wiederholt. */
    gruppe: number;
    /**
     * Nur bei deutlich ungleichen Abständen in der Gruppe (etwa 2, 5 und 3 Minuten): alle so viele Minuten kehrt die
     * Gruppe wieder. Die Tabelle rahmt sie dann ein und schreibt „weiter alle 10 Min. bis“; die Abschnitte nennen
     * diese Wiederkehr statt der Abstände von Fahrt zu Fahrt.
     */
    wiederkehr?: number;
  };
}

/**
 * „alle 10 Min.“ oder, bei fast gleichen Abständen, „alle 6–7 Min.“; `kurz` für Abschnitte mit wenig Platz: „6–7′“.
 * `weiter`: Der Abschnitt nennt die Wiederkehr einer eingerahmten Gruppe – „weiter alle 10 Min. bis“.
 */
export function taktText(a: TaktAbschnitt, kurz = false, weiter = false): string {
  if (a.minuten === null) return '';
  const spanne = `${a.minuten}${a.bisMinuten !== undefined ? `–${a.bisMinuten}` : ''}`;
  if (kurz) return `${spanne}′`;
  return weiter ? `weiter alle ${spanne} Min. bis` : `alle ${spanne} Min.`;
}

export const istTakt = (s: TabellenSpalte): s is TaktSpalte => (s as Partial<TaktSpalte>).takt !== undefined;

/** Längstes Muster: so viele Spalten (etwa Linien im Wechsel) wiederholen sich höchstens als Gruppe. */
const GRUPPE_HOECHSTENS = 6;
/** Ab so vielen Wiederholungen wird zusammengefasst: erste und letzte Gruppe bleiben stehen. */
const WIEDERHOLUNGEN_MINDESTENS = 4;
/** Weniger eingesparte Spalten lohnen den Platzhalter nicht. */
const VERBORGEN_MINDESTENS = 3;
const ABSTAND_HOECHSTENS = 120 * 60;
/** Bis zu diesem Unterschied gilt eine Spanne als ein Takt („alle 6–7 Min.“); darüber sagt sie nichts mehr („alle 2–5 Min.“). */
const SPANNE_HOECHSTENS = 1;

const gleich = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Sekunden, um die `b` später fährt als `a`, wenn beide Spalten sonst gleich aussehen (Linie, Laufweg, Zeichen,
 * dieselben Halte und Durchfahrten); sonst null. Nur ganze Minuten zählen. `mitZugnummer`: Die Tabelle zeigt
 * Zugnummern, verschiedene Nummern sind dann verschiedene Fahrten.
 */
function versatz(a: TabellenSpalte, b: TabellenSpalte, mitZugnummer: boolean): number | null {
  // Fortlaufend: nur Fahrten desselben Tages, und kein Platzhalter für einen Tag ohne Verkehr.
  const x = a as Partial<LaufendeSpalte>;
  const y = b as Partial<LaufendeSpalte>;
  if (x.leer || y.leer || x.datum !== y.datum || x.folgetag !== y.folgetag) return null;
  if (a.linieNr !== b.linieNr || a.linie !== b.linie || (mitZugnummer && a.zugnummer !== b.zugnummer) || (a.gattung ?? null) !== (b.gattung ?? null) || a.von !== b.von || a.nach !== b.nach) return null;
  if (a.fussnote !== b.fussnote || a.hinweis !== b.hinweis || !gleich(a.durchVon, b.durchVon) || !gleich(a.durchNach, b.durchNach)) return null;
  // Ein Flügelzug ist keine Fahrt wie die anderen; mit wem er fährt, darf sich unterscheiden.
  const fluegel = (s: TabellenSpalte) => s.fluegel?.map((f) => [f.von, f.bis]);
  if (!gleich(fluegel(a), fluegel(b))) return null;
  if (!gleich(a.zellenHinweise, b.zellenHinweise) || !gleich(a.zellenSteige, b.zellenSteige) || a.zellen.length !== b.zellen.length) return null;
  let d: number | null = null;
  for (let i = 0; i < a.zellen.length; i++) {
    const x = a.zellen[i]!;
    const y = b.zellen[i]!;
    if (typeof x === 'number' && typeof y === 'number') {
      d ??= y - x;
      if (y - x !== d) return null;
    } else if (x !== y) return null;
  }
  return d !== null && d > 0 && d <= ABSTAND_HOECHSTENS && d % 60 === 0 ? d : null;
}

/**
 * Der Takt je Zeile für eine Gruppe von Spalten, die alle `abstand` Sekunden wiederkehrt: die Abstände von einer
 * Fahrt zur nächsten, die an dieser Zeile hält – nie die Wiederkehr der Gruppe, die Angabe wäre sonst größer als die
 * Wartezeit. Fahrten zur selben Minute zählen als eine. Zeilen mit gleichem Takt bilden einen Abschnitt.
 */
function abschnitteDer(gruppe: TabellenSpalte[], abstand: number): TaktAbschnitt[] {
  const abschnitte: TaktAbschnitt[] = [];
  const zeilen = gruppe[0]!.zellen.length;
  for (let z = 0; z < zeilen; z++) {
    const zeiten = gruppe.map((s) => s.zellen[z]).filter((c): c is number => typeof c === 'number').sort((a, b) => a - b);
    let takt: Pick<TaktAbschnitt, 'minuten' | 'bisMinuten'> = { minuten: null };
    if (zeiten.length > 0) {
      const luecken = zeiten.map((t, i) => Math.round(((i + 1 < zeiten.length ? zeiten[i + 1]! : zeiten[0]! + abstand) - t) / 60)).filter((d) => d > 0);
      const von = Math.min(...luecken);
      const bis = Math.max(...luecken);
      takt = von === bis ? { minuten: von } : { minuten: von, bisMinuten: bis };
    }
    const letzter = abschnitte[abschnitte.length - 1];
    if (letzter && letzter.minuten === takt.minuten && letzter.bisMinuten === takt.bisMinuten) letzter.bis = z;
    else abschnitte.push({ von: z, bis: z, ...takt });
  }
  return abschnitte;
}

/** Statt der Abstände von Fahrt zu Fahrt die Wiederkehr der Gruppe, überall, wo eine ihrer Fahrten hält. */
function abschnitteDerWiederkehr(abschnitte: TaktAbschnitt[], minuten: number): TaktAbschnitt[] {
  const neu: TaktAbschnitt[] = [];
  for (const a of abschnitte) {
    const m = a.minuten === null ? null : minuten;
    const letzter = neu[neu.length - 1];
    if (letzter && letzter.minuten === m) letzter.bis = a.bis;
    else neu.push({ von: a.von, bis: a.bis, minuten: m });
  }
  return neu;
}

/**
 * Fasst Fahrten im Takt zusammen: Wiederholt sich eine Gruppe von Spalten (eine Linie oder mehrere im Wechsel) in
 * gleichem Abstand, bleiben ihre erste und ihre letzte Wiederholung stehen; dazwischen steht ein Platzhalter
 * („alle 10 Min.“; bei deutlich ungleichen Abständen in der Gruppe „weiter alle 10 Min. bis“). Zusammengefasst wird nur, was bis auf die Uhrzeit gleich aussieht.
 */
export function mitTakt<T extends Tabelle>(tabelle: T): T {
  const alle = tabelle.spalten;
  const mitZugnummer = tabelle.zugnummern !== false;
  const spalten: TabellenSpalte[] = [];
  for (let i = 0; i < alle.length; ) {
    let beste: { gruppe: number; wiederholungen: number; abstand: number } | null = null;
    for (let gruppe = 1; gruppe <= GRUPPE_HOECHSTENS && i + gruppe < alle.length; gruppe++) {
      const abstand = versatz(alle[i]!, alle[i + gruppe]!, mitZugnummer);
      if (abstand === null) continue;
      let k = i;
      while (k + gruppe < alle.length && versatz(alle[k]!, alle[k + gruppe]!, mitZugnummer) === abstand) k++;
      const wiederholungen = Math.floor((k - i + gruppe) / gruppe);
      const verborgen = (wiederholungen - 2) * gruppe;
      if (wiederholungen < WIEDERHOLUNGEN_MINDESTENS || verborgen < VERBORGEN_MINDESTENS) continue;
      if (!beste || verborgen > (beste.wiederholungen - 2) * beste.gruppe) beste = { gruppe, wiederholungen, abstand };
    }
    if (!beste) {
      spalten.push(alle[i++]!);
      continue;
    }
    const { gruppe, wiederholungen, abstand } = beste;
    const letzte = i + (wiederholungen - 1) * gruppe;
    const tag = alle[i] as Partial<LaufendeSpalte>;
    const abschnitte = abschnitteDer(alle.slice(i, i + gruppe), abstand);
    const ungleich = abschnitte.some((a) => a.minuten !== null && a.bisMinuten !== undefined && a.bisMinuten - a.minuten > SPANNE_HOECHSTENS);
    const wiederkehr = Math.round(abstand / 60);
    const platzhalter: TaktSpalte = {
      // Fortlaufend gehört der Platzhalter zum Tag seiner Fahrten.
      ...(tag.datum !== undefined ? { datum: tag.datum } : {}),
      ...(tag.folgetag !== undefined ? { folgetag: tag.folgetag } : {}),
      linie: '', linieNr: alle[i]!.linieNr, zugnummer: null, von: null, nach: null, durchVon: null, durchNach: null, fussnote: null, hinweis: null,
      zellen: alle[i]!.zellen.map(() => null),
      fahrten: [],
      takt: ungleich
        ? { fahrten: letzte - i - gruppe, abschnitte: abschnitteDerWiederkehr(abschnitte, wiederkehr), gruppe, wiederkehr }
        : { fahrten: letzte - i - gruppe, abschnitte, gruppe },
    };
    spalten.push(...alle.slice(i, i + gruppe), platzhalter, ...alle.slice(letzte, letzte + gruppe));
    i = letzte + gruppe;
  }
  return spalten.length === alle.length ? tabelle : { ...tabelle, spalten };
}
