import {
  formatTagesauswahl,
  type Durchbindung,
  type ExportRowStation,
  type Fussnote,
  type Tabelle,
  type TabellenLinie,
  type TabellenSpalte,
  type TabellenZeile,
  type Tagesauswahl,
  type Tagesgruppe,
  type VorlagenDatei,
  type Zelle,
  type FahrtDetail,
  type FahrtGlied,
  type FahrtHalt,
  type FahrtGueltigkeit,
  type FahrtKette,
  SCHNELLER_TOLERANZ_VORGABE,
} from '@kursbuch/shared';
import { feedMeta, type Db } from '../gtfs/db.js';
import { verkehrsmittelVon } from '../gtfs/verkehrsmittel.js';
import { ANSCHLUSS_UEBERGANG_VORGABE, GATTUNGS_VORGABEN, type AnschlussHalt, type TabellenLeiste, type VerkehrsmittelId } from '@kursbuch/shared';
import { gattungsFinder, type GattungsFinder } from '../gattungen.js';
import { datumAusIndex, tagIndex, zeitraumLaenge } from '../kalender/datum.js';
import type { FeiertagsGebiet } from '../kalender/feiertage.js';
import { fahrgastTeil } from '../gtfs/ableitungen.js';
import type { Punkt } from '../kalender/geometrie.js';
import { oeffneRegeln, type Aufgeloest, type Kalenderregeln } from '../kalender/regeln.js';
import { linienListe } from '../vorlagen/datei.js';
import type { VorlagenEintrag, VorlagenVerzeichnis } from '../vorlagen/verzeichnis.js';
import { beschreibeRelativ, beschreibeTage, type TageKontext } from '../verkehrstage/beschreibung.js';
import type { Schulferien } from '../kalender/schulferien.js';
import { createHash } from 'node:crypto';
import { sortiereSpalten, type SortierZeile } from './spaltenSortierung.js';
import { abweichendeTage, einzeltage, gleicheTage, bereichTage, fensterTage, presetTage, regelfahrten, sondertage, tagesgruppen, type TagesgruppeIntern, type Zeitfenster } from './tagesauswahl.js';
import { ordneZu, teileRing, type HaltDerFahrt, type Platz } from './zuordnung.js';
import { nurWoSchneller } from './schneller.js';
import { markiereFluegel } from './fluegel.js';
import { anschlussZellen, waehleAnschluss, type AnschlussKandidat } from './anschluss.js';
import { aufKalendertag, fasseZusammen, gegenzeiten, randzeiten, sichtbareZellen, type RohSpalte } from './zusammenfassen.js';

const OHNE_FLUEGEL: ReadonlySet<VerkehrsmittelId> = new Set(['bus', 'rufbus', 'faehre', 'seilbahn']);

/** Eine mitgeschickte Vorlage sähe mehr Fahrten an, als die offene Route erlaubt. */
export class ZuVieleFahrten extends Error {
  constructor() {
    super('Diese Vorlage umfasst zu viele Fahrten. Bitte die Linien enger wählen.');
  }
}

/** Die Rechnung hat ihr Zeitbudget überschritten. Wird wie ZuVieleFahrten behandelt. */
export class ZuAufwendig extends ZuVieleFahrten {
  constructor() {
    super();
    this.message = 'Diese Vorlage braucht zu lange zum Rechnen. Bitte Linien oder Halte enger wählen.';
  }
}

export interface FreiOptionen {
  betrieb?: boolean;
  vergangen?: boolean;
  /** Auch Zeilen behalten, an denen in dieser Ansicht keine Fahrt hält. */
  alleZeilen?: boolean;
  /** Nur Nahverkehr: ohne die Fahrten des Fernverkehrs, auch als Anschluss. */
  ohneFern?: boolean;
  /** So lange darf die Rechnung am Stück dauern (Millisekunden); fehlt die Angabe, gibt es keine Grenze. */
  zeitGrenzeMs?: number;
  /** Höchstzahl der Fahrten, die die Rechnung ansehen darf; fehlt sie, gibt es keine Grenze. */
  fahrtenGrenze?: number;
}

export interface TabellenDienst {
  /** Wie `tabelle`, aber aus einer mitgeschickten, schon geprüften Vorlage. Wirft ZuVieleFahrten. */
  tabelleAus(datei: VorlagenDatei, auswahl: Tagesauswahl, o?: FreiOptionen): Tabelle | { fehler: 'gruppe-unbekannt' };
  tagesgruppenAus(datei: VorlagenDatei, o?: FreiOptionen): Tagesgruppe[];
  /** `betrieb`: auch Abschnitte ohne Ein- und Ausstieg am Anfang und Ende der Fahrten zeigen (Betriebsfahrt). */
  /** `vergangen`: Tagesarten und Tagesgruppen ab Feed-Beginn statt ab heute. */
  /** `alleZeilen`: auch Zeilen behalten, an denen in dieser Ansicht keine Fahrt hält; so haben alle Tage dieselben Zeilen. */
  tabelle(vorlageId: string, auswahl: Tagesauswahl, betrieb?: boolean, vergangen?: boolean, alleZeilen?: boolean, ohneFern?: boolean): Tabelle | { fehler: 'vorlage-unbekannt' | 'gruppe-unbekannt' };
  tagesgruppen(vorlageId: string, vergangen?: boolean): Tagesgruppe[] | { fehler: 'vorlage-unbekannt' };
  /** Eine Fahrt des Feeds auf ganzer Länge; null, wenn es sie nicht gibt. */
  /** `tag` (JJJJ-MM-TT): Fährt die Fahrt an diesem Tag, stehen nur die Durchbindungen dieses Tages da. */
  /** `betrieb`: auch Halte zeigen, an denen niemand ein- und aussteigen kann (Betriebshalte). */
  fahrt(id: string, tag?: string, betrieb?: boolean): FahrtDetail | null;
  /** Feiertags- und Schulferienregel einer Vorlage, zur Kontrolle der Zuordnung. */
  regelnFuer(vorlageId: string): Aufgeloest | null;
}

export interface TabellenDienstOptionen {
  db: Db;
  verzeichnis: VorlagenVerzeichnis;
  feiertagsGebiet: FeiertagsGebiet;
  heute: () => string;
  protokoll: (t: string) => void;
  /** Liefert die hinterlegten Schulferien; `stand` ändert sich, wenn sie neu eingelesen wurden. */
  schulferien?: () => Schulferien;
  /** Regeln je Linie; fehlen sie, gilt für alle Tabellen das feste Regime aus `feiertagsGebiet` und `schulferien`. */
  regeln?: Kalenderregeln;
  cacheGroesse?: number;
  /** Zuggattung je Fahrt; ohne Angabe gelten die Vorgaben (`GATTUNGS_VORGABEN`). */
  gattungen?: GattungsFinder;
}

/** Kleiner Zwischenspeicher: zuletzt genutzte Einträge bleiben. */
class Lru<T> {
  private eintraege = new Map<string, T>();
  constructor(private groesse: number) {}
  hole(schluessel: string): T | undefined {
    const wert = this.eintraege.get(schluessel);
    if (wert !== undefined) {
      this.eintraege.delete(schluessel);
      this.eintraege.set(schluessel, wert);
    }
    return wert;
  }
  setze(schluessel: string, wert: T): void {
    this.eintraege.delete(schluessel);
    this.eintraege.set(schluessel, wert);
    if (this.eintraege.size > this.groesse) this.eintraege.delete(this.eintraege.keys().next().value!);
  }
}

/** Vorlage, aufgelöst gegen den Feed, mit allen passenden Fahrten als Spalten (über alle Tage). */
interface Grundlage {
  eintrag: VorlagenEintrag;
  zeilen: TabellenZeile[];
  sortierZeilen: SortierZeile[];
  platzAnzahl: number;
  spalten: RohSpalte[];
  /** Zeitraum, für den es zu den Routen der Tabelle Daten gibt: bei mehreren Feeds der ihrer Feeds, sonst der ganze. */
  gueltig: { von: string; bis: string };
  /** Toleranz in Sekunden für Spalten mit `nurSchneller`, siehe `nurWoSchneller`. */
  schnellerToleranz: number;
  leisten: GrundLeiste[];
}

/** Eine Anschlussleiste der Vorlage, aufgelöst gegen den Feed. */
interface GrundLeiste {
  richtung: 'von' | 'nach';
  /** Mindestübergang in Sekunden. */
  uebergang: number;
  /** Zeilen der Bezugsstation (Index in `Grundlage.zeilen`), etwa Ankunfts- und Abfahrtszeile. */
  ersteZeile: number;
  letzteZeile: number;
  zeilen: TabellenLeiste['zeilen'];
  kandidaten: AnschlussKandidat[];
}

/** Steht das Fahrzeug länger (Sekunden), gilt die nächste Fahrt des Umlaufs nicht als Durchbindung. */
const LAENGSTE_STANDZEIT = 20 * 60;
/** Dasselbe für Fahrten gleicher Zugnummer: ein Zug darf an einem Bahnhof länger stehen. */
const LAENGSTE_STANDZEIT_ZUG = 60 * 60;
/** So viele Anschlussfahrten werden je Richtung höchstens verfolgt. */
const KETTEN_TIEFE = 4;
export const OHNE_HALTNAME = 'Halt ohne Namen';
const BUCHSTABEN = 'abcdefghijklmnopqrstuvwxyz';
/** Die Flügelungen einer Spalte, die an den gezeigten Tagen gelten: mit den Namen der Halte und je Zeile, ob sie im gemeinsamen Lauf liegt. */
function fluegelAn(s: RohSpalte, tage: number[], zeilen: TabellenZeile[]): Pick<TabellenSpalte, 'fluegel' | 'zellenFluegel'> {
  const liste: NonNullable<TabellenSpalte['fluegel']> = [];
  const zellen = zeilen.map(() => false);
  for (const f of s.fluegel ?? []) {
    if (!tage.some((i) => f.tage[i])) continue;
    for (let i = f.von; i <= f.bis; i++) zellen[i] = true;
    const eintrag = { von: zeilen[f.von]!.name, bis: zeilen[f.bis]!.name, mit: f.mit };
    if (!liste.some((x) => x.von === eintrag.von && x.bis === eintrag.bis && x.mit === eintrag.mit)) liste.push(eintrag);
  }
  return liste.length > 0 ? { fluegel: liste, zellenFluegel: zellen } : {};
}

function fussnotenZeichen(nr: number): string {
  // a … z, aa … zz, aaa … (ohne Obergrenze)
  let text = '';
  for (let n = nr; n >= 0; n = Math.floor(n / 26) - 1) text = BUCHSTABEN[n % 26] + text;
  return text;
}

export function erstelleTabellenDienst(o: TabellenDienstOptionen): TabellenDienst {
  const { db, verzeichnis } = o;
  const meta = feedMeta(db);
  const tageImFeed = Math.max(0, zeitraumLaenge(meta.von, meta.bis));
  // Bei mehreren Feeds endet jeder zu seinem eigenen Datum; eine Tabelle reicht nur so weit wie die Feeds ihrer Routen.
  const feedsMitKennung = meta.feeds.length > 1 ? meta.feeds.filter((f) => f.kennung) : [];
  function gueltigFuer(routeIds: string[]): { von: string; bis: string } {
    const beteiligt = feedsMitKennung.filter((f) => routeIds.some((id) => id.startsWith(`${f.kennung}:`)));
    if (beteiligt.length === 0) return { von: meta.von, bis: meta.bis };
    const von = beteiligt.reduce((a, f) => (f.von < a ? f.von : a), beteiligt[0].von);
    const bis = beteiligt.reduce((a, f) => (f.bis > a ? f.bis : a), beteiligt[0].bis);
    return { von: von > meta.von ? von : meta.von, bis: bis < meta.bis ? bis : meta.bis };
  }
  const regeln =
    o.regeln ??
    oeffneRegeln({ ordner: null, feiertagsGebiet: o.feiertagsGebiet, schulferien: o.schulferien, feedVon: meta.von, feedBis: meta.bis, protokoll: o.protokoll });
  // Koordinaten fehlen in Datenbanken aus älteren Importen; dann entfällt die Zuordnung nach Lage.
  const mitLage = db.prepare("SELECT 1 FROM pragma_table_info('bahnhoefe') WHERE name = 'lat'").get() !== undefined;
  const sqlLage = mitLage ? db.prepare('SELECT lon, lat FROM bahnhoefe WHERE bahnhof_id = ? AND lat IS NOT NULL AND lon IS NOT NULL') : null;
  // Ein Tage-Kontext je Regelpaar: an seiner Identität hängen die Zwischenspeicher der Verkehrstage-Texte.
  const kontexte = new Lru<TageKontext>(50);
  /** Regeln einer Vorlage. Für die Lage zählen die Bahnhöfe ihrer Zeilen; Fahrten braucht es dafür nicht. */
  function kalender(e: VorlagenEintrag): { regel: Aufgeloest; kontext: TageKontext } {
    const regel = regeln.fuer(
      { verkehrsmittel: e.verkehrsmittel, unternehmen: e.unternehmen, linienName: e.regelLinie.name, linie: e.regelLinie.schluessel },
      () => (sqlLage ? e.halte.map((ref) => sqlLage.get(bahnhofFuer(ref) ?? ref) as Punkt | undefined).filter((p): p is Punkt => p !== undefined) : []),
    );
    const schluessel = `${regeln.stand()}|${regel.schluessel}`;
    let kontext = kontexte.hole(schluessel);
    if (!kontext) {
      const ferien = new Set<number>();
      for (const datum of regel.schulferien) {
        const i = tagIndex(meta.von, datum);
        if (i >= 0 && i < tageImFeed) ferien.add(i);
      }
      kontext = { feedVon: meta.von, tageImFeed, feiertage: regel.feiertage, schulferien: ferien };
      kontexte.setze(schluessel, kontext);
    }
    return { regel, kontext };
  }

  const sqlHalt = db.prepare('SELECT bahnhof_id FROM stops WHERE stop_id = ?').pluck();
  const sqlBahnhofName = db.prepare('SELECT name FROM bahnhoefe WHERE bahnhof_id = ?').pluck();
  // Koordinaten fehlen in Datenbanken aus älteren Importen.
  const sqlBahnhofLage =
    db.prepare("SELECT 1 FROM pragma_table_info('bahnhoefe') WHERE name = 'lat'").get() !== undefined
      ? db.prepare('SELECT lat, lon FROM bahnhoefe WHERE bahnhof_id = ?')
      : null;
  const lageVon = (bahnhofId: string): [number, number] | null => {
    const l = sqlBahnhofLage?.get(bahnhofId) as { lat: number | null; lon: number | null } | undefined;
    return l && l.lat !== null && l.lon !== null ? [l.lat, l.lon] : null;
  };
  // Steig aus platform_code; fehlt bei Datenbanken aus älteren Importen.
  const sqlSteig =
    db.prepare("SELECT 1 FROM pragma_table_info('stops') WHERE name = 'steig'").get() !== undefined
      ? db.prepare('SELECT steig FROM stops WHERE stop_id = ?').pluck()
      : null;
  const steigCache = new Map<string, string | null>();
  const steigVon = (stopId: string): string | null => {
    let s = steigCache.get(stopId);
    if (s === undefined) {
      s = (sqlSteig?.get(stopId) as string | null | undefined) ?? null;
      steigCache.set(stopId, s);
    }
    return s;
  };
  const sqlRoute = db.prepare('SELECT route_id, short_name, long_name, route_type, linie_id FROM routes WHERE route_id = ?');
  const sqlRoutenDerLinie = db.prepare('SELECT route_id, short_name, long_name, route_type, linie_id FROM routes WHERE linie_id = ?');
  const sqlAlleRouten = db.prepare('SELECT route_id, short_name, long_name, route_type, linie_id FROM routes');
  const sqlLaufwege = db.prepare('SELECT bahnhoefe FROM laufwege WHERE linie_id = ?').pluck();
  // Zugnummer und Umlauf fehlen in Datenbanken aus älteren Importen.
  const mitUmlauf = db.prepare("SELECT 1 FROM pragma_table_info('trips') WHERE name = 'block_id'").get() !== undefined;
  // Hinweistexte des Feeds (Voranmeldung, „nur zum Einstieg“ …) fehlen in Datenbanken aus älteren Importen.
  const mitHinweisen = db.prepare("SELECT 1 FROM pragma_table_info('trips') WHERE name = 'hinweis'").get() !== undefined;
  const hinweisTexte = new Map<string, string>(
    mitHinweisen ? (db.prepare('SELECT hinweis_id, text FROM hinweise').all() as { hinweis_id: string; text: string }[]).map((h) => [h.hinweis_id, h.text]) : [],
  );
  const hinweisText = (id: string | null): string | null => (id ? hinweisTexte.get(id) || null : null);
  // Der Laufweg je Fahrt fehlt in Datenbanken aus älteren Importen; dann wird jede Fahrt einzeln angesehen.
  const mitLaufweg = db.prepare("SELECT 1 FROM pragma_table_info('trips') WHERE name = 'laufweg_id'").get() !== undefined;
  const sqlFahrten = db.prepare(
    `SELECT trip_id, service_id, ${mitUmlauf ? 'short_name, block_id, erste_ab, letzte_an' : 'NULL AS short_name, NULL AS block_id, NULL AS erste_ab, NULL AS letzte_an'}, ${mitHinweisen ? 'hinweis' : 'NULL AS hinweis'}, ${mitLaufweg ? 'laufweg_id' : 'NULL AS laufweg_id'} FROM trips WHERE route_id = ?`,
  );
  const sqlLaufweg = mitLaufweg ? db.prepare('SELECT bahnhoefe FROM laufwege WHERE laufweg_id = ?').pluck() : null;
  const sqlUmlauf = mitUmlauf
    ? db.prepare('SELECT trip_id, route_id, service_id, short_name, block_id, erste_ab, letzte_an FROM trips WHERE block_id = ? ORDER BY erste_ab')
    : null;
  // Nur das Zeitfenster, in dem ein Anschluss liegen kann: Manche Feeds führen als Zugnummer eine laufende Nummer,
  // die Tausende Fahrten tragen. Die Indizes dazu stehen in NUMMER_INDIZES.
  const NUMMER_SPALTEN = 'trip_id, route_id, service_id, short_name, block_id, erste_ab, letzte_an';
  const sqlNummerDanach = mitUmlauf ? db.prepare(`SELECT ${NUMMER_SPALTEN} FROM trips WHERE short_name = ? AND erste_ab >= ? AND erste_ab <= ? ORDER BY erste_ab`) : null;
  const sqlNummerDavor = mitUmlauf ? db.prepare(`SELECT ${NUMMER_SPALTEN} FROM trips WHERE short_name = ? AND letzte_an >= ? AND letzte_an <= ? ORDER BY letzte_an DESC`) : null;
  // Ein- und Ausstiegsverbote fehlen in Datenbanken aus älteren Importen.
  const mitVerbot = db.prepare("SELECT 1 FROM pragma_table_info('stop_times') WHERE name = 'verbot'").get() !== undefined;
  // Als Listen statt Objekte gelesen: Die Rechnung liest Hunderttausende Zeilen, und jede würde gleich umgepackt.
  const sqlHaltezeiten = db.prepare(`SELECT stop_id, an, ab, ${mitVerbot ? 'verbot' : '0 AS verbot'}, ${mitHinweisen ? 'hinweis' : 'NULL AS hinweis'} FROM stop_times WHERE trip_id = ? ORDER BY seq`).raw();
  const sqlDienst = db.prepare('SELECT bitmaske FROM dienste WHERE service_id = ?').pluck();

  const gattungsRegel = o.gattungen ?? gattungsFinder(GATTUNGS_VORGABEN);
  const sqlRouteUnternehmen = db.prepare("SELECT coalesce(a.name, '') FROM routes r LEFT JOIN agency a ON a.agency_id = r.agency_id WHERE r.route_id = ?").pluck();
  const sqlZiel = db.prepare('SELECT headsign FROM trips WHERE trip_id = ?').pluck();
  const routenMerkmale = new Map<string, { unternehmen: string; verkehrsmittel: VerkehrsmittelId }>();
  /** Zuggattung der Fahrt nach den Regeln der Verwaltung; sie hängt an der Route der Fahrt, an ihrer Zugnummer und ihrem Ziel. */
  const gattungMitSignet = (tripId: string, r: RouteZeile, zugnummer: string | null): ReturnType<GattungsFinder> => {
    let m = routenMerkmale.get(r.route_id);
    if (!m) {
      const ausLinie = r.linie_id !== null ? (sqlLinie?.get(r.linie_id) as { verkehrsmittel: VerkehrsmittelId } | undefined)?.verkehrsmittel : undefined;
      m = { unternehmen: String(sqlRouteUnternehmen.get(r.route_id) ?? ''), verkehrsmittel: ausLinie ?? verkehrsmittelVon(r.route_type, r.short_name ?? '') };
      routenMerkmale.set(r.route_id, m);
    }
    return gattungsRegel({
      routeId: r.route_id, ...m, typ: r.route_type, linie: r.short_name ?? '', langname: r.long_name ?? '', zugnummer: zugnummer || null,
      ziel: () => String(sqlZiel.get(tripId) ?? ''),
    });
  };

  const gattungDer = (tripId: string, r: RouteZeile, zugnummer: string | null): string | null => gattungMitSignet(tripId, r, zugnummer)?.name ?? null;

  interface RouteZeile { route_id: string; short_name: string | null; long_name: string | null; route_type: number; linie_id: number | null }

  // Zwischenspeicher mit Obergrenze, damit der Speicherbedarf bei großen Feeds nicht mit der Laufzeit wächst.
  const bahnhofVonHalt = new Lru<{ id: string | null }>(100_000);
  const bahnhofFuer = (stopId: string): string | null => {
    let b = bahnhofVonHalt.hole(stopId);
    if (b === undefined) {
      b = { id: (sqlHalt.get(stopId) as string | undefined) ?? null };
      bahnhofVonHalt.setze(stopId, b);
    }
    return b.id;
  };
  const nameCache = new Lru<string>(50_000);
  const bahnhofName = (bahnhofId: string): string => {
    let n = nameCache.hole(bahnhofId);
    if (n === undefined) {
      // Kennungen gehören nicht in die Anzeige: ohne Namen im Feed steht ein allgemeiner Text.
      n = (sqlBahnhofName.get(bahnhofId) as string | undefined) || OHNE_HALTNAME;
      nameCache.setze(bahnhofId, n);
    }
    return n;
  };
  const sqlFahrt = db.prepare(
    `SELECT t.route_id, ${mitUmlauf ? 't.short_name' : 'NULL'} AS zugnummer, r.short_name, r.long_name, coalesce(a.name, '') AS unternehmen
     FROM trips t JOIN routes r ON r.route_id = t.route_id LEFT JOIN agency a ON a.agency_id = r.agency_id WHERE t.trip_id = ?`,
  );
  const unternehmenJeRoute = new Map<string, string>();
  const gleichCache = new Lru<string>(100_000);
  /**
   * Kennzeichen einer Fahrt auf ganzer Länge: gleich bei gleichen Bahnhöfen, Steigen, Zeiten und gleichem Unternehmen.
   * `routeId`: die Route dieser Fahrt.
   */
  const gleichVon = (tripId: string, routeId: string): string => {
    let gleich = gleichCache.hole(tripId);
    if (gleich === undefined) {
      let unternehmen = unternehmenJeRoute.get(routeId);
      if (unternehmen === undefined) {
        unternehmen = String(sqlRouteUnternehmen.get(routeId) ?? '');
        unternehmenJeRoute.set(routeId, unternehmen);
      }
      // Verglichen wird, was die Einzelheiten zeigen: Zwei Halte desselben Bahnhofs ohne oder mit gleichem Steig sind gleich.
      let text = unternehmen;
      for (const x of halteDer(tripId)) text += `|${x.bahnhofId},${steigVon(x.stopId) ?? ''},${x.an},${x.ab},${x.verbot}`;
      gleich = createHash('sha1').update(text).digest('base64').slice(0, 12);
      gleichCache.setze(tripId, gleich);
    }
    return gleich;
  };
  const dienstCache = new Lru<{ tage: Uint8Array | null }>(20_000);
  const tageVonDienst = (serviceId: string): Uint8Array | null => {
    let t = dienstCache.hole(serviceId);
    if (t === undefined) {
      const roh = sqlDienst.get(serviceId) as Buffer | undefined;
      t = { tage: roh ? new Uint8Array(roh) : null };
      dienstCache.setze(serviceId, t);
    }
    return t.tage;
  };

  // Linien je Bahnhof; fehlt in Datenbanken, die vor dieser Tabelle importiert wurden.
  const hatLinieBahnhof = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='linie_bahnhof'").get() !== undefined;
  const sqlLinienAn = hatLinieBahnhof ? db.prepare('SELECT linie_id FROM linie_bahnhof WHERE bahnhof_id = ?').pluck() : null;

  interface UmlaufFahrt {
    trip_id: string; route_id: string; service_id: string; short_name: string | null; block_id: string | null;
    erste_ab: number | null; letzte_an: number | null;
  }
  const umlaufCache = new Lru<UmlaufFahrt[]>(2_000);
  const umlaufVon = (blockId: string): UmlaufFahrt[] => {
    let u = umlaufCache.hole(blockId);
    if (!u) {
      u = (sqlUmlauf?.all(blockId) as UmlaufFahrt[] | undefined) ?? [];
      umlaufCache.setze(blockId, u);
    }
    return u;
  };
  /** Fahrten mit dieser Zugnummer, die höchstens `grenze` Sekunden nach (richtung 1) bzw. vor `zeit` beginnen bzw. enden. */
  // Zwischengespeichert: Viele Fahrten fragen dasselbe (gleiche Nummer, gleiche Zeit), und eine Anschlussleiste
  // sieht die Fahrten ihrer Tabelle ein zweites Mal an.
  const nummerCache = new Lru<UmlaufFahrt[]>(20_000);
  const fahrtenMitNummer = (zugnummer: string, zeit: number, richtung: 1 | -1, grenze: number): UmlaufFahrt[] => {
    const schluessel = `${richtung}|${zeit}|${grenze}|${zugnummer}`;
    let f = nummerCache.hole(schluessel);
    if (!f) {
      f = ((richtung === 1 ? sqlNummerDanach?.all(zugnummer, zeit, zeit + grenze) : sqlNummerDavor?.all(zugnummer, zeit - grenze, zeit)) as UmlaufFahrt[] | undefined) ?? [];
      nummerCache.setze(schluessel, f);
    }
    return f;
  };
  /**
   * Gilt die Zugnummer als Zeichen einer Weiterfahrt? Nur bei der Eisenbahn (Fern-, Regionalverkehr, S-Bahn):
   * Bei Bus und Straßenbahn ist sie meist eine laufende Nummer, die auch fremde Linien tragen.
   */
  const nummerGiltCache = new Map<string, boolean>();
  const nummerGilt = (routeId: string): boolean => {
    let gilt = nummerGiltCache.get(routeId);
    if (gilt === undefined) {
      const r = sqlRoute.get(routeId) as RouteZeile | undefined;
      const ausLinie = r && r.linie_id !== null ? (sqlLinie?.get(r.linie_id) as { verkehrsmittel: VerkehrsmittelId } | undefined)?.verkehrsmittel : undefined;
      const vm = ausLinie ?? (r ? verkehrsmittelVon(r.route_type, r.short_name ?? '') : 'sonstige');
      gilt = vm === 'fernverkehr' || vm === 'regionalverkehr' || vm === 'sbahn';
      nummerGiltCache.set(routeId, gilt);
    }
    return gilt;
  };
  const sqlErsterHalt = db.prepare('SELECT an, ab FROM stop_times WHERE trip_id = ? ORDER BY seq LIMIT 1');
  const sqlLetzterHalt = db.prepare('SELECT an, ab FROM stop_times WHERE trip_id = ? ORDER BY seq DESC LIMIT 1');
  /**
   * Findet `ketten` zu dieser Fahrt eine Weiterfahrt davor oder danach? Entschieden wie dort im ersten Schritt, aber
   * ohne alle Halte zu lesen: Es zählen nur Abfahrt am ersten und Ankunft am letzten Halt. Beide stehen als
   * `erste_ab` und `letzte_an` schon an der Fahrt; nur wo sie fehlen, wird nachgelesen. false heißt nein;
   * true heißt nur, dass es zeitlich passende Fahrten gibt.
   */
  const kannKetteHaben = (f: { trip_id: string; block_id: string | null; short_name: string | null; erste_ab: number | null; letzte_an: number | null }, routeId: string): boolean => {
    if (!sqlUmlauf) return false;
    if (!f.block_id && !(f.short_name && nummerGilt(routeId))) return false;
    let ab = f.erste_ab;
    let an = f.letzte_an;
    if (ab === null || an === null) {
      const erster = sqlErsterHalt.get(f.trip_id) as { an: number | null; ab: number | null } | undefined;
      const letzter = sqlLetzterHalt.get(f.trip_id) as { an: number | null; ab: number | null } | undefined;
      if (!erster || !letzter) return false;
      ab = erster.ab ?? erster.an;
      an = letzter.an ?? letzter.ab;
    }
    for (const richtung of [1, -1] as const) {
      const zeit = richtung === 1 ? an : ab;
      if (zeit === null) continue;
      const nah = (x: UmlaufFahrt, grenze: number): boolean => {
        if (x.trip_id === f.trip_id) return false;
        const rand = richtung === 1 ? x.erste_ab : x.letzte_an;
        if (rand === null) return false;
        const abstand = richtung === 1 ? rand - zeit : zeit - rand;
        return abstand >= 0 && abstand <= grenze;
      };
      if (f.block_id && umlaufVon(f.block_id).some((x) => nah(x, LAENGSTE_STANDZEIT))) return true;
      if (f.short_name && nummerGilt(routeId) && fahrtenMitNummer(f.short_name, zeit, richtung, LAENGSTE_STANDZEIT_ZUG).some((x) => nah(x, LAENGSTE_STANDZEIT_ZUG))) return true;
    }
    return false;
  };
  const gemeinsamerTag = (a: Uint8Array, b: Uint8Array): boolean => {
    for (let i = 0; i < a.length; i++) if (a[i] && b[i]) return true;
    return false;
  };
  const und = (a: Uint8Array, b: Uint8Array): Uint8Array => a.map((x, i) => (x && b[i] ? 1 : 0));
  const ohne = (a: Uint8Array, b: Uint8Array): Uint8Array => a.map((x, i) => (x && !b[i] ? 1 : 0));
  const halteCache = new Lru<HaltDerFahrt[]>(5_000);
  /**
   * Solange eine Tabelle mit Anschlussleisten gebaut wird: die Halte aller dabei gelesenen Fahrten. Die Leisten sehen
   * großenteils dieselben Fahrten an wie die Tabelle (durchgebundene Linien), der allgemeine Speicher ist dafür zu klein.
   */
  let halteDerRechnung: Lru<HaltDerFahrt[]> | null = null;
  const halteDer = (tripId: string): HaltDerFahrt[] => {
    const speicher = halteDerRechnung ?? halteCache;
    let h = speicher.hole(tripId);
    if (!h) {
      h = (sqlHaltezeiten.all(tripId) as [stopId: string, an: number | null, ab: number | null, verbot: number, hinweis: string | null][]).map((z) => ({
        stopId: z[0], bahnhofId: bahnhofFuer(z[0]) ?? z[0], an: z[1], ab: z[2], verbot: z[3], hinweis: hinweisText(z[4]),
      }));
      speicher.setze(tripId, h);
    }
    return h;
  };
  /** Ein Halt, an dem niemand ein- und niemand aussteigen kann: ein Betriebshalt (etwa zum Kreuzen oder Wenden). */
  const betriebshalt = (h: HaltDerFahrt): boolean => ((h.verbot ?? 0) & 3) === 3;
  /**
   * Halte ohne die Betriebsfahrt-Stücke am Anfang und Ende und ohne Betriebshalte unterwegs. Umläufe werden weiter
   * über die ganzen Fahrten gesucht.
   */
  const fuerFahrgaeste = (halte: HaltDerFahrt[]): HaltDerFahrt[] => {
    const [von, bis] = fahrgastTeil(halte.map((h) => h.verbot ?? 0));
    const teil = von === 0 && bis === halte.length - 1 ? halte : halte.slice(von, bis + 1);
    return teil.some(betriebshalt) ? teil.filter((h) => !betriebshalt(h)) : teil;
  };

  interface KettenGlied { fahrt: UmlaufFahrt; halte: HaltDerFahrt[] }
  /** Anschlussfahrten in Fahrtrichtung geordnet (ohne die Ausgangsfahrt) für eine Teilmenge der Tage. */
  interface Kette { tage: Uint8Array; glieder: KettenGlied[] }

  /**
   * Fahrtenketten vor (richtung -1) oder nach (richtung 1) einer Fahrt, aufgeteilt nach Tagen.
   * Anschluss ist die zeitlich nächste Fahrt desselben Umlaufs (block_id), die am selben Bahnhof
   * höchstens LAENGSTE_STANDZEIT entfernt beginnt bzw. endet und nicht bloß zurückwendet;
   * bei der Eisenbahn hilfsweise die nächste Fahrt mit derselben Zugnummer, ebenfalls ohne Wenden.
   * Fährt die Fahrt an verschiedenen Tagen verschieden weiter, entstehen mehrere Ketten.
   */
  function ketten(
    start: { trip_id: string; route_id: string; block_id: string | null; short_name: string | null }, halte: HaltDerFahrt[], tage: Uint8Array,
    richtung: 1 | -1, tiefe: number, besucht: Set<string>,
  ): Kette[] {
    const rand = richtung === 1 ? halte[halte.length - 1] : halte[0];
    const zeit = richtung === 1 ? (rand.an ?? rand.ab) : (rand.ab ?? rand.an);
    if (zeit === null || tiefe === 0 || !sqlUmlauf) return [{ tage, glieder: [] }];
    const eigene = halte.map((h) => h.bahnhofId);
    const ergebnis: Kette[] = [];
    let rest = tage;
    const quellen = [
      { fahrten: start.block_id ? umlaufVon(start.block_id) : [], grenze: LAENGSTE_STANDZEIT },
      { fahrten: start.short_name && nummerGilt(start.route_id) ? fahrtenMitNummer(start.short_name, zeit, richtung, LAENGSTE_STANDZEIT_ZUG) : [], grenze: LAENGSTE_STANDZEIT_ZUG },
    ];
    for (const q of quellen) {
      if (q.fahrten.length === 0) continue;
      if (!gemeinsamerTag(rest, rest)) break;
      // Kandidaten nach zeitlicher Nähe; je Tag zählt nur der nächste.
      const kandidaten = q.fahrten
        .filter((f) => !besucht.has(f.trip_id) && (richtung === 1 ? f.erste_ab !== null && f.erste_ab >= zeit : f.letzte_an !== null && f.letzte_an <= zeit))
        .map((f) => ({ f, abstand: richtung === 1 ? f.erste_ab! - zeit : zeit - f.letzte_an! }))
        .filter((k) => k.abstand <= q.grenze)
        .sort((a, b) => a.abstand - b.abstand);
      let verfuegbar = rest;
      for (const { f } of kandidaten) {
        const t = tageVonDienst(f.service_id);
        if (!t || !gemeinsamerTag(verfuegbar, t)) continue;
        const gemeinsam = und(verfuegbar, t);
        verfuegbar = ohne(verfuegbar, gemeinsam);
        const h = halteDer(f.trip_id);
        if (h.length < 2) continue;
        const b = h.map((x) => x.bahnhofId);
        const schliesstAn = richtung === 1 ? b[0] === eigene[eigene.length - 1] : b[b.length - 1] === eigene[0];
        // A–B–A: Die Anschlussfahrt fährt dorthin zurück, wo diese herkam (Zahnradbahnhof–Degerloch–Zahnradbahnhof).
        // Das ist eine Wende, keine Durchbindung, auch unter derselben Zugnummer: Manche Feeds führen dort die Wagennummer.
        const wendet = richtung === 1 ? eigene.length > 1 && b.includes(eigene[eigene.length - 2]) : eigene.includes(b[b.length - 2]);
        if (!schliesstAn || wendet) continue;
        rest = ohne(rest, gemeinsam);
        for (const weiter of ketten(f, h, gemeinsam, richtung, tiefe - 1, new Set([...besucht, f.trip_id]))) {
          const glied = { fahrt: f, halte: h };
          ergebnis.push({ tage: weiter.tage, glieder: richtung === 1 ? [glied, ...weiter.glieder] : [...weiter.glieder, glied] });
        }
      }
    }
    if (gemeinsamerTag(rest, rest)) ergebnis.push({ tage: rest, glieder: [] });
    return ergebnis;
  }

  const hatLinien = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='linien'").get() !== undefined;
  const sqlLinie = hatLinien ? db.prepare('SELECT verkehrsmittel, name, unternehmen, farbe, textfarbe FROM linien WHERE linie_id = ?') : null;
  const sqlLinieDerRoute = db.prepare('SELECT linie_id FROM routes WHERE route_id = ?').pluck();
  /** So viele Gruppen abweichender Tage nennt eine Tabelle zur Direktwahl. */
const ABWEICHENDE_TAGE = 12;

const sortierung = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

  const linieDerRoute = (routeId: string): string => {
    const r = sqlRoute.get(routeId) as RouteZeile | undefined;
    return r?.short_name || r?.long_name || '';
  };
  /** Schlüssel der Linie einer Route, wie ihn die Spalten tragen (`RohSpalte.linieSchluessel`). */
  const linieSchluesselDerRoute = (routeId: string): string => {
    const r = sqlRoute.get(routeId) as RouteZeile | undefined;
    return r && r.linie_id !== null ? String(r.linie_id) : `n:${r?.short_name || r?.long_name || ''}`;
  };
  /**
   * Hinweis zur Kette: maßgeblich ist das Glied, an dem die Linie wechselt, sonst das angrenzende.
   * `sichtbar` schneidet Betriebsfahrt-Stücke ab: Ohne sie endet die Kette vor der ersten Fahrt ganz
   * ohne Fahrgäste, und Ort und Wechsel nennen nur Halte, an denen man ein- oder aussteigen kann.
   */
  function durchbindung(alle: KettenGlied[], linie: string, richtung: 1 | -1, sichtbar: (h: HaltDerFahrt[]) => HaltDerFahrt[], ortInSpalte = false): Durchbindung | null {
    const folge: KettenGlied[] = []; // vom Übergang weg geordnet
    for (const g of richtung === 1 ? alle : [...alle].reverse()) {
      const halte = sichtbar(g.halte);
      if (halte.length === 0) break;
      folge.push({ fahrt: g.fahrt, halte });
    }
    if (folge.length === 0) return null;
    const glied = folge.find((g) => linieDerRoute(g.fahrt.route_id) !== linie) ?? folge[0];
    const aussen = folge[folge.length - 1].halte;
    // Zeigt die Spalte die Kette bis zu ihrem Ende, sagen die Zeilen schon, woher sie kommt und wohin sie fährt.
    // Übrig bleibt nur ein Linienwechsel unterwegs.
    if (ortInSpalte && linieDerRoute(glied.fahrt.route_id) === linie) return null;
    return {
      linie: linieDerRoute(glied.fahrt.route_id),
      ort: ortInSpalte ? null : bahnhofName((richtung === 1 ? aussen[aussen.length - 1] : aussen[0]).bahnhofId),
      wechsel: bahnhofName((richtung === 1 ? glied.halte[0] : glied.halte[glied.halte.length - 1]).bahnhofId),
    };
  }

  /** Routen der Vorlage: ausdrückliche Liste, sonst Linienfilter nach FaspuleWeb-Regel. */
  function routenDer(eintrag: VorlagenEintrag, datei: VorlagenDatei, bahnhoefe: Set<string>, melde: (text: string) => void): RouteZeile[] {
    const ids = datei.kursbuch?.routeIds;
    if (ids && ids.length > 0) {
      const vorhanden = ids.map((id) => sqlRoute.get(id) as RouteZeile | undefined).filter((r): r is RouteZeile => r !== undefined);
      if (vorhanden.length > 0) return vorhanden;
      // Routenliste stammt aus einem anderen Feed: lieber über den Liniennamen suchen als eine leere Tabelle zeigen.
      melde(`Vorlage ${eintrag.id}: keine der ${ids.length} Routen aus "routeIds" gibt es im Feed, Linienfilter wird verwendet. Vorlagen neu erzeugen (--force).`);
    }
    const t = datei.timetable;
    const liste = new Set(linienListe(t.linePrimaryText));
    const ausschluss = new Set(linienListe(t.lineHardExcludeText));
    const typen = new Set(t.includedRouteTypes.map(Number));
    const arten = new Set(datei.kursbuch?.filterVerkehrsmittel ?? []);
    /** Kategorie wie in den Listen des Kursbuchs: die der Linie, sonst aus Typ und Name der Route. */
    const artVon = (r: RouteZeile): VerkehrsmittelId =>
      (r.linie_id !== null ? (sqlLinie?.get(r.linie_id) as { verkehrsmittel: VerkehrsmittelId } | undefined)?.verkehrsmittel : undefined) ?? verkehrsmittelVon(r.route_type, r.short_name ?? '');
    const passt = (r: RouteZeile): boolean => {
      const name = r.short_name ?? '';
      if (ausschluss.has(name)) return false;
      if (typen.size > 0 && !typen.has(r.route_type)) return false;
      if (arten.size > 0 && !arten.has(artVon(r))) return false;
      return t.lineFilterMode === 'positive' ? liste.has(name) : !liste.has(name);
    };
    // Nur Linien, die die Strecke der Vorlage überhaupt berühren.
    if (sqlLinienAn) {
      const linien = new Set<number>();
      for (const b of bahnhoefe) for (const l of sqlLinienAn.all(b) as number[]) linien.add(l);
      const routen: RouteZeile[] = [];
      for (const l of linien) for (const r of sqlRoutenDerLinie.all(l) as RouteZeile[]) if (passt(r)) routen.push(r);
      return routen.sort((x, y) => (x.route_id < y.route_id ? -1 : 1));
    }
    const beruehrt = new Map<number, boolean>();
    return (sqlAlleRouten.all() as RouteZeile[]).filter(passt).filter((r) => {
      if (r.linie_id === null) return false;
      let ja = beruehrt.get(r.linie_id);
      if (ja === undefined) {
        ja = (sqlLaufwege.all(r.linie_id) as string[]).some((json) => (JSON.parse(json) as string[]).some((b) => bahnhoefe.has(b)));
        beruehrt.set(r.linie_id, ja);
      }
      return ja;
    });
  }

  /**
   * `frei`: Grenzen für mitgeschickte Vorlagen. Solche Vorlagen schreiben auch nichts ins Protokoll:
   * Ihr Inhalt kommt von außen und gehört nicht in die Meldungen der Verwaltung.
   */
  function baueGrundlage(
    eintrag: VorlagenEintrag, datei: VorlagenDatei, betrieb: boolean, frei?: { fahrtenGrenze?: number; zeitGrenzeMs?: number },
    /** Für die Anschlussleisten einer Tabelle: Sie zählen in deren Grenzen mit. */
    geteilt?: { angesehen: number; schluss: number },
  ): Grundlage {
    // Die Tabelle selbst (nicht ihre Leisten) hält die gelesenen Halte fest, bis auch die Leisten gebaut sind.
    const mitLeisten = !geteilt && halteDerRechnung === null && (datei.kursbuch?.anschluesse ?? []).some((a) => a.halte.length > 0);
    if (!mitLeisten) return baueGrundlageAus(eintrag, datei, betrieb, frei, geteilt);
    halteDerRechnung = new Lru<HaltDerFahrt[]>(30_000);
    try {
      return baueGrundlageAus(eintrag, datei, betrieb, frei, geteilt);
    } finally {
      halteDerRechnung = null;
    }
  }

  function baueGrundlageAus(
    eintrag: VorlagenEintrag, datei: VorlagenDatei, betrieb: boolean, frei?: { fahrtenGrenze?: number; zeitGrenzeMs?: number },
    geteilt?: { angesehen: number; schluss: number },
  ): Grundlage {
    const fahrtenGrenze = frei?.fahrtenGrenze ?? Infinity;
    const zaehler = geteilt ?? { angesehen: 0, schluss: frei?.zeitGrenzeMs === undefined ? Infinity : Date.now() + frei.zeitGrenzeMs };
    const melde = frei ? () => {} : o.protokoll;
    const nurSchneller = new Set(datei.kursbuch?.nurSchneller ?? []);
    const sichtbar = betrieb ? (h: HaltDerFahrt[]) => h : fuerFahrgaeste;
    // 1. Zeilen und Plätze
    /** Ein Halt, auf den eine Zeile zeigt: ein ganzer Bahnhof oder ein einzelner Steig. */
    interface Bezug { ref: string; bahnhofId: string; ganz: boolean }
    interface PlatzRoh {
      stopRef: string; bahnhofId: string; ganzerBahnhof: boolean;
      /** Aus `stops`: alle Halte der Zeile, genau genommen; der erste ist der Regelhalt. null = alte Regel über `stopRef`. */
      bezuege: Bezug[] | null;
      grundsteig: string | null;
    }
    const loese = (ref: string): Bezug | null => {
      const alsHalt = bahnhofFuer(ref);
      const bahnhofId = alsHalt ?? (sqlBahnhofName.get(ref) !== undefined ? ref : null);
      return bahnhofId === null ? null : { ref, bahnhofId, ganz: ref === bahnhofId };
    };
    const zeilen: TabellenZeile[] = [];
    const sortierZeilen: SortierZeile[] = [];
    const gruppenJeZeile: number[][] = [];
    const ausschlussJeZeile: number[][] = [];
    const plaetzeRoh: PlatzRoh[] = [];
    let letzteStation: string | null = null;
    const zeileVonRowId = new Map<string, number>();
    // Zwischen Ankunft und Abfahrt stehen die Anschlüsse: erst die Abbringer, dann die Zubringer. Hat eine Station
    // beides, braucht sie deshalb beide Zeilen – auch wenn die Vorlage nur eine nennt.
    const bezugJeRichtung = { von: new Set<string>(), nach: new Set<string>() };
    for (const a of datei.kursbuch?.anschluesse ?? []) if (a.halte.length > 0) bezugJeRichtung[a.richtung].add(a.bezug);
    for (const abschnitt of datei.timetable.routeSections) {
      for (const z of abschnitt.rows) {
        if (z.kind !== 'station') continue;
        const zeile = z as ExportRowStation;
        if (letzteStation === null || zeile.stationId !== letzteStation) {
          const genannt = zeile.stops && zeile.stops.length > 0 ? zeile.stops : null;
          const bezuege = (genannt ?? [zeile.stopRef]).map(loese).filter((b): b is Bezug => b !== null);
          if (bezuege.length === 0) {
            melde(`Vorlage ${eintrag.id}: Halt "${zeile.stopRef}" gibt es im Feed nicht, Zeile ausgelassen.`);
            letzteStation = null;
            continue;
          }
          const regel = bezuege[0];
          plaetzeRoh.push({
            stopRef: regel.ref, bahnhofId: regel.bahnhofId, ganzerBahnhof: regel.ganz,
            bezuege: genannt ? bezuege : null,
            grundsteig: zeile.basePlatform && bahnhofFuer(zeile.basePlatform) !== null ? zeile.basePlatform : null,
          });
          letzteStation = zeile.stationId;
        }
        const platz = plaetzeRoh.length - 1;
        if (typeof zeile.rowId === 'string') zeileVonRowId.set(zeile.rowId, zeilen.length);
        const art: TabellenZeile['art'] = zeile.stationRowMode === 'ARRIVAL' ? 'an' : zeile.stationRowMode === 'DEPARTURE' ? 'ab' : 'beide';
        const geteilt = art === 'beide' && bezugJeRichtung.von.has(zeile.rowId) && bezugJeRichtung.nach.has(zeile.rowId);
        const lage = lageVon(plaetzeRoh[platz].bahnhofId);
        for (const teil of geteilt ? (['an', 'ab'] as const) : [art]) {
          zeilen.push({
            name: zeile.label?.trim() || bahnhofName(plaetzeRoh[platz].bahnhofId),
            art: teil,
            einrueckung: abschnitt.indentationLevel,
            trennlinie: zeile.separatorAfter === true && !(geteilt && teil === 'an'),
            bahnhoefe: [...new Set((plaetzeRoh[platz].bezuege ?? [plaetzeRoh[platz]]).map((b) => b.bahnhofId))],
            ...(lage ? { lage } : {}),
          });
          sortierZeilen.push({ art: teil, platz, inSortierung: zeile.inSortingArea !== false });
          gruppenJeZeile.push(zeile.requiredInGroups ?? []);
          ausschlussJeZeile.push(zeile.excludedInGroups ?? []);
        }
      }
    }

    // Am ersten Halt der Tabelle steht nur die Abfahrt, am letzten nur die Ankunft – von selbst, wenn die Vorlage dort
    // eine einzige Zeile ohne Angabe hat. Nicht bei der Ringlinie: Dort ist die Naht kein Ende.
    if (datei.kursbuch?.ring !== true && zeilen.length >= 2) {
      const letzte = zeilen.length - 1;
      if (zeilen[0].art === 'beide' && sortierZeilen[1].platz !== sortierZeilen[0].platz) zeilen[0].art = sortierZeilen[0].art = 'ab';
      if (zeilen[letzte].art === 'beide' && sortierZeilen[letzte - 1].platz !== sortierZeilen[letzte].platz) zeilen[letzte].art = sortierZeilen[letzte].art = 'an';
    }

    // Stehen mehrere verschiedene Steige eines Bahnhofs in der Vorlage, trifft jeder Platz nur seinen Steig.
    const steigeJeBahnhof = new Map<string, Set<string>>();
    for (const p of plaetzeRoh) {
      if (p.ganzerBahnhof || p.bezuege) continue;
      const s = steigeJeBahnhof.get(p.bahnhofId) ?? new Set<string>();
      s.add(p.stopRef);
      steigeJeBahnhof.set(p.bahnhofId, s);
    }
    const trifft = (b: Bezug, h: HaltDerFahrt): boolean => (b.ganz ? h.bahnhofId === b.bahnhofId : h.stopId === b.ref);
    const plaetze: Platz[] = plaetzeRoh.map((p) => {
      const bevorzugt = p.grundsteig ? (h: HaltDerFahrt) => h.stopId === p.grundsteig : undefined;
      if (p.bezuege) return { treffer: (h: HaltDerFahrt) => p.bezuege!.some((b) => trifft(b, h)), bevorzugt };
      const nurSteig = !p.ganzerBahnhof && (steigeJeBahnhof.get(p.bahnhofId)?.size ?? 0) > 1;
      return nurSteig ? { treffer: (h: HaltDerFahrt) => h.stopId === p.stopRef, bevorzugt } : { treffer: (h: HaltDerFahrt) => h.bahnhofId === p.bahnhofId, bevorzugt };
    });
    /** Hält die Fahrt am Regelhalt der Zeile? Sonst steht der Steig an der Zeit. */
    const amRegelhalt = (platz: number, h: HaltDerFahrt): boolean => {
      const p = plaetzeRoh[platz];
      if (p.grundsteig) return h.stopId === p.grundsteig;
      return !p.bezuege || p.bezuege.length < 2 || trifft(p.bezuege[0], h);
    };

    // Der Steig steht an einer Zeile, wenn derselbe Bahnhof unmittelbar davor oder danach noch einmal steht
    // (zwei Steige nacheinander) oder die Vorlage einen einzelnen Steig nennt, und nur, wenn alle Fahrten
    // dort denselben Steig nutzen. undefined = noch keine Fahrt, null = verschiedene Steige oder keine Angabe.
    // Mit Grundsteig steht der fest.
    const mitSteig = plaetzeRoh.flatMap((p, i) =>
      p.grundsteig ? [] : !p.ganzerBahnhof || plaetzeRoh[i - 1]?.bahnhofId === p.bahnhofId || plaetzeRoh[i + 1]?.bahnhofId === p.bahnhofId ? [i] : [],
    );
    const steigJePlatz = new Map<number, string | null>();

    // Bedienungsgruppen: Nummer → Plätze, die alle bedient sein müssen
    const gruppen = new Map<number, Set<number>>();
    gruppenJeZeile.forEach((nummern, zeile) => {
      for (const nr of nummern) {
        const s = gruppen.get(nr) ?? new Set<number>();
        s.add(sortierZeilen[zeile].platz);
        gruppen.set(nr, s);
      }
    });

    // Ausschlussgruppen: Nummer → erster und letzter Platz. Wer nur dazwischen hält, bekommt keine Spalte.
    const ausschluss = new Map<number, { von: number; bis: number }>();
    ausschlussJeZeile.forEach((nummern, zeile) => {
      const platz = sortierZeilen[zeile].platz;
      for (const nr of nummern) {
        const b = ausschluss.get(nr);
        if (!b) ausschluss.set(nr, { von: platz, bis: platz });
        else {
          b.von = Math.min(b.von, platz);
          b.bis = Math.max(b.bis, platz);
        }
      }
    });

    // 2. Fahrten
    const bahnhoefe = new Set(plaetzeRoh.flatMap((p) => (p.bezuege ? p.bezuege.map((b) => b.bahnhofId) : [p.bahnhofId])));
    const spalten: RohSpalte[] = [];
    /** Je Haltfolge die Zuordnung; null: die Fahrt läuft gegen die Richtung der Tabelle. */
    const zuordnungCache = new Map<string, number[] | null>();
    // Ringlinie: Jede Fahrt steht für sich und wird an der Naht geteilt; eine Kette aus Runden bliebe sonst eine Spalte.
    const ring = datei.kursbuch?.ring === true;
    const ganzeRoute = datei.timetable.includeFullRoute === true && !ring;
    const gezeigteKetten = new Set<string>();
    let gueltig = { von: meta.von, bis: meta.bis };
    if (plaetze.length >= 2) {
      const routen = routenDer(eintrag, datei, bahnhoefe, melde);
      gueltig = gueltigFuer(routen.map((r) => r.route_id));
      const routeVon = new Map(routen.map((r) => [r.route_id, r]));
      // Eine Spalte braucht Halte an zwei Bahnhöfen der Tabelle. Ob der Laufweg einer Fahrt so viele berührt, steht
      // schon in `laufwege`: Die übrigen Fahrten (eine S-Bahn, die nur den Knoten streift) werden gar nicht erst geladen.
      const noetig = Math.min(2, bahnhoefe.size);
      // Zeigt die Spalte nur die Fahrt selbst (keine ganze Kette, kein Ring), braucht sie Halte an zwei verschiedenen
      // Bahnhöfen in der Reihenfolge der Zeilen. Auch das steht im Laufweg: Fahrten der Gegenrichtung fallen weg,
      // bevor ihre Haltezeiten gelesen und ihre Weiterfahrten gesucht werden.
      const gerichtet = !ganzeRoute && !ring && bahnhoefe.size > 1;
      const zeilenVon = new Map<string, { erste: number; letzte: number }>();
      plaetzeRoh.forEach((p, i) => {
        for (const b of p.bezuege ? p.bezuege.map((x) => x.bahnhofId) : [p.bahnhofId]) {
          const z = zeilenVon.get(b);
          if (z) z.letzte = i;
          else zeilenVon.set(b, { erste: i, letzte: i });
        }
      });
      const inReihenfolge = (folge: string[]): boolean => {
        /** Je schon berührtem Bahnhof der Tabelle sein oberster Platz. */
        const davor = new Map<string, number>();
        for (const b of folge) {
          const z = zeilenVon.get(b);
          if (!z) continue;
          for (const [frueher, erste] of davor) if (frueher !== b && erste < z.letzte) return true;
          if (!davor.has(b)) davor.set(b, z.erste);
        }
        return false;
      };
      // Mit ganzer Route zeigt die Spalte auch die Weiterfahrten: Eine Fahrt der Gegenrichtung kann dann nur über
      // eine Kette in die Tabelle kommen. Hat sie sicher keine, fällt sie ebenso früh weg.
      const gerichtetOhneKette = ganzeRoute && bahnhoefe.size > 1;
      const laufwegPasst = new Map<number, { beruehrt: boolean; gerichtet: boolean }>();
      const laufwegVon = (laufwegId: number): { beruehrt: boolean; gerichtet: boolean } => {
        let passt = laufwegPasst.get(laufwegId);
        if (passt === undefined) {
          const json = sqlLaufweg!.get(laufwegId) as string | undefined;
          const folge = json === undefined ? null : (JSON.parse(json) as string[]);
          passt = {
            beruehrt: folge === null || new Set(folge.filter((b) => bahnhoefe.has(b))).size >= noetig,
            gerichtet: folge === null || !(gerichtet || gerichtetOhneKette) || inReihenfolge(folge),
          };
          laufwegPasst.set(laufwegId, passt);
        }
        return passt;
      };
      const kommtInFrage = (fahrt: { trip_id: string; laufweg_id: number | null; block_id: string | null; short_name: string | null; erste_ab: number | null; letzte_an: number | null }, routeId: string): boolean => {
        if (fahrt.laufweg_id === null || !sqlLaufweg) return true;
        const weg = laufwegVon(fahrt.laufweg_id);
        if (!weg.beruehrt) return false;
        return weg.gerichtet || (gerichtetOhneKette && kannKetteHaben(fahrt, routeId));
      };
      for (const route of routen) {
        for (const fahrt of sqlFahrten.all(route.route_id) as { trip_id: string; service_id: string; short_name: string | null; block_id: string | null; erste_ab: number | null; letzte_an: number | null; hinweis: string | null; laufweg_id: number | null }[]) {
          if (!kommtInFrage(fahrt, route.route_id)) continue;
          if (++zaehler.angesehen > fahrtenGrenze) throw new ZuVieleFahrten();
          if (Date.now() >= zaehler.schluss) throw new ZuAufwendig();
          const tageDerFahrt = tageVonDienst(fahrt.service_id);
          if (!tageDerFahrt) continue;
          const ganzeHalte = halteDer(fahrt.trip_id);
          const eigeneHalte = sichtbar(ganzeHalte);
          if (eigeneHalte.length < 2) continue;
          const verkettet = fahrt.block_id !== null || (fahrt.short_name !== null && nummerGilt(route.route_id));
          const besucht = new Set([fahrt.trip_id]);
          const start = { ...fahrt, route_id: route.route_id };
          const davor = verkettet ? ketten(start, ganzeHalte, tageDerFahrt, -1, KETTEN_TIEFE, besucht) : [{ tage: tageDerFahrt, glieder: [] }];
          for (const vor of davor) {
          const danach = verkettet ? ketten(start, ganzeHalte, vor.tage, 1, KETTEN_TIEFE, besucht) : [{ tage: vor.tage, glieder: [] }];
          for (const nach of danach) {
          const tage = nach.tage;
          const mitKette = vor.glieder.length + nach.glieder.length > 0;
          let halte = eigeneHalte;
          if (ganzeRoute && mitKette) {
            // Dieselbe Kette kann von jedem ihrer Glieder aus gefunden werden: nur einmal zeigen.
            const kette = [...vor.glieder.map((g) => g.fahrt.trip_id), fahrt.trip_id, ...nach.glieder.map((g) => g.fahrt.trip_id)].join('\u0001');
            if (gezeigteKetten.has(kette)) continue;
            gezeigteKetten.add(kette);
            halte = [...vor.glieder.flatMap((g) => sichtbar(g.halte)), ...eigeneHalte, ...nach.glieder.flatMap((g) => sichtbar(g.halte))];
          }
          const stuecke = ring ? teileRing(plaetze, halte) : [halte];
          for (let stueckNr = 0; stueckNr < stuecke.length; stueckNr++) {
          const halte = stuecke[stueckNr];
          const schluessel = halte.map((h) => h.stopId).join('\u0001');
          let zuordnung = zuordnungCache.get(schluessel);
          if (zuordnung === undefined) {
            zuordnung = ordneZu(plaetze, halte);
            // Richtung: Trifft die Fahrt rückwärts gelesen mehr Zeilen als vorwärts, ist sie eine der Gegenrichtung.
            // „Zwei Treffer in Reihenfolge“ genügt dafür nicht, sobald ein Bahnhof mehrmals in der Vorlage steht
            // (zwei Steige nacheinander, Schleife): Dann trifft auch die Gegenfahrt mehrere Zeilen in Reihenfolge.
            const zahl = (z: number[]) => z.reduce((n, h) => n + (h >= 0 ? 1 : 0), 0);
            const vorwaerts = zahl(zuordnung);
            if (vorwaerts >= 2 && zahl(ordneZu(plaetze, [...halte].reverse())) > vorwaerts) zuordnung = null;
            zuordnungCache.set(schluessel, zuordnung);
          }
          if (zuordnung === null) continue;
          let treffer = 0;
          let erster = -1;
          let letzter = -1;
          for (const h of zuordnung) {
            if (h < 0) continue;
            treffer++;
            if (erster < 0) erster = h;
            letzter = h;
          }
          if (treffer < 2) continue;
          // Zwei Zeilen desselben Bahnhofs (zwei Steige nacheinander) machen noch keine Fahrt dieser Tabelle:
          // Auch die Gegenrichtung trifft sie in passender Reihenfolge. Es braucht Treffer an zwei Bahnhöfen.
          const ersterBahnhof = halte[erster].bahnhofId;
          if (bahnhoefe.size > 1 && zuordnung.every((h) => h < 0 || halte[h].bahnhofId === ersterBahnhof)) continue;
          if (gruppen.size > 0) {
            const zuordnungFest = zuordnung;
            const erfuellt = [...gruppen.values()].some((noetig) => [...noetig].every((p) => zuordnungFest[p] >= 0));
            if (!erfuellt) continue;
          }
          if (ausschluss.size > 0) {
            const zuordnungFest = zuordnung;
            if ([...ausschluss.values()].some((b) => zuordnungFest.every((h, platz) => h < 0 || (platz >= b.von && platz <= b.bis)))) continue;
          }
          const zuordnungFest = zuordnung;
          // Wechselt das Fahrzeug unterwegs zwischen Linien der Vorlage, gilt die Spalte als Fahrt der Linie,
          // die die meisten Zeilen bedient (bei Gleichstand die frühere), unabhängig von der Reihenfolge der Routen.
          let massgeblich = route;
          let zugnummer = fahrt.short_name;
          // Woher die Fahrt kommt und wohin sie weiterfährt, steht nur am ersten und am letzten ihrer Stücke.
          let vorGlieder = stueckNr === 0 ? vor.glieder : [];
          let nachGlieder = stueckNr === stuecke.length - 1 ? nach.glieder : [];
          let alleGlieder: KettenGlied[] = [];
          let bestesGlied = 0;
          /** Je Glied der gezeigten Kette der Index seines ersten Halts in `halte`. */
          let gliedBeginn: number[] = [];
          if (ganzeRoute && mitKette) {
            const eigenes: KettenGlied = {
              fahrt: { trip_id: fahrt.trip_id, route_id: route.route_id, service_id: fahrt.service_id, short_name: fahrt.short_name, block_id: fahrt.block_id, erste_ab: null, letzte_an: null },
              halte: eigeneHalte,
            };
            const alle = [...vor.glieder, eigenes, ...nach.glieder];
            const beginn: number[] = [];
            let laenge = 0;
            for (const g of alle) {
              beginn.push(laenge);
              laenge += sichtbar(g.halte).length;
            }
            const zeilenJeGlied = alle.map(() => 0);
            for (const h of zuordnungFest) {
              if (h < 0) continue;
              let i = alle.length - 1;
              while (beginn[i] > h) i--;
              zeilenJeGlied[i]++;
            }
            let bestes = vor.glieder.length;
            alle.forEach((g, i) => {
              if (!routeVon.has(g.fahrt.route_id)) return;
              if (zeilenJeGlied[i] > zeilenJeGlied[bestes] || (zeilenJeGlied[i] === zeilenJeGlied[bestes] && i < bestes)) bestes = i;
            });
            massgeblich = routeVon.get(alle[bestes].fahrt.route_id)!;
            zugnummer = alle[bestes].fahrt.short_name;
            vorGlieder = alle.slice(0, bestes);
            nachGlieder = alle.slice(bestes + 1);
            alleGlieder = alle;
            bestesGlied = bestes;
            gliedBeginn = beginn;
          }
          const linie = massgeblich.short_name || massgeblich.long_name || '';
          // Aufeinanderfolgende Halte am selben Bahnhof (Wendeschleife: Ankunfts- und Abfahrtssteig)
          // gelten als ein Halt: Ankunft vom ersten, Abfahrt vom letzten. Ein Halt, der eine eigene Zeile
          // hat (derselbe Bahnhof steht mehrmals hintereinander in der Vorlage), gehört nicht dazu.
          // Ebenso wenig ein Halt, den die Zeile gar nicht trifft (Zeile nur für einen Steig).
          const platzVon = new Map<number, number>();
          zuordnungFest.forEach((h, p) => h >= 0 && platzVon.set(h, p));
          const gehoertDazu = (h: number, nachbar: number): boolean =>
            halte[nachbar].bahnhofId === halte[h].bahnhofId && !platzVon.has(nachbar) && plaetze[platzVon.get(h)!].treffer(halte[nachbar]);
          const anfang = (h: number): number => {
            let a = h;
            while (a > 0 && gehoertDazu(h, a - 1)) a--;
            return a;
          };
          const ende = (h: number): number => {
            let e = h;
            while (e < halte.length - 1 && gehoertDazu(h, e + 1)) e++;
            return e;
          };
          for (const p of mitSteig) {
            const h = zuordnungFest[p];
            if (h < 0) continue;
            // Fasst die Zeile mehrere Halte zusammen, gilt der Steig nur, wenn alle denselben haben.
            let steig = steigVon(halte[h].stopId);
            for (let i = anfang(h); i <= ende(h); i++) if (steigVon(halte[i].stopId) !== steig) steig = null;
            const bisher = steigJePlatz.get(p);
            steigJePlatz.set(p, bisher === undefined || bisher === steig ? steig : null);
          }
          const eigene = ganzeRoute && mitKette ? (alleGlieder[bestesGlied]?.fahrt.trip_id ?? fahrt.trip_id) : fahrt.trip_id;
          // Wechselt die gezeigte Kette die Linie, trägt jede Zeit die Linie ihres Glieds (für die Farben im Bildfahrplan).
          const gliedLinien = alleGlieder.map((g) => linieSchluesselDerRoute(g.fahrt.route_id));
          const linieAm = new Set(gliedLinien).size > 1
            ? (h: number): string => {
                let i = gliedBeginn.length - 1;
                while (i > 0 && gliedBeginn[i] > h) i--;
                return gliedLinien[i];
              }
            : null;
          const gattung = gattungMitSignet(eigene, massgeblich, zugnummer);
          spalten.push({
            fahrten: [{ id: eigene, gleich: gleichVon(eigene, massgeblich.route_id), tage, ...(mitKette ? { kette: [...vor.glieder, ...nach.glieder].map((x) => gleichVon(x.fahrt.trip_id, x.fahrt.route_id)).concat(gleichVon(fahrt.trip_id, route.route_id)) } : {}) }],
            nurSchneller: nurSchneller.has(massgeblich.route_id) || undefined,
            linie,
            linieSchluessel: massgeblich.linie_id !== null ? String(massgeblich.linie_id) : `n:${linie}`,
            zugnummer: zugnummer || null,
            gattung: gattung?.name ?? null,
            gattungSignet: gattung?.signet,
            durchVon: durchbindung(vorGlieder, linie, -1, sichtbar, ganzeRoute && mitKette && anfang(erster) === 0),
            durchNach: durchbindung(nachGlieder, linie, 1, sichtbar, ganzeRoute && mitKette && ende(letzter) === halte.length - 1),
            von: anfang(erster) > 0 ? bahnhofName(halte[0].bahnhofId) : null,
            nach: ende(letzter) < halte.length - 1 ? bahnhofName(halte[halte.length - 1].bahnhofId) : null,
            tage,
            hinweis: hinweisText(fahrt.hinweis),
            zeiten: sortierZeilen.map((z) => {
              const h = zuordnungFest[z.platz];
              return h < 0 ? null : { an: halte[anfang(h)].an, ab: halte[ende(h)].ab, hinweis: halte[h].hinweis ?? null, steig: amRegelhalt(z.platz, halte[h]) ? null : steigVon(halte[h].stopId), halt: halte[h].stopId, verbot: halte[h].verbot || undefined, ...(linieAm ? { linie: linieAm(h) } : {}) };
            }),
          });
          }
          }
          }
        }
      }
    }
    zeilen.forEach((z, i) => {
      const grundsteig = plaetzeRoh[sortierZeilen[i].platz].grundsteig;
      const steig = grundsteig ? steigVon(grundsteig) : steigJePlatz.get(sortierZeilen[i].platz);
      if (steig) z.steig = steig;
    });

    // 3. Anschlussleisten: Je Leiste eine gedachte Vorlage aus Anschlussstation und Halten mit dem Linienfilter der
    // Leiste; ihre Spalten sind die Kandidaten. So gelten Halte, Richtung und Verkehrstage wie in jeder Tabelle.
    const leisten: GrundLeiste[] = [];
    for (const a of datei.kursbuch?.anschluesse ?? []) {
      // Im Editor gerade angelegt, noch ohne Halte: nichts zu zeigen.
      if (a.halte.length === 0) continue;
      const zi = zeileVonRowId.get(a.bezug);
      if (zi === undefined) {
        melde(`Vorlage ${eintrag.id}: Anschluss "${a.id}" hat keine Bezugsstation in der Tabelle, ausgelassen.`);
        continue;
      }
      const platz = sortierZeilen[zi].platz;
      let ersteZeile = zi;
      while (ersteZeile > 0 && sortierZeilen[ersteZeile - 1].platz === platz) ersteZeile--;
      let letzteZeile = zi;
      while (letzteZeile + 1 < zeilen.length && sortierZeilen[letzteZeile + 1].platz === platz) letzteZeile++;
      const nach = a.richtung === 'nach';
      const station: AnschlussHalt = a.umstieg ?? { stopRef: plaetzeRoh[platz].bahnhofId };
      const reihen = nach ? [station, ...a.halte] : [...a.halte, station];
      const gedacht: VorlagenDatei = {
        schemaVersion: 1,
        savedAt: '',
        timetable: {
          ...datei.timetable, id: '', identifier: '', title: '', direction: '',
          lineFilterMode: a.lineFilterMode, linePrimaryText: a.linePrimaryText, lineHardExcludeText: a.lineHardExcludeText, includedRouteTypes: [],
          includeFullRoute: false,
          routeSections: [{
            id: 'a', name: '', indentationLevel: 0,
            rows: reihen.map((h, i) => ({ kind: 'station' as const, rowId: String(i), stationId: String(i), stopRef: h.stopRef, label: h.label, ...(h.stops ? { stops: h.stops } : {}), stationRowMode: 'BOTH' as const, inSortingArea: true })),
          }],
        },
        kursbuch: { routeIds: a.routeIds, filterVerkehrsmittel: a.verkehrsmittel },
      };
      // Immer die Sicht der Fahrgäste: Ein Anschluss ist nur, wo man ein- und aussteigen darf.
      const g = baueGrundlage(verzeichnis.eintragAus(`${eintrag.id}#${a.id}`, gedacht), gedacht, false, frei ?? undefined, zaehler);
      if (g.zeilen.length !== reihen.length) {
        melde(`Vorlage ${eintrag.id}: Anschluss "${a.id}" nennt einen Halt, den es im Feed nicht gibt, ausgelassen.`);
        continue;
      }
      const si = nach ? 0 : reihen.length - 1;
      const kandidaten: AnschlussKandidat[] = [];
      for (const s of g.spalten) {
        const z = s.zeiten[si];
        const zeit = z ? (nach ? z.ab : z.an) : null;
        // Am Abbringer muss man einsteigen, am Zubringer aussteigen dürfen.
        if (!z || zeit === null || ((z.verbot ?? 0) & (nach ? 1 : 2)) !== 0) continue;
        const zeiten = s.zeiten.map((x, i) => (i === si ? zeit : x ? (nach ? (x.an ?? x.ab) : (x.ab ?? x.an)) : null));
        const bedient = zeiten.flatMap((t, i) => (t !== null && i !== si ? [i] : []));
        if (bedient.length === 0) continue;
        const von = Math.min(si, bedient[0]);
        const bis = Math.max(si, bedient[bedient.length - 1]);
        const zellen: Zelle[] = zeiten.map((t, i) => t ?? (i > von && i < bis ? '|' : null));
        // Nennt die Spalte der Leiste kein Ziel (bzw. keine Herkunft) außerhalb, endet (beginnt) die Fahrt an einer ihrer Zeilen.
        const ganz = nach ? !s.nach && !s.durchNach?.ort : !s.von && !s.durchVon?.ort;
        kandidaten.push({ linie: s.linie, linieSchluessel: s.linieSchluessel, tage: s.tage, zeit, zellen, fahrten: s.fahrten ?? [], ganz });
      }
      leisten.push({
        richtung: a.richtung,
        uebergang: (a.uebergang ?? ANSCHLUSS_UEBERGANG_VORGABE) * 60,
        ersteZeile,
        letzteZeile,
        // Die Anschlussstation steht immer als eigene Zeile da, auch wenn sie die Bezugsstation ist: mit der Zeit des Anschlusses.
        zeilen: g.zeilen.map((z) => ({ name: z.name, ...(z.bahnhoefe ? { bahnhoefe: z.bahnhoefe } : {}) })),
        kandidaten,
      });
    }
    // Flügel sucht die Tabelle je Fahrt des Feeds, vor dem Zusammenfassen: Steige und Zeiten gelten dann für genau deren Tage.
    // Flügeln kann nur, was auf Schienen fährt: Bus, Fähre und Seilbahn bleiben außen vor.
    const artJeLinie = new Map<string, VerkehrsmittelId>();
    const fluegeltNicht = (s: RohSpalte): boolean => {
      let art = artJeLinie.get(s.linieSchluessel);
      if (art === undefined) {
        art = (s.linieSchluessel.startsWith('n:') ? undefined : (sqlLinie?.get(Number(s.linieSchluessel)) as { verkehrsmittel: VerkehrsmittelId } | undefined)?.verkehrsmittel) ?? eintrag.verkehrsmittel;
        artJeLinie.set(s.linieSchluessel, art);
      }
      return OHNE_FLUEGEL.has(art);
    };
    return { leisten, eintrag, zeilen, sortierZeilen, platzAnzahl: plaetze.length, spalten: fasseZusammen(datei.kursbuch?.fluegel ? markiereFluegel(spalten.map(aufKalendertag), sortierZeilen, fluegeltNicht, zeilen.map((z) => z.name)) : spalten.map(aufKalendertag), sortierZeilen), gueltig, schnellerToleranz: (datei.kursbuch?.schnellerToleranz ?? SCHNELLER_TOLERANZ_VORGABE) * 60 };
  }

  /** Woher eine Tabelle ihre Vorlage bezieht: aus dem Verzeichnis oder aus der Anfrage. */
  interface Quelle {
    /** Steht in den Schlüsseln der Zwischenspeicher. */
    kennung: string;
    grundlage(betrieb?: boolean): Grundlage | null;
    /** Zwischenspeicher dieser Art von Quelle: Vorschauen verdrängen keine Fahrgast-Tabellen. */
    tabellen: Lru<Tabelle>;
    gruppen: Lru<TagesgruppeIntern[]>;
    /** Im Verzeichnis: Die Tabelle nennt Geschwister, Gesamttabellen und Gegenrichtung. */
    gespeichert: boolean;
  }

  const grundlagen = new Lru<Grundlage>(60);
  // Klein gehalten: Eine Grundlage kann Dutzende Megabyte belegen, und die Schlüssel bestimmt, wer anfragt.
  const freieGrundlagen = new Lru<Grundlage>(4);
  const freieTabellen = new Lru<Tabelle>(12);
  const freieGruppen = new Lru<TagesgruppeIntern[]>(4);
  function gespeicherteQuelle(vorlageId: string): Quelle {
    return {
      kennung: vorlageId,
      gespeichert: true,
      tabellen,
      gruppen: gruppenCache,
      grundlage(betrieb = false) {
        const eintrag = verzeichnis.eintrag(vorlageId);
        if (!eintrag) return null;
        const schluessel = `${vorlageId}|${verzeichnis.stand()}|${betrieb ? 'b' : ''}`;
        let g = grundlagen.hole(schluessel);
        if (!g) {
          const datei = verzeichnis.lade(vorlageId);
          if (!datei) return null;
          g = baueGrundlage(eintrag, datei, betrieb);
          grundlagen.setze(schluessel, g);
        }
        return g;
      },
    };
  }
  function freieQuelle(datei: VorlagenDatei, grenzen: { fahrtenGrenze?: number; zeitGrenzeMs?: number }): Quelle {
    const kennung = `frei:${createHash('sha256').update(JSON.stringify(datei)).digest('hex')}`;
    return {
      kennung,
      gespeichert: false,
      tabellen: freieTabellen,
      gruppen: freieGruppen,
      grundlage(betrieb = false) {
        // Die Fahrten hängen nur an Zeilen, Linienwahl und Routen. Wer am Titel tippt, rechnet sie nicht neu.
        const wesentlich = JSON.stringify([{ ...datei.timetable, id: '', title: '', direction: '', identifier: '' }, datei.kursbuch?.routeIds ?? null, datei.kursbuch?.filterVerkehrsmittel ?? null, datei.kursbuch?.nurSchneller ?? null, datei.kursbuch?.schnellerToleranz ?? null, datei.kursbuch?.ring ?? null, datei.kursbuch?.fluegel ?? null, datei.kursbuch?.anschluesse ?? null]);
        const schluessel = `${createHash('sha256').update(wesentlich).digest('hex')}|${verzeichnis.stand()}|${betrieb ? 'b' : ''}`;
        const eintrag = verzeichnis.eintragAus(kennung, datei);
        let g = freieGrundlagen.hole(schluessel);
        if (!g) {
          g = baueGrundlage(eintrag, datei, betrieb, grenzen);
          freieGrundlagen.setze(schluessel, g);
        }
        return { ...g, eintrag };
      },
    };
  }

  // Mit vergangenen Tagen beginnt das Fenster am Feed-Beginn: als wäre heute dessen erster Tag.
  const zeitfenster = (g: Grundlage, feiertage: Set<string>, vergangen = false): Zeitfenster => ({
    feedVon: meta.von, feedBis: g.gueltig.bis, heute: vergangen ? g.gueltig.von : o.heute(), feiertage,
  });

  const faehrtAn = (s: RohSpalte, tage: number[]): boolean => {
    for (const i of tage) if (s.tage[i]) return true;
    return false;
  };

  /** Tage je Tagesart. Mo–Fr wird geteilt, wenn es Schul- und Ferientage gibt und der Regelfahrplan an beiden verschieden ist. */
  function tagesarten(g: Grundlage, z: Zeitfenster, kontext: TageKontext) {
    const moFr = presetTage('mo-fr', z);
    const ferien = moFr.filter((i) => kontext.schulferien?.has(i));
    const schule = moFr.filter((i) => !kontext.schulferien?.has(i));
    let geteilt = false;
    if (ferien.length > 0 && schule.length > 0) {
      const a = regelfahrten(g.spalten, schule);
      const b = new Set(regelfahrten(g.spalten, ferien));
      geteilt = a.length !== b.size || a.some((s) => !b.has(s));
    }
    return { 'mo-fr': moFr, 'mo-fr-schule': schule, 'mo-fr-ferien': ferien, sa: presetTage('sa', z), so: presetTage('so', z), geteilt };
  }

  const gruppenCache = new Lru<TagesgruppeIntern[]>(60);
  function gruppenVon(q: Quelle, g: Grundlage, z: Zeitfenster, kontext: TageKontext): TagesgruppeIntern[] {
    const schluessel = `${q.kennung}|${z.heute}|${verzeichnis.stand()}|${regeln.stand()}`;
    let gruppen = q.gruppen.hole(schluessel);
    if (!gruppen) {
      const fenster = fensterTage(z);
      gruppen = tagesgruppen(g.spalten, fenster, kontext);
      q.gruppen.setze(schluessel, gruppen);
    }
    return gruppen;
  }

  /** Darstellung einer Spalte: je Zeile Zeit, Durchfahrt oder leer. */
  const tabellen = new Lru<Tabelle>(o.cacheGroesse ?? 200);

  function rechne(q: Quelle, auswahl: Tagesauswahl, betrieb: boolean, vergangen: boolean, alleZeilen = false, ohneFern = false): Tabelle | { fehler: 'vorlage-unbekannt' | 'gruppe-unbekannt' } {
      const vorlageId = q.kennung;
      const tabellen = q.tabellen;
      const cacheSchluessel = `${vorlageId}|${betrieb ? 'b' : ''}${vergangen ? 'v' : ''}${alleZeilen ? 'z' : ''}${ohneFern ? 'f' : ''}|${formatTagesauswahl(auswahl)}|${o.heute()}|${verzeichnis.stand()}|${regeln.stand()}`;
      const fertig = tabellen.hole(cacheSchluessel);
      if (fertig) return fertig;

      const g = q.grundlage(betrieb);
      if (!g) return { fehler: 'vorlage-unbekannt' };
      const { regel, kontext } = kalender(g.eintrag);
      const z = zeitfenster(g, regel.feiertage, vergangen);

      const arten = tagesarten(g, z, kontext);
      let wirksam = auswahl;
      let tage: number[];
      let mitSondertagen = false;
      switch (auswahl.art) {
        case 'tag': {
          const i = tagIndex(meta.von, auswahl.datum);
          tage = i >= 0 && i < tageImFeed ? [i] : [];
          break;
        }
        case 'bereich':
          tage = bereichTage(auswahl.von, auswahl.bis, z);
          break;
        case 'tage':
          tage = auswahl.daten.map((d) => tagIndex(meta.von, d)).filter((i) => i >= 0 && i < tageImFeed);
          break;
        case 'gruppen': {
          // Tagesgruppen sind am Fahrplan für Fahrgäste gebildet; ihre Kennungen gelten in beiden Ansichten.
          const alle = gruppenVon(q, betrieb ? (q.grundlage() ?? g) : g, z, kontext);
          const gewaehlt = auswahl.ids.map((id) => alle.find((x) => x.id === id));
          if (gewaehlt.some((x) => !x)) return { fehler: 'gruppe-unbekannt' };
          tage = [...new Set(gewaehlt.flatMap((x) => x!.tage))].sort((a, b) => a - b);
          break;
        }
        default: {
          let art = auswahl.art;
          if (art !== 'sa' && art !== 'so') {
            if (!arten.geteilt) art = 'mo-fr';
            // Ohne nähere Angabe gilt die Art des nächsten Tages Montag bis Freitag.
            else if (art === 'mo-fr') art = arten['mo-fr-ferien'][0] === arten['mo-fr'][0] ? 'mo-fr-ferien' : 'mo-fr-schule';
          }
          wirksam = { art };
          tage = arten[art];
          mitSondertagen = true;
        }
      }
      const jeArt = [
        ...(arten.geteilt ? [arten['mo-fr-schule'], arten['mo-fr-ferien']] : [arten['mo-fr']]),
        arten.sa,
        arten.so,
      ];
      let abweichend = abweichendeTage(g.spalten, jeArt, meta.von);
      // Dazu jeder Tag, dessen Fahrplan es nur an ihm gibt: Er ist einzeln wählbar und steht nicht als Fußnote
      // in seiner Tagesart. Nur solange die Direktwahl alle fasst; sonst bliebe ein Teil ohne Knopf und ohne Fußnote.
      const mitEinzelnen = [...new Set([...abweichend, ...einzeltage(g.spalten, jeArt)])].sort((a, b) => a - b);
      if (mitEinzelnen.length > abweichend.length && gleicheTage(g.spalten, mitEinzelnen).length <= ABWEICHENDE_TAGE) abweichend = mitEinzelnen;

      let sonder: number[] = [];
      if (mitSondertagen) {
        // Abweichende Tage gehören nicht in den Regelfahrplan: Sie brächten nur Fußnoten und sind einzeln wählbar.
        const ab = new Set(abweichend);
        sonder = tage.filter((i) => ab.has(i));
        tage = tage.filter((i) => !ab.has(i));
      }
      // Nur Nahverkehr (etwa fürs Deutschlandticket): Der Fernverkehr fällt weg, als Fahrt der Tabelle und als
      // Anschluss – dort rückt der nächste Nahverkehr nach. Eine Tabelle nur aus Fernverkehr behält ihre Fahrten.
      const e = g.eintrag;
      const fernJeLinie = new Map<string, boolean>();
      const istFern = (schluessel: string): boolean => {
        let fern = fernJeLinie.get(schluessel);
        if (fern === undefined) {
          fern = ((schluessel.startsWith('n:') ? undefined : (sqlLinie?.get(Number(schluessel)) as { verkehrsmittel: VerkehrsmittelId } | undefined)?.verkehrsmittel) ?? e.verkehrsmittel) === 'fernverkehr';
          fernJeLinie.set(schluessel, fern);
        }
        return fern;
      };
      const fernInSpalten = g.spalten.some((s) => istFern(s.linieSchluessel)) && g.spalten.some((s) => !istFern(s.linieSchluessel));
      const zeigt = (s: { linieSchluessel: string }) => !(ohneFern && fernInSpalten && istFern(s.linieSchluessel));
      let spalten = g.spalten.filter((s) => zeigt(s) && faehrtAn(s, tage));
      if (mitSondertagen) {
        sonder = [...sonder, ...sondertage(spalten, tage)].sort((a, b) => a - b);
        if (sonder.length > 0) {
          const weg = new Set(sonder);
          tage = tage.filter((i) => !weg.has(i));
          spalten = spalten.filter((s) => faehrtAn(s, tage));
        }
      }
      spalten = sortiereSpalten(g.sortierZeilen, nurWoSchneller(spalten, tage, g.sortierZeilen, (i) => g.zeilen[i].name, g.schnellerToleranz, g.spalten));

      // Linien der Spalten mit Farbe; bei Gesamttabellen samt Verweis auf die Tabelle der einzelnen Linie.
      const beteiligt = e.art === 'linie' ? [] : verzeichnis.linienVon(e.id);
      const linieVonSchluessel = new Map<string, TabellenLinie>();
      for (const s of spalten) {
        if (linieVonSchluessel.has(s.linieSchluessel)) continue;
        const ausDb = s.linieSchluessel.startsWith('n:')
          ? undefined
          : (sqlLinie?.get(Number(s.linieSchluessel)) as Omit<TabellenLinie, 'vorlageId'> | undefined);
        const linie: TabellenLinie = {
          name: s.linie,
          verkehrsmittel: ausDb?.verkehrsmittel ?? e.verkehrsmittel,
          ...verzeichnis.signet(ausDb?.unternehmen ?? '', s.linie, ausDb?.farbe ?? null, ausDb?.textfarbe ?? null),
          unternehmen: ausDb?.unternehmen ?? '',
          vorlageId: null,
        };
        // In der Tabelle einer Linie gilt für sie die Farbe der Vorlage, falls diese eine nennt.
        if (e.art === 'linie' && s.linie === e.linienName && e.farbe) {
          linie.farbe = e.farbe;
          linie.textfarbe = e.textfarbe;
          linie.form = e.form;
          linie.rand = e.rand;
        }
        linie.vorlageId = beteiligt.find((b) => b.name === linie.name && b.verkehrsmittel === linie.verkehrsmittel)?.vorlageId ?? null;
        linieVonSchluessel.set(s.linieSchluessel, linie);
      }
      // Die Linie mit den meisten Fahrten steht vorn, damit Titelleiste und Legende mit dem Wichtigsten beginnen.
      const fahrtenJe = new Map<TabellenLinie, number>();
      for (const s of spalten) {
        const l = linieVonSchluessel.get(s.linieSchluessel)!;
        fahrtenJe.set(l, (fahrtenJe.get(l) ?? 0) + 1);
      }
      const linien = [...linieVonSchluessel.values()].sort((a, b) => fahrtenJe.get(b)! - fahrtenJe.get(a)! || sortierung.compare(a.name, b.name));
      // Familie und Strecke nennen alle gewählten Linien, auch die ohne Fahrt an den gezeigten Tagen: Sie stehen
      // hinten, damit die Nummern der Spalten gelten.
      if (e.art !== 'linie' && sqlLinie) {
        const ohneFahrt: TabellenLinie[] = [];
        for (const routeId of e.routen) {
          const linieId = (sqlLinieDerRoute.get(routeId) as number | null | undefined) ?? null;
          if (linieId === null || linieVonSchluessel.has(String(linieId))) continue;
          const ausDb = sqlLinie.get(linieId) as Omit<TabellenLinie, 'vorlageId'> | undefined;
          if (!ausDb || linien.some((l) => l.name === ausDb.name && l.verkehrsmittel === ausDb.verkehrsmittel && l.unternehmen === (ausDb.unternehmen ?? ''))) continue;
          const linie: TabellenLinie = {
            name: ausDb.name,
            verkehrsmittel: ausDb.verkehrsmittel,
            ...verzeichnis.signet(ausDb.unternehmen ?? '', ausDb.name, ausDb.farbe ?? null, ausDb.textfarbe ?? null),
            unternehmen: ausDb.unternehmen ?? '',
            vorlageId: beteiligt.find((b) => b.name === ausDb.name && b.verkehrsmittel === ausDb.verkehrsmittel)?.vorlageId ?? null,
          };
          linieVonSchluessel.set(String(linieId), linie);
          ohneFahrt.push(linie);
        }
        linien.push(...ohneFahrt.sort((a, b) => sortierung.compare(a.name, b.name)));
      }
      // Anschlüsse je Leiste und Spalte. Ihre Linien stehen hinten: in der Legende, aber nicht vor denen der Tabelle.
      const anschluesse = g.leisten.map((l) =>
        spalten.map((s) => {
          const nach = l.richtung === 'nach';
          // An- und Abfahrtszeile derselben Station tragen dieselben Zeiten des Feeds.
          const z = s.zeiten.slice(l.ersteZeile, l.letzteZeile + 1).find((x) => x !== null);
          const zeit = z ? (nach ? (z.an ?? z.ab) : (z.ab ?? z.an)) : null;
          // Wer hier nicht aussteigen darf, hat keinen Abbringer; wer nicht einsteigen darf, keinen Zubringer.
          if (!z || zeit === null || ((z.verbot ?? 0) & (nach ? 2 : 1)) !== 0) return null;
          // Es zählt, was die Tabelle zeigt: Einen Abbringer hat nur, wer in ihr an der Bezugsstation ankommt, also davor
          // schon hält; einen Zubringer nur, wer in ihr von dort weiterfährt. Eine Fahrt, die hier erst in die Tabelle
          // kommt oder sie hier verlässt, hat keinen – auch wenn sie außerhalb davon weiterläuft.
          if (!s.zeiten.some((x, i) => x !== null && (nach ? i < l.ersteZeile : i > l.letzteZeile))) return null;
          const eigeneTage = tage.filter((i) => s.tage[i]);
          // Nach dem Kennzeichen, nicht nach der Kennung: Die Leiste fasst Tagesvarianten einer Fahrt zusammen und
          // führt sie unter der Kennung der ersten – das muss nicht die sein, mit der diese Spalte verkettet ist.
          const eigene = new Set((s.fahrten ?? []).flatMap((f) => [f.gleich, ...(f.kette ?? [])]));
          // Ohne Fernverkehr bleibt von ihm nur die eigene Weiterfahrt der Spalte: Das ist kein Umstieg.
          const kandidaten = ohneFern ? l.kandidaten.filter((k) => !istFern(k.linieSchluessel) || k.fahrten.some((f) => eigene.has(f.gleich))) : l.kandidaten;
          const wahl = waehleAnschluss(kandidaten, { richtung: l.richtung, zeit, tage: eigeneTage, uebergang: l.uebergang, ohne: eigene });
          if (!wahl) return null;
          const fahrt = wahl.kandidat.fahrten.find((f) => f.tage[eigeneTage[0] + wahl.versatz]) ?? wahl.kandidat.fahrten[0];
          return fahrt
            ? { kandidat: wahl.kandidat, fahrt: fahrt.id, zellen: anschlussZellen(wahl.kandidat, wahl.versatz), selbst: wahl.selbst, versatz: wahl.versatz, warten: Math.abs(wahl.kandidat.zeit + wahl.versatz * 86_400 - zeit), eigeneTage }
            : null;
        }),
      ).map((jeSpalte) =>
        // Erreichen mehrere Fahrten denselben Anschluss, steht er nur bei der mit dem kürzesten Umstieg: Wer früher
        // ankommt (bzw. später abfährt), wartet auf ihn nur länger. Das gilt, wenn die bessere Fahrt an allen Tagen
        // der anderen fährt. Steht der Anschluss selbst als Spalte in der Tabelle und fährt die Leiste als eigene
        // Weiterfahrt ab, steht er nur dort: Wer umsteigen will, findet ihn in dieser Spalte.
        jeSpalte.map((a, si) =>
          a && !a.selbst && jeSpalte.some((b, sj) => b && b.kandidat === a.kandidat && b.versatz === a.versatz && (b.selbst || b.warten < a.warten) && a.eigeneTage.every((i) => spalten[sj].tage[i])) ? null : a,
        ),
      );
      for (const k of anschluesse.flat()) {
        if (!k || linieVonSchluessel.has(k.kandidat.linieSchluessel)) continue;
        const schluessel = k.kandidat.linieSchluessel;
        const ausDb = schluessel.startsWith('n:') ? undefined : (sqlLinie?.get(Number(schluessel)) as Omit<TabellenLinie, 'vorlageId'> | undefined);
        const linie: TabellenLinie = {
          name: k.kandidat.linie,
          verkehrsmittel: ausDb?.verkehrsmittel ?? e.verkehrsmittel,
          ...verzeichnis.signet(ausDb?.unternehmen ?? '', k.kandidat.linie, ausDb?.farbe ?? null, ausDb?.textfarbe ?? null),
          unternehmen: ausDb?.unternehmen ?? '',
          vorlageId: null,
          nurAnschluss: true,
        };
        linieVonSchluessel.set(schluessel, linie);
        linien.push(linie);
      }
      // Linien, unter denen nur ein Abschnitt einer Durchbindung fährt: ebenfalls hinten, nicht als Linie der Tabelle.
      for (const s of spalten) {
        if (!s.zeiten.some((z) => z?.linie)) continue;
        for (const z of s.zeiten) {
          const schluessel = z?.linie;
          if (!schluessel || linieVonSchluessel.has(schluessel)) continue;
          const ausDb = schluessel.startsWith('n:') ? undefined : (sqlLinie?.get(Number(schluessel)) as Omit<TabellenLinie, 'vorlageId'> | undefined);
          const name = ausDb?.name ?? schluessel.slice(2);
          const linie: TabellenLinie = {
            name,
            verkehrsmittel: ausDb?.verkehrsmittel ?? e.verkehrsmittel,
            ...verzeichnis.signet(ausDb?.unternehmen ?? '', name, ausDb?.farbe ?? null, ausDb?.textfarbe ?? null),
            unternehmen: ausDb?.unternehmen ?? '',
            vorlageId: null,
            nurAnschluss: true,
          };
          linieVonSchluessel.set(schluessel, linie);
          linien.push(linie);
        }
      }
      const linieNr = new Map([...linieVonSchluessel].map(([schluessel, l]) => [schluessel, linien.indexOf(l)]));

      // Hinweise des Feeds: Gilt einer für alle Fahrten der Tabelle, steht er ohne Zeichen über der Tabelle;
      // sonst bekommt er einen Großbuchstaben an der Spalte (Fahrt) oder an der Zeit (Halt).
      const hinweise: Tabelle['hinweise'] = [];
      const hinweisZeichen = new Map<string, string | null>();
      const zeichenFuer = (text: string): string | null => {
        let zeichen = hinweisZeichen.get(text);
        if (zeichen === undefined) {
          zeichen = fussnotenZeichen(hinweise.filter((h) => h.zeichen !== null).length).toUpperCase();
          hinweisZeichen.set(text, zeichen);
          hinweise.push({ zeichen, text });
        }
        return zeichen;
      };
      for (const text of new Set(spalten.map((s) => s.hinweis))) {
        if (text && spalten.every((s) => s.hinweis === text)) {
          hinweisZeichen.set(text, null);
          hinweise.push({ zeichen: null, text });
        }
      }

      const fussnoten: Fussnote[] = [];
      const zeichenVonText = new Map<string, string>();
      // Führende Nullen der Zugnummern stehen nur auf Wunsch der Vorlage, auch beim Partner eines Flügelzugs.
      const nummer = (n: string | null): string | null => (e.zugnummernMitNullen ? n : (n?.replace(/^0+(?=.)/, '') ?? null));
      const mitNummern = (f: ReturnType<typeof fluegelAn>): ReturnType<typeof fluegelAn> => (f.fluegel ? { ...f, fluegel: f.fluegel.map((x) => ({ ...x, mit: nummer(x.mit) })) } : f);
      /**
       * „Kommt von“ und „weiter nach“ einer Spalte. Fährt sie selbst auf eine Leiste weiter und endet dort an einer
       * gezeigten Station (oder kommt von einer Leiste und beginnt dort), steht ihr Lauf schon in der Leiste: Dann
       * entfällt die Angabe.
       */
      const laufangaben = (s: (typeof spalten)[number], si: number) => {
        const inLeiste = (richtung: 'von' | 'nach') => g.leisten.some((l, li) => l.richtung === richtung && anschluesse[li]![si]?.selbst && anschluesse[li]![si]!.kandidat.ganz);
        return {
          ...(inLeiste('von') ? { von: null, durchVon: null } : { von: s.von, durchVon: s.durchVon }),
          ...(inLeiste('nach') ? { nach: null, durchNach: null } : { nach: s.nach, durchNach: s.durchNach }),
        };
      };
      const fertigeSpalten: TabellenSpalte[] = spalten.map((s, si) => {
        const text = beschreibeRelativ(s.tage, tage, kontext);
        let zeichen: string | null = null;
        if (text !== '') {
          zeichen = zeichenVonText.get(text) ?? null;
          if (zeichen === null) {
            zeichen = fussnotenZeichen(fussnoten.length);
            zeichenVonText.set(text, zeichen);
            fussnoten.push({ zeichen, text });
          }
        }
        const zellen = sichtbareZellen(s, g.sortierZeilen);
        return {
          linie: s.linie, linieNr: linieNr.get(s.linieSchluessel)!, zugnummer: nummer(s.zugnummer), ...(s.gattung ? { gattung: s.gattung, ...(s.gattungSignet ? { gattungSignet: s.gattungSignet } : {}) } : {}), ...laufangaben(s, si),
          fussnote: zeichen, zellen, zellenGegenzeit: gegenzeiten(s, zellen), zellenRand: randzeiten(s, g.sortierZeilen), ...mitNummern(fluegelAn(s, tage, g.zeilen)),
          fahrten: (s.fahrten ?? []).filter((f) => tage.some((i) => f.tage[i])).map((f) => ({ id: f.id, tage: beschreibeRelativ(f.tage, tage, kontext) })),
          hinweis: s.hinweis ? zeichenFuer(s.hinweis) : null,
          zellenHinweise: s.zeiten.some((z) => z?.hinweis) ? s.zeiten.map((z) => (z?.hinweis ? zeichenFuer(z.hinweis) : null)) : undefined,
          zellenSteige: s.zeiten.some((z) => z?.steig) ? s.zeiten.map((z) => z?.steig ?? null) : undefined,
          ...(s.zeiten.some((z) => z?.linie && z.linie !== s.linieSchluessel) ? { zellenLinie: s.zeiten.map((z) => (z?.linie ? linieNr.get(z.linie)! : null)) } : {}),
          ...(anschluesse.length > 0
            ? { leisten: anschluesse.map((jeSpalte) => (jeSpalte[si] ? { linieNr: linieNr.get(jeSpalte[si].kandidat.linieSchluessel)!, fahrt: jeSpalte[si].fahrt, zellen: jeSpalte[si].zellen, ...(jeSpalte[si].selbst ? { selbst: true as const } : {}) } : null)) }
            : {}),
        };
      });

      // Zeilen, an denen in dieser Ansicht keine Fahrt hält (z. B. Umleitungshalte), entfallen.
      // Zeilen, an denen in dieser Ansicht keine Fahrt hält, fallen weg. Eine Zeile, die nur Randzeiten hätte
      // (`zellenRand`), bleibt: Die Oberfläche zeigt sie, wenn die Randzeiten gewünscht sind, und lässt sie sonst weg.
      const bedient = g.zeilen.map(
        (_, i) => alleZeilen || fertigeSpalten.length === 0 || fertigeSpalten.some((s) => typeof s.zellen[i] === 'number' || s.zellen[i] === 'h' || (s.zellenRand?.[i] ?? null) !== null),
      );
      const zeilen: TabellenZeile[] = [];
      const platzDerZeile: number[] = [];
      g.zeilen.forEach((z, i) => {
        if (bedient[i]) {
          zeilen.push(z);
          platzDerZeile.push(g.sortierZeilen[i].platz);
        } else if (z.trennlinie && zeilen.length > 0) {
          // Die Trennlinie einer ausgeblendeten Zeile wandert zur letzten sichtbaren Zeile davor.
          zeilen[zeilen.length - 1] = { ...zeilen[zeilen.length - 1], trennlinie: true };
        }
      });
      if (bedient.includes(false)) {
        for (const s of fertigeSpalten) {
          s.zellen = s.zellen.filter((_, i) => bedient[i]);
          s.zellenHinweise = s.zellenHinweise?.filter((_, i) => bedient[i]);
          s.zellenSteige = s.zellenSteige?.filter((_, i) => bedient[i]);
          s.zellenGegenzeit = s.zellenGegenzeit?.filter((_, i) => bedient[i]);
          s.zellenRand = s.zellenRand?.filter((_, i) => bedient[i]);
          if (s.zellenRand && s.zellenRand.every((t) => t === null)) delete s.zellenRand;
          s.zellenFluegel = s.zellenFluegel?.filter((_, i) => bedient[i]);
          s.zellenLinie = s.zellenLinie?.filter((_, i) => bedient[i]);
        }
      }
      // Die Leisten stehen an den verbliebenen Zeilen ihrer Bezugsstation, zwischen Ankunft und Abfahrt: der Abbringer
      // nach der Ankunftszeile, der Zubringer vor der Abfahrtszeile. Fehlt die passende Zeile, steht der Abbringer nach
      // der letzten, der Zubringer vor der ersten. Ohne Zeile entfällt die Leiste, ebenso ohne einen einzigen Anschluss
      // – außer wenn alle Zeilen bleiben sollen: Fortlaufend haben alle Tage dieselben Leisten.
      const neueZeile = (i: number) => bedient.slice(0, i).filter(Boolean).length;
      const leisten: TabellenLeiste[] = [];
      const behalteneLeisten: number[] = [];
      g.leisten.forEach((l, li) => {
        const block: number[] = [];
        for (let i = l.ersteZeile; i <= l.letzteZeile; i++) if (bedient[i]) block.push(i);
        if (block.length === 0) return;
        if (!alleZeilen && !fertigeSpalten.some((s) => s.leisten?.[li])) return;
        const bei = l.richtung === 'von' ? (block.find((i) => g.zeilen[i].art === 'ab') ?? block[0]) : (block.findLast((i) => g.zeilen[i].art === 'an') ?? block[block.length - 1]);
        leisten.push({ zeile: neueZeile(bei), richtung: l.richtung, zeilen: l.zeilen });
        behalteneLeisten.push(li);
      });
      for (const s of fertigeSpalten) {
        if (leisten.length === 0) delete s.leisten;
        else if (s.leisten && behalteneLeisten.length < g.leisten.length) s.leisten = behalteneLeisten.map((li) => s.leisten![li]);
      }
      // Ein Hinweis steht nur an Zellen, die eine Zeit oder einen Halt zeigen.
      for (const s of fertigeSpalten) {
        if (s.zellenHinweise) s.zellenHinweise = s.zellenHinweise.map((h, i) => (typeof s.zellen[i] === 'number' || s.zellen[i] === 'h' ? h : null));
        if (s.zellenSteige) s.zellenSteige = s.zellenSteige.map((h, i) => (typeof s.zellen[i] === 'number' || s.zellen[i] === 'h' ? h : null));
      }
      // Zwischen Ankunfts- und Abfahrtszeile desselben Halts steht immer eine Trennlinie.
      for (let i = 0; i + 1 < zeilen.length; i++) {
        if (zeilen[i].art === 'an' && zeilen[i + 1].art === 'ab' && platzDerZeile[i] === platzDerZeile[i + 1] && !zeilen[i].trennlinie) {
          zeilen[i] = { ...zeilen[i], trennlinie: true };
        }
      }

      const tabelle: Tabelle = {
        vorlage: q.gespeichert
          ? { id: e.id, titel: e.titel, richtung: e.richtung, gegenrichtungId: e.gegenrichtungId }
          : { id: '', titel: e.titel, richtung: e.richtung, gegenrichtungId: null },
        linie: { name: e.linienName, verkehrsmittel: e.verkehrsmittel, unternehmen: e.unternehmen, farbe: e.farbe, textfarbe: e.textfarbe, form: e.form, rand: e.rand },
        geschwister: q.gespeichert ? verzeichnis.geschwister(e.id) : [],
        nachbarn: q.gespeichert ? verzeichnis.nachbarn(e.id) : { vor: null, nach: null },
        art: e.art,
        // Hauptlinien aus der Signetwahl der Vorlage: Die Linienzeile im Tabellenkopf richtet sich danach.
        linien: e.signete?.some((w) => w.haupt)
          ? linien.map((l) => (e.signete!.some((w) => w.haupt && w.name === l.name && w.verkehrsmittel === l.verkehrsmittel && w.unternehmen === l.unternehmen) ? { ...l, haupt: true as const } : l))
          : linien,
        ...(e.signete ? { signete: verzeichnis.signeteVon(e, linien)! } : {}),
        ...(e.takt ? { takt: true } : {}),
        zugnummern: e.zugnummern,
        gattungen: e.gattungen ?? linien.some((l) => l.verkehrsmittel === 'fernverkehr' && !l.nurAnschluss),
        gesamt: q.gespeichert && e.art === 'linie' ? verzeichnis.gesamtFuer(e.id) : [],
        regeln: { feiertage: regel.feiertageName, schulferien: regel.schulferienName },
        tage: {
          auswahl: formatTagesauswahl(wirksam),
          anzahl: tage.length,
          von: tage.length ? datumAusIndex(meta.von, tage[0]) : null,
          bis: tage.length ? datumAusIndex(meta.von, tage[tage.length - 1]) : null,
          tagesarten: arten.geteilt ? ['mo-fr-schule', 'mo-fr-ferien', 'sa', 'so'] : ['mo-fr', 'sa', 'so'],
          abweichend: gleicheTage(g.spalten, abweichend).slice(0, ABWEICHENDE_TAGE).map((gruppe) => gruppe.map((i) => datumAusIndex(meta.von, i))),
        },
        zeilen,
        ...(leisten.length > 0 ? { leisten } : {}),
        ...(ohneFern ? { fernverkehr: 'aus' as const } : fernInSpalten || anschluesse.some((jeSpalte) => jeSpalte.some((a) => a && !a.selbst && istFern(a.kandidat.linieSchluessel))) ? { fernverkehr: 'an' as const } : {}),
        spalten: fertigeSpalten,
        fussnoten,
        hinweise,
        sondertage: sonder.map((i) => datumAusIndex(meta.von, i)),
      };
      tabellen.setze(cacheSchluessel, tabelle);
      return tabelle;
  }

  function gruppenFuer(q: Quelle, vergangen: boolean): Tagesgruppe[] | { fehler: 'vorlage-unbekannt' } {
    const g = q.grundlage();
    if (!g) return { fehler: 'vorlage-unbekannt' };
    const { regel, kontext } = kalender(g.eintrag);
    return gruppenVon(q, g, zeitfenster(g, regel.feiertage, vergangen), kontext).map((x) => ({
      id: x.id,
      text: x.text,
      anzahl: x.tage.length,
      beispielTag: datumAusIndex(meta.von, x.tage[0]),
      tage: x.tage.map((i) => datumAusIndex(meta.von, i)),
    }));
  }

  const detailHalte = (alle: HaltDerFahrt[], betrieb: boolean): FahrtHalt[] =>
    (betrieb ? alle : alle.filter((h) => !betriebshalt(h))).map((h) => ({ name: bahnhofName(h.bahnhofId), ...(bahnhofFuer(h.stopId) !== null ? { bahnhof: h.bahnhofId } : {}), an: h.an, ab: h.ab, steig: steigVon(h.stopId), verbot: h.verbot ?? 0 }));
  const sqlFahrtUmlauf = sqlUmlauf ? db.prepare('SELECT trip_id, route_id, service_id, short_name, block_id FROM trips WHERE trip_id = ?') : null;
  /** Durchbindungen einer Fahrt für ihre Einzelansicht, nach denselben Regeln wie in den Tabellen. */
  function kettenDer(id: string, tag: string | undefined, betrieb: boolean): FahrtKette[] {
    const f = sqlFahrtUmlauf?.get(id) as { trip_id: string; route_id: string; service_id: string; short_name: string | null; block_id: string | null } | undefined;
    const halte = halteDer(id);
    const tage = f ? tageVonDienst(f.service_id) : null;
    if (!f || !tage || halte.length < 2) return [];
    if (f.block_id === null && !(f.short_name !== null && nummerGilt(f.route_id))) return [];
    const zaehle = (t: Uint8Array) => {
      let anzahl = 0;
      let erster = -1;
      t.forEach((an, i) => {
        if (!an) return;
        anzahl++;
        if (erster < 0) erster = i;
      });
      return { anzahl, erster };
    };
    const alle = zaehle(tage).anzahl;
    const glied = (g: KettenGlied): FahrtGlied => {
      const zeile = sqlFahrt.get(g.fahrt.trip_id) as { route_id: string; zugnummer: string | null; short_name: string | null; long_name: string | null } | undefined;
      const r = zeile ? (sqlRoute.get(zeile.route_id) as RouteZeile | undefined) : undefined;
      const gattung = r ? gattungDer(g.fahrt.trip_id, r, zeile!.zugnummer) : null;
      return { id: g.fahrt.trip_id, linie: zeile?.short_name || zeile?.long_name || '', zugnummer: zeile?.zugnummer || null, ...(gattung ? { gattung } : {}), halte: detailHalte(g.halte, betrieb) };
    };
    // Nach einem Tag gefragt zählt nur, was an ihm gilt. Fährt die Fahrt an ihm gar nicht, bleibt es bei allen Tagen.
    const tagNr = tag ? tagIndex(meta.von, tag) : -1;
    const amTag = tagNr >= 0 && tage[tagNr] === 1;
    const besucht = new Set([id]);
    const ergebnis: FahrtKette[] = [];
    for (const vor of ketten(f, halte, tage, -1, KETTEN_TIEFE, besucht)) {
      for (const nach of ketten(f, halte, vor.tage, 1, KETTEN_TIEFE, besucht)) {
        if (vor.glieder.length + nach.glieder.length === 0) continue;
        const { anzahl, erster } = zaehle(nach.tage);
        if (anzahl === 0 || (amTag && !nach.tage[tagNr])) continue;
        ergebnis.push({ davor: vor.glieder.map(glied), danach: nach.glieder.map(glied), anzahl, erster: datumAusIndex(meta.von, erster), immer: amTag || anzahl === alle });
      }
    }
    return ergebnis.sort((a, b) => b.anzahl - a.anzahl);
  }

  const sqlFahrtDienst = db.prepare('SELECT service_id FROM trips WHERE trip_id = ?').pluck();
  /** Verkehrstage genau dieser Fahrt, beschrieben mit den Feiertagen und Ferien, die für ihre Linie und ihre Halte gelten. */
  function gueltigkeitDer(id: string, routeId: string, unternehmen: string): FahrtGueltigkeit | undefined {
    const tage = tageVonDienst((sqlFahrtDienst.get(id) as string | undefined) ?? '');
    const indizes: number[] = [];
    tage?.forEach((an, i) => {
      if (an && i < tageImFeed) indizes.push(i);
    });
    if (indizes.length === 0) return undefined;
    const r = sqlRoute.get(routeId) as RouteZeile | undefined;
    const ausLinie = r && r.linie_id !== null ? (sqlLinie?.get(r.linie_id) as { verkehrsmittel: VerkehrsmittelId } | undefined)?.verkehrsmittel : undefined;
    const regel = regeln.fuer(
      { verkehrsmittel: ausLinie ?? (r ? verkehrsmittelVon(r.route_type, r.short_name ?? '') : 'sonstige'), unternehmen, linienName: r?.short_name ?? '', linie: verzeichnis.schluesselDerRoute(routeId) },
      () => (sqlLage ? halteDer(id).map((h) => sqlLage.get(h.bahnhofId) as Punkt | undefined).filter((p): p is Punkt => p !== undefined) : []),
    );
    const schluessel = `${regeln.stand()}|${regel.schluessel}`;
    let kontext = kontexte.hole(schluessel);
    if (!kontext) {
      const ferien = new Set<number>();
      for (const datum of regel.schulferien) {
        const i = tagIndex(meta.von, datum);
        if (i >= 0 && i < tageImFeed) ferien.add(i);
      }
      kontext = { feedVon: meta.von, tageImFeed, feiertage: regel.feiertage, schulferien: ferien };
      kontexte.setze(schluessel, kontext);
    }
    // Bezogen auf die Spanne vom ersten bis zum letzten Verkehrstag: Sie steht als Datum daneben, der Text nennt das Muster darin.
    const erster = indizes[0]!;
    const spanne = Array.from({ length: indizes[indizes.length - 1]! - erster + 1 }, (_, i) => erster + i);
    return { text: beschreibeTage(indizes, spanne, kontext), von: datumAusIndex(meta.von, indizes[0]!), bis: datumAusIndex(meta.von, indizes[indizes.length - 1]!), anzahl: indizes.length };
  }

  return {
    tabelle: (vorlageId, auswahl, betrieb = false, vergangen = false, alleZeilen = false, ohneFern = false) => rechne(gespeicherteQuelle(vorlageId), auswahl, betrieb, vergangen, alleZeilen, ohneFern),

    tabelleAus(datei, auswahl, o = {}) {
      const ergebnis = rechne(freieQuelle(datei, o), auswahl, o.betrieb === true, o.vergangen === true, o.alleZeilen === true, o.ohneFern === true);
      if ('fehler' in ergebnis && ergebnis.fehler === 'vorlage-unbekannt') throw new Error('Freie Quelle ohne Grundlage');
      return ergebnis as Tabelle | { fehler: 'gruppe-unbekannt' };
    },

    fahrt(id, tag, betrieb = false) {
      const f = sqlFahrt.get(id) as { route_id: string; zugnummer: string | null; short_name: string | null; long_name: string | null; unternehmen: string } | undefined;
      if (!f) return null;
      const gueltigkeit = gueltigkeitDer(id, f.route_id, f.unternehmen);
      const route = sqlRoute.get(f.route_id) as RouteZeile | undefined;
      const gattung = route ? gattungDer(id, route, f.zugnummer) : null;
      return {
        id,
        linie: f.short_name || f.long_name || '',
        zugnummer: f.zugnummer || null,
        ...(gattung ? { gattung } : {}),
        unternehmen: f.unternehmen,
        ...(gueltigkeit ? { gueltigkeit } : {}),
        halte: detailHalte(halteDer(id), betrieb),
        ketten: kettenDer(id, tag, betrieb),
      };
    },

    tagesgruppenAus: (datei, o = {}) => gruppenFuer(freieQuelle(datei, o), o.vergangen === true) as Tagesgruppe[],

    regelnFuer(vorlageId) {
      const eintrag = verzeichnis.eintrag(vorlageId);
      return eintrag ? kalender(eintrag).regel : null;
    },

    tagesgruppen: (vorlageId, vergangen = false) => gruppenFuer(gespeicherteQuelle(vorlageId), vergangen),
  };
}
