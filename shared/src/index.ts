// Gemeinsame Typen von Server und Oberfläche.

export * from './gegenrichtung.js';

export type VerkehrsmittelId =
  | 'fernverkehr'
  | 'regionalverkehr'
  | 'sbahn'
  | 'ubahn'
  | 'tram'
  | 'bus'
  | 'rufbus'
  | 'faehre'
  | 'seilbahn'
  | 'sonstige';

export const VERKEHRSMITTEL: { id: VerkehrsmittelId; name: string }[] = [
  { id: 'fernverkehr', name: 'Fernverkehr' },
  { id: 'regionalverkehr', name: 'Regionalverkehr' },
  { id: 'sbahn', name: 'S-Bahn' },
  { id: 'ubahn', name: 'U-Bahn/Stadtbahn' },
  { id: 'tram', name: 'Straßenbahn' },
  { id: 'bus', name: 'Bus' },
  { id: 'rufbus', name: 'Rufbus' },
  { id: 'faehre', name: 'Fähre' },
  { id: 'seilbahn', name: 'Seilbahn' },
  { id: 'sonstige', name: 'Sonstige' },
];

/** Ordnet GTFS route_type (einfach und erweitert) einem Verkehrsmittel zu. */
export function verkehrsmittelVon(routeType: number, kurzname: string): VerkehrsmittelId {
  const t = routeType;
  if (t === 0 || (t >= 900 && t <= 906)) return 'tram';
  // 12 und 405: Einschienenbahn, als Stadtschnellbahn wie die U-Bahn geführt.
  if (t === 1 || t === 12 || (t >= 400 && t <= 405)) return 'ubahn';
  if (t === 109) return 'sbahn';
  if (t === 2) {
    const name = kurzname.trim();
    if (/^S\s?\d+/.test(name)) return 'sbahn';
    // Feeds ohne erweiterte Typen führen auch den Fernverkehr unter „Zug“.
    if (/^(ICE|IC|EC|ECE|EN|NJ|RJ|RJX|TGV|FLX|THA|EST)\b/.test(name)) return 'fernverkehr';
    return 'regionalverkehr';
  }
  if (t === 101 || t === 102 || t === 105) return 'fernverkehr';
  if (t >= 100 && t <= 117) return 'regionalverkehr';
  // 715: Bedarfsverkehr (Rufbus, Anruf-Sammel-Taxi), fährt nur nach Anmeldung und steht deshalb für sich.
  if (t === 715) return 'rufbus';
  // 11 und 800: Obus.
  if (t === 3 || t === 11 || (t >= 200 && t <= 209) || (t >= 700 && t <= 716) || t === 800) return 'bus';
  if (t === 4 || t === 1000 || t === 1200) return 'faehre';
  if (t === 5 || t === 6 || t === 7 || (t >= 1300 && t <= 1307) || t === 1400) return 'seilbahn';
  return 'sonstige';
}

/** Zugnummern stehen ohne eigene Angabe der Vorlage nur in Tabellen der Eisenbahn. */
export const zugnummernUeblich = (verkehrsmittel: VerkehrsmittelId): boolean => verkehrsmittel === 'fernverkehr' || verkehrsmittel === 'regionalverkehr' || verkehrsmittel === 'sbahn';

/** Taktverkehr zusammenfassen (`KursbuchZusatz.takt`) ist die Vorgabe erzeugter Vorlagen: im dichten Stadtverkehr, nicht bei der Eisenbahn. */
export const taktUeblich = (verkehrsmittel: VerkehrsmittelId): boolean => verkehrsmittel === 'ubahn' || verkehrsmittel === 'tram' || verkehrsmittel === 'bus';

// ---- Vorlagen-Modell (Format aus FaspuleWeb) ----

export type LineFilterMode = 'positive' | 'negative';
export type ExportPropertyRowType =
  | 'TRAIN_NUMBER'
  | 'TRAIN_CATEGORY'
  | 'TRAIN_NAME'
  | 'LINE_NUMBER'
  | 'OPERATING_DAYS'
  | 'VEHICLES'
  | 'NOTES'
  | 'COMES_FROM'
  | 'CONTINUES_TO';
export type ExportStationRowMode = 'BOTH' | 'ARRIVAL' | 'DEPARTURE';

export interface ExportRowProperty {
  kind: 'property';
  rowId: string;
  rowType: ExportPropertyRowType;
  separatorAfter?: boolean;
}

export interface ExportRowStation {
  kind: 'station';
  rowId: string;
  /** Gemeinsam für getrennte An-/Ab-Zeilen desselben Halts. */
  stationId: string;
  /** GTFS stop_id oder Bahnhofskennung. */
  stopRef: string;
  /** Name der Zeile in der Tabelle; fehlt oder leer: der Name des Bahnhofs. */
  label?: string;
  /**
   * Alle Halte, die diese Zeile trifft, genau genommen: eine Bahnhofskennung steht für alle seine Steige, eine stop_id
   * nur für diesen Steig. Der erste Eintrag ist der Regelhalt (wie `stopRef`). Fehlt die Liste, gilt `stopRef` nach der
   * alten Regel (ein Steig steht für den ganzen Bahnhof, solange kein zweiter Steig desselben Bahnhofs in der Vorlage steht).
   */
  stops?: string[];
  /** Grundsteig (stop_id): steht an der Zeile; hält eine Fahrt an einem anderen Steig, steht der an der Zeit. */
  basePlatform?: string;
  stationRowMode: ExportStationRowMode;
  separatorAfter?: boolean;
  inSortingArea: boolean;
  /** Bedienungsgruppen: gleiche Nummer = alle nötig, verschiedene Nummern = eine genügt. */
  requiredInGroups?: number[];
  /**
   * Ausschlussgruppen („−A“, „−B“ …): Eine Fahrt, die in der Tabelle nur zwischen der ersten und der letzten Zeile
   * einer solchen Gruppe hält (beide eingeschlossen), bekommt keine Spalte. Die Nummern zählen für sich, unabhängig
   * von `requiredInGroups`.
   */
  excludedInGroups?: number[];
}

export type ExportRow = ExportRowProperty | ExportRowStation;

export interface ExportRouteSection {
  id: string;
  name: string;
  indentationLevel: number;
  rows: ExportRow[];
}

export interface FahrplantabelleTimetablePersisted {
  id: string;
  identifier: string;
  title: string;
  direction: string;
  lineFilterMode: LineFilterMode;
  /** Kommagetrennte Liniennamen. */
  linePrimaryText: string;
  lineHardExcludeText: string;
  /** Leer = alle route_types. */
  includedRouteTypes: string[];
  includeFullRoute: boolean;
  includeTripHeadsignAsTrainName: boolean;
  routeSections: ExportRouteSection[];
  readingDirectionArrow?: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';
}

export type VorlagenArt = 'linie' | 'familie' | 'strecke';
/** Arten der Gesamttabellen. */
export type GesamtArt = Exclude<VorlagenArt, 'linie'>;

export interface KursbuchZusatz {
  /** Fehlt die Angabe, ist es die Tabelle einer einzelnen Linie. */
  art?: VorlagenArt;
  /** Gesamttabellen: Linienschlüssel (Feld `linie` der Linienvorlagen) aller beteiligten Linien. */
  linien?: string[];
  verkehrsmittel?: VerkehrsmittelId;
  /**
   * Filter nach Liniennamen: nur Linien dieser Kategorien (leer oder fehlend = alle). Die Kategorie ist die des
   * Kursbuchs (S-Bahn, Regionalverkehr …), nicht der route_type des Feeds; `includedRouteTypes` gilt daneben weiter.
   */
  filterVerkehrsmittel?: VerkehrsmittelId[];
  unternehmen?: string;
  linienFarbe?: string;
  linienTextfarbe?: string;
  routeIds?: string[];
  /**
   * Routen, deren Fahrten nur dort in der Tabelle stehen, wo sie die schnellste Verbindung sind (eine S-Bahn neben
   * dem Regionalverkehr derselben Strecke).
   */
  nurSchneller?: string[];
  /** Dazu: So viele Minuten früher darf eine andere Fahrt abfahren und später ankommen und gilt doch als gleich schnell. Vorgabe 5. */
  schnellerToleranz?: number;
  gegenrichtungId?: string;
  /** Kennungen, unter denen die Vorlage früher erreichbar war (umbenannt): Ihre Adressen leiten auf die heutige weiter. */
  fruehereKennungen?: string[];
  /**
   * Die Vorlage gilt für beide Richtungen: Die Gegenrichtung entsteht bei jedem Abruf aus ihr
   * (`abgeleiteteGegenrichtung`) und hat die Kennung `gegenKennung(id)`. `gegenrichtungId` bleibt dann leer.
   */
  beideRichtungen?: boolean;
  /** Dazu: Titel und Zielangabe der Gegenrichtung, wenn sie nicht aus dem Titel entstehen sollen. */
  gegenTitel?: string;
  gegenRichtung?: string;
  /** Ordner in der Liste der eigenen Tabellen; ohne Angabe steht die Tabelle außerhalb. */
  ordner?: string;
  /** Hält Vorlagen einer Linie zusammen, wenn mehrere Linien eines Unternehmens gleich heißen. */
  linie?: string;
  /** In der Verwaltung gespeichert: Der Generator überschreibt die Datei nicht mehr, auch nicht mit --force. */
  bearbeitet?: boolean;
  /**
   * Ringlinie: Die Zeilen nennen eine Runde (vom ersten Halt bis wieder zu ihm). Eine Fahrt, die über das Ende
   * der Zeilen hinaus weiterfährt, steht in mehreren Spalten: je Runde eine, der Halt an der Naht in beiden.
   */
  ring?: boolean;
  /**
   * Im Editor selbst gewählt: Diese Signets zeigt die Tabelle in ihrer Titelleiste und in den Listen, in dieser
   * Reihenfolge. Ohne Angabe ergeben sie sich aus den Linien der Tabelle.
   */
  signete?: SignetWahl[];
  /**
   * Taktverkehr zusammenfassen: Fahrten, die sich in gleichem Abstand wiederholen, zeigt die Tabelle nicht einzeln,
   * sondern als „alle 10 Min.“ zwischen der ersten und der letzten.
   */
  takt?: boolean;
  /** Zeile „Zugnummer“ zeigen. Ohne Angabe nur bei der Eisenbahn (`zugnummernUeblich`). */
  zugnummern?: boolean;
  /** Zugnummern mit den führenden Nullen des Feeds zeigen („000510“); ohne Angabe entfallen sie („510“). */
  zugnummernMitNullen?: boolean;
  /** Zeile „Gattung“ zeigen (ICE, IC, RE …, nach den Gattungsregeln der Verwaltung). Ohne Angabe nur in Tabellen mit Fernverkehr. */
  gattungen?: boolean;
  /**
   * Flügelungen vermuten: Zwei Fahrten derselben Linie, die auf gemeinsamen Halten dieselben Zeiten haben oder von
   * denen eine am Trennbahnhof zur selben Minute beginnt oder endet, sind in der Tabelle als Flügelzug markiert.
   * Ein Zugteil, der in der Tabelle nur auf dem gemeinsamen Lauf steht, bekommt keine Spalte: Die andere Fahrt nennt ihn im Hinweis.
   */
  fluegel?: boolean;
  /** Anschlussleisten der Tabelle, in der Reihenfolge, in der sie an derselben Stelle stehen. */
  anschluesse?: Anschlussleiste[];
}

/** Eine Linie, deren Signet eine Tabelle zeigen soll. */
/** Grenzen der Anschlussleisten einer Vorlage. */
export const ANSCHLUESSE_HOECHSTENS = 8;
export const ANSCHLUSS_HALTE_HOECHSTENS = 12;
/** Mindestübergang in Minuten, wenn die Leiste keinen nennt. */
export const ANSCHLUSS_UEBERGANG_VORGABE = 3;
export const ANSCHLUSS_UEBERGANG_HOECHSTENS = 30;
/** So viele Minuten vor der Abfahrt bzw. nach der Ankunft wird ein Anschluss gesucht. */
export const ANSCHLUSS_FENSTER = 60;

/**
 * Ein Halt einer Anschlussleiste: eine Zeile der Leiste. `stops` nennt wie bei den Zeilen der Tabelle alle
 * Stationen, die die Zeile trifft (die erste ist `stopRef`); fehlt es, gilt allein `stopRef`. So steht in einer
 * Zeile, wer an einer von mehreren Stationen desselben Orts hält (Stadtbahn und Bus an getrennten Haltestellen).
 */
export interface AnschlussHalt {
  stopRef: string;
  label?: string;
  stops?: string[];
}

/**
 * Eine Anschlussleiste: Zubringer (`von`) oder Abbringer (`nach`) an einer Bezugsstation der Tabelle, mit eigenem
 * Linienfilter. Sie steht in der Tabelle unmittelbar über bzw. unter der Bezugsstation.
 */
export interface Anschlussleiste {
  id: string;
  /**
   * `rowId` einer Stationszeile der Tabelle. Die Leiste steht am Block dieser Station (benachbarte Zeilen mit
   * derselben `stationId`); steht ein Bahnhof mehrmals in der Tabelle, gilt genau die genannte Stelle.
   */
  bezug: string;
  richtung: 'von' | 'nach';
  /** Eigener Linienfilter, dieselben Felder und Regeln wie der Filter der Tabelle. */
  lineFilterMode: LineFilterMode;
  linePrimaryText: string;
  lineHardExcludeText: string;
  /** Nur Linien dieser Kategorien; leer = alle. */
  verkehrsmittel: VerkehrsmittelId[];
  /** Bestimmte Linien; hat wie `kursbuch.routeIds` Vorrang vor den Textfeldern. */
  routeIds?: string[];
  /** Anschlussstation, wenn sie nicht die Bezugsstation ist (Fußweg). Die Anschlussstation steht immer als eigene Zeile in der Leiste, auch die Bezugsstation selbst. */
  umstieg?: AnschlussHalt;
  /** Mindestübergang in Minuten, bei `umstieg` samt Fußweg; fehlt: `ANSCHLUSS_UEBERGANG_VORGABE`. */
  uebergang?: number;
  /** Stationen in Fahrtrichtung der Anschlussfahrt. */
  halte: AnschlussHalt[];
}

export interface SignetWahl {
  name: string;
  verkehrsmittel: VerkehrsmittelId;
  unternehmen: string;
  /**
   * Hauptlinie der Tabelle. Sind welche gewählt, stehen die Signets der übrigen kleiner; ist es genau eine, nennt
   * die Zeile „Linie“ im Tabellenkopf nur die abweichenden Linien.
   */
  haupt?: true;
}

/** So viele Signets nimmt `KursbuchZusatz.signete` höchstens auf. */
export const SIGNETE_HOECHSTENS = 60;

/** Vorgabe für `KursbuchZusatz.schnellerToleranz` in Minuten. */
export const SCHNELLER_TOLERANZ_VORGABE = 5;

export interface VorlagenDatei {
  schemaVersion: 1;
  savedAt: string;
  timetable: FahrplantabelleTimetablePersisted;
  kursbuch?: KursbuchZusatz;
}

// ---- Tagesauswahl ----

/**
 * Tagesarten. `mo-fr` wählt selbst: Unterscheidet sich der Fahrplan an Schul- und Ferientagen,
 * steht es für die Art, die als nächste gilt, sonst für alle Tage Montag bis Freitag.
 */
export type Tagesart = 'mo-fr' | 'mo-fr-schule' | 'mo-fr-ferien' | 'sa' | 'so';
const TAGESARTEN: readonly string[] = ['mo-fr', 'mo-fr-schule', 'mo-fr-ferien', 'sa', 'so'];

export type Tagesauswahl =
  | { art: Tagesart }
  | { art: 'tag'; datum: string }
  | { art: 'bereich'; von: string; bis: string }
  /** Einzelne Tage, aufsteigend, mit Komma getrennt. */
  | { art: 'tage'; daten: string[] }
  | { art: 'gruppen'; ids: string[] };

function istDatum(text: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** Liest den Adress-Parameter `tage`. Fehlt er, gilt Mo–Fr. Unlesbar → null. */
export function parseTagesauswahl(text: string | undefined): Tagesauswahl | null {
  if (text === undefined || text === '') return { art: 'mo-fr' };
  if (TAGESARTEN.includes(text)) return { art: text as Tagesart };
  if (text.startsWith('g:')) {
    const ids = text.slice(2).split(',').filter(Boolean);
    if (ids.length === 0 || !ids.every((id) => /^[0-9a-f]{4,40}$/.test(id))) return null;
    return { art: 'gruppen', ids };
  }
  if (istDatum(text)) return { art: 'tag', datum: text };
  if (text.includes(',')) {
    const daten = text.split(',');
    if (daten.length > 60 || !daten.every((d, i) => istDatum(d) && (i === 0 || daten[i - 1] < d))) return null;
    return { art: 'tage', daten };
  }
  const teile = text.split('..');
  if (teile.length === 2 && istDatum(teile[0]) && istDatum(teile[1]) && teile[0] <= teile[1]) {
    return { art: 'bereich', von: teile[0], bis: teile[1] };
  }
  return null;
}

export function formatTagesauswahl(a: Tagesauswahl): string {
  switch (a.art) {
    case 'tag':
      return a.datum;
    case 'bereich':
      return `${a.von}..${a.bis}`;
    case 'tage':
      return a.daten.join(',');
    case 'gruppen':
      return `g:${a.ids.join(',')}`;
    default:
      return a.art;
  }
}

// ---- API ----

/** Eine Quelle der Fahrplandaten mit ihrer Lizenz, für die öffentliche Seite „Datenquellen und Lizenzen“. */
export interface Datenquelle {
  herausgeber: string;
  /** Name des Datensatzes; leer, wenn nicht angegeben. */
  datensatz: string;
  /** Adresse der Quelle; leer, wenn nicht angegeben. */
  seite: string;
  /** SPDX-Kennung (`CC-BY-4.0`) oder ein freier Text. */
  lizenz: string;
  /** Adresse des Lizenztexts; leer = aus der SPDX-Kennung, soweit bekannt. */
  lizenzSeite: string;
}

export interface Quellenangaben {
  quellen: Datenquelle[];
  /** Zusätzliche Sätze, etwa zur Aufbereitung der Daten. */
  hinweise: string[];
}

const LIZENZEN: Record<string, { name: string; seite: string }> = {
  'CC0-1.0': { name: 'CC0 1.0 (gemeinfrei)', seite: 'https://creativecommons.org/publicdomain/zero/1.0/deed.de' },
  'CC-BY-4.0': { name: 'CC BY 4.0 (Namensnennung)', seite: 'https://creativecommons.org/licenses/by/4.0/deed.de' },
  'CC-BY-SA-4.0': { name: 'CC BY-SA 4.0 (Namensnennung, Weitergabe unter gleichen Bedingungen)', seite: 'https://creativecommons.org/licenses/by-sa/4.0/deed.de' },
  'DL-DE-BY-2.0': { name: 'Datenlizenz Deutschland – Namensnennung 2.0', seite: 'https://www.govdata.de/dl-de/by-2-0' },
  'ODbL-1.0': { name: 'Open Database License 1.0', seite: 'https://opendatacommons.org/licenses/odbl/1-0/' },
};

/** Name und Adresse einer Lizenz: bekannte SPDX-Kennungen ausgeschrieben, alles andere wie angegeben. */
export function lizenzAngabe(q: Pick<Datenquelle, 'lizenz' | 'lizenzSeite'>): { name: string; seite: string } {
  const bekannt = LIZENZEN[q.lizenz];
  return { name: bekannt?.name ?? q.lizenz, seite: q.lizenzSeite || bekannt?.seite || '' };
}

export interface Uebersicht {
  feed: { von: string; bis: string; version: string | null; herausgeber: string | null };
  verkehrsmittel: { id: VerkehrsmittelId; name: string; linien: number }[];
  /** `land`: ISO-Kürzel des Landes in Kleinbuchstaben (`de`), leer wenn unbekannt. Derselbe Name kann in mehreren Ländern vorkommen. */
  unternehmen: { name: string; linien: number; land: string }[];
  /** Systeme aus `systeme.json` mit befahrenen Linien; derselbe Name in zwei Ländern steht zweimal. */
  systeme: { name: string; linien: number; land: string }[];
  /** Alle Länder des Bestands mit ihrer Linienzahl, auch wenn die übrigen Angaben nur für eines gelten. */
  laender: { land: string; linien: number }[];
  gesamt: { familien: number; strecken: number };
  /** Dürfen Fahrgäste eigene Tabellen anlegen (Schalter EIGENE_TABELLEN)? */
  eigeneTabellen: boolean;
  /** Hat der Betreiber ein Impressum hinterlegt? */
  impressum: boolean;
}

export interface VorlageKurz {
  id: string;
  titel: string;
  richtung: string;
  gegenrichtungId: string | null;
}

export interface LinieKurz extends SignetGestalt {
  name: string;
  verkehrsmittel: VerkehrsmittelId;
  unternehmen: string;
  farbe: string | null;
  textfarbe: string | null;
  vorlagen: VorlageKurz[];
  /**
   * Nur bei einer Linienfamilie, die in der Liste zwischen den Linien steht: die Signets ihrer Linien.
   * `vorlagen` nennt dann die Tabelle der Familie, `name` die Linie, hinter der sie einsortiert ist.
   */
  familie?: LinienSignet[];
  /** Das System, unter dem dieser Eintrag in einer nach System gegliederten Liste steht; ohne Angabe steht er unter seinem Unternehmen. */
  system?: string;
}

/** Umriss eines Liniensignets; ohne Angabe das übliche abgerundete Feld. */
export type SignetForm = 'rechteck' | 'abgerundet' | 'pille' | 'kreis' | 'sechseck' | 'trapez';

/** Form und Randfarbe eines Signets, wenn die Linienfarben-Sammlung sie kennt. */
export interface SignetGestalt {
  form?: SignetForm | null;
  /** Sechs Hex-Ziffern. */
  rand?: string | null;
}

/** Was ein Liniensignet braucht. */
export interface LinienSignet extends SignetGestalt {
  name: string;
  verkehrsmittel: VerkehrsmittelId;
  farbe: string | null;
  textfarbe: string | null;
  /** Die Tabelle nennt Hauptlinien (`SignetWahl.haupt`) und diese ist keine: Ihr Signet steht kleiner. */
  neben?: true;
}

/** Linie in den Spalten einer Tabelle; `vorlageId` führt zur Tabelle nur dieser Linie. */
export interface TabellenLinie extends LinienSignet {
  /** Die Linie fährt nur als Anschluss einer Leiste oder als Abschnitt einer Durchbindung: Sie steht in der Legende, nicht in Titel und Linienzeile. */
  nurAnschluss?: true;
  /** Hauptlinie der Tabelle (`SignetWahl.haupt`). */
  haupt?: true;
  unternehmen: string;
  vorlageId: string | null;
}

/** Gesamttabelle mit mehreren Linien: Linienfamilie oder Strecke. */
export interface GesamtKurz {
  id: string;
  art: 'familie' | 'strecke';
  titel: string;
  gegenrichtungId: string | null;
  linien: LinienSignet[];
}

export interface GesamtSeite {
  eintraege: GesamtKurz[];
  gesamt: number;
  seite: number;
  seitenGroesse: number;
}

export interface LinienSeite {
  linien: LinieKurz[];
  /** Zahl aller Einträge der Auswahl, Linienfamilien eingeschlossen. */
  gesamt: number;
  /** So viele davon sind Linienfamilien. */
  familien: number;
  /** Zahl der verschiedenen Linien der Auswahl, ohne Familien; eine Linie unter zwei Systemen zählt einmal. */
  verschieden: number;
  seite: number;
  seitenGroesse: number;
}

/** Sekunden seit Betriebstagsbeginn | Durchfahrt | leer. */
/** Sekunden seit Mitternacht, '|' = fährt durch, 'h' = hält ohne Zeitangabe im Feed, null = fährt hier nicht. */
export type Zelle = number | '|' | 'h' | null;

export interface TabellenZeile {
  name: string;
  /** Steig (platform_code): der Grundsteig der Zeile, sonst der gemeinsame Steig aller Fahrten, wenn derselbe Bahnhof mehrmals hintereinander steht oder die Vorlage einen Steig nennt. */
  steig?: string;
  art: 'an' | 'ab' | 'beide';
  einrueckung: number;
  trennlinie: boolean;
  /** Kennungen der Bahnhöfe dieser Zeile, für die Abfahrtstafel der Station. */
  bahnhoefe?: string[];
  /** Lage der Station (Breite, Länge in Grad), soweit der Fahrplan sie kennt: für die Abstände im Bildfahrplan. */
  lage?: [number, number];
}

/** Eine Fahrt an der Station der Abfahrtstafel. Zeiten in Sekunden seit Mitternacht des gezeigten Tags. */
export interface TafelFahrt {
  id: string;
  /** Index in `Abfahrtstafel.linien`. */
  linieNr: number;
  zugnummer: string | null;
  steig: string | null;
  /** null: Die Fahrt beginnt hier oder niemand darf aussteigen. */
  an: number | null;
  /** null: Die Fahrt endet hier oder niemand darf einsteigen. */
  ab: number | null;
  /** Erster Halt der Fahrt; null ohne Ankunft. */
  von: string | null;
  /** Letzter Halt der Fahrt; null ohne Abfahrt. */
  nach: string | null;
  /** Index in `Abfahrtstafel.richtungen`; null bei reinen Ankünften. */
  richtung: number | null;
}

export interface Abfahrtstafel {
  name: string;
  datum: string;
  /** Alle Steige der Fahrten dieses Tags, geordnet; leer steht für „ohne Steigangabe“. */
  steige: string[];
  linien: LinienSignet[];
  /** Große Richtungen: je der fernste Halt, den fast alle ihrer Abfahrten erreichen. */
  richtungen: string[];
  /** Nach Abfahrt (sonst Ankunft) geordnet. */
  fahrten: TafelFahrt[];
  /**
   * Wenden: Paare von Stellen in `fahrten` – die endende Fahrt und die Fahrt, als die dasselbe Fahrzeug (Umlauf
   * der Fahrplandaten) am selben Steig wieder beginnt. Dazwischen bleibt der Steig belegt.
   */
  wenden: [number, number][];
}

/** Durchbindung: dasselbe Fahrzeug kommt als diese Linie von dort bzw. fährt als diese Linie dorthin weiter. */
export interface Durchbindung {
  linie: string;
  /** Start bzw. Ziel der ganzen Fahrtenkette; null, wenn es als Zeile in der Spalte steht. */
  ort: string | null;
  /** Bahnhof, an dem die Fahrt in die andere übergeht. */
  wechsel: string;
}

/** Eine Anschlussleiste der Tabelle: eigene Zeilen neben `Tabelle.zeilen`. */
export interface TabellenLeiste {
  /** Index in `zeilen`: Die Leiste steht bei 'von' vor dieser Zeile, bei 'nach' nach ihr. */
  zeile: number;
  richtung: 'von' | 'nach';
  zeilen: { name: string; bahnhoefe?: string[] }[];
}

/** Die Anschlussfahrt einer Spalte in einer Leiste. */
export interface SpaltenAnschluss {
  /** Index in `Tabelle.linien`. */
  linieNr: number;
  /** Kennung der Anschlussfahrt, für die Zugdetails. */
  fahrt: string;
  /** Je Zeile der Leiste die Zeit in der Zählung der Spalte. */
  zellen: Zelle[];
  /** Die Spalte fährt die Leiste selbst ab (dieselbe Fahrt oder ihre Durchbindung): kein Umstieg, in der Tabelle wie eigene Halte gesetzt. */
  selbst?: true;
}

export interface TabellenSpalte {
  linie: string;
  /** Index in `Tabelle.linien`. */
  linieNr: number;
  /** Zugnummer (trip_short_name), falls der Feed eine nennt. */
  zugnummer: string | null;
  /** Zuggattung nach den Gattungsregeln (ICE, RE …); fehlt, wenn keine Regel greift. */
  gattung?: string | null;
  /** Die Gattung steht als Signet in dieser Farbe und Form (aus der Gattungsregel). */
  gattungSignet?: GattungsSignet;
  /** Start der Fahrt, wenn sie vor der ersten Zeile der Tabelle beginnt. */
  von: string | null;
  /** Ziel der Fahrt, wenn sie über die letzte Zeile der Tabelle hinausgeht. */
  nach: string | null;
  durchVon: Durchbindung | null;
  durchNach: Durchbindung | null;
  fussnote: string | null;
  /** Zeichen eines Hinweises zur ganzen Fahrt (siehe `Tabelle.hinweise`). */
  hinweis: string | null;
  zellen: Zelle[];
  /** Je Zelle das Zeichen eines Hinweises zu diesem Halt; fehlt, wenn die Fahrt keine hat. */
  zellenHinweise?: (string | null)[];
  /** Je Zelle der Steig, wenn die Fahrt dort nicht am Regelhalt der Zeile hält (anderer Steig, andere Station); fehlt, wenn nie. */
  zellenSteige?: (string | null)[];
  /**
   * Je Zelle mit Zeit die andere Zeit desselben Halts, wenn sie abweicht: die Ankunft neben der gezeigten Abfahrt
   * oder umgekehrt. Für den Bildfahrplan, der so die Standzeit zeichnet; fehlt, wenn es keine gibt.
   */
  zellenGegenzeit?: (number | null)[];
  /**
   * Je Zeile eine Zeit, die die Tabelle üblicherweise weglässt: die Ankunft am ersten Halt (in dessen Ankunftszeile),
   * wenn die Fahrt von außerhalb der Tabelle kommt, und die Abfahrt am letzten Halt (in dessen Abfahrtszeile), wenn
   * sie außerhalb weiterfährt. Die Oberfläche setzt sie auf Wunsch in die leere Zelle; fehlt, wenn es keine gibt.
   */
  zellenRand?: (number | null)[];
  /**
   * Vermutete Flügelungen (`kursbuch.fluegel`): Die Fahrt läuft von `von` bis `bis` (Namen der Halte; gleich, wenn
   * sie sich nur an einem Halt trennen oder vereinen) gemeinsam mit einer anderen, `mit` ist deren Zugnummer.
   */
  fluegel?: { von: string; bis: string; mit: string | null }[];
  /** Dazu je Zeile: Liegt sie im gemeinsamen Lauf? Die Tabelle rahmt diese Zellen ein. Fehlt ohne Flügelung. */
  zellenFluegel?: boolean[];
  /**
   * Je Zeile die Linie (Index in `Tabelle.linien`), unter der die Fahrt dort fährt; null an Zeilen ohne Halt. Nur an
   * Spalten, die eine Durchbindung über mehrere Linien zeigen: Der Bildfahrplan färbt jeden Abschnitt nach seiner Linie.
   */
  zellenLinie?: (number | null)[];
  /**
   * Die Fahrten des Feeds hinter dieser Spalte, soweit sie an den gewählten Tagen fahren. Meist eine; mehrere, wenn
   * Fahrten in der Tabelle gleich aussehen, außerhalb davon aber verschieden sind (anderer Laufweg, anderes Unternehmen).
   */
  fahrten: SpaltenFahrt[];
  /** Je Leiste der Tabelle (`Tabelle.leisten`) die Anschlussfahrt dieser Spalte; null = kein Anschluss. */
  leisten?: (SpaltenAnschluss | null)[];
}

export interface SpaltenFahrt {
  /** Kennung für `GET /api/fahrt`. */
  id: string;
  /** Verkehrstage dieser Fahrt relativ zu den gewählten Tagen; leer, wenn sie an allen fährt. */
  tage: string;
}

/** Eine einzelne Fahrt auf ganzer Länge, auch vor und hinter dem Ausschnitt einer Tabelle. */
export interface FahrtDetail {
  id: string;
  linie: string;
  zugnummer: string | null;
  /** Zuggattung nach den Gattungsregeln. */
  gattung?: string | null;
  /** Unternehmen der Route dieser Fahrt; kann von dem der Linie abweichen. */
  unternehmen: string;
  /** Verkehrstage genau dieser Fahrt im ganzen Fahrplanzeitraum; fehlt, wenn der Fahrplan sie an keinem Tag führt. */
  gueltigkeit?: FahrtGueltigkeit;
  halte: FahrtHalt[];
  /**
   * Durchbindungen: Fahrten, als die das Fahrzeug vorher unterwegs war und danach weiterfährt (gleicher Umlauf oder,
   * bei der Eisenbahn, gleiche Zugnummer). Fährt es an verschiedenen Tagen verschieden weiter, je Fall ein Eintrag.
   */
  ketten: FahrtKette[];
}

export interface FahrtGueltigkeit {
  /** Das Muster zwischen erstem und letztem Verkehrstag in der Schreibweise der Fußnoten: „Mo-Fr; nicht 24.12.“. */
  text: string;
  /** Erster und letzter Verkehrstag (JJJJ-MM-TT) und ihre Anzahl. */
  von: string;
  bis: string;
  anzahl: number;
}

/** Eine durchgebundene Fahrt vor oder nach der gezeigten. */
export interface FahrtGlied {
  id: string;
  linie: string;
  zugnummer: string | null;
  gattung?: string | null;
  halte: FahrtHalt[];
}

export interface FahrtKette {
  /** In Fahrtrichtung geordnet: die Fahrten davor, zuletzt die unmittelbar vorausgehende. */
  davor: FahrtGlied[];
  /** Die Fahrten danach, zuerst die unmittelbar folgende. */
  danach: FahrtGlied[];
  /** An so vielen Tagen des Fahrplanzeitraums fährt die Fahrt so; `erster` ist der früheste. */
  anzahl: number;
  erster: string;
  /** Gilt an allen Tagen der Fahrt – oder, nach einem bestimmten Tag gefragt, an diesem. */
  immer: boolean;
}

export interface FahrtHalt {
  name: string;
  /** Kennung des Bahnhofs, für seine Abfahrtstafel; fehlt bei Halten ohne Bahnhof. */
  bahnhof?: string;
  /** Sekunden seit Mitternacht des Betriebstags; ab 86 400 am Folgetag. */
  an: number | null;
  ab: number | null;
  steig: string | null;
  /** 1 = kein Einstieg, 2 = kein Ausstieg, 3 = beides (Betriebshalt). */
  verbot: number;
}

export interface Fussnote {
  zeichen: string;
  text: string;
}

/** Tabelle davor oder danach beim Blättern. */
export interface TabellenNachbar {
  id: string;
  /** Linienname; bei Gesamttabellen leer. */
  linie: string;
  titel: string;
}

export interface Tabelle {
  vorlage: VorlageKurz;
  linie: Omit<LinieKurz, 'vorlagen'>;
  geschwister: VorlageKurz[];
  /**
   * Blättern wie im Kursbuch: Linientabellen in der Reihenfolge der Listen (Verkehrsmittel, Linienname, Unternehmen,
   * je Linie ihre Tabellen), Gesamttabellen unter sich. null am Anfang und Ende und bei Tabellen außerhalb des Verzeichnisses.
   */
  nachbarn: { vor: TabellenNachbar | null; nach: TabellenNachbar | null };
  art: VorlagenArt;
  /** Linien, die in den Spalten vorkommen. */
  linien: TabellenLinie[];
  /** Nur bei eigener Wahl in der Vorlage (`kursbuch.signete`): die Signets der Titelleiste, in dieser Reihenfolge. */
  signete?: LinienSignet[];
  /** Die Vorlage wünscht Taktverkehr zusammengefasst (`kursbuch.takt`); das Zusammenfassen selbst geschieht in der Anzeige. */
  takt?: boolean;
  /** false: Die Zeile „Zugnummer“ entfällt (`kursbuch.zugnummern`, sonst nach Verkehrsmittel). Die Spalten nennen die Nummern trotzdem. */
  zugnummern?: boolean;
  /** true: Die Zeile „Gattung“ steht (`kursbuch.gattungen`, sonst nur mit Fernverkehr in der Tabelle). Die Spalten nennen die Gattung in jedem Fall. */
  gattungen?: boolean;
  /** Bei einer Linientabelle: Gesamttabellen gleicher Richtung, an denen die Linie beteiligt ist. */
  gesamt: GesamtKurz[];
  /** Namen der geltenden Feiertags- und Schulferienregel; `schulferien` ist null, wenn keine hinterlegt sind. */
  regeln: { feiertage: string; schulferien: string | null };
  tage: {
    /** Die gezeigte Auswahl; bei `mo-fr` in der Anfrage kann es `mo-fr-schule` oder `mo-fr-ferien` sein. */
    auswahl: string;
    anzahl: number;
    von: string | null;
    bis: string | null;
    /** Tagesarten, die diese Tabelle zur Wahl stellt. */
    tagesarten: Tagesart[];
    /** Tage, deren Fahrplan deutlich von dem ihrer Tagesart abweicht; Tage mit gleichem Fahrplan bilden eine Gruppe. */
    abweichend: string[][];
  };
  zeilen: TabellenZeile[];
  /** Anschlussleisten; fehlt ohne solche. */
  leisten?: TabellenLeiste[];
  /**
   * 'an': Die Tabelle zeigt neben anderem auch Fernverkehr, als Fahrt oder als Anschluss. 'aus': Er ist auf Wunsch
   * weggelassen (nur Nahverkehr). Fehlt, wenn es nichts wegzulassen gibt.
   */
  fernverkehr?: 'an' | 'aus';
  spalten: TabellenSpalte[];
  fussnoten: Fussnote[];
  /** Hinweise des Feeds (Voranmeldung, „nur zum Einstieg“ …); ohne Zeichen: gilt für alle Fahrten der Tabelle. */
  hinweise: { zeichen: string | null; text: string }[];
  sondertage: string[];
}

export interface Tagesgruppe {
  id: string;
  text: string;
  anzahl: number;
  beispielTag: string;
  /** Alle Tage der Gruppe im gezeigten Zeitraum, aufsteigend (JJJJ-MM-TT). */
  tage: string[];
}

/** Stand der Anmeldung an der Verwaltung. */
export interface AdminSitzung {
  /** false = ADMIN_PASSWORT ist nicht gesetzt. */
  eingerichtet: boolean;
  angemeldet: boolean;
}

export interface AdminMeldung {
  /** ISO-Zeitstempel. */
  zeit: string;
  text: string;
}

/** Zustand der Installation für die Verwaltung. */
export interface AdminZustand {
  feed: {
    herausgeber: string | null; version: string | null; von: string; bis: string; importiertAm: string; dbBytes: number | null;
    /** Bei mehreren Feeds: Kennung und Ende der Gültigkeit je Feed; sonst leer. */
    feeds: { kennung: string; bis: string }[];
  };
  /** Sichtbare Vorlagen nach Art; `ausgeblendet` zählt die gesperrten und die noch nicht freigegebenen. */
  vorlagen: { linien: number; familien: number; strecken: number; uebersprungen: number; ausgeblendet: number };
  kalender: { betriebsart: string; schulferien: { quelle: string; tage: number } | null };
  einstellungen: {
    feiertage: string;
    kalenderregeln: string;
    gtfsUrl: string | null;
    datenOrdner: string;
    port: number;
    proxyVertrauen: boolean;
  };
  version: string;
  gestartetAm: string;
  /** Kam die Anfrage nach dem Zustand über HTTPS? */
  https: boolean;
  /** Neueste zuerst, höchstens 200. */
  meldungen: AdminMeldung[];
}

/** Eine Zeile im Vorlagenbaum der Verwaltung: Hin- und Rückrichtung einer Tabelle. */
export interface AdminVorlagenZeile {
  /** Kennungen: Hinrichtung, dann Rückrichtung, falls vorhanden. */
  ids: string[];
  art: VorlagenArt;
  /** Titel der Hinrichtung. */
  titel: string;
  /** true, sobald eine der Richtungen ausgeblendet (gesperrt oder noch nicht freigegeben) ist. */
  ausgeblendet: boolean;
  /** Eine der Richtungen wurde in der Verwaltung bearbeitet: Der Generator überschreibt sie nur auf ausdrücklichen Wunsch. */
  bearbeitet: boolean;
  /** Vom Generator angelegt, aber die Linie gibt es in den Fahrplandaten nicht mehr: lässt sich nicht neu erzeugen. */
  verwaist: boolean;
  /** Die Vorlage gilt für beide Richtungen; die Gegenrichtung hat die Kennung `gegenKennung(ids[0])`. */
  beideRichtungen?: true;
}

/** Auftrag an den Generator aus der Verwaltung. */
export interface ErzeugeAuftrag {
  /** Nur diese Vorlagen; ohne Angabe alle. */
  ids?: string[];
  /** Vorhandene Vorlagen überschreiben; sonst entstehen nur fehlende. */
  ueberschreiben?: boolean;
  /** Mit `ueberschreiben` auch in der Verwaltung bearbeitete Vorlagen überschreiben. */
  auchBearbeitete?: boolean;
  /** Ohne `ids`: auch Familien und Strecken anlegen, wo es noch keine gibt. */
  gesamt?: boolean;
}

export interface ErzeugeErgebnis {
  geschrieben: number;
  uebersprungen: number;
  /** Davon verschont, weil in der Verwaltung bearbeitet. */
  bearbeitet: number;
  /** Verlangte Vorlagen, die sich aus den Fahrplandaten nicht (mehr) erzeugen lassen. */
  fehlend?: string[];
}

export interface AdminVorlagenLinie extends SignetGestalt {
  schluessel: string;
  name: string;
  unternehmen: string;
  farbe: string | null;
  textfarbe: string | null;
  /** Alle Vorlagen, in denen die Linie vorkommt: eigene Tabellen, dann Familien, dann Strecken. */
  vorlagen: AdminVorlagenZeile[];
}

export interface AdminVorlagenBaum {
  /** Einzelne Vorlagen (Dateien), nicht Zeilen. */
  zahlen: { sichtbar: number; ausgeblendet: number };
  /** Vorlagenarten, deren Vorlagen erst nach Freigabe gezeigt werden. */
  erstNachFreigabe: GesamtArt[];
  /** Gegliedert wie die Seiten für Fahrgäste: Land (ISO-Kürzel, leer = ohne bekanntes Land), Verkehrsmittel, Unternehmen, Linie. */
  laender: {
    land: string;
    verkehrsmittel: { id: VerkehrsmittelId; name: string; unternehmen: { name: string; linien: AdminVorlagenLinie[] }[] }[];
  }[];
}

/** Alle Linien des Baums in seiner Reihenfolge. */
export function linienImBaum(baum: Pick<AdminVorlagenBaum, 'laender'>): AdminVorlagenLinie[] {
  return baum.laender.flatMap((l) => l.verkehrsmittel.flatMap((v) => v.unternehmen.flatMap((u) => u.linien)));
}

// ---- Verwaltung: Daten ----

/** Eine Zeile aus `verkehrsmittel.json`: Linien eines Unternehmens, die der Feed falsch einordnet. */
export interface VerkehrsmittelVorgabe {
  unternehmen: string;
  /** Nur diese Linie; ohne Angabe alle Linien des Unternehmens. */
  linie?: string;
  /** Nur Linien, die der Feed unter diesem Verkehrsmittel führt. */
  statt?: VerkehrsmittelId;
  verkehrsmittel: VerkehrsmittelId;
}

/**
 * Eine Auswahl aus `systeme.json`: welche Linien zu einem System gehören. Alle genannten Bedingungen müssen
 * zutreffen; mindestens eine außer `ohne` muss da sein.
 */
export interface SystemAuswahl {
  /** Kennung des Feeds (Anfang der Routenkennung vor dem Doppelpunkt). */
  feed?: string;
  unternehmen?: string;
  verkehrsmittel?: VerkehrsmittelId;
  /** Liniennamen, einer davon. */
  linien?: string[];
  /** Regulärer Ausdruck, der im Liniennamen vorkommen muss. */
  muster?: string;
  /** Liniennamen, die trotzdem nicht dazugehören. */
  ohne?: string[];
  /** Name eines Bahnhofs, den die Linie bedient: trennt gleichnamige Linien eines Unternehmens. */
  halt?: string;
}

/** Ein System aus `systeme.json` (S-Bahn RheinNeckar, ein Netz, ein Verbund): Eine Linie gehört dazu, wenn eine Auswahl zutrifft. */
export interface SystemVorgabe {
  name: string;
  /** Kategorie des Systems: In der Gliederung nach System zählen alle seine Linien dazu, gleich wie sie selbst eingestuft sind. */
  verkehrsmittel?: VerkehrsmittelId;
  auswahl: SystemAuswahl[];
}

/** Worauf das Muster einer Gattungsregel angewandt wird: Linienname kurz, lang, Fahrtziel (trip_headsign) oder Zugnummer. */
export type GattungsFeld = 'linie' | 'langname' | 'ziel' | 'zugnummer';
export const GATTUNGS_FELDER: { id: GattungsFeld; name: string }[] = [
  { id: 'linie', name: 'Linienname' },
  { id: 'langname', name: 'langer Linienname' },
  { id: 'ziel', name: 'Fahrtziel' },
  { id: 'zugnummer', name: 'Zugnummer' },
];

/**
 * Eine Zeile aus `gattungen.json`: Welche Fahrten welche Zuggattung tragen. Alle Bedingungen sind freiwillig und
 * müssen gemeinsam zutreffen; von oben nach unten gilt die erste passende Regel.
 */
export interface GattungsRegel {
  /** Kennung des Feeds (Anfang der Routenkennung vor dem Doppelpunkt). */
  feed?: string;
  unternehmen?: string;
  verkehrsmittel?: VerkehrsmittelId;
  /** route_type des Feeds, einer davon. */
  typ?: number[];
  /** Zugnummern, einzeln („85012“) oder als Bereich („85100-85199“); führende Nullen zählen nicht. */
  zugnummern?: string[];
  /** Regulärer Ausdruck, der im `feld` (ohne Angabe: Linienname) vorkommen muss. */
  muster?: string;
  feld?: GattungsFeld;
  /** Die Gattung; `$1` … `$9` stehen für die Klammern des Musters. Leer: Diese Fahrten tragen keine Gattung. */
  gattung: string;
  /** Mit Farbe steht die Gattung als Signet: sechs Hex-Ziffern ohne `#`. Textfarbe, Rand und Form sind freiwillig. */
  farbe?: string;
  textfarbe?: string;
  rand?: string;
  form?: SignetForm;
}

/** Aussehen einer Gattung, die als Signet steht. */
export type GattungsSignet = Pick<GattungsRegel, 'textfarbe' | 'rand' | 'form'> & { farbe: string };

/** Gelten, solange es keine `gattungen.json` gibt. */
export const GATTUNGS_VORGABEN: GattungsRegel[] = [
  // Fernverkehr: Nennt der Linienname die Gattung („NJ“, „ICE 28“), gilt sie; sonst (DB: „42“) der Typ des Feeds.
  { verkehrsmittel: 'fernverkehr', feld: 'linie', muster: '^([A-Za-z]+)', gattung: '$1' },
  { typ: [101], gattung: 'ICE' },
  { typ: [102], gattung: 'IC' },
  { typ: [103], gattung: 'IR' },
  // Tokio: Die Gattung steht in Klammern vor dem Fahrtziel, „(特急 Limited Express) 新宿 Shinjuku“. Es gilt die japanische
  // Bezeichnung; eine Übersetzung ist eine eigene Regel darüber (Muster „^\\(特急“, Gattung nach Wahl).
  { feed: 'jp-tokyo-rail', feld: 'ziel', muster: '^\\(([^) ]+)', gattung: '$1' },
  { verkehrsmittel: 'regionalverkehr', feld: 'linie', muster: '^([A-Za-z]+)\\s*\\d', gattung: '$1' },
  { verkehrsmittel: 'sbahn', feld: 'linie', muster: '^([A-Za-z]+)\\s*\\d', gattung: '$1' },
];

/** Eine Zeile aus `linienfarben.json`: Sie geht der Farbe aus Feed und Sammlung vor. */
export interface EigeneLinienfarbe {
  unternehmen: string;
  linie: string;
  /** Sechs Hex-Ziffern ohne `#`. */
  farbe: string;
  textfarbe?: string | null;
  rand?: string | null;
  /** Ohne Angabe bleibt die Form aus der Sammlung. */
  form?: SignetForm | null;
}

export const SIGNET_FORMEN: { id: SignetForm; name: string }[] = [
  { id: 'rechteck', name: 'Rechteck' },
  { id: 'abgerundet', name: 'abgerundet' },
  { id: 'pille', name: 'Pille' },
  { id: 'kreis', name: 'Kreis' },
  { id: 'sechseck', name: 'Sechseck' },
  { id: 'trapez', name: 'Trapez' },
];

/** Was die Seite „Daten“ der Verwaltung bearbeitet. */
export interface AdminDaten {
  verkehrsmittel: VerkehrsmittelVorgabe[];
  quellen: Quellenangaben;
  linienfarben: EigeneLinienfarbe[];
  /** Die geltenden Gattungsregeln: aus `gattungen.json`, sonst die Vorgaben. */
  gattungen: GattungsRegel[];
  /** Die Systeme aus `systeme.json` mit der Zahl ihrer Linien im Bestand. */
  systeme: SystemStand[];
  /** Ist `systeme.json` nicht lesbar: warum. Gespeichert wird dann nicht, sonst ginge ihr Inhalt verloren. */
  systemeFehler?: string;
  /** Kennungen der Feeds im Bestand, als Vorschläge. */
  feeds: string[];
  /** Namen der Unternehmen im Bestand, als Vorschläge. */
  unternehmen: string[];
}

/** Fahrten einer Linie, über die dieselbe Gattungsregel entscheidet. */
export interface GattungsProbeZeile {
  unternehmen: string;
  linie: string;
  verkehrsmittel: VerkehrsmittelId;
  /** Stelle der entscheidenden Regel (ab 0); null, wenn keine passt. */
  regel: number | null;
  /** Die Gattung dieser Fahrten; null, wenn keine Regel passt oder die Regel sie ausnimmt. */
  gattung: string | null;
  fahrten: number;
  /** Eine der Fahrten, zum Wiedererkennen. */
  beispiel: { zugnummer: string | null; ziel: string };
}

/** Welche Regeln über die Fahrten einer Linie oder Zugnummer entscheiden; `mehr`, wenn nicht alle Fahrten geprüft wurden. */
export interface GattungsProbe {
  zeilen: GattungsProbeZeile[];
  mehr: boolean;
}

/** Ein System mit dem, was es im Bestand trifft. */
export interface SystemStand extends SystemVorgabe {
  /** So viele befahrene Linien gehören zum System. */
  linien: number;
}

/** Welche Linien eine Auswahl träfe; `linien` nennt höchstens die ersten 200. */
export interface SystemVorschau {
  gesamt: number;
  linien: { name: string; verkehrsmittel: VerkehrsmittelId; unternehmen: string }[];
}

/** Ein Vorschlag der Verwaltung für ein System: Linien, die noch in keinem stehen und zusammengehören dürften. */
export interface SystemVorschlag {
  /** Woher er kommt: Kürzel der Linienfarben-Sammlung, getrenntes Netz eines Unternehmens oder Unternehmensname. */
  quelle: 'kuerzel' | 'zusammenhang' | 'name';
  /** Das Kürzel, der Bahnhof mit den meisten Linien des Netzes oder der Unternehmensname; nur für die Verwaltung. */
  hinweis: string;
  /** Namensvorschlag, nur bei `quelle: 'name'`. */
  name: string | null;
  verkehrsmittel: VerkehrsmittelId;
  unternehmen: string[];
  linien: string[];
  /** Fertig zum Übernehmen in ein System. */
  auswahl: SystemAuswahl[];
}

/** Was das Speichern der Verkehrsmittel am Bestand geändert hat. */
export interface VerkehrsmittelErgebnis {
  linien: number;
  /** Neu erzeugte Vorlagen der betroffenen Linien. */
  erzeugt: number;
  /** Weitere Vorlagen (in der Verwaltung bearbeitete), in denen nur das Verkehrsmittel wechselte. */
  angepasst: number;
}

/** Eine Linie des Bestands zur Auswahl in der Verwaltung (umstufen, zusammenführen). */
export interface AdminLinie {
  id: number;
  name: string;
  verkehrsmittel: VerkehrsmittelId;
  unternehmen: string;
  fahrten: number;
  /** Zahl der Routen des Feeds, aus denen die Linie besteht. */
  routen: number;
  /** Enden des meistbefahrenen Laufwegs. */
  von: string;
  nach: string;
}

/** Was das Umstufen oder Zusammenführen von Hand am Bestand geändert hat. */
export interface LinienErgebnis {
  /** Umgestufte bzw. in einer anderen aufgegangene Linien. */
  linien: number;
  /** Neu erzeugte oder angepasste Vorlagen. */
  erzeugt: number;
  /** Entfernte Vorlagen aufgegangener Linien. */
  entfernt: number;
}

// ---- Vorlageneditor ----

/** Eine Linie des Fahrplans zur Auswahl im Editor. */
export interface EditorLinie extends SignetGestalt {
  /** `kursbuch.linie` der Linienvorlagen dieser Linie; leer, wenn es keine gibt. */
  schluessel: string;
  name: string;
  verkehrsmittel: VerkehrsmittelId;
  unternehmen: string;
  farbe: string | null;
  textfarbe: string | null;
  routeIds: string[];
  /** Nur unter `amWeg`: Fahrten der Linie, die mindestens zwei Halte der Vorlage bedienen (so viele kämen in die Tabelle). */
  fahrten?: number;
}

/** Treffer der Haltsuche: ein Bahnhof mit seinen Steigen. */
export interface EditorHalt {
  ref: string;
  name: string;
  /** Bis zu sechs Liniennamen, zur Unterscheidung gleichnamiger Halte. */
  linien: string[];
  /** Nur bei Bahnhöfen mit mehreren Steigen. */
  /** `steig`: Bezeichnung aus dem Feed (platform_code), sofern vorhanden. */
  steige: { ref: string; name: string; steig?: string | null }[];
}

/** Was der Editor über eine Vorlage wissen muss, um sie ohne technische Kennungen zu zeigen. */
/** Fehler der Auskunft, der nur das Speichern hindert: Eine angefangene Vorlage hat ihn von Natur aus. */
export const FEHLER_ZU_WENIG_HALTE = 'Die Vorlage braucht mindestens zwei Halte.';

export interface VorlagenAuskunft {
  /** Je Haltzeile, in Reihenfolge der Datei. */
  zeilen: {
    rowId: string; name: string; steig: string | null; unbekannt: boolean;
    /** Alle Halte, die die Zeile trifft (`stops`, sonst `stopRef`), mit Anzeigenamen; der erste ist der Regelhalt. */
    halte: { ref: string; name: string; unbekannt: boolean }[];
    /** Steige der Bahnhöfe dieser Zeile, zur Wahl des Grundsteigs. */
    steige: { ref: string; name: string }[];
  }[];
  /** Linien hinter `kursbuch.routeIds`; `fehlend` zählt Routen, die der Feed nicht kennt. */
  gewaehlt: { linien: EditorLinie[]; fehlend: number };
  /**
   * Linien, die mindestens einen Halt der Vorlage bedienen, zur Auswahl; höchstens 200. Zuerst die Verkehrsmittel
   * der gewählten Linien, darin nach `fahrten` absteigend.
   */
  amWeg: EditorLinie[];
  /** Je Anschlussleiste (`kursbuch.anschluesse`): die Linien hinter ihren `routeIds` und die Namen ihrer Halte. */
  anschluesse?: {
    id: string;
    linien: EditorLinie[];
    halte: { ref: string; name: string; unbekannt: boolean }[];
    umstieg: { ref: string; name: string; unbekannt: boolean } | null;
  }[];
  /** Fehler, mit denen die Vorlage nicht gespeichert würde. */
  fehler: string[];
}

// ---- Import in der Verwaltung ----

/** Ein Feed in der Liste der Verwaltung. */
export interface AdminFeed {
  /** Steht als `kennung:` vor allen IDs dieses Feeds. */
  kennung: string;
  /** http(s)-Adresse oder Datei auf dem Server; Adressen ohne Zugangsdaten. */
  quelle: string;
  /** ISO-Kürzel in Kleinbuchstaben (`de`); leer = unbekannt. */
  land: string;
  /**
   * Stichtag (ISO-Datum), etwa der Fahrplanwechsel: Fahrten, die ab diesem Tag nicht mehr verkehren, bilden keine
   * Linien und Tabellen. Fehlt: kein Stichtag.
   */
  tabellenAb?: string;
  /** Verkehrsmittel, die der Import aus diesem Feed auslässt, etwa weil ein anderer Feed sie besser liefert. */
  ohneVerkehrsmittel?: VerkehrsmittelId[];
  /**
   * Feeds mit Adresse: wann die Datei auf dem Server geholt wurde (ISO), null solange sie fehlt. Fehlt bei
   * hochgeladenen Feeds.
   */
  heruntergeladenAm?: string | null;
}

export interface ImportOptionen {
  /** `alle` überschreibt auch vorhandene Vorlagen (außer in der Verwaltung bearbeitete). */
  vorlagen: 'fehlende' | 'alle';
  /** Nur Tabellen je Linie und Richtung, keine Linienfamilien und Strecken. */
  nurLinien: boolean;
  /** Die Feeds nicht neu einlesen: nur Linien und Laufwege der geladenen Daten neu berechnen. */
  ohneEinlesen?: boolean;
  /**
   * Ohne Angabe liest der Import die schon heruntergeladenen Dateien und holt nur, was fehlt. `vorher` holt erst
   * alle Feeds neu, `nur` holt sie und importiert nicht.
   */
  herunterladen?: 'nur' | 'vorher';
  /** Bei `herunterladen: 'nur'`: nur den Feed mit dieser Kennung. */
  nurFeed?: string;
}

export interface AdminImport {
  /** Die Feeds, die der nächste Import lädt. */
  feeds: AdminFeed[];
  /** Was die laufende Datenbank enthält. */
  geladen: { kennung: string; land: string; von: string; bis: string }[];
  /** ISO-Zeitstempel des Imports der laufenden Datenbank. */
  importiertAm: string;
  /** Der laufende oder zuletzt beendete Import seit dem Start des Servers. */
  auftrag: {
    laeuft: boolean;
    gestartetAm: string;
    beendetAm: string | null;
    /** Meldung, wenn der Import fehlschlug; die bisherigen Daten gelten dann weiter. */
    fehler: string | null;
    /** Fortschritt, älteste zuerst; nur die jüngsten Zeilen. */
    meldungen: string[];
  } | null;
}

/** Ein Feed aus dem Katalog von Transitous. */
export interface KatalogFeed {
  /** Dateiname ohne `.gtfs.zip`, z. B. `de_KVV`. */
  name: string;
  land: string;
  kennung: string;
  adresse: string;
  /** ISO-Zeitstempel der Datei, leer wenn nicht lesbar. */
  geaendert: string;
  bytes: number;
}

/**
 * Ab welcher Zoomstufe der Karte die Linien eines Verkehrsmittels erscheinen. Die Stationen folgen eine Stufe
 * später (`KARTEN_STATIONEN_SPAETER`), damit erst das Netz und dann seine Punkte zu sehen sind.
 */
export const KARTEN_ZOOM: Record<VerkehrsmittelId, number> = {
  fernverkehr: 5,
  regionalverkehr: 7,
  sbahn: 9,
  faehre: 9,
  ubahn: 11,
  tram: 11,
  seilbahn: 12,
  sonstige: 12,
  bus: 13,
  rufbus: 13,
};
export const KARTEN_STATIONEN_SPAETER = 1;

/**
 * Schalter für die eingefrorene Liniensicht der Karte: je Linie ein Strich in ihrer Farbe, dazu die Zeitscheiben.
 * Aus: Die Karte zeichnet Bänder je Verkehrsmittel mit den Signets der Linien, und der Server rechnet keine
 * Zeitscheiben (das Netz ist dann deutlich schneller gebaut).
 */
export const KARTEN_LINIENSICHT: boolean = false;

/**
 * Zeitscheiben der Karte: Tagesart und Stunden des Kalendertags. `bis` über 24 reicht in den Folgetag (20–26: abends
 * bis 2 Uhr, die letzten Fahrten des Tages); die Nacht (2–4) zählt zu dem Tag, an dessen frühem Morgen sie liegt.
 * Die Grenzen folgen dem Angebot im deutschen Bestand: Morgenspitze 6–9, Tal 9–12, Schul- und Nachmittagsspitze
 * 12–17, danach fällt die Zahl der Linien; am Wochenende ist das Tagesnetz samstags ab 8, sonntags ab 9 Uhr da.
 */
export interface KartenScheibe {
  gruppe: string;
  name: string;
  tage: 'mo-fr' | 'sa' | 'so' | 'sa-so';
  /** Stunden, `bis` ausgeschlossen. */
  von: number;
  bis: number;
}
export const KARTEN_SCHEIBEN: KartenScheibe[] = [
  { gruppe: 'Mo–Fr', name: '4–6', tage: 'mo-fr', von: 4, bis: 6 },
  { gruppe: 'Mo–Fr', name: '6–9', tage: 'mo-fr', von: 6, bis: 9 },
  { gruppe: 'Mo–Fr', name: '9–12', tage: 'mo-fr', von: 9, bis: 12 },
  { gruppe: 'Mo–Fr', name: '12–17', tage: 'mo-fr', von: 12, bis: 17 },
  { gruppe: 'Mo–Fr', name: '17–20', tage: 'mo-fr', von: 17, bis: 20 },
  { gruppe: 'Mo–Fr', name: '20–2', tage: 'mo-fr', von: 20, bis: 26 },
  { gruppe: 'Sa', name: '4–8', tage: 'sa', von: 4, bis: 8 },
  { gruppe: 'Sa', name: '8–20', tage: 'sa', von: 8, bis: 20 },
  { gruppe: 'Sa', name: '20–2', tage: 'sa', von: 20, bis: 26 },
  { gruppe: 'So', name: '4–9', tage: 'so', von: 4, bis: 9 },
  { gruppe: 'So', name: '9–20', tage: 'so', von: 9, bis: 20 },
  { gruppe: 'So', name: '20–2', tage: 'so', von: 20, bis: 26 },
  { gruppe: 'Nacht 2–4', name: 'auf Mo–Fr', tage: 'mo-fr', von: 2, bis: 4 },
  { gruppe: 'Nacht 2–4', name: 'auf Sa/So', tage: 'sa-so', von: 2, bis: 4 },
];

export interface KartenLinie {
  id: number;
  name: string;
  verkehrsmittel: VerkehrsmittelId;
  unternehmen: string;
  farbe: string | null;
  textfarbe: string | null;
  /** Form und Randfarbe des Signets, wenn die Linienfarben-Sammlung sie kennt. */
  form?: SignetForm | null;
  rand?: string | null;
  /** Kennung einer Tabelle der Linie; null, wenn es keine sichtbare gibt. */
  tabelle: string | null;
  /** Gesamttabellen (Linienfamilien, Strecken), an denen die Linie beteiligt ist: Stellen in `KartenAusschnitt.gesamt`. */
  gesamt?: number[];
}

/** Was die Karte für einen Ausschnitt und eine Zoomstufe zeichnet. Orte als [Länge, Breite]. */
export interface KartenAusschnitt {
  linien: KartenLinie[];
  /** Die Gesamttabellen, auf die `KartenLinie.gesamt` verweist; fehlt ohne solche. */
  gesamt?: GesamtKurz[];
  /**
   * Gerade Strecken zwischen zwei Stationen, `von` ist die westlichere. `linien` nennt die Kennungen der Linien
   * in der Reihenfolge, in der sie nebeneinander liegen.
   */
  strecken: {
    von: [number, number]; nach: [number, number]; linien: number[];
    /** Die Namen der beiden Stationen, von und nach. */
    namen?: [string, string];
    /**
     * Je Linie aus `linien`, wann sie hier fährt: Bit 0 steht für alle Fahrten, Bit i + 1 für `KARTEN_SCHEIBEN[i]`.
     */
    zeiten: number[];
    /** Je Linie, in denselben Bits: Sie fährt hier nur vereinzelt, weit seltener als auf ihrem stärksten Abschnitt. */
    selten: number[];
  }[];
  stationen: { id: string; name: string; ort: [number, number] }[];
}

/** Eine Linie am Weg, mit ihren Routen für die Vorlage einer Tabelle. */
export interface KartenWegLinie extends KartenLinie {
  routeIds: string[];
}

/**
 * Ein Weg durch das Netz der Karte über gewählte Stationen: alle Stationen der Reihe nach, dazu die Linien, die
 * mindestens zwei davon bedienen und zu den Verkehrsmitteln des Wegs gehören.
 */
export interface KartenWeg {
  stationen: KartenAusschnitt['stationen'];
  linien: KartenWegLinie[];
}
