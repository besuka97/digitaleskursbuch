import { type KartenScheibe, KARTEN_LINIENSICHT, KARTEN_SCHEIBEN, KARTEN_STATIONEN_SPAETER, KARTEN_ZOOM, VERKEHRSMITTEL, type KartenAusschnitt, type KartenLinie, type VerkehrsmittelId } from '@kursbuch/shared';
import type { Db } from '../gtfs/db.js';
import { tagIndex, wochentag } from '../kalender/datum.js';
import { lageInFolge } from '../vorlagen/generator.js';
import type { VorlagenEintrag } from '../vorlagen/verzeichnis.js';

/** Eine Linientabelle als Fahrweg: ihre Routen und die Folge ihrer Zeilen. */
export type Linientabelle = Pick<VorlagenEintrag, 'routen' | 'halte' | 'nebenhalte'>;

/** Eine Linie des Netzes, noch ohne die Angaben aus dem Vorlagenverzeichnis (Farbe der Sammlung, Tabelle). */
export interface NetzLinie extends Omit<KartenLinie, 'tabelle'> {
  routen: string[];
}

export interface Rohausschnitt extends Omit<KartenAusschnitt, 'linien'> {
  linien: NetzLinie[];
}

export interface Kartennetz {
  /**
   * Wo die Karte beginnt: [West, Süd, Ost, Nord] um die Mitte des Netzes; null ohne Strecken. Je ein Zwanzigstel
   * der Stationen bleibt an jedem Rand außen vor, damit ein kleiner ferner Bestand den Blick nicht auf die halbe Welt weitet.
   */
  rahmen: [number, number, number, number] | null;
  /** Strecken, die das Rechteck berühren, mit den Linien, die bei dieser Zoomstufe zu sehen sind. */
  /** `immer`: Diese Linie gehört auch dann dazu, wenn ihr Verkehrsmittel bei der Zoomstufe noch nicht erscheint, samt ihren Stationen. */
  /**
   * `ab`: eigene Zoomstufen je Verkehrsmittel statt `KARTEN_ZOOM` (nicht genannte gelten wie dort); eine Stufe über
   * jeder Zoomstufe schaltet das Verkehrsmittel ab.
   */
  ausschnitt(west: number, sued: number, ost: number, nord: number, zoom: number, immer?: number, ab?: Partial<Record<VerkehrsmittelId, number>>): Rohausschnitt;
  /**
   * Der Weg über die genannten Stationen, von einer zur nächsten je der günstigste durch das Netz, mit den Linien
   * am Weg. Eine unbekannte Station oder zwei, zwischen denen nichts fährt, ergeben `fehlt` mit ihren Namen.
   */
  weg(ueber: string[]): { stationen: Rohausschnitt['stationen']; linien: NetzLinie[] } | { fehlt: [string, string] };
}

/** Das gebaute Netz in flachen Feldern: so liegt es im Speicher und in der Ablage (`netzAblage.ts`). */
export interface Netzdaten {
  rahmen: Kartennetz['rahmen'];
  linien: (NetzLinie & { zoom: number })[];
  /** Je Station Kennung, Name und Ort. */
  ids: string[];
  namen: string[];
  lon: Float64Array;
  lat: Float64Array;
  /** Je Strecke die beiden Stationen (`von` die westlichere) und die Zoomstufe, ab der sie erscheint; nach dieser geordnet. */
  von: Int32Array;
  nach: Int32Array;
  abZoom: Uint8Array;
  /** Die Linien der Strecke i stehen in `linienFeld` von `beginn[i]` bis vor `beginn[i + 1]`, dazu ihre Zeiten. */
  beginn: Uint32Array;
  linienFeld: Int32Array;
  zeitenFeld: Uint16Array;
  seltenFeld: Uint16Array;
  /** Ab welcher Zoomstufe die Station erscheint; 255: an keiner Strecke. */
  stationAb: Uint8Array;
}

const NAMEN = new Intl.Collator('de', { numeric: true });
const RANG = new Map(VERKEHRSMITTEL.map((v, i) => [v.id, i]));
/** So oft gibt der Aufbau zwischendurch die Kontrolle ab, damit der Server derweil andere Anfragen beantwortet. */
const LAUFWEGE_JE_SCHRITT = 5000;

const runde = (grad: number): number => Math.round(grad * 1e5) / 1e5;

/** Der Fahrweg einer Linie nach einer ihrer Tabellen: die Zeilen als Stationen und die befahrenen Sprünge zwischen ihnen. */
interface Fahrweg {
  /** Je Zeile die Station (Bahnhofskennung). */
  zeilen: string[];
  /** Stationen, die in einer Zeile neben ihrer ersten stehen, mit dieser ersten. */
  ersatz: Map<string, string> | null;
  /** Je Station ihre Zeile; -1, wenn sie in mehreren steht (Schleife, Ring). */
  zeileVon: Map<string, number>;
  /** Sprünge von Zeile zu Zeile, die ein Laufweg macht, als `von * zeilen.length + nach` mit von < nach, je mit der Zahl der Fahrten. */
  spruenge: Map<number, Float32Array>;
}

/**
 * Fahrten eines Abschnitts: an Stelle 0 alle, an Stelle i + 1 die eines üblichen Tages in der
 * Zeitscheibe `KARTEN_SCHEIBEN[i]` (anteilig, wenn eine Fahrt nicht an jedem Tag der Scheibe verkehrt).
 */
const WERTE = 1 + KARTEN_SCHEIBEN.length;
/**
 * Die Zahlen einer Linie auf einem Abschnitt: alle Fahrten, je Scheibe die Fahrten je Tag (bis `WERTE`) und dahinter
 * je Scheibe der Anteil der Tage, an denen sie dort fährt.
 */
const LAENGE = WERTE + KARTEN_SCHEIBEN.length;
/** Fahrten summieren sich; beim Anteil der Tage gilt der größte: Zwei Fahrten in derselben Nacht sind eine Nacht. */
const zaehleDazu = (ziel: Float32Array, dazu: Float32Array): void => {
  for (let i = 0; i < ziel.length; i++) {
    if (i < WERTE) ziel[i]! += dazu[i]!;
    else if (dazu[i]! > ziel[i]!) ziel[i] = dazu[i]!;
  }
};

/**
 * Je Laufweg und Abschnitt die Fahrten in den Zeitscheiben, als Mittel je Tag dieser Art (Mo–Fr 6–9: Fahrten je
 * Werktag). Gemittelt wird von der laufenden Woche bis zum letzten Tag, an dem die Linie in ihrem Feed noch fährt:
 * Fahrpläne sind oft in Zeiträume geteilt (bis zur Baustelle, danach), und kaum ein Dienst reicht bis zum Feedende.
 * Die Dienste der Zeiträume ergänzen sich im Mittel zu einer Fahrt; eine Fahrt nur freitags zählt ein Fünftel.
 * Daneben steht der Anteil der Tage, an denen überhaupt eine Fahrt des Laufwegs dort liegt: Drei Fahrten in den
 * Nächten vor Feiertagen sind viele Fahrten, aber wenige Nächte.
 *
 * Wann eine Fahrt auf einem Abschnitt ist, wird geschätzt: Die Zeit zwischen erster Abfahrt und letzter Ankunft
 * verteilt sich gleichmäßig auf die Halte des Laufwegs. Die Fahrt zählt auf dem Abschnitt in der Scheibe, in die
 * dessen Mitte fällt: ein Fernzug von 8 bis 14 Uhr also vorn in 6–9 und hinten in 12–17. Maßgeblich ist der
 * Kalendertag; Zeiten nach 2 Uhr des Folgetags gehören zu dessen Nacht, die davor noch zum Abend des Betriebstags.
 */
function fahrtenJeScheibe(db: Db, heute: string): {
  /**
   * Die Fahrten des Laufwegs mit so vielen Halten, je Abschnitt zwischen zwei aufeinanderfolgenden Halten: erst je
   * Scheibe die Fahrten je Tag, dann je Scheibe der Anteil der Tage mit Fahrt (Abschnitt × 2 × Scheibe, flach).
   * Das Feld gilt nur bis zum nächsten Aufruf.
   */
  jeAbschnitt(laufweg: number, halte: number): Float32Array;
} {
  const feedVon = db.prepare("SELECT wert FROM meta WHERE schluessel = 'feed_von'").pluck().get() as string | undefined;
  const hoechster = (db.prepare('SELECT max(laufweg_id) FROM laufwege').pluck().get() as number | null) ?? 0;
  const n = KARTEN_SCHEIBEN.length;
  let feld = new Float32Array(64 * 2 * n);
  const leer = (halte: number): Float32Array => {
    const groesse = Math.max(0, halte - 1) * 2 * n;
    if (feld.length < groesse) feld = new Float32Array(groesse);
    return feld.fill(0, 0, groesse);
  };
  // Ohne die Liniensicht braucht niemand die Zeitscheiben: Sie bleiben leer, und die Fahrten werden nicht gelesen.
  if (!feedVon || !KARTEN_LINIENSICHT) return { jeAbschnitt: (_laufweg, halte) => leer(halte) };
  // Ab dem Montag der laufenden Woche: So bleibt das Ergebnis eine Woche lang dasselbe.
  const heuteTag = tagIndex(feedVon, heute);
  const beginn = Math.max(0, heuteTag - wochentag(heute));
  const ersterWochentag = wochentag(feedVon);
  // Je Feed sein eigener Zeitraum; die Dienste eines Feeds beginnen mit seiner Kennung.
  const feeds = (JSON.parse((db.prepare("SELECT wert FROM meta WHERE schluessel = 'feeds'").pluck().get() as string | undefined) ?? '[]') as { kennung: string; von?: string; bis?: string }[])
    .filter((f) => f.kennung && f.von && f.bis)
    .map((f) => ({ bereich: `${f.kennung}:`, von: Math.max(0, tagIndex(feedVon, f.von!)), bis: tagIndex(feedVon, f.bis!) + 1 }));
  /**
   * Je Dienst das Gewicht je Scheibe, dreimal: für den Kalendertag vor dem Betriebstag (Stelle i), den Betriebstag
   * selbst (n + i) und den Tag danach (2n + i). Eine Fahrt um 26:30 liegt am Folgetag um 2:30, eine um 0:30 gehört
   * noch zum Abend des Vortags.
   */
  const VERSATZ = [-1, 0, 1];
  const TAGE_DER_ART: Record<KartenScheibe['tage'], number[]> = { 'mo-fr': [0, 1, 2, 3, 4], sa: [5], so: [6], 'sa-so': [5, 6] };
  const gewichte = new Map<string, number>();
  /** Je Dienst: an wie vielen Tagen der Art jeder Scheibe er im Zeitraum fährt. */
  const gewichtFelder: Float32Array[] = [];
  /** Je Dienst der erste Tag seines Zeitraums und der Tag nach seinem letzten Verkehrstag. */
  const dienstAb: number[] = [];
  const dienstBis: number[] = [];
  const dienstMaske: Buffer[] = [];
  /** Aus den Verkehrstagen je Wochentag die Tage je Scheibe, für die drei Kalendertage um den Betriebstag. */
  const jeScheibe = (faehrt: number[]): Float32Array => {
    const g = new Float32Array(3 * n);
    VERSATZ.forEach((versatz, v) => {
      // Der Betriebstag `wt` liegt am Kalendertag `wt + versatz`.
      KARTEN_SCHEIBEN.forEach((sch, i) => {
        for (const kalendertag of TAGE_DER_ART[sch.tage]) g[v * n + i]! += faehrt[(kalendertag - versatz + 7) % 7]!;
      });
    });
    return g;
  };
  for (const d of db.prepare('SELECT service_id, bitmaske FROM dienste').iterate() as Iterable<{ service_id: string; bitmaske: Buffer }>) {
    const feed = feeds.find((f) => d.service_id.startsWith(f.bereich));
    const ende = Math.min(d.bitmaske.length, feed?.bis ?? d.bitmaske.length);
    const anfang = feed?.von ?? 0;
    // Liegt heute hinter dem Feed, zählt der ganze Feed.
    const ab = beginn < ende ? Math.max(beginn, anfang) : anfang;
    const faehrt = [0, 0, 0, 0, 0, 0, 0];
    let letzter = -1;
    for (let i = ab; i < ende; i++) {
      if (!d.bitmaske[i]) continue;
      faehrt[(ersterWochentag + i) % 7]!++;
      letzter = i;
    }
    if (letzter < 0) continue;
    gewichte.set(d.service_id, gewichtFelder.length);
    gewichtFelder.push(jeScheibe(faehrt));
    dienstMaske.push(d.bitmaske);
    dienstAb.push(ab);
    dienstBis.push(letzter + 1);
  }
  // Die Fahrten nach Laufweg geordnet, in flachen Feldern: je Fahrt Abfahrt, Ankunft und die Gewichte ihres Dienstes.
  const sqlFahrten = "FROM trips WHERE laufweg_id IS NOT NULL AND erste_ab IS NOT NULL AND laufweg_id BETWEEN 0 AND ?";
  const anfang = new Uint32Array(hoechster + 2);
  for (const id of db.prepare(`SELECT laufweg_id ${sqlFahrten}`).pluck().iterate(hoechster) as Iterable<number>) anfang[id + 1]!++;
  for (let i = 0; i <= hoechster; i++) anfang[i + 1]! += anfang[i]!;
  const anzahl = anfang[hoechster + 1]!;
  const abfahrt = new Int32Array(anzahl);
  const ankunft = new Int32Array(anzahl);
  const dienst = new Int32Array(anzahl);
  const frei = anfang.slice(0, hoechster + 1);
  for (const f of db.prepare(`SELECT laufweg_id, service_id, erste_ab, letzte_an ${sqlFahrten}`).iterate(hoechster) as
    Iterable<{ laufweg_id: number; service_id: string; erste_ab: number; letzte_an: number | null }>) {
    const platz = frei[f.laufweg_id]!++;
    abfahrt[platz] = f.erste_ab;
    ankunft[platz] = Math.max(f.erste_ab, f.letzte_an ?? f.erste_ab);
    dienst[platz] = gewichte.get(f.service_id) ?? -1;
  }
  // Je Linie ihr Zeitraum: vom Beginn bis zum letzten Tag, an dem eine ihrer Fahrten verkehrt.
  const linieVon = new Int32Array(hoechster + 1).fill(-1);
  for (const w of db.prepare('SELECT laufweg_id, linie_id FROM laufwege').iterate() as Iterable<{ laufweg_id: number; linie_id: number }>) linieVon[w.laufweg_id] = w.linie_id;
  const zeitraum = new Map<number, { ab: number; bis: number }>();
  for (let laufweg = 0; laufweg <= hoechster; laufweg++) {
    for (let f = anfang[laufweg]!; f < anfang[laufweg + 1]!; f++) {
      if (dienst[f]! < 0) continue;
      const z = zeitraum.get(linieVon[laufweg]!);
      if (!z) zeitraum.set(linieVon[laufweg]!, { ab: dienstAb[dienst[f]!]!, bis: dienstBis[dienst[f]!]! });
      else {
        z.ab = Math.min(z.ab, dienstAb[dienst[f]!]!);
        z.bis = Math.max(z.bis, dienstBis[dienst[f]!]!);
      }
    }
  }
  /** Je Scheibe die Zahl der Tage ihrer Art im Zeitraum, mindestens eine Woche. */
  const teilerJeZeitraum = new Map<number, Float32Array>();
  const teiler = (ab: number, bis: number): Float32Array => {
    const schluessel = ab * 100000 + bis;
    let t = teilerJeZeitraum.get(schluessel);
    if (t) return t;
    const tage = [0, 0, 0, 0, 0, 0, 0];
    for (let i = ab; i < Math.max(bis, ab + 7); i++) tage[(ersterWochentag + i) % 7]!++;
    t = Float32Array.from(KARTEN_SCHEIBEN, (sch) => TAGE_DER_ART[sch.tage].reduce((summe, wt) => summe + tage[wt]!, 0));
    teilerJeZeitraum.set(schluessel, t);
    return t;
  };
  /** Die Tage je Scheibe, an denen mindestens einer der Dienste fährt. */
  const vereintJeMenge = new Map<string, Float32Array>();
  const vereint = (dienste: number[]): Float32Array => {
    dienste.sort((a, b) => a - b);
    const menge = dienste.filter((d, k) => k === 0 || d !== dienste[k - 1]);
    if (menge.length === 1) return gewichtFelder[menge[0]!]!;
    const schluessel = menge.join(',');
    let g = vereintJeMenge.get(schluessel);
    if (g) return g;
    const faehrt = [0, 0, 0, 0, 0, 0, 0];
    const ab = Math.min(...menge.map((d) => dienstAb[d]!));
    const bis = Math.max(...menge.map((d) => dienstBis[d]!));
    for (let tag = ab; tag < bis; tag++) {
      if (menge.some((d) => tag >= dienstAb[d]! && dienstMaske[d]![tag])) faehrt[(ersterWochentag + tag) % 7]!++;
    }
    g = jeScheibe(faehrt);
    if (vereintJeMenge.size > 100000) vereintJeMenge.clear();
    vereintJeMenge.set(schluessel, g);
    return g;
  };
  /** Je Stunde des Kalendertags (0 bis 25) die Scheiben, die sie enthalten. */
  const jeStunde: number[][] = Array.from({ length: 26 }, (_, h) => KARTEN_SCHEIBEN.flatMap((sch, i) => (h >= sch.von && h < sch.bis ? [i] : [])));
  const TAG = 86400;
  const dort: number[][] = KARTEN_SCHEIBEN.map(() => []);
  return {
    jeAbschnitt(laufweg, halte) {
      const ergebnis = leer(halte);
      if (laufweg < 0 || laufweg > hoechster || halte < 2) return ergebnis;
      const z = zeitraum.get(linieVon[laufweg]!);
      if (!z) return ergebnis;
      const t = teiler(z.ab, z.bis);
      for (let k = 0; k < halte - 1; k++) {
        const stelle = k * 2 * n;
        for (let v = 0; v < 3; v++) {
          for (const liste of dort) liste.length = 0;
          for (let f = anfang[laufweg]!; f < anfang[laufweg + 1]!; f++) {
            if (dienst[f]! < 0) continue;
            // Die Stunde auf dem Abschnitt, gezählt ab Mitternacht dieses Kalendertags.
            const zeit = abfahrt[f]! + ((ankunft[f]! - abfahrt[f]!) / (halte - 1)) * (k + 0.5);
            const stunde = Math.floor((zeit - VERSATZ[v]! * TAG) / 3600);
            if (stunde < 0 || stunde >= jeStunde.length) continue;
            const g = gewichtFelder[dienst[f]!]!;
            for (const i of jeStunde[stunde]!) {
              if (g[v * n + i]! <= 0) continue;
              ergebnis[stelle + i]! += g[v * n + i]! / t[i]!;
              dort[i]!.push(dienst[f]!);
            }
          }
          for (let i = 0; i < n; i++) {
            if (dort[i]!.length > 0) ergebnis[stelle + n + i] = Math.min(1, ergebnis[stelle + n + i]! + vereint(dort[i]!)[v * n + i]! / t[i]!);
          }
        }
      }
      return ergebnis;
    },
  };
}

/** Unter diesem Anteil am stärksten Abschnitt der Linie gilt ein Abschnitt als vereinzelt befahren. */
export const ANTEIL_VEREINZELT = 0.1;
/**
 * Ab diesem Anteil der Tage gilt eine Linie in einer Scheibe als fahrend: an jedem zweiten Tag eines Wochentags
 * (Mo–Fr 0,1: jeden zweiten Freitag; Sa 0,5). Darunter liegen Sonderfahrten und die Nächte vor einzelnen Feiertagen.
 */
const MINDESTENS = Float32Array.from(KARTEN_SCHEIBEN.map((sch) => (0.499 * (sch.tage === 'mo-fr' ? 0.2 : sch.tage === 'sa-so' ? 0.5 : 1))));

/**
 * Die Sprünge, die sich nicht aus kürzeren zusammensetzen lassen, je mit ihren Fahrten. Eine Fahrt, die Halte auslässt,
 * bekommt so keinen eigenen Strich, solange eine andere dieselben Zeilen der Reihe nach bedient; ihre Fahrten zählen
 * auf den Abschnitten, die sie dabei überfährt. Ein Abzweig bleibt als Ast stehen, weil nur der Sprung zu ihm hin und
 * von ihm weg ihn erreicht.
 */
export function ohneUeberspringer(anzahl: number, spruenge: ReadonlyMap<number, Float32Array>): [von: number, nach: number, fahrten: Float32Array][] {
  const nach: number[][] = Array.from({ length: anzahl }, () => []);
  const alle: [number, number, Float32Array][] = [];
  for (const [s, fahrten] of spruenge) {
    const von = Math.floor(s / anzahl);
    nach[von]!.push(s % anzahl);
    alle.push([von, s % anzahl, fahrten]);
  }
  const besucht = new Int32Array(anzahl).fill(-1);
  const her = new Int32Array(anzahl);
  /** Ein Weg von `von` nach `ziel` über Zeilen dazwischen, als Zeilen ab `ziel` rückwärts; null, wenn es keinen gibt. */
  const umweg = (von: number, ziel: number, nummer: number, erlaubt: (a: number, b: number) => boolean): number[] | null => {
    const offen: number[] = [];
    for (const z of nach[von]!) {
      if (z < ziel && erlaubt(von, z) && besucht[z] !== nummer) {
        besucht[z] = nummer;
        her[z] = von;
        offen.push(z);
      }
    }
    while (offen.length > 0) {
      const z = offen.pop()!;
      for (const weiter of nach[z]!) {
        if (!erlaubt(z, weiter)) continue;
        if (weiter === ziel) {
          const weg = [ziel, z];
          while (weg[weg.length - 1] !== von) weg.push(her[weg[weg.length - 1]!]!);
          return weg;
        }
        if (weiter < ziel && besucht[weiter] !== nummer) {
          besucht[weiter] = nummer;
          her[weiter] = z;
          offen.push(weiter);
        }
      }
    }
    return null;
  };
  const immer = () => true;
  const bleibt = new Map<number, [number, number, Float32Array]>();
  const entfaellt: [number, number, Float32Array][] = [];
  alle.forEach((sprung, nummer) => {
    const [von, ziel] = sprung;
    if (ziel === von + 1 || !umweg(von, ziel, nummer, immer)) bleibt.set(von * anzahl + ziel, [von, ziel, Float32Array.from(sprung[2])]);
    else entfaellt.push(sprung);
  });
  // Die Fahrten eines entfallenen Sprungs zählen auf einem Weg über die verbliebenen.
  const geblieben = (a: number, b: number) => bleibt.has(a * anzahl + b);
  entfaellt.forEach(([von, ziel, fahrten], i) => {
    const weg = umweg(von, ziel, alle.length + i, geblieben);
    for (let k = 1; weg && k < weg.length; k++) zaehleDazu(bleibt.get(weg[k]! * anzahl + weg[k - 1]!)![2], fahrten);
  });
  return [...bleibt.values()];
}

/**
 * Liest das Liniennetz: Jede Linie folgt den Zeilen ihrer Linientabellen, soweit ihre Laufwege von Zeile zu Zeile
 * fahren (`ohneUeberspringer`); Hin- und Rückrichtung bilden eine Strecke. Kennt eine Tabelle der Linie einen Halt
 * zwischen zwei Stationen, den eine andere nicht führt (er wird nur in einer Richtung bedient), gilt der Weg über ihn. Linien ohne Tabelle und Laufwege, die zu
 * keiner Tabelle passen, verbinden ihre Halte der Reihe nach. Beim Deutschland-Bestand dauert das einige Sekunden;
 * das Ergebnis liegt in flachen Feldern, nach der Zoomstufe geordnet, ab der die Strecke erscheint.
 */
export async function baueNetzdaten(db: Db, tabellen: Linientabelle[], heute: string): Promise<Netzdaten> {
  const scheiben = fahrtenJeScheibe(db, heute);
  const linien = new Map<number, NetzLinie & { zoom: number }>();
  for (const l of db.prepare('SELECT linie_id, verkehrsmittel, name, unternehmen, farbe, textfarbe FROM linien').all() as
    { linie_id: number; verkehrsmittel: VerkehrsmittelId; name: string; unternehmen: string | null; farbe: string | null; textfarbe: string | null }[]) {
    linien.set(l.linie_id, {
      id: l.linie_id, name: l.name, verkehrsmittel: l.verkehrsmittel, unternehmen: l.unternehmen ?? '', farbe: l.farbe, textfarbe: l.textfarbe,
      routen: [], zoom: KARTEN_ZOOM[l.verkehrsmittel] ?? KARTEN_ZOOM.sonstige,
    });
  }
  const linieDerRoute = new Map<string, number>();
  for (const r of db.prepare('SELECT route_id, linie_id FROM routes WHERE linie_id IS NOT NULL').iterate() as Iterable<{ route_id: string; linie_id: number }>) {
    linien.get(r.linie_id)?.routen.push(r.route_id);
    linieDerRoute.set(r.route_id, r.linie_id);
  }

  const ids: string[] = [];
  const namen: string[] = [];
  const lon: number[] = [];
  const lat: number[] = [];
  const stelle = new Map<string, number>();
  const bahnhoefe = new Set<string>();
  for (const b of db.prepare('SELECT bahnhof_id, name, lat, lon FROM bahnhoefe').iterate() as Iterable<{ bahnhof_id: string; name: string; lat: number | null; lon: number | null }>) {
    bahnhoefe.add(b.bahnhof_id);
    // Ohne Ort (oder mit dem Platzhalter 0/0) lässt sich die Station nicht zeichnen.
    if (b.lat === null || b.lon === null || (b.lat === 0 && b.lon === 0)) continue;
    stelle.set(b.bahnhof_id, ids.length);
    ids.push(b.bahnhof_id);
    namen.push(b.name);
    lon.push(b.lon);
    lat.push(b.lat);
  }
  const anzahl = ids.length;

  // Die Zeilen der Vorlagen nennen einen Bahnhof oder einen seiner Steige.
  const sqlBahnhof = db.prepare('SELECT bahnhof_id FROM stops WHERE stop_id = ?').pluck();
  const bahnhofVon = (halt: string): string => (bahnhoefe.has(halt) ? halt : ((sqlBahnhof.get(halt) as string | null | undefined) ?? halt));
  const fahrwege = new Map<number, Fahrweg[]>();
  for (const t of tabellen) {
    const zeilen: string[] = [];
    let ersatz: Map<string, string> | null = null;
    t.halte.forEach((halt, i) => {
      const station = bahnhofVon(halt);
      if (zeilen[zeilen.length - 1] !== station) zeilen.push(station);
      for (const neben of t.nebenhalte?.[i] ?? []) {
        const weitere = bahnhofVon(neben);
        if (weitere !== station) (ersatz ??= new Map()).set(weitere, station);
      }
    });
    if (zeilen.length < 2) continue;
    const zeileVon = new Map<string, number>();
    zeilen.forEach((station, i) => zeileVon.set(station, zeileVon.has(station) ? -1 : i));
    for (const linie of new Set(t.routen.flatMap((r) => linieDerRoute.get(r) ?? []))) {
      let liste = fahrwege.get(linie);
      if (!liste) fahrwege.set(linie, (liste = []));
      liste.push({ zeilen, ersatz, zeileVon, spruenge: new Map() });
    }
  }

  /** Je Strecke (Schlüssel aus beiden Stationen, die westlichere zuerst) die Linien mit ihren Fahrten. */
  const jeStrecke = new Map<number, Map<number, Float32Array>>();
  const verbinde = (a: number, b: number, linie: number, fahrten: Float32Array): void => {
    if (a < 0 || b < 0 || a === b) return;
    const westlich = lon[a]! < lon[b]! || (lon[a] === lon[b] && lat[a]! < lat[b]!);
    const schluessel = westlich ? a * anzahl + b : b * anzahl + a;
    let menge = jeStrecke.get(schluessel);
    if (!menge) jeStrecke.set(schluessel, (menge = new Map()));
    const bisher = menge.get(linie);
    if (bisher) zaehleDazu(bisher, fahrten);
    else menge.set(linie, Float32Array.from(fahrten));
  };
  let gelesen = 0;
  const fahrten = new Float32Array(LAENGE);
  // Betriebshalte: Halte mitten in der Fahrt, an denen niemand ein- und aussteigen kann. Je Laufweg und Station die
  // Zahl der Fahrten, die dort so halten; hält keine Fahrt des Laufwegs für Fahrgäste, zählt die Station nicht.
  const betriebshalte = new Map<number, Map<string, number>>();
  if (db.prepare("SELECT 1 FROM pragma_table_info('stop_times') WHERE name = 'verbot'").get() !== undefined) {
    for (const z of db.prepare(
      `SELECT t.laufweg_id AS laufweg, coalesce(h.bahnhof_id, s.stop_id) AS bahnhof, count(DISTINCT s.trip_id) AS fahrten
       FROM stop_times s JOIN trips t ON t.trip_id = s.trip_id LEFT JOIN stops h ON h.stop_id = s.stop_id
       WHERE s.verbot = 3 AND t.laufweg_id IS NOT NULL GROUP BY 1, 2`,
    ).iterate() as Iterable<{ laufweg: number; bahnhof: string; fahrten: number }>) {
      let je = betriebshalte.get(z.laufweg);
      if (!je) betriebshalte.set(z.laufweg, (je = new Map()));
      je.set(z.bahnhof, z.fahrten);
    }
  }
  // Ältere Bestände kennen den Teil für Fahrgäste noch nicht.
  const mitFahrgast = db.prepare("SELECT 1 FROM pragma_table_info('laufwege') WHERE name = 'fahrgast'").get() !== undefined;
  for (const w of db.prepare(`SELECT laufweg_id, linie_id, bahnhoefe, fahrten, ${mitFahrgast ? 'fahrgast' : 'NULL AS fahrgast'} FROM laufwege`).iterate() as
    Iterable<{ laufweg_id: number; linie_id: number; bahnhoefe: string; fahrten: number; fahrgast: string | null }>) {
    if (!linien.has(w.linie_id)) continue;
    const ganz = JSON.parse(w.bahnhoefe) as string[];
    // Nur der Teil für Fahrgäste: Die Stücke davor und danach, auf denen niemand ein- oder aussteigen kann
    // (in der Tabelle die Betriebsfahrt), stehen nicht auf der Karte.
    const [erster, letzter] = w.fahrgast ? (JSON.parse(w.fahrgast) as [number, number]) : [0, ganz.length - 1];
    const ohneHalt = betriebshalte.get(w.laufweg_id);
    /** Die Stellen der Halte für Fahrgäste in `ganz`. */
    const stellen: number[] = [];
    for (let i = erster; i <= letzter; i++) if (!ohneHalt || (ohneHalt.get(ganz[i]!) ?? 0) < w.fahrten) stellen.push(i);
    const weg = stellen.map((i) => ganz[i]!);
    if (weg.length < 2) continue;
    const jeAbschnitt = scheiben.jeAbschnitt(w.laufweg_id, ganz.length);
    /** Die Fahrten zwischen zwei Halten des Laufwegs (Stellen in `weg`): alle, und je Scheibe die in der Mitte dazwischen. */
    const zwischen = (a: number, b: number): Float32Array => {
      const mitte = Math.min(ganz.length - 2, (stellen[a]! + stellen[b]! - 1) >> 1) * (LAENGE - 1);
      fahrten[0] = w.fahrten;
      fahrten.set(jeAbschnitt.subarray(mitte, mitte + LAENGE - 1), 1);
      return fahrten;
    };
    // Der Laufweg zählt in jeder Tabelle seiner Linie mit, deren Zeilen er trifft, in ihrer oder in der Gegenrichtung:
    // So kennt jede Tabelle alle Fahrten, und keine hält einen Sprung für befahren, den eine andere genauer führt.
    let passt = false;
    for (const fahrweg of fahrwege.get(w.linie_id) ?? []) {
      const e = fahrweg.ersatz;
      // Je getroffenem Halt seine Zeile und seine Stelle im Laufweg.
      let zeilen: number[] = [];
      let orte: number[] = [];
      weg.forEach((b, ort) => {
        const zeile = fahrweg.zeileVon.get(e?.get(b) ?? b);
        if (zeile === undefined) return;
        zeilen.push(zeile);
        orte.push(ort);
      });
      // Der Regelfall ohne Suche: Jede Station steht in genau einer Zeile, und der Laufweg geht sie in einer Richtung durch.
      const steigt = zeilen.every((z, k) => z >= 0 && (k === 0 || z > zeilen[k - 1]!));
      const faellt = !steigt && zeilen.every((z, k) => z >= 0 && (k === 0 || z < zeilen[k - 1]!));
      if (!steigt && !faellt) {
        const hin = e ? weg.map((b) => e.get(b) ?? b) : weg;
        zeilen = [];
        orte = [];
        for (const rueckwaerts of [false, true]) {
          const lage = lageInFolge(rueckwaerts ? [...hin].reverse() : hin, fahrweg.zeilen);
          const getroffen = lage.flatMap((l, k) => (l >= 0 ? [k] : []));
          if (getroffen.length <= zeilen.length) continue;
          zeilen = getroffen.map((k) => lage[k]!);
          orte = getroffen.map((k) => (rueckwaerts ? weg.length - 1 - k : k));
        }
      }
      if (zeilen.length < 2) continue;
      passt = true;
      const breite = fahrweg.zeilen.length;
      for (let k = 1; k < zeilen.length; k++) {
        const [von, nach] = zeilen[k - 1]! < zeilen[k]! ? [zeilen[k - 1]!, zeilen[k]!] : [zeilen[k]!, zeilen[k - 1]!];
        if (von === nach) continue;
        const hier = zwischen(Math.min(orte[k - 1]!, orte[k]!), Math.max(orte[k - 1]!, orte[k]!));
        const bisher = fahrweg.spruenge.get(von * breite + nach);
        if (bisher) zaehleDazu(bisher, hier);
        else fahrweg.spruenge.set(von * breite + nach, Float32Array.from(hier));
      }
    }
    if (!passt) {
      let vorher = -1;
      let vorherOrt = -1;
      weg.forEach((id, ort) => {
        const hier = stelle.get(id) ?? -1;
        if (hier >= 0 && vorher >= 0) verbinde(hier, vorher, w.linie_id, zwischen(vorherOrt, ort));
        // Eine Station ohne Ort unterbricht die Linie nicht: Die Strecke führt zur nächsten bekannten.
        if (hier >= 0) {
          vorher = hier;
          vorherOrt = ort;
        }
      });
    }
    if (++gelesen % LAUFWEGE_JE_SCHRITT === 0) await new Promise((weiter) => setImmediate(weiter));
  }
  for (const [linie, liste] of fahrwege) {
    const gekuerzt = liste.map((f) => {
      const bleibt = ohneUeberspringer(f.zeilen.length, f.spruenge);
      const nach: number[][] = f.zeilen.map(() => []);
      for (const [von, ziel] of bleibt) nach[von]!.push(ziel);
      return { f, bleibt, nach };
    });
    /** Führt diese Tabelle zwischen den beiden Stationen über weitere Zeilen? Dann ist der direkte Strich einer anderen überholt. */
    const fuehrtGenauer = (t: (typeof gekuerzt)[number], a: string, b: string): boolean => {
      const za = t.f.zeileVon.get(a) ?? -1;
      const zb = t.f.zeileVon.get(b) ?? -1;
      if (za < 0 || zb < 0 || za === zb) return false;
      const [von, ziel] = za < zb ? [za, zb] : [zb, za];
      if (t.nach[von]!.includes(ziel)) return false;
      const besucht = new Set<number>([von]);
      const offen = [von];
      while (offen.length > 0) {
        for (const weiter of t.nach[offen.pop()!]!) {
          if (weiter === ziel) return true;
          if (weiter < ziel && !besucht.has(weiter)) {
            besucht.add(weiter);
            offen.push(weiter);
          }
        }
      }
      return false;
    };
    // Jede Tabelle hat alle Fahrten gezählt: Für denselben Abschnitt gilt die größte Zahl, nicht die Summe.
    const abschnitte = new Map<string, { a: string; b: string; fahrten: Float32Array }>();
    for (const t of gekuerzt) {
      for (const [von, ziel, fahrten] of t.bleibt) {
        const [a, b] = [t.f.zeilen[von]!, t.f.zeilen[ziel]!];
        if (gekuerzt.some((andere) => andere !== t && fuehrtGenauer(andere, a, b))) continue;
        const schluessel = a < b ? `${a}\u0001${b}` : `${b}\u0001${a}`;
        const bisher = abschnitte.get(schluessel);
        if (!bisher) abschnitte.set(schluessel, { a, b, fahrten: Float32Array.from(fahrten) });
        else for (let i = 0; i < LAENGE; i++) if (fahrten[i]! > bisher.fahrten[i]!) bisher.fahrten[i] = fahrten[i]!;
      }
    }
    for (const { a, b, fahrten } of abschnitte.values()) verbinde(stelle.get(a) ?? -1, stelle.get(b) ?? -1, linie, fahrten);
  }
  fahrwege.clear();

  const folge = (a: number, b: number): number => {
    const la = linien.get(a)!;
    const lb = linien.get(b)!;
    return la.zoom - lb.zoom || RANG.get(la.verkehrsmittel)! - RANG.get(lb.verkehrsmittel)! || NAMEN.compare(la.name, lb.name) || a - b;
  };
  /** Je Linie die Fahrten ihres stärksten Abschnitts: das Maß, an dem ein Abschnitt als vereinzelt befahren gilt. */
  const staerkster = new Map<number, Float32Array>();
  for (const menge of jeStrecke.values()) {
    for (const [linie, fahrten] of menge) {
      let hoechste = staerkster.get(linie);
      if (!hoechste) staerkster.set(linie, (hoechste = new Float32Array(WERTE)));
      for (let i = 0; i < WERTE; i++) if (fahrten[i]! > hoechste[i]!) hoechste[i] = fahrten[i]!;
    }
  }
  /** Bits der Scheiben, in denen die Linie auf dem Abschnitt fährt, und derer, in denen sie es nur vereinzelt tut. */
  const bits = (fahrten: Float32Array, hoechste: Float32Array): [zeiten: number, selten: number] => {
    let zeiten = 0;
    let selten = 0;
    for (let i = 0; i < WERTE; i++) {
      if (fahrten[i]! <= 0 || (i > 0 && fahrten[WERTE + i - 1]! < MINDESTENS[i - 1]!)) continue;
      zeiten |= 1 << i;
      if (fahrten[i]! < ANTEIL_VEREINZELT * hoechste[i]!) selten |= 1 << i;
    }
    return [zeiten, selten];
  };
  const strecken = [...jeStrecke].map(([schluessel, menge]) => {
    const liste = [...menge.keys()].sort(folge);
    return {
      von: Math.floor(schluessel / anzahl), nach: schluessel % anzahl, liste, zoom: linien.get(liste[0]!)!.zoom,
      bits: liste.map((l) => bits(menge.get(l)!, staerkster.get(l)!)),
    };
  });
  jeStrecke.clear();
  strecken.sort((a, b) => a.zoom - b.zoom);

  const n = strecken.length;
  const von = new Int32Array(n);
  const nach = new Int32Array(n);
  const abZoom = new Uint8Array(n);
  const beginn = new Uint32Array(n + 1);
  const linienFeld = new Int32Array(strecken.reduce((summe, s) => summe + s.liste.length, 0));
  const zeitenFeld = new Uint16Array(linienFeld.length);
  const seltenFeld = new Uint16Array(linienFeld.length);
  /** Ab welcher Zoomstufe die Station erscheint; 255: an keiner Strecke. */
  const stationAb = new Uint8Array(anzahl).fill(255);
  let frei = 0;
  strecken.forEach((s, i) => {
    von[i] = s.von;
    nach[i] = s.nach;
    abZoom[i] = s.zoom;
    beginn[i] = frei;
    linienFeld.set(s.liste, frei);
    s.bits.forEach(([zeiten, selten], k) => {
      zeitenFeld[frei + k] = zeiten;
      seltenFeld[frei + k] = selten;
    });
    frei += s.liste.length;
    const ab = s.zoom + KARTEN_STATIONEN_SPAETER;
    if (ab < stationAb[s.von]!) stationAb[s.von] = ab;
    if (ab < stationAb[s.nach]!) stationAb[s.nach] = ab;
  });
  beginn[n] = frei;
  strecken.length = 0;

  const anStrecke = [...stationAb.keys()].filter((s) => stationAb[s] !== 255);
  const anteil = (werte: number[], teil: number): number => werte[Math.min(werte.length - 1, Math.floor(werte.length * teil))]!;
  const laengen = anStrecke.map((s) => lon[s]!).sort((a, b) => a - b);
  const breiten = anStrecke.map((s) => lat[s]!).sort((a, b) => a - b);

  return {
    rahmen: anStrecke.length === 0 ? null : [anteil(laengen, 0.05), anteil(breiten, 0.05), anteil(laengen, 0.95), anteil(breiten, 0.95)],
    linien: [...linien.values()], ids, namen, lon: Float64Array.from(lon), lat: Float64Array.from(lat),
    von, nach, abZoom, beginn, linienFeld, zeitenFeld, seltenFeld, stationAb,
  };
}

const EISENBAHN: VerkehrsmittelId[] = ['fernverkehr', 'regionalverkehr', 'sbahn'];
/**
 * Aufwand je Kilometer bei der Wegsuche: Wo eine Bahn fährt, folgt der Weg ihr und nicht dem Bus daneben.
 * Nicht genannte Verkehrsmittel zählen wie der Bus.
 */
const WEG_AUFWAND: Partial<Record<VerkehrsmittelId, number>> = { fernverkehr: 1, regionalverkehr: 1, sbahn: 1, ubahn: 1.5, tram: 2 };
/**
 * Lange Sprünge kosten mehr als ihre Länge: Der Weg nimmt die Strecke mit allen Halten und nicht die des Fernzugs,
 * der sie überspringt. Bei dieser Länge kostet ein Sprung das Doppelte.
 */
const WEG_SPRUNG_KM = 20;

interface Nachbarn {
  /** Die Strecken der Station s stehen von `ab[s]` bis vor `ab[s + 1]`. */
  ab: Uint32Array;
  ziel: Int32Array;
  kante: Int32Array;
  aufwand: Float32Array;
}

/** Der Weg mit dem geringsten Aufwand von a nach b: seine Stationen und Strecken; null, wenn es keinen gibt. */
function guenstigsterWeg(netz: Nachbarn, a: number, b: number): { stationen: number[]; kanten: number[] } | null {
  const bisher = new Map<number, number>([[a, 0]]);
  const her = new Map<number, [station: number, kante: number]>();
  // Halde nach Aufwand.
  const halde: [number, number][] = [[0, a]];
  const nimm = (): [number, number] => {
    const oben = halde[0]!;
    const letzter = halde.pop()!;
    if (halde.length > 0) {
      halde[0] = letzter;
      for (let i = 0; ; ) {
        const [l, r] = [2 * i + 1, 2 * i + 2];
        let k = i;
        if (l < halde.length && halde[l]![0] < halde[k]![0]) k = l;
        if (r < halde.length && halde[r]![0] < halde[k]![0]) k = r;
        if (k === i) break;
        [halde[i], halde[k]] = [halde[k]!, halde[i]!];
        i = k;
      }
    }
    return oben;
  };
  const lege = (e: [number, number]): void => {
    halde.push(e);
    for (let i = halde.length - 1; i > 0; ) {
      const eltern = (i - 1) >> 1;
      if (halde[eltern]![0] <= halde[i]![0]) break;
      [halde[i], halde[eltern]] = [halde[eltern]!, halde[i]!];
      i = eltern;
    }
  };
  while (halde.length > 0) {
    const [aufwand, s] = nimm();
    if (aufwand > bisher.get(s)!) continue;
    if (s === b) break;
    for (let k = netz.ab[s]!; k < netz.ab[s + 1]!; k++) {
      const t = netz.ziel[k]!;
      const neu = aufwand + netz.aufwand[k]!;
      if (neu >= (bisher.get(t) ?? Infinity)) continue;
      bisher.set(t, neu);
      her.set(t, [s, netz.kante[k]!]);
      lege([neu, t]);
    }
  }
  if (a !== b && !her.has(b)) return null;
  const stationen = [b];
  const kanten: number[] = [];
  for (let s = b; s !== a; ) {
    const [vor, kante] = her.get(s)!;
    stationen.push(vor);
    kanten.push(kante);
    s = vor;
  }
  return { stationen: stationen.reverse(), kanten: kanten.reverse() };
}

/** Die Abfragen über einem gebauten oder aus der Ablage gelesenen Netz. */
export function kartennetzAus(d: Netzdaten): Kartennetz {
  const { lon, lat, von, nach, abZoom, beginn, linienFeld, zeitenFeld, seltenFeld, stationAb, ids, namen } = d;
  const linien = new Map(d.linien.map((l) => [l.id, l]));
  const n = von.length;
  let nummer: Map<string, number> | null = null;
  let nachbarn: Nachbarn | null = null;
  /** Je Station ihre Strecken mit Nachbar und Aufwand; entsteht mit der ersten Wegsuche. */
  const baueNachbarn = (): Nachbarn => {
    const ab = new Uint32Array(ids.length + 1);
    for (let i = 0; i < n; i++) {
      ab[von[i]! + 1]!++;
      ab[nach[i]! + 1]!++;
    }
    for (let s = 0; s < ids.length; s++) ab[s + 1]! += ab[s]!;
    const frei = ab.slice(0, ids.length);
    const ziel = new Int32Array(2 * n);
    const kante = new Int32Array(2 * n);
    const aufwand = new Float32Array(2 * n);
    for (let i = 0; i < n; i++) {
      const [a, b] = [von[i]!, nach[i]!];
      const km = Math.hypot((lon[a]! - lon[b]!) * Math.cos((lat[a]! * Math.PI) / 180), lat[a]! - lat[b]!) * 111.2;
      // Die erste Linie der Strecke ist die des wichtigsten Verkehrsmittels.
      const preis = km * (1 + km / WEG_SPRUNG_KM) * (WEG_AUFWAND[linien.get(linienFeld[beginn[i]!]!)!.verkehrsmittel] ?? 3);
      for (const [s, t] of [[a, b], [b, a]] as const) {
        const k = frei[s]!++;
        ziel[k] = t;
        kante[k] = i;
        aufwand[k] = preis;
      }
    }
    return { ab, ziel, kante, aufwand };
  };
  return {
    rahmen: d.rahmen,
    ausschnitt(west, sued, ost, nord, zoom, immer, ab) {
      // Mit eigenen Stufen: ab wann jedes Verkehrsmittel erscheint, und bis zu welcher Stufe der Strecken zu suchen ist
      // (eine Strecke steht bei der kleinsten üblichen Stufe ihrer Linien).
      const abVon = (vm: VerkehrsmittelId): number => ab?.[vm] ?? KARTEN_ZOOM[vm];
      const grenze = ab ? Math.max(-1, ...VERKEHRSMITTEL.filter((v) => abVon(v.id) <= zoom).map((v) => KARTEN_ZOOM[v.id])) : zoom;
      const gezeigt = new Map<number, NetzLinie>();
      const stationen = new Set<number>();
      const ergebnis: Rohausschnitt['strecken'] = [];
      const drin = (s: number) => lon[s]! >= west && lon[s]! <= ost && lat[s]! >= sued && lat[s]! <= nord;
      // Die Strecken stehen nach ihrer Zoomstufe geordnet; nur für eine eigens verlangte Linie geht die Suche weiter.
      for (let i = 0; i < n && (abZoom[i]! <= grenze || immer !== undefined); i++) {
        const a = von[i]!;
        const b = nach[i]!;
        // `von` ist die westlichere Station.
        if (lon[b]! < west || lon[a]! > ost) continue;
        if (Math.max(lat[a]!, lat[b]!) < sued || Math.min(lat[a]!, lat[b]!) > nord) continue;
        const sichtbar: number[] = [];
        const zeiten: number[] = [];
        const selten: number[] = [];
        let verlangt = false;
        // Stationen folgen ihren Linien eine Zoomstufe später.
        let mitStationen = false;
        for (let j = beginn[i]!; j < beginn[i + 1]!; j++) {
          const linie = linien.get(linienFeld[j]!)!;
          const stufe = ab ? abVon(linie.verkehrsmittel) : linie.zoom;
          if (stufe > zoom && linie.id !== immer) continue;
          if (linie.id === immer) verlangt = true;
          if (ab && stufe + KARTEN_STATIONEN_SPAETER <= zoom) mitStationen = true;
          sichtbar.push(linie.id);
          zeiten.push(zeitenFeld[j]!);
          selten.push(seltenFeld[j]!);
          gezeigt.set(linie.id, linie);
        }
        if (sichtbar.length === 0) continue;
        ergebnis.push({ von: [runde(lon[a]!), runde(lat[a]!)], nach: [runde(lon[b]!), runde(lat[b]!)], namen: [namen[a]!, namen[b]!], linien: sichtbar, zeiten, selten });
        if ((ab ? mitStationen || verlangt : stationAb[a]! <= zoom || verlangt) && drin(a)) stationen.add(a);
        if ((ab ? mitStationen || verlangt : stationAb[b]! <= zoom || verlangt) && drin(b)) stationen.add(b);
      }
      return {
        linien: [...gezeigt.values()].map(({ id, name, verkehrsmittel, unternehmen, farbe, textfarbe, routen }) => ({ id, name, verkehrsmittel, unternehmen, farbe, textfarbe, routen })),
        strecken: ergebnis,
        stationen: [...stationen].map((s) => ({ id: ids[s]!, name: namen[s]!, ort: [runde(lon[s]!), runde(lat[s]!)] })),
      };
    },
    weg(ueber) {
      const netz = (nachbarn ??= baueNachbarn());
      nummer ??= new Map(ids.map((id, i) => [id, i]));
      const punkte = ueber.map((id) => nummer!.get(id));
      const folge: number[] = [];
      const amWeg = new Set<VerkehrsmittelId>();
      for (let i = 0; i + 1 < punkte.length; i++) {
        const [a, b] = [punkte[i], punkte[i + 1]];
        const stueck = a === undefined || b === undefined ? null : guenstigsterWeg(netz, a, b);
        if (!stueck) return { fehlt: [a === undefined ? ueber[i]! : namen[a]!, b === undefined ? ueber[i + 1]! : namen[b]!] };
        // Der Wegpunkt selbst steht schon am Ende des vorigen Stücks.
        folge.push(...(i === 0 ? stueck.stationen : stueck.stationen.slice(1)));
        // Je Strecke zählt das wichtigste Verkehrsmittel: Der Bus, der ein Stück neben der Bahn fährt, gehört nicht dazu.
        for (const k of stueck.kanten) amWeg.add(linien.get(linienFeld[beginn[k]!]!)!.verkehrsmittel);
      }
      // Die Verkehrsmittel des Wegs; die Eisenbahn zählt als eines, damit der Fernzug neben der Regionalbahn steht.
      if (EISENBAHN.some((vm) => amWeg.has(vm))) for (const vm of EISENBAHN) amWeg.add(vm);
      // Linien, die mindestens zwei Stationen des Wegs bedienen: Sie halten an den Enden ihrer Strecken.
      const aufWeg = new Set(folge);
      const halte = new Map<number, Set<number>>();
      for (let i = 0; i < n; i++) {
        const [a, b] = [aufWeg.has(von[i]!), aufWeg.has(nach[i]!)];
        if (!a && !b) continue;
        for (let j = beginn[i]!; j < beginn[i + 1]!; j++) {
          const l = linienFeld[j]!;
          if (!amWeg.has(linien.get(l)!.verkehrsmittel)) continue;
          const dort = halte.get(l) ?? new Set<number>();
          if (a) dort.add(von[i]!);
          if (b) dort.add(nach[i]!);
          halte.set(l, dort);
        }
      }
      return {
        stationen: folge.map((s) => ({ id: ids[s]!, name: namen[s]!, ort: [runde(lon[s]!), runde(lat[s]!)] })),
        linien: [...halte].filter(([, dort]) => dort.size >= 2).map(([l]) => linien.get(l)!)
          .map(({ id, name, verkehrsmittel, unternehmen, farbe, textfarbe, routen }) => ({ id, name, verkehrsmittel, unternehmen, farbe, textfarbe, routen })),
      };
    },
  };
}
