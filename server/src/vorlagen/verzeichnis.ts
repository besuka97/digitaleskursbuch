import { existsSync, readdirSync, readFileSync, rmSync, statSync, watch, type FSWatcher } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import {
  VERKEHRSMITTEL,
  type AdminVorlagenBaum,
  type AdminVorlagenLinie,
  type AdminVorlagenZeile,
  type GesamtArt,
  type GesamtKurz,
  type GesamtSeite,
  type LinieKurz,
  type LinienSeite,
  type TabellenLinie,
  type TabellenNachbar,
  type Uebersicht,
  type VerkehrsmittelId,
  type VorlagenArt,
  type VorlageKurz,
  type VorlagenDatei,
  abgeleiteteGegenrichtung,
  gegenKennung,
} from '@kursbuch/shared';
import { feedMeta, type Db, type FeedAngaben } from '../gtfs/db.js';
import { landVon } from '../gtfs/quelle.js';
import { KEINE_LINIENFARBEN, mitSignet, type Linienfarben } from '../linienfarben.js';
import { zugnummernUeblich, type LinienSignet, type SignetForm, type SignetWahl } from '@kursbuch/shared';
import { tagIndex, zeitraumLaenge } from '../kalender/datum.js';
import { verkehrsmittelVon } from '../gtfs/verkehrsmittel.js';
import { KEINE_SYSTEME, type SystemLinie, type SystemZuordnung } from '../systeme.js';
import { leseVorlagenDatei } from './datei.js';
import { lageInFolge, slug } from './generator.js';
import { bereiteVor, schreibeDatei, standVon, StandVeraltet, VorlageFehlerhaft } from './schreiben.js';
import { leereSperrliste, leseSperrliste, schreibeSperrliste, type Sperrliste } from './sperrliste.js';

export interface VorlagenEintrag {
  id: string;
  pfad: string;
  titel: string;
  richtung: string;
  linienName: string;
  verkehrsmittel: VerkehrsmittelId;
  unternehmen: string;
  farbe: string | null;
  textfarbe: string | null;
  /** Form und Rand des Signets aus der Linienfarben-Sammlung. */
  form: SignetForm | null;
  rand: string | null;
  gegenrichtungId: string | null;
  /** Die Vorlage gilt für beide Richtungen (`kursbuch.beideRichtungen`). */
  beideRichtungen: boolean;
  /** Abgeleitete Gegenrichtung: Kennung der Vorlage, aus deren Datei (`pfad`) sie entsteht; sonst null. */
  abgeleitetVon: string | null;
  /** Linienschlüssel aus der Vorlage; leer, wenn sie keinen nennt. */
  linie: string;
  art: VorlagenArt;
  /** Gesamttabellen: Linienschlüssel der beteiligten Linien. */
  linien: string[];
  /** Halte der Zeilen in Reihenfolge, zum Abgleich der Richtung zwischen Linien- und Gesamttabellen. */
  halte: string[];
  /** Je Eintrag von `halte` die weiteren Halte derselben Zeile (`stops` ohne den Regelhalt); null, wenn keine Zeile welche nennt. */
  nebenhalte: (string[] | undefined)[] | null;
  /** Linie, nach der sich Kalenderregeln richten: die eigene, bei Gesamttabellen die Trägerlinie. */
  regelLinie: { schluessel: string; name: string };
  /** Letzter Tag (ab Feed-Beginn gezählt), an dem eine Route der Vorlage fährt; -1 = nie. */
  letzterTag: number;
  suchtext: string;
  /** `kursbuch.routeIds` der Vorlage. */
  routen: string[];
  /** Frühere Kennungen der Vorlage (`kursbuch.fruehereKennungen`). */
  frueher: string[];
  /**
   * Nur Gesamttabellen: was über die Linienliste hinaus entscheidet, welche Fahrten in die Tabelle kommen – die
   * Verkehrsmittel des Filters (leer = alle) und je Haltzeile ihre Halte mit Bedienungs- und Ausschlussgruppen.
   */
  auswahl?: { arten: VerkehrsmittelId[]; zeilen: { halte: string[]; noetig: number[]; ausschluss: number[] }[] };
  /** In der Verwaltung bearbeitet (`kursbuch.bearbeitet`). */
  bearbeitet: boolean;
  /** Im Editor selbst gewählte Signets (`kursbuch.signete`); null = aus den Linien der Tabelle. */
  signete: SignetWahl[] | null;
  /** Taktverkehr zusammenfassen (`kursbuch.takt`). */
  takt: boolean;
  /** Zeile „Zugnummer“ zeigen: nach der Vorlage, sonst nur bei der Eisenbahn. */
  zugnummern: boolean;
  /** Zeile „Gattung“ zeigen: nach der Vorlage; null überlässt es der Tabelle (nur mit Fernverkehr). */
  gattungen: boolean | null;
  /** Zugnummern samt führender Nullen zeigen. */
  zugnummernMitNullen: boolean;
}

export interface GesamtFilter {
  art?: 'familie' | 'strecke';
  /** ISO-Kürzel; leerer Text = nur Tabellen ohne bekanntes Land. */
  land?: string;
  verkehrsmittel?: VerkehrsmittelId;
  suche?: string;
  seite: number;
  seitenGroesse: number;
}

/** So viele Gesamttabellen nennt eine Linientabelle höchstens. */
const GESAMT_JE_LINIE = 8;

const DEUTSCH = new Intl.Collator('de');

export interface LinienFilter {
  verkehrsmittel?: VerkehrsmittelId;
  /** ISO-Kürzel; leerer Text = nur Linien ohne bekanntes Land. */
  land?: string;
  unternehmen?: string;
  /** Nur die Linien dieses Systems (Name aus `systeme.json`). */
  system?: string;
  suche?: string;
  /**
   * Linien einer Gruppe stehen beisammen, die Gruppen nach Namen; innerhalb bleibt die Reihenfolge. `system`: Eine
   * Linie steht unter jedem ihrer Systeme, ohne System unter ihrem Unternehmen.
   */
  gruppe?: 'unternehmen' | 'system';
  seite: number;
  seitenGroesse: number;
}

/** Eine Linie des Verzeichnisses für die Pflege der Systeme. */
export type VerzeichnisLinie = SystemLinie & { schluessel: string; land: string; routen: string[]; systeme: string[] };

export class UnbekannteVorlage extends Error {
  constructor(public id: string) {
    super(`Unbekannte Vorlage: ${id}`);
  }
}

export class SperrlisteFehlerhaft extends Error {
  constructor(pfad: string, grund: string) {
    super(`Die Sperrliste ${pfad} ist nicht lesbar (${grund}). Bitte die Datei zuerst reparieren oder entfernen.`);
  }
}

export interface VorlagenVerzeichnis {
  /** Ergänzt Farbe, Form und Rand einer Linie aus der Linienfarben-Sammlung; die Farbe des Feeds geht vor. */
  signet(unternehmen: string, linie: string, farbe: string | null, textfarbe: string | null): ReturnType<typeof mitSignet>;
  /**
   * Die selbst gewählten Signets einer Vorlage in ihrer Reihenfolge, null ohne eigene Wahl. `bekannt`: Linien, deren
   * Gestalt schon feststeht (die der Tabelle); die übrigen kommen aus den Fahrplandaten.
   */
  signeteVon(e: VorlagenEintrag, bekannt: (LinienSignet & { unternehmen: string })[]): LinienSignet[] | null;
  eintrag(id: string): VorlagenEintrag | undefined;
  lade(id: string): VorlagenDatei | undefined;
  /** Eintrag für eine Vorlage, die nicht im Verzeichnis liegt (mitgeschickt); `id` ist frei wählbar. */
  eintragAus(id: string, datei: VorlagenDatei): VorlagenEintrag;
  /** Inhalt der Datei einer sichtbaren Vorlage, wie er dort steht. */
  ladeRoh(id: string): unknown | undefined;
  /** `kursbuch.linie` einer Linienvorlage (sichtbar oder ausgeblendet), die diese Route nennt; sonst leer. */
  schluesselDerRoute(routeId: string): string;
  /** Die sichtbaren Linientabellen mit ihren Routen und der Folge ihrer Zeilen, als Fahrweg der Linien auf der Karte. */
  linientabellen(): Pick<VorlagenEintrag, 'routen' | 'halte' | 'nebenhalte'>[];
  /** Kennung einer sichtbaren Linientabelle, die diese Route führt; null, wenn es keine gibt. */
  tabelleDerRoute(routeId: string): string | null;
  /** Die Route gehört zu einer Linie mit Tabellen, die ab heute nicht mehr fährt (etwa aus dem vorigen Fahrplanjahr). */
  routeAbgelaufen(routeId: string): boolean;
  /** Für die Verwaltung: Inhalt der Datei, auch einer ausgeblendeten Vorlage, mit ihrem Stand. */
  ladeVerwaltet(id: string): { roh: unknown; stand: string } | undefined;
  /**
   * Schreibt die Vorlage an ihren bisherigen Platz und liest neu ein. Wirft UnbekannteVorlage, VorlageFehlerhaft
   * oder, wenn `stand` nicht mehr der der Datei ist, StandVeraltet; in allen Fällen bleibt die Datei, wie sie war.
   */
  speichere(id: string, roh: unknown, stand: string): { stand: string; titel: string };
  /**
   * Gibt der Vorlage eine neue Kennung und damit eine neue Adresse: `wunsch`, oder ohne Wunsch neu aus dem Titel
   * gebildet. Verweise anderer Vorlagen und der Sperrliste ziehen mit; die alte Adresse leitet weiter (`umgezogen`).
   * Wirft UnbekannteVorlage oder VorlageFehlerhaft (unzulässige oder vergebene Kennung).
   */
  benenneUm(id: string, wunsch: string | null): { id: string };
  /** Die heutige Kennung einer Vorlage, die früher `id` hieß; null, wenn es keine gibt. */
  umgezogen(id: string): string | null;
  /** Legt eine neue Vorlage an; die Kennung entsteht aus Unternehmen, Verkehrsmittel und Titel. */
  legeAn(roh: unknown): { id: string; stand: string; titel: string };
  /** Alle Vorlagen derselben Linie (gleiches Verkehrsmittel, Name, Unternehmen). */
  geschwister(id: string): VorlageKurz[];
  /** Vorige und nächste Tabelle beim Blättern; nicht mehr befahrene werden übersprungen. */
  nachbarn(id: string): { vor: TabellenNachbar | null; nach: TabellenNachbar | null };
  linien(filter: LinienFilter): LinienSeite;
  /** Gesamttabellen (Familien und Strecken); Hin- und Rückrichtung bilden einen Eintrag. */
  gesamt(filter: GesamtFilter): GesamtSeite;
  /** Gesamttabellen gleicher Richtung, an denen die Linie dieser Vorlage beteiligt ist. */
  gesamtFuer(vorlageId: string): GesamtKurz[];
  /** Beteiligte Linien einer Gesamttabelle, je mit der Linienvorlage gleicher Richtung. */
  linienVon(gesamtId: string): TabellenLinie[];
  /** `land`: nur die Linien dieses Landes zählen (leerer Text = ohne bekanntes Land); `laender` nennt immer alle. */
  uebersicht(land?: string): Pick<Uebersicht, 'verkehrsmittel' | 'unternehmen' | 'systeme' | 'gesamt' | 'laender'>;
  /** Befahrene Linien mit dem, was Zuordnung und Vorschläge der Systeme brauchen. */
  systemLinien(): VerzeichnisLinie[];
  /**
   * Sichtbare Vorlagen nach Art, auch nicht mehr befahrene; dazu die beim Einlesen übersprungenen Dateien
   * und die ausgeblendeten Vorlagen.
   */
  zaehlung(): { linien: number; familien: number; strecken: number; uebersprungen: number; ausgeblendet: number };
  /**
   * Für die Verwaltung: alle Vorlagen je Linie, auch ausgeblendete. `erzeugbar`: Kennungen der Linienvorlagen, die
   * der Generator anlegen würde; erzeugte Vorlagen außerhalb davon gelten als verwaist.
   */
  baum(erzeugbar?: ReadonlySet<string>): AdminVorlagenBaum;
  /** Löscht die Dateien genau dieser Vorlagen und liest neu ein. Wirft UnbekannteVorlage, bevor etwas gelöscht ist. */
  loesche(ids: string[]): number;
  /**
   * Je mit Gegenrichtung. Wirft UnbekannteVorlage oder, solange die Sperrliste nicht lesbar ist, SperrlisteFehlerhaft,
   * bevor etwas geändert wird. Liefert die Zahl tatsächlich geänderter Vorlagen.
   */
  setzeAusgeblendet(ids: string[], ausgeblendet: boolean): number;
  /**
   * Legt fest, welche Arten erst nach Freigabe gezeigt werden. Wirft wie `setzeAusgeblendet` SperrlisteFehlerhaft.
   * Liefert die Zahl der Vorlagen, die dadurch aus- oder eingeblendet wurden.
   */
  setzeErstNachFreigabe(arten: GesamtArt[]): number;
  neuEinlesen(): void;
  /** Zählt bei jedem Neueinlesen hoch. */
  stand(): number;
  schliessen(): void;
}

interface Linie extends LinieKurz {
  schluessel: string;
  /** ISO-Kürzel des Landes, leer wenn unbekannt. */
  land: string;
  letzterTag: number;
  nameKlein: string;
  suchtext: string;
  /** Für die Zuordnung zu Systemen: Feeds und Routen der Vorlagen, Namen ihrer Halte, daraus die Systeme. Bei Familien leer. */
  feeds: Set<string>;
  routen: Set<string>;
  halte: Set<string>;
  systeme: string[];
}

/**
 * Folge innerhalb eines Systems: je Verkehrsmittel erst die Linienfamilien, dann die einzelnen Linien. Wer das
 * System kennt, sucht zuerst die Tabelle mit allen seinen Linien.
 */
const familienVoran = (a: Linie, b: Linie): number =>
  VM_RANG.get(a.verkehrsmittel)! - VM_RANG.get(b.verkehrsmittel)! || (a.familie ? 0 : 1) - (b.familie ? 0 : 1) || sortierung.compare(a.name, b.name) || sortierung.compare(a.unternehmen, b.unternehmen);

/** Gruppe einer Linie in einer nach System gegliederten Liste: ihr System, sonst ihr Unternehmen. */
const gruppenFolge = (a: Linie, b: Linie): number =>
  DEUTSCH.compare(a.system ?? a.unternehmen, b.system ?? b.unternehmen) || (a.system === undefined ? 1 : 0) - (b.system === undefined ? 1 : 0);

/** Eine Tabelle in der Blätterfolge; `quelle` trägt den letzten Betriebstag (er steht bei Gesamttabellen erst nach dem Einlesen fest). */
interface Blatt {
  nachbar: TabellenNachbar;
  quelle: { letzterTag: number };
}

interface Verwaltet {
  eintrag: VorlagenEintrag;
  /** Wie in der Datei, auch wenn die Gegenrichtung ausgeblendet ist. */
  gegenrichtungId: string | null;
  ausgeblendet: boolean;
}

interface Gesamt {
  kurz: GesamtKurz;
  verkehrsmittel: Set<VerkehrsmittelId>;
  suchtext: string;
  linien: TabellenLinie[];
  letzterTag: number;
  land: string;
}

const sortierung = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
const VM_RANG = new Map(VERKEHRSMITTEL.map((v, i) => [v.id, i]));

function alleJsonDateien(ordner: string): string[] {
  if (!existsSync(ordner)) return [];
  const dateien: string[] = [];
  const lauf = (o: string) => {
    for (const e of readdirSync(o, { withFileTypes: true })) {
      const p = join(o, e.name);
      if (e.isDirectory()) lauf(p);
      else if (e.name.endsWith('.json')) dateien.push(p);
    }
  };
  lauf(ordner);
  return dateien.sort();
}

/** Vorlagen mit gleichem Schlüssel gehören in den Listen zu einer Linie. */
function linienSchluessel(e: VorlagenEintrag): string {
  return `${e.verkehrsmittel}\u0001${e.linienName}\u0001${e.unternehmen}\u0001${e.linie}`;
}

/** Reihenfolge der Linien in allen Listen. */
function linienFolge(
  a: { verkehrsmittel: VerkehrsmittelId; name: string; unternehmen: string },
  b: { verkehrsmittel: VerkehrsmittelId; name: string; unternehmen: string },
): number {
  return (
    VM_RANG.get(a.verkehrsmittel)! - VM_RANG.get(b.verkehrsmittel)! ||
    sortierung.compare(a.name, b.name) ||
    sortierung.compare(a.unternehmen, b.unternehmen)
  );
}

/**
 * Baum der Verwaltung. Hin- und Rückrichtung bilden eine Zeile; sie steht unter jeder Linie, die eine der beiden
 * betrifft. Beteiligte Linien ohne eigene Linienvorlage bekommen einen Eintrag unter ihrem Linienschlüssel.
 */
function baueBaum(verwaltet: Map<string, Verwaltet>, landDer: (e: VorlagenEintrag) => string, erzeugbar?: ReadonlySet<string>): Omit<AdminVorlagenBaum, 'erstNachFreigabe'> {
  // Erzeugt ist eine Linienvorlage, deren Kennung aus ihrem Linienschlüssel besteht; von Hand angelegte heißen nach ihrem Titel.
  const verwaist = (e: VorlagenEintrag) => erzeugbar !== undefined && e.art === 'linie' && e.linie !== '' && (e.id === `${e.linie}-h` || e.id === `${e.linie}-r`) && !erzeugbar.has(e.id);
  const artRang = { linie: 0, familie: 1, strecke: 2 };
  // Gepaart wird in der Reihenfolge der Kennungen, damit die Hinrichtung (-h vor -r) die Zeile anführt.
  const nachId = [...verwaltet.values()].sort((a, b) => sortierung.compare(a.eintrag.id, b.eintrag.id));
  const vergeben = new Set<string>();
  const paare: Verwaltet[][] = [];
  for (const v of nachId) {
    if (vergeben.has(v.eintrag.id)) continue;
    // Eine Zeile bilden nur zwei Vorlagen, die gegenseitig aufeinander verweisen.
    const gegen = v.gegenrichtungId && !vergeben.has(v.gegenrichtungId) ? verwaltet.get(v.gegenrichtungId) : undefined;
    const paar = gegen && gegen !== v && gegen.gegenrichtungId === v.eintrag.id ? [v, gegen] : [v];
    for (const x of paar) vergeben.add(x.eintrag.id);
    paare.push(paar);
  }
  // Nach Art und Titel, damit die Zeilen jeder Linie schon in ihrer Reihenfolge ankommen.
  paare.sort(
    ([a], [b]) => artRang[a!.eintrag.art] - artRang[b!.eintrag.art] || sortierung.compare(a!.eintrag.titel, b!.eintrag.titel),
  );

  type Knoten = AdminVorlagenLinie & { verkehrsmittel: VerkehrsmittelId; land: string };
  const knoten = new Map<string, Knoten>();
  const vonSchluessel = new Map<string, Knoten>();
  const knotenFuer = (schluessel: string, e: VorlagenEintrag, name: string): Knoten => {
    let k = knoten.get(schluessel);
    if (!k) {
      k = { schluessel, name, land: landDer(e), verkehrsmittel: e.verkehrsmittel, unternehmen: e.unternehmen, farbe: null, textfarbe: null, form: null, rand: null, vorlagen: [] };
      knoten.set(schluessel, k);
    }
    return k;
  };
  // Erst alle Linien mit eigener Vorlage, damit Gesamtvorlagen sie über den Linienschlüssel finden.
  for (const { eintrag: e } of verwaltet.values()) {
    if (e.art !== 'linie') continue;
    const k = knotenFuer(linienSchluessel(e), e, e.linienName);
    if (!k.farbe && e.farbe) {
      k.farbe = e.farbe;
      k.textfarbe = e.textfarbe;
      k.form = e.form;
      k.rand = e.rand;
    }
    if (e.linie && !vonSchluessel.has(e.linie)) vonSchluessel.set(e.linie, k);
  }

  for (const paar of paare) {
    const erste = paar[0]!.eintrag;
    const zeile: AdminVorlagenZeile = {
      ids: paar.map((v) => v.eintrag.id),
      art: erste.art,
      titel: erste.titel,
      ausgeblendet: paar.some((v) => v.ausgeblendet),
      bearbeitet: paar.some((v) => v.eintrag.bearbeitet),
      verwaist: paar.some((v) => verwaist(v.eintrag)),
      ...(paar.length === 1 && erste.beideRichtungen ? { beideRichtungen: true as const } : {}),
    };
    const darunter = new Set<Knoten>();
    for (const { eintrag: e } of paar) {
      if (e.art === 'linie') {
        darunter.add(knoten.get(linienSchluessel(e))!);
        continue;
      }
      // Eine Gesamtvorlage ohne Linienangabe (von Hand angelegt) bliebe sonst unerreichbar.
      for (const s of e.linien.length ? e.linien : [e.linie || e.linienName]) {
        darunter.add(vonSchluessel.get(s) ?? knotenFuer(`\u0001${s}`, e, s));
      }
    }
    for (const k of darunter) k.vorlagen.push(zeile);
  }

  const sortiert = [...knoten.values()].sort(linienFolge);
  const ausgeblendet = nachId.filter((v) => v.ausgeblendet).length;
  return {
    zahlen: { sichtbar: verwaltet.size - ausgeblendet, ausgeblendet },
    laender: [...new Set(sortiert.map((k) => k.land))].sort().map((land) => ({
      land,
      verkehrsmittel: VERKEHRSMITTEL.map((vm) => {
        const linien = sortiert.filter((k) => k.land === land && k.verkehrsmittel === vm.id);
        return {
          ...vm,
          unternehmen: [...new Set(linien.map((k) => k.unternehmen))]
            .sort(sortierung.compare)
            .map((name) => ({ name, linien: linien.filter((k) => k.unternehmen === name).map(({ verkehrsmittel: _, land: __, ...linie }) => linie) })),
        };
      }).filter((vm) => vm.unternehmen.length > 0),
    })),
  };
}

function kurz(e: VorlagenEintrag): VorlageKurz {
  return { id: e.id, titel: e.titel, richtung: e.richtung, gegenrichtungId: e.gegenrichtungId };
}

function istAusgeblendet(s: Sperrliste, e: VorlagenEintrag): boolean {
  return s.gesperrt.has(e.id) || (e.art !== 'linie' && s.erstNachFreigabe.has(e.art) && !s.freigegeben.has(e.id));
}

const gleicheMenge = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((x) => b.has(x));

/**
 * `heute` blendet in den Listen Linien und Gesamttabellen aus, die von heute bis zum Ende des
 * Fahrplanzeitraums keine Fahrt mehr haben (z. B. beendeter Ersatzverkehr). Die Tabellen selbst bleiben abrufbar.
 * Was laut Sperrliste unter `sperrlistePfad` ausgeblendet ist (gesperrt oder noch nicht freigegeben),
 * gibt es außer für die Verwaltung nirgends.
 */
/**
 * Land je Unternehmen (nach Namen): das Land des Feeds, aus dem das Unternehmen stammt. Bei mehreren Feeds
 * steht deren Kennung vor der ID des Unternehmens. Nennen Feeds verschiedener Länder denselben Namen, gilt das
 * Land mit den meisten Einträgen.
 */
function laenderDerUnternehmen(db: Db, feeds: FeedAngaben[]): Map<string, string> {
  const landJeKennung = new Map(feeds.map((f) => [f.kennung, landVon(f)]));
  const einziges = feeds.length === 1 ? landVon(feeds[0]!) : null;
  const stimmen = new Map<string, Map<string, number>>();
  for (const a of db.prepare('SELECT agency_id, name FROM agency').all() as { agency_id: string; name: string }[]) {
    const land = einziges ?? landJeKennung.get(a.agency_id.slice(0, Math.max(0, a.agency_id.indexOf(':')))) ?? '';
    if (!land) continue;
    const je = stimmen.get(a.name) ?? new Map<string, number>();
    je.set(land, (je.get(land) ?? 0) + 1);
    stimmen.set(a.name, je);
  }
  return new Map([...stimmen].map(([name, je]) => [name, [...je].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))[0]![0]]));
}

/** Unterordner für von Hand angelegte Gesamttabellen. */
const GESAMT_ORDNER = 'gesamt';

export function oeffneVerzeichnis(
  ordner: string,
  db: Db,
  protokoll: (t: string) => void,
  heute?: () => string,
  sperrlistePfad?: string,
  linienfarben: Linienfarben = KEINE_LINIENFARBEN,
  systeme: SystemZuordnung = KEINE_SYSTEME,
): VorlagenVerzeichnis {
  let eintraege = new Map<string, VorlagenEintrag>();
  let blattVon = new Map<string, { folge: Blatt[]; stelle: number }>();
  let linien: Linie[] = [];
  /** Linien und dazwischen die Linienfamilien, je Unternehmen ihrer Linien einmal: was die Listen zeigen. */
  let linienMitFamilien: Linie[] = [];
  /** Dasselbe nach System: jede Linie je System einmal (`system` gesetzt), ohne System einmal; Familien je Gruppe ihrer Linien. */
  let linienNachSystem: Linie[] = [];
  let linieVonVorlage = new Map<string, Linie>();
  let gesamtListe: Gesamt[] = [];
  let gesamtVonId = new Map<string, Gesamt>();
  let gesamtVonVorlage = new Map<string, GesamtKurz[]>();
  let stand = 0;
  let uebersprungen = 0;
  /** Die beim letzten Einlesen angewandte Sperrliste. */
  let angewandt = leereSperrliste();
  let verwaltet = new Map<string, Verwaltet>();

  const bahnhofName = db.prepare('SELECT name FROM bahnhoefe WHERE bahnhof_id = ?').pluck();
  const haltName = db.prepare('SELECT name FROM stops WHERE stop_id = ?').pluck();
  const namen = new Map<string, string>();
  const nameVon = (ref: string): string => {
    let n = namen.get(ref);
    if (n === undefined) {
      n = ((haltName.get(ref) ?? bahnhofName.get(ref) ?? '') as string).toLowerCase();
      namen.set(ref, n);
    }
    return n;
  };

  // Letzter Verkehrstag je Route, aus den Verkehrstagen ihrer Fahrten.
  const letzterJeRoute = new Map<string, number>();
  {
    const letzterJeDienst = new Map<string, number>();
    for (const d of db.prepare('SELECT service_id, bitmaske FROM dienste').all() as { service_id: string; bitmaske: Buffer }[]) {
      letzterJeDienst.set(d.service_id, d.bitmaske.lastIndexOf(1));
    }
    for (const t of db.prepare('SELECT DISTINCT route_id, service_id FROM trips').all() as { route_id: string; service_id: string }[]) {
      letzterJeRoute.set(t.route_id, Math.max(letzterJeRoute.get(t.route_id) ?? -1, letzterJeDienst.get(t.service_id) ?? -1));
    }
  }
  // Tabellen, die in Datenbanken aus älteren Importen fehlen können.
  const hatLinien = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='linien'").get() !== undefined;
  const sqlLinieDerRoute = hatLinien ? db.prepare('SELECT linie_id FROM routes WHERE route_id = ?').pluck() : null;
  const sqlLinie = hatLinien ? db.prepare('SELECT verkehrsmittel, name, unternehmen, farbe, textfarbe FROM linien WHERE linie_id = ?') : null;
  const feed = feedMeta(db);
  const landVonUnternehmen = laenderDerUnternehmen(db, feed.feeds);
  const landJeKennung = new Map(feed.feeds.map((f) => [f.kennung, landVon(f)]));
  const einzigesLand = feed.feeds.length === 1 ? landVon(feed.feeds[0]!) : null;
  /** Land einer Vorlage: das des Feeds ihrer Routen (dessen Kennung steht vor der ID), sonst das ihres Unternehmens. */
  const landDer = (e: VorlagenEintrag): string => {
    if (einzigesLand !== null) return einzigesLand;
    for (const route of e.routen) {
      const land = landJeKennung.get(route.slice(0, Math.max(0, route.indexOf(':'))));
      if (land) return land;
    }
    return landVonUnternehmen.get(e.unternehmen) ?? '';
  };
  /** Erster Tag, der zählt: heute, außerhalb des Fahrplanzeitraums dessen Beginn. */
  const abTag = (): number => {
    if (!heute) return 0;
    const i = tagIndex(feed.von, heute());
    return i >= 0 && i < zeitraumLaenge(feed.von, feed.bis) ? i : 0;
  };

  /** Inhalt der Sperrliste; ist die Datei unbrauchbar, gilt weiter die zuletzt angewandte. */
  const liesSperrliste = (): Sperrliste => {
    if (!sperrlistePfad) return angewandt;
    try {
      return leseSperrliste(sperrlistePfad);
    } catch (fehler) {
      protokoll(`Sperrliste nicht übernommen: ${sperrlistePfad} – ${fehler instanceof Error ? fehler.message : fehler}`);
      return angewandt;
    }
  };

  /** Für Änderungen: Eine unlesbare Datei wird nicht überschrieben, sonst gingen ihre Einträge verloren. */
  const liesZumSchreiben = (pfad: string): Sperrliste => {
    try {
      return leseSperrliste(pfad);
    } catch (fehler) {
      throw new SperrlisteFehlerhaft(pfad, fehler instanceof Error ? fehler.message : String(fehler));
    }
  };

  const sqlLinieNachName = hatLinien
    ? db.prepare("SELECT farbe, textfarbe FROM linien WHERE name = ? AND verkehrsmittel = ? AND coalesce(unternehmen, '') = ? LIMIT 1")
    : null;
  const signeteVon = (e: VorlagenEintrag, bekannt: (LinienSignet & { unternehmen: string })[]): LinienSignet[] | null => {
    if (!e.signete) return null;
    // Nennt die Wahl Hauptlinien, stehen die übrigen Signets kleiner.
    const mitHaupt = e.signete.some((w) => w.haupt);
    return e.signete.map((w) => {
      const neben = mitHaupt && !w.haupt ? { neben: true as const } : {};
      const l = bekannt.find((b) => b.name === w.name && b.verkehrsmittel === w.verkehrsmittel && b.unternehmen === w.unternehmen);
      if (l) return { name: l.name, verkehrsmittel: l.verkehrsmittel, farbe: l.farbe, textfarbe: l.textfarbe, form: l.form, rand: l.rand, ...neben };
      const ausDb = sqlLinieNachName?.get(w.name, w.verkehrsmittel, w.unternehmen) as { farbe: string | null; textfarbe: string | null } | undefined;
      return { name: w.name, verkehrsmittel: w.verkehrsmittel, ...mitSignet(linienfarben, w.unternehmen, w.name, ausDb?.farbe ?? null, ausDb?.textfarbe ?? null), ...neben };
    });
  };

  /** Verzeichniseintrag einer gelesenen Vorlage. */
  const bildeEintrag = (id: string, pfad: string, d: VorlagenDatei, abgeleitetVon: string | null = null): VorlagenEintrag => {
    const t = d.timetable;
    const k = d.kursbuch ?? {};
    const typ = t.includedRouteTypes[0];
    const verkehrsmittel = k.verkehrsmittel ?? (typ !== undefined ? verkehrsmittelVon(Number(typ), t.identifier) : 'sonstige');
    const halte = new Set<string>();
    const folge: string[] = [];
    let neben: (string[] | undefined)[] | null = null;
    for (const a of t.routeSections) {
      for (const z of a.rows) {
        if (z.kind !== 'station') continue;
        halte.add(nameVon(z.stopRef));
        if (folge[folge.length - 1] !== z.stopRef) folge.push(z.stopRef);
        const weitere = z.stops?.filter((h) => h !== z.stopRef) ?? [];
        if (weitere.length > 0) (neben ??= [])[folge.length - 1] = weitere;
      }
    }
    const unternehmen = k.unternehmen ?? '';
    return {
      id,
      pfad,
      titel: t.title || t.identifier || id,
      richtung: t.direction,
      linienName: t.identifier || id,
      verkehrsmittel,
      unternehmen,
      ...mitSignet(linienfarben, unternehmen, t.identifier || id, k.linienFarbe ?? null, k.linienTextfarbe ?? null),
      // Die abgeleitete Gegenrichtung gibt es nur für Vorlagen des Verzeichnisses (mit Datei).
      gegenrichtungId: k.beideRichtungen && pfad !== '' ? gegenKennung(id) : k.gegenrichtungId || null,
      beideRichtungen: k.beideRichtungen === true,
      abgeleitetVon,
      linie: k.linie ?? '',
      art: k.art ?? 'linie',
      linien: k.linien ?? [],
      halte: folge,
      nebenhalte: neben,
      regelLinie: { schluessel: k.linie ?? k.linien?.[0] ?? '', name: t.identifier || id },
      // Vorlagen ohne Routenliste (von Hand angelegt) gelten als immer befahren.
      letzterTag: k.routeIds?.length ? Math.max(...k.routeIds.map((r) => letzterJeRoute.get(r) ?? -1)) : Infinity,
      bearbeitet: k.bearbeitet === true,
      signete: k.signete ?? null,
      takt: k.takt === true,
      zugnummern: k.zugnummern ?? zugnummernUeblich(verkehrsmittel),
      gattungen: k.gattungen ?? null,
      zugnummernMitNullen: k.zugnummernMitNullen === true,
      suchtext: [t.identifier, t.title, unternehmen, ...halte].join(' ').toLowerCase(),
      routen: k.routeIds ?? [],
      frueher: k.fruehereKennungen ?? [],
      ...(k.art === 'familie' || k.art === 'strecke'
        ? {
            auswahl: {
              arten: k.filterVerkehrsmittel ?? [],
              zeilen: t.routeSections.flatMap((a) =>
                a.rows.flatMap((z) => (z.kind === 'station' ? [{ halte: z.stops && z.stops.length > 0 ? z.stops : [z.stopRef], noetig: z.requiredInGroups ?? [], ausschluss: z.excludedInGroups ?? [] }] : [])),
              ),
            },
          }
        : {}),
    };
  };

  const hatLaufwege = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='laufwege'").get() !== undefined;
  const sqlLaufwege = hatLaufwege ? db.prepare('SELECT bahnhoefe, fahrten FROM laufwege WHERE linie_id = ?') : null;
  const sqlBahnhofDesHalts = db.prepare('SELECT bahnhof_id FROM stops WHERE stop_id = ?').pluck();
  /**
   * Schätzt aus den Laufwegen das Gewicht der Linien in der Gesamttabelle (Fahrten mal bediente Zeilen): Der Laufweg muss zwei
   * Bahnhöfe der Tabelle in ihrer Richtung berühren, eine Bedienungsgruppe ganz bedienen (wenn es welche gibt) und
   * darf nicht nur innerhalb einer Ausschlussgruppe halten. Liefert eine Funktion je Tabelle; null: nicht bekannt.
   */
  const fahrtenZaehler = (e: VorlagenEintrag): ((linieIds: Iterable<number>) => number | null) => {
    const auswahl = e.auswahl;
    if (!sqlLaufwege || !auswahl) return () => null;
    /** Je Bahnhof die Zeilen, an denen er steht. */
    const zeilenJeBahnhof = new Map<string, number[]>();
    auswahl.zeilen.forEach((z, i) => {
      for (const ref of z.halte) {
        const bahnhof = (sqlBahnhofDesHalts.get(ref) as string | null | undefined) ?? ref;
        const liste = zeilenJeBahnhof.get(bahnhof);
        if (!liste) zeilenJeBahnhof.set(bahnhof, [i]);
        else if (!liste.includes(i)) liste.push(i);
      }
    });
    const bereiche = (feld: 'noetig' | 'ausschluss') => {
      const jeNummer = new Map<number, number[]>();
      auswahl.zeilen.forEach((z, i) => z[feld].forEach((nr) => jeNummer.set(nr, [...(jeNummer.get(nr) ?? []), i])));
      return [...jeNummer.values()];
    };
    const noetig = bereiche('noetig');
    const ausschluss = bereiche('ausschluss').map((zeilen) => ({ von: Math.min(...zeilen), bis: Math.max(...zeilen) }));
    return (linieIds) => {
      let summe = 0;
      for (const id of linieIds) {
        for (const w of sqlLaufwege.all(id) as { bahnhoefe: string; fahrten: number }[]) {
          const getroffen = new Set<number>();
          const bahnhoefe = new Set<string>();
          let erste = -1;
          let letzte = -1;
          for (const b of JSON.parse(w.bahnhoefe) as string[]) {
            const zeilen = zeilenJeBahnhof.get(b);
            if (!zeilen) continue;
            bahnhoefe.add(b);
            for (const z of zeilen) getroffen.add(z);
            if (erste < 0) erste = Math.min(...zeilen);
            letzte = Math.max(...zeilen);
          }
          if (bahnhoefe.size < 2 || letzte <= erste) continue;
          if (noetig.length > 0 && !noetig.some((g) => g.every((z) => getroffen.has(z)))) continue;
          if (ausschluss.some((b) => [...getroffen].every((z) => z >= b.von && z <= b.bis))) continue;
          // Fahrten mal bediente Zeilen: Eine Linie, die nur ein kurzes Stück mitfährt, wiegt weniger.
          summe += w.fahrten * getroffen.size;
        }
      }
      return summe;
    };
  };
  /** Namen der Linien je Linienschlüssel vom letzten Einlesen. */
  let linienNamen = new Map<string, string>();
  /** Linienschlüssel je Route, aus den Linienvorlagen (auch ausgeblendeten) des letzten Einlesens. */
  let schluesselJeRoute = new Map<string, string>();
  /** Tabelle je Route für die Karte; erst gebildet, wenn danach gefragt wird, und je Stand des Verzeichnisses einmal. */
  let tabelleJeRoute: { stand: number; ab: number; jeRoute: Map<string, string>; abgelaufen: Set<string> } = { stand: -1, ab: -1, jeRoute: new Map(), abgelaufen: new Set() };

  const routenStand = () => {
    const ab = abTag();
    if (tabelleJeRoute.stand !== stand || tabelleJeRoute.ab !== ab) {
      const jeRoute = new Map<string, string>();
      const abgelaufen = new Set<string>();
      for (const l of linien) {
        if (l.vorlagen.length === 0) continue;
        if (l.letzterTag < ab) for (const r of l.routen) abgelaufen.add(r);
        else for (const r of l.routen) if (!jeRoute.has(r)) jeRoute.set(r, l.vorlagen[0].id);
      }
      // Eine Route, die auch eine geltende Linie führt, ist nicht abgelaufen.
      for (const r of jeRoute.keys()) abgelaufen.delete(r);
      tabelleJeRoute = { stand, ab, jeRoute, abgelaufen };
    }
    return tabelleJeRoute;
  };

  const schreibKontext = {
    db,
    gibtEs: (id: string) => verwaltet.has(id),
    schluesselDerRoute: (routeId: string) => schluesselJeRoute.get(routeId) ?? '',
  };

  /** Die Dateien des Ordners, je mit Änderungszeit und Größe als Marke. */
  const markenDesOrdners = (): { pfad: string; marke: string }[] =>
    alleJsonDateien(ordner).map((pfad) => {
      try {
        const s = statSync(pfad);
        return { pfad, marke: `${s.mtimeMs}|${s.size}` };
      } catch {
        return { pfad, marke: 'weg' };
      }
    });
  /** Welche Dateien es gibt, mit ihren Marken: zeigt, ob sich seit dem letzten Einlesen etwas getan hat. */
  const zustandAus = (marken: { pfad: string; marke: string }[]): string => marken.map((m) => `${m.pfad}|${m.marke}`).join('\n');
  const zustandDesOrdners = (): string => zustandAus(markenDesOrdners());
  let eingelesenerZustand = '';
  /**
   * Je Datei das zuletzt Gelesene mit seiner Marke: Beim Neueinlesen werden nur neue und geänderte Dateien gelesen.
   * Bei Zehntausenden Vorlagen dauert sonst jede Änderung an einer einzigen Sekunden.
   */
  let umzuege = new Map<string, string>();
  let gelesenJeDatei = new Map<string, { marke: string; eintrag: VorlagenEintrag; gegen?: VorlagenEintrag } | { marke: string; fehler: string }>();

  const liesEin = () => {
    const marken = markenDesOrdners();
    eingelesenerZustand = zustandAus(marken);
    const gelesen = new Map<string, VorlagenEintrag>();
    const jeDatei: typeof gelesenJeDatei = new Map();
    let fehlerhaft = 0;
    for (const { pfad, marke } of marken) {
      const id = basename(pfad, '.json');
      let stand = gelesenJeDatei.get(pfad);
      if (!stand || stand.marke !== marke) {
        try {
          const datei = leseVorlagenDatei(pfad);
          stand = {
            marke,
            eintrag: bildeEintrag(id, pfad, datei),
            ...(datei.kursbuch?.beideRichtungen ? { gegen: bildeEintrag(gegenKennung(id), pfad, abgeleiteteGegenrichtung(datei, id), id) } : {}),
          };
        } catch (fehler) {
          stand = { marke, fehler: fehler instanceof Error ? fehler.message : String(fehler) };
        }
      }
      jeDatei.set(pfad, stand);
      const fehler = 'fehler' in stand ? stand.fehler : gelesen.has(id) ? `Kennung "${id}" ist doppelt vergeben (auch: ${gelesen.get(id)!.pfad})` : null;
      if (fehler !== null) {
        fehlerhaft++;
        protokoll(`Vorlage übersprungen: ${pfad} – ${fehler}`);
        continue;
      }
      // Eine Kopie: Was folgt, passt Gegenrichtung und Regel-Linie an den jetzigen Bestand an.
      const e = (stand as { eintrag: VorlagenEintrag }).eintrag;
      gelesen.set(id, { ...e, regelLinie: { ...e.regelLinie } });
    }
    gelesenJeDatei = jeDatei;

    const sperre = liesSperrliste();
    // Namen aller Linien, auch ausgeblendeter: Gesamttabellen richten ihre Kalenderregeln weiter nach ihnen.
    const nameJeSchluessel = new Map<string, string>();
    for (const e of gelesen.values()) {
      if (e.art === 'linie' && e.linie && !nameJeSchluessel.has(e.linie)) nameJeSchluessel.set(e.linie, e.linienName);
    }
    const neuVerwaltet = new Map<string, Verwaltet>();
    for (const e of gelesen.values()) {
      neuVerwaltet.set(e.id, {
        eintrag: e,
        gegenrichtungId: e.gegenrichtungId && gelesen.has(e.gegenrichtungId) ? e.gegenrichtungId : null,
        ausgeblendet: istAusgeblendet(sperre, e),
      });
    }
    // Ab hier gibt es ausgeblendete Vorlagen nicht mehr.
    const neu = new Map([...gelesen].filter(([id]) => !neuVerwaltet.get(id)!.ausgeblendet));
    // Vorlagen für beide Richtungen: Die Gegenrichtung steht als eigene Tabelle daneben, entsteht aber aus derselben
    // Datei. Verwaltet (bearbeitet, ausgeblendet, gelöscht) wird nur die Vorlage selbst.
    for (const stand of jeDatei.values()) {
      if (!('eintrag' in stand) || !stand.gegen || neu.get(stand.eintrag.id)?.pfad !== stand.eintrag.pfad) continue;
      const g = stand.gegen;
      if (gelesen.has(g.id)) protokoll(`Gegenrichtung nicht abgeleitet: ${g.pfad} – die Kennung "${g.id}" trägt schon eine andere Vorlage`);
      else neu.set(g.id, { ...g, regelLinie: { ...g.regelLinie } });
    }

    const jeLinie = new Map<string, Linie>();
    const vonVorlage = new Map<string, Linie>();
    const linieVonSchluessel = new Map<string, Linie>();
    for (const e of neu.values()) {
      if (e.gegenrichtungId && !neu.has(e.gegenrichtungId)) e.gegenrichtungId = null;
      if (e.art !== 'linie') continue;
      const schluessel = linienSchluessel(e);
      let l = jeLinie.get(schluessel);
      if (!l) {
        l = {
          schluessel, land: landDer(e), letzterTag: -1, name: e.linienName, verkehrsmittel: e.verkehrsmittel, unternehmen: e.unternehmen,
          farbe: e.farbe, textfarbe: e.textfarbe, form: e.form, rand: e.rand, vorlagen: [], nameKlein: e.linienName.toLowerCase(), suchtext: '',
          feeds: new Set(), routen: new Set(), halte: new Set(), systeme: [],
        };
        jeLinie.set(schluessel, l);
      }
      l.vorlagen.push(kurz(e));
      l.letzterTag = Math.max(l.letzterTag, e.letzterTag);
      l.suchtext += ` ${e.suchtext}`;
      for (const route of e.routen) {
        l.routen.add(route);
        const doppelpunkt = route.indexOf(':');
        if (doppelpunkt > 0) l.feeds.add(route.slice(0, doppelpunkt));
      }
      for (const halt of e.halte) l.halte.add(nameVon(halt));
      if (!l.farbe && e.farbe) {
        l.farbe = e.farbe;
        l.textfarbe = e.textfarbe;
        l.form = e.form;
        l.rand = e.rand;
      }
      vonVorlage.set(e.id, l);
      if (e.linie && !linieVonSchluessel.has(e.linie)) linieVonSchluessel.set(e.linie, l);
    }

    for (const l of jeLinie.values()) {
      l.systeme = systeme({ feeds: [...l.feeds], unternehmen: l.unternehmen, verkehrsmittel: l.verkehrsmittel, name: l.name, halte: l.halte });
      if (l.systeme.length > 0) l.suchtext += ` ${l.systeme.join(' ').toLowerCase()}`;
    }

    const jeRoute = new Map<string, string>();
    for (const e of gelesen.values()) {
      if (e.art !== 'linie' || !e.linie) continue;
      for (const r of e.routen) if (!jeRoute.has(r)) jeRoute.set(r, e.linie);
    }

    // Gesamttabellen: beteiligte Linien suchen und je Linie die Vorlage gleicher Richtung bestimmen.
    // Die Endung -h/-r sagt zwischen Linien nichts; maßgeblich ist, welche Haltfolge besser passt.
    const alleGesamt: Gesamt[] = [];
    /** Je Gesamttabelle die Gruppen (System, sonst Unternehmen), unter denen ihre Linien in der Liste nach System stehen. */
    const gruppenVon = new Map<Gesamt, { system?: string; unternehmen: string; name: string }[]>();
    const jeVorlage = new Map<string, { g: Gesamt; treffer: number }[]>();
    for (const e of neu.values()) {
      if (e.art === 'linie') continue;
      const g: Gesamt = {
        kurz: { id: e.id, art: e.art, titel: e.titel, gegenrichtungId: e.gegenrichtungId, linien: [] },
        verkehrsmittel: new Set([e.verkehrsmittel]),
        suchtext: e.suchtext,
        linien: [],
        letzterTag: e.letzterTag,
        land: landDer(e),
      };
      const zaehle = fahrtenZaehler(e);
      /** Je Eintrag von `g.linien` die Fahrten, die in die Tabelle kämen (geschätzt); null: nicht bekannt. */
      const fahrten: (number | null)[] = [];
      // Bei Gesamttabellen heißt die Regel-Linie wie die Trägerlinie, nicht wie die Tabelle („S5 · S51“).
      e.regelLinie.name = nameJeSchluessel.get(e.regelLinie.schluessel) ?? '';
      for (const schluessel of new Set(e.linien)) {
        const l = linieVonSchluessel.get(schluessel);
        if (!l) continue;
        let beste: { id: string; treffer: number } | null = null;
        for (const v of l.vorlagen) {
          const treffer = lageInFolge(neu.get(v.id)!.halte, e.halte).filter((x) => x >= 0).length;
          if (treffer >= 2 && (!beste || treffer > beste.treffer)) beste = { id: v.id, treffer };
        }
        g.linien.push({
          name: l.name, verkehrsmittel: l.verkehrsmittel, farbe: l.farbe, textfarbe: l.textfarbe, form: l.form, rand: l.rand, unternehmen: l.unternehmen,
          vorlageId: beste?.id ?? null,
        });
        const linieIds = new Set<number>();
        for (const r of l.routen) {
          const id = (sqlLinieDerRoute?.get(r) as number | null | undefined) ?? null;
          if (id !== null) linieIds.add(id);
        }
        fahrten.push(linieIds.size > 0 ? zaehle(linieIds) : null);
        g.verkehrsmittel.add(l.verkehrsmittel);
        g.suchtext += ` ${l.nameKlein}`;
        const gruppen = gruppenVon.get(g) ?? [];
        if (l.systeme.length === 0) gruppen.push({ unternehmen: l.unternehmen, name: l.name });
        else for (const system of l.systeme) gruppen.push({ system, unternehmen: l.unternehmen, name: l.name });
        gruppenVon.set(g, gruppen);
        if (beste) {
          const liste = jeVorlage.get(beste.id);
          if (liste) liste.push({ g, treffer: beste.treffer });
          else jeVorlage.set(beste.id, [{ g, treffer: beste.treffer }]);
        }
      }
      // Gewählte Linien ohne eigene Tabelle gehören trotzdem dazu: mit Signet, aber ohne Verweis.
      const gesehen = new Set<number>();
      for (const route of e.routen) {
        const schluessel = jeRoute.get(route);
        if (schluessel && linieVonSchluessel.has(schluessel)) continue;
        const linieId = (sqlLinieDerRoute?.get(route) as number | null | undefined) ?? null;
        if (linieId === null || gesehen.has(linieId)) continue;
        gesehen.add(linieId);
        const l = sqlLinie?.get(linieId) as { verkehrsmittel: VerkehrsmittelId; name: string; unternehmen: string | null; farbe: string | null; textfarbe: string | null } | undefined;
        if (!l) continue;
        const unternehmen = l.unternehmen ?? '';
        if (g.linien.some((x) => x.name === l.name && x.verkehrsmittel === l.verkehrsmittel && x.unternehmen === unternehmen)) continue;
        g.linien.push({ name: l.name, verkehrsmittel: l.verkehrsmittel, ...mitSignet(linienfarben, unternehmen, l.name, l.farbe, l.textfarbe), unternehmen, vorlageId: null });
        fahrten.push(zaehle([linieId]));
        gruppenVon.set(g, [...(gruppenVon.get(g) ?? []), { unternehmen, name: l.name }]);
        g.verkehrsmittel.add(l.verkehrsmittel);
        g.suchtext += ` ${l.name.toLowerCase()}`;
      }
      // Die Signets der Listen: nur Linien, die der Verkehrsmittelfilter zulässt und von denen Fahrten in die Tabelle
      // kommen, die mit den meisten Fahrten zuerst. Ist keine Fahrtenzahl bekannt, bleibt die Folge der Vorlage.
      const arten = new Set(e.auswahl?.arten ?? []);
      let gezeigt = g.linien.map((l, i) => ({ l, n: fahrten[i] ?? null })).filter((x) => arten.size === 0 || arten.has(x.l.verkehrsmittel));
      if (gezeigt.some((x) => (x.n ?? 0) > 0)) gezeigt = gezeigt.filter((x) => x.n !== 0).sort((a, b) => (b.n ?? 0) - (a.n ?? 0));
      g.kurz.linien = signeteVon(e, g.linien) ?? gezeigt.map(({ l }) => ({ name: l.name, verkehrsmittel: l.verkehrsmittel, farbe: l.farbe, textfarbe: l.textfarbe, form: l.form, rand: l.rand }));
      alleGesamt.push(g);
    }
    const artRang = (g: Gesamt) => (g.kurz.art === 'familie' ? 0 : 1);
    alleGesamt.sort((a, b) => artRang(a) - artRang(b) || sortierung.compare(a.kurz.titel, b.kurz.titel) || sortierung.compare(a.kurz.id, b.kurz.id));
    const fuerVorlage = new Map<string, GesamtKurz[]>();
    for (const [id, liste] of jeVorlage) {
      liste.sort((a, b) => artRang(a.g) - artRang(b.g) || b.treffer - a.treffer || sortierung.compare(a.g.kurz.id, b.g.kurz.id));
      fuerVorlage.set(id, liste.slice(0, GESAMT_JE_LINIE).map((x) => x.g.kurz));
    }
    const sortiert = [...jeLinie.values()].sort(linienFolge);
    for (const l of sortiert) l.vorlagen.sort((a, b) => sortierung.compare(a.id, b.id));
    const blaetter = new Map<string, { folge: Blatt[]; stelle: number }>();
    const merkeFolge = (folge: Blatt[]) => folge.forEach((b, stelle) => blaetter.set(b.nachbar.id, { folge, stelle }));
    merkeFolge(sortiert.flatMap((l) => l.vorlagen.map((t) => ({ nachbar: { id: t.id, linie: l.name, titel: t.titel }, quelle: l }))));
    merkeFolge(alleGesamt.map((g) => ({ nachbar: { id: g.kurz.id, linie: '', titel: g.kurz.titel }, quelle: g })));
    blattVon = blaetter;
    eintraege = neu;
    linien = sortiert;
    linieVonVorlage = vonVorlage;
    gesamtVonId = new Map(alleGesamt.map((g) => [g.kurz.id, g]));
    // Hin- und Rückrichtung bilden in der Liste einen Eintrag: gezeigt wird die Richtung mit der kleineren Kennung.
    // In der Liste steht ein Eintrag für beide Richtungen: Er gilt als befahren, solange eine von beiden fährt.
    for (const g of alleGesamt) {
      const gegen = g.kurz.gegenrichtungId ? neu.get(g.kurz.gegenrichtungId) : undefined;
      if (gegen) g.letzterTag = Math.max(g.letzterTag, gegen.letzterTag);
    }
    // Das gilt nur für Paare, die gegenseitig aufeinander verweisen; ein einseitiger Verweis versteckt nichts.
    gesamtListe = alleGesamt.filter((g) => {
      const gegen = g.kurz.gegenrichtungId ? gesamtVonId.get(g.kurz.gegenrichtungId) : undefined;
      return !gegen || gegen.kurz.gegenrichtungId !== g.kurz.id || g.kurz.id < gegen.kurz.id;
    });
    // Familien stehen auch in den Linienlisten: bei jedem Unternehmen, das eine ihrer Linien fährt, hinter der
    // ersten dieser Linien.
    const familien: Linie[] = [];
    const familienNachSystem: Linie[] = [];
    // Legt ein System seine Kategorie fest, zählen seine Linien und Familien in der Liste nach System dazu.
    const imSystem = (system: string, sonst: VerkehrsmittelId): VerkehrsmittelId => systeme.kategorien?.get(system) ?? sonst;
    const ohneZuordnung = { feeds: new Set<string>(), routen: new Set<string>(), halte: new Set<string>(), systeme: [] };
    for (const g of gesamtListe) {
      if (g.kurz.art !== 'familie' || g.linien.length < 2) continue;
      const e = neu.get(g.kurz.id)!;
      const jeGruppe = new Map<string, { system?: string; unternehmen: string; name: string }>();
      for (const x of gruppenVon.get(g) ?? []) {
        const k = x.system === undefined ? `u\u0001${x.unternehmen}` : `s\u0001${x.system}`;
        const bisher = jeGruppe.get(k);
        if (!bisher || sortierung.compare(x.name, bisher.name) < 0) jeGruppe.set(k, x);
      }
      for (const [k, x] of jeGruppe) {
        const erste = g.linien.find((l) => l.name === x.name && l.unternehmen === x.unternehmen)!;
        familienNachSystem.push({
          schluessel: `${g.kurz.id}\u0001${k}`, land: g.land, letzterTag: g.letzterTag, name: erste.name,
          verkehrsmittel: x.system === undefined ? e.verkehrsmittel : imSystem(x.system, e.verkehrsmittel),
          unternehmen: x.unternehmen, farbe: erste.farbe, textfarbe: erste.textfarbe, form: erste.form, rand: erste.rand, vorlagen: [kurz(e)],
          nameKlein: erste.name.toLowerCase(), suchtext: g.suchtext, familie: g.kurz.linien, ...ohneZuordnung,
          ...(x.system === undefined ? {} : { system: x.system }),
        });
      }
      for (const unternehmen of new Set(g.linien.map((l) => l.unternehmen))) {
        const erste = g.linien.filter((l) => l.unternehmen === unternehmen).sort((x, y) => sortierung.compare(x.name, y.name))[0];
        familien.push({
          schluessel: `${g.kurz.id}\u0001${unternehmen}`, land: g.land, letzterTag: g.letzterTag, name: erste.name, verkehrsmittel: e.verkehrsmittel,
          unternehmen, farbe: erste.farbe, textfarbe: erste.textfarbe, form: erste.form, rand: erste.rand, vorlagen: [kurz(e)],
          nameKlein: erste.name.toLowerCase(), suchtext: g.suchtext, familie: g.kurz.linien, ...ohneZuordnung,
        });
      }
    }
    // Array.sort ist stabil: Erst die Folge der Linien (Familien vor den einzelnen Linien), dann nach Gruppe.
    linienNachSystem = [...sortiert.flatMap((l) => (l.systeme.length === 0 ? [l] : l.systeme.map((system) => ({ ...l, system, verkehrsmittel: imSystem(system, l.verkehrsmittel) })))), ...familienNachSystem]
      .sort(familienVoran)
      .sort(gruppenFolge);
    // Array.sort ist stabil: Bei gleichem Namen bleibt die Linie vor ihrer Familie.
    linienMitFamilien = familien.length > 0 ? [...sortiert, ...familien].sort(linienFolge) : sortiert;
    gesamtVonVorlage = fuerVorlage;
    uebersprungen = fehlerhaft;
    linienNamen = nameJeSchluessel;
    schluesselJeRoute = jeRoute;
    angewandt = sperre;
    verwaltet = neuVerwaltet;
    // Frühere Kennungen leiten weiter, solange sie niemand neu belegt hat; die abgeleitete Gegenrichtung zieht mit.
    umzuege = new Map();
    for (const e of neu.values()) {
      if (e.abgeleitetVon !== null) continue;
      for (const alt of e.frueher) {
        if (!neu.has(alt)) umzuege.set(alt, e.id);
        if (e.beideRichtungen && !neu.has(gegenKennung(alt))) umzuege.set(gegenKennung(alt), gegenKennung(e.id));
      }
    }
    stand++;
  };

  liesEin();

  const beobachter: FSWatcher[] = [];
  const wecker = new Map<string, NodeJS.Timeout>();
  /** Ruft `tun` kurz nach der letzten Änderung in `pfad` auf. */
  const beobachte = (was: string, pfad: string, recursive: boolean, betrifft: (datei: string | null) => boolean, tun: () => void) => {
    try {
      if (!existsSync(pfad)) return;
      const b = watch(pfad, { recursive }, (_, datei) => {
        if (!betrifft(datei)) return;
        clearTimeout(wecker.get(was));
        wecker.set(was, setTimeout(() => {
          try {
            tun();
          } catch (fehler) {
            protokoll(`Vorlagen konnten nicht neu eingelesen werden: ${fehler instanceof Error ? fehler.message : fehler}`);
          }
        }, 500));
      });
      b.on('error', (fehler) => {
        protokoll(`${was} wird nicht mehr beobachtet (${fehler instanceof Error ? fehler.message : fehler}); Änderungen wirken erst nach einem Neustart.`);
      });
      beobachter.push(b);
    } catch {
      protokoll(`${was} kann nicht beobachtet werden; Änderungen wirken erst nach einem Neustart.`);
    }
  };
  /** `immer`: auch wenn sich im Ordner nichts getan hat (die Sperrliste liegt außerhalb). */
  const liesNeu = (immer = false) => {
    // Nach eigenem Schreiben ist schon eingelesen: nicht ein zweites Mal alle Tabellen verwerfen.
    if (!immer && zustandDesOrdners() === eingelesenerZustand) return;
    liesEin();
    protokoll(`Vorlagen neu eingelesen: ${eintraege.size}`);
  };
  beobachte('Vorlagen-Ordner', ordner, true, () => true, () => liesNeu());
  if (sperrlistePfad) {
    // Beobachtet wird der Ordner der Datei: Sie darf fehlen und wird durch Umbenennen ersetzt.
    beobachte('Sperrliste', dirname(sperrlistePfad), false, (datei) => datei === null || datei === basename(sperrlistePfad), () => {
      // Das eigene Schreiben ist schon eingelesen.
      const jetzt = liesSperrliste();
      const unveraendert =
        gleicheMenge(jetzt.gesperrt, angewandt.gesperrt) &&
        gleicheMenge(jetzt.freigegeben, angewandt.freigegeben) &&
        gleicheMenge(jetzt.erstNachFreigabe, angewandt.erstNachFreigabe);
      if (!unveraendert) liesNeu(true);
    });
  }

  const ohneIntern = (l: Linie): LinieKurz => ({
    name: l.name, verkehrsmittel: l.verkehrsmittel, unternehmen: l.unternehmen, farbe: l.farbe, textfarbe: l.textfarbe, form: l.form, rand: l.rand, vorlagen: l.vorlagen,
    ...(l.familie ? { familie: l.familie } : {}),
    ...(l.system === undefined ? {} : { system: l.system }),
  });

  return {
    eintrag: (id) => eintraege.get(id),
    signet: (unternehmen, linie, farbe, textfarbe) => mitSignet(linienfarben, unternehmen, linie, farbe, textfarbe),
    signeteVon,
    eintragAus: (id, datei) => {
      const e = bildeEintrag(id, '', datei);
      // Wie beim Einlesen: Eine Gesamttabelle richtet ihre Kalenderregeln nach dem Namen der Trägerlinie.
      if (e.art !== 'linie') e.regelLinie.name = linienNamen.get(e.regelLinie.schluessel) ?? '';
      return e;
    },
    schluesselDerRoute: (routeId) => schluesselJeRoute.get(routeId) ?? '',
    linientabellen: () => {
      const ab = abTag();
      return linien
        .filter((l) => l.letzterTag >= ab)
        .flatMap((l) => l.vorlagen.flatMap((v) => eintraege.get(v.id) ?? []))
        .map((e) => ({ routen: e.routen, halte: e.halte, nebenhalte: e.nebenhalte }));
    },
    tabelleDerRoute: (routeId) => routenStand().jeRoute.get(routeId) ?? null,
    routeAbgelaufen: (routeId) => routenStand().abgelaufen.has(routeId),
    ladeVerwaltet: (id) => {
      const v = verwaltet.get(id);
      if (!v) return undefined;
      try {
        const inhalt = readFileSync(v.eintrag.pfad, 'utf8');
        return { roh: JSON.parse(inhalt) as unknown, stand: standVon(inhalt) };
      } catch {
        return undefined;
      }
    },
    speichere: (id, roh, stand) => {
      const v = verwaltet.get(id);
      if (!v) throw new UnbekannteVorlage(id);
      let bisher: string | null = null;
      try {
        bisher = readFileSync(v.eintrag.pfad, 'utf8');
      } catch {
        // Datei inzwischen entfernt: gilt als geändert
      }
      if (bisher === null || standVon(bisher) !== stand) throw new StandVeraltet();
      const { inhalt, datei } = bereiteVor(roh, id, schreibKontext);
      schreibeDatei(v.eintrag.pfad, inhalt);
      liesEin();
      return { stand: standVon(inhalt), titel: datei.timetable.title || id };
    },
    legeAn: (roh) => {
      // Erst mit vorläufiger Kennung prüfen: Aus der geprüften Vorlage entsteht die endgültige.
      const vorab = bildeEintrag('', '', bereiteVor(roh, '', schreibKontext).datei);
      // Die Kennung nennt nur den Titel, nicht Unternehmen und Verkehrsmittel. Eine Gesamttabelle gehört zu keinem
      // Unternehmen allein und liegt im gemeinsamen Ordner; die Tabelle einer Linie liegt bei ihrem Unternehmen.
      const gesamt = vorab.art !== 'linie';
      const unterordner = gesamt ? GESAMT_ORDNER : slug(vorab.unternehmen) || 'unbekannt';
      const basis = slug(vorab.titel) || (gesamt ? 'gesamttabelle' : 'vorlage');
      const pfadVon = (kennung: string) => join(ordner, unterordner, `${kennung}.json`);
      let id = basis;
      for (let nr = 2; verwaltet.has(id) || eintraege.has(id) || existsSync(pfadVon(id)); nr++) id = `${basis}.${nr}`;
      const { inhalt, datei } = bereiteVor(roh, id, schreibKontext);
      schreibeDatei(pfadVon(id), inhalt);
      liesEin();
      return { id, stand: standVon(inhalt), titel: datei.timetable.title || id };
    },
    umgezogen: (id) => umzuege.get(id) ?? null,
    benenneUm: (id, wunsch) => {
      const v = verwaltet.get(id);
      if (!v) throw new UnbekannteVorlage(id);
      if (v.eintrag.abgeleitetVon !== null) throw new VorlageFehlerhaft('Die Gegenrichtung trägt die Adresse ihrer Vorlage; bitte diese umbenennen.');
      const pfadVon = (kennung: string) => join(dirname(v.eintrag.pfad), `${kennung}.json`);
      const frei = (k: string) => k === id || !(verwaltet.has(k) || eintraege.has(k) || verwaltet.has(gegenKennung(k)) || existsSync(pfadVon(k)));
      let neu: string;
      if (wunsch === null) {
        const basis = slug(v.eintrag.titel) || 'vorlage';
        neu = basis;
        for (let nr = 2; !frei(neu); nr++) neu = `${basis}.${nr}`;
      } else {
        neu = wunsch.trim();
        if (neu.length > 80 || !/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(neu)) {
          throw new VorlageFehlerhaft('Die Adresse darf nur Kleinbuchstaben, Ziffern, Bindestriche und Punkte enthalten (höchstens 80 Zeichen).');
        }
        if (!frei(neu)) throw new VorlageFehlerhaft('Diese Adresse ist schon vergeben.');
      }
      if (neu === id) return { id };
      const roh = JSON.parse(readFileSync(v.eintrag.pfad, 'utf8')) as { kursbuch?: { fruehereKennungen?: string[] } };
      roh.kursbuch = { ...roh.kursbuch, fruehereKennungen: [...new Set([...(roh.kursbuch?.fruehereKennungen ?? []), id])].filter((k) => k !== neu) };
      const { inhalt } = bereiteVor(roh, neu, schreibKontext);
      schreibeDatei(pfadVon(neu), inhalt);
      rmSync(v.eintrag.pfad, { force: true });
      // Wer die Vorlage als Gegenrichtung nennt, nennt sie künftig unter der neuen Kennung.
      for (const andere of verwaltet.values()) {
        if (andere.gegenrichtungId !== id || andere.eintrag.id === id || andere.eintrag.abgeleitetVon !== null) continue;
        const datei = JSON.parse(readFileSync(andere.eintrag.pfad, 'utf8')) as { kursbuch?: { gegenrichtungId?: string } };
        if (datei.kursbuch?.gegenrichtungId !== id) continue;
        datei.kursbuch.gegenrichtungId = neu;
        schreibeDatei(andere.eintrag.pfad, `${JSON.stringify(datei, null, 2)}\n`);
      }
      if (sperrlistePfad && existsSync(sperrlistePfad)) {
        const liste = liesZumSchreiben(sperrlistePfad);
        let geaendert = false;
        for (const menge of [liste.gesperrt, liste.freigegeben]) {
          for (const [alt, jetzt] of [[id, neu], [gegenKennung(id), gegenKennung(neu)]] as const) {
            if (!menge.delete(alt)) continue;
            menge.add(jetzt);
            geaendert = true;
          }
        }
        if (geaendert) schreibeSperrliste(sperrlistePfad, liste);
      }
      liesEin();
      return { id: neu };
    },
    ladeRoh: (id) => {
      const e = eintraege.get(id);
      if (!e) return undefined;
      try {
        return e.abgeleitetVon !== null ? abgeleiteteGegenrichtung(leseVorlagenDatei(e.pfad), e.abgeleitetVon) : (JSON.parse(readFileSync(e.pfad, 'utf8')) as unknown);
      } catch {
        return undefined;
      }
    },
    lade: (id) => {
      const e = eintraege.get(id);
      if (!e) return undefined;
      try {
        const datei = leseVorlagenDatei(e.pfad);
        return e.abgeleitetVon !== null ? abgeleiteteGegenrichtung(datei, e.abgeleitetVon) : datei;
      } catch (fehler) {
        protokoll(`Vorlage nicht lesbar: ${e.pfad} – ${fehler instanceof Error ? fehler.message : fehler}`);
        return undefined;
      }
    },
    geschwister: (id) => linieVonVorlage.get(id)?.vorlagen ?? [],
    nachbarn: (id) => {
      const ort = blattVon.get(id);
      if (!ort) return { vor: null, nach: null };
      const ab = abTag();
      const suche = (schritt: 1 | -1): TabellenNachbar | null => {
        for (let i = ort.stelle + schritt; i >= 0 && i < ort.folge.length; i += schritt) {
          if (ort.folge[i].quelle.letzterTag >= ab) return ort.folge[i].nachbar;
        }
        return null;
      };
      return { vor: suche(-1), nach: suche(1) };
    },
    linien: (f) => {
      const ab = abTag();
      const suche = f.suche?.trim().toLowerCase();
      // Eine Suche ohne Gliederung (Editor) nennt nur Linien. Gegliedert stehen die Linienfamilien wie in der Übersicht
      // in ihren Gruppen.
      const ohneFamilien = suche !== undefined && suche !== '' && f.gruppe === undefined;
      // Nach System gegliedert oder auf ein System beschränkt: Dort steht eine Linie je System einmal.
      const nachSystem = f.gruppe === 'system' || f.system !== undefined;
      let treffer = (nachSystem ? (ohneFamilien ? linienNachSystem.filter((l) => !l.familie) : linienNachSystem) : ohneFamilien ? linien : linienMitFamilien).filter((l) => l.letzterTag >= ab);
      if (f.system !== undefined) treffer = treffer.filter((l) => l.system === f.system);
      if (f.land !== undefined) treffer = treffer.filter((l) => l.land === f.land);
      if (f.verkehrsmittel) treffer = treffer.filter((l) => l.verkehrsmittel === f.verkehrsmittel);
      if (f.unternehmen) treffer = treffer.filter((l) => l.unternehmen === f.unternehmen);
      if (suche) {
        const woerter = suche.split(/\s+/);
        const rang = (l: Linie) => (l.nameKlein === suche ? 0 : l.nameKlein.startsWith(suche) ? 1 : 2);
        treffer = treffer
          .filter((l) => woerter.every((w) => l.suchtext.includes(w)))
          .map((l) => ({ l, r: rang(l) }))
          .sort((a, b) => a.r - b.r)
          .map((x) => x.l);
      }
      // Array.sort ist stabil: Innerhalb eines Unternehmens bleibt die bisherige Reihenfolge.
      if (f.gruppe === 'unternehmen') treffer = [...treffer].sort((x, y) => DEUTSCH.compare(x.unternehmen, y.unternehmen));
      // Die Liste nach System steht schon nach Gruppen; nur die Suche hat sie nach Rang umgestellt.
      else if (f.gruppe === 'system' && suche) treffer = [...treffer].sort(gruppenFolge);
      else if (f.gruppe !== 'system' && f.system !== undefined) treffer = [...treffer].sort(familienVoran);
      const seite = Math.max(1, Math.floor(f.seite) || 1);
      const start = (seite - 1) * f.seitenGroesse;
      return {
        linien: treffer.slice(start, start + f.seitenGroesse).map(ohneIntern), gesamt: treffer.length,
        familien: treffer.reduce((n, l) => n + (l.familie ? 1 : 0), 0),
        verschieden: new Set(treffer.filter((l) => !l.familie).map((l) => l.schluessel)).size, seite, seitenGroesse: f.seitenGroesse,
      };
    },
    gesamt: (f) => {
      const ab = abTag();
      let treffer = gesamtListe.filter((g) => g.letzterTag >= ab);
      if (f.land !== undefined) treffer = treffer.filter((g) => g.land === f.land);
      if (f.art) treffer = treffer.filter((g) => g.kurz.art === f.art);
      if (f.verkehrsmittel) treffer = treffer.filter((g) => g.verkehrsmittel.has(f.verkehrsmittel!));
      const suche = f.suche?.trim().toLowerCase();
      if (suche) {
        const woerter = suche.split(/\s+/);
        treffer = treffer.filter((g) => woerter.every((w) => g.suchtext.includes(w)));
      }
      const seite = Math.max(1, Math.floor(f.seite) || 1);
      const start = (seite - 1) * f.seitenGroesse;
      return { eintraege: treffer.slice(start, start + f.seitenGroesse).map((g) => g.kurz), gesamt: treffer.length, seite, seitenGroesse: f.seitenGroesse };
    },
    gesamtFuer: (id) => {
      const ab = abTag();
      return (gesamtVonVorlage.get(id) ?? []).filter((k) => (gesamtVonId.get(k.id)?.letzterTag ?? -1) >= ab);
    },
    linienVon: (id) => gesamtVonId.get(id)?.linien ?? [],
    systemLinien: () => {
      const ab = abTag();
      return linien
        .filter((l) => l.letzterTag >= ab)
        .map((l) => ({
          schluessel: l.schluessel, land: l.land, feeds: [...l.feeds], routen: [...l.routen], unternehmen: l.unternehmen, verkehrsmittel: l.verkehrsmittel,
          name: l.name, halte: l.halte, systeme: l.systeme,
        }));
    },
    uebersicht: (land) => {
      const jeVm = new Map<VerkehrsmittelId, number>();
      // Derselbe Name in zwei Ländern sind zwei Unternehmen.
      const jeUnternehmen = new Map<string, { name: string; land: string; linien: number }>();
      const jeSystem = new Map<string, { name: string; land: string; linien: number }>();
      const jeLand = new Map<string, number>();
      const ab = abTag();
      const befahren = gesamtListe.filter((g) => g.letzterTag >= ab && (land === undefined || g.land === land));
      for (const l of linien) {
        if (l.letzterTag < ab) continue;
        jeLand.set(l.land, (jeLand.get(l.land) ?? 0) + 1);
        if (land !== undefined && l.land !== land) continue;
        // Wie in der Liste nach System: Die Linie zählt bei der Kategorie ihres Systems.
        for (const vm of new Set(l.systeme.length === 0 ? [l.verkehrsmittel] : l.systeme.map((s) => systeme.kategorien?.get(s) ?? l.verkehrsmittel))) {
          jeVm.set(vm, (jeVm.get(vm) ?? 0) + 1);
        }
        if (l.unternehmen) {
          const k = `${l.land}\u0001${l.unternehmen}`;
          const u = jeUnternehmen.get(k);
          if (u) u.linien++;
          else jeUnternehmen.set(k, { name: l.unternehmen, land: l.land, linien: 1 });
        }
        for (const name of l.systeme) {
          const k = `${l.land}\u0001${name}`;
          const system = jeSystem.get(k);
          if (system) system.linien++;
          else jeSystem.set(k, { name, land: l.land, linien: 1 });
        }
      }
      return {
        verkehrsmittel: VERKEHRSMITTEL.filter((v) => jeVm.has(v.id)).map((v) => ({ ...v, linien: jeVm.get(v.id)! })),
        unternehmen: [...jeUnternehmen.values()].sort((a, b) => sortierung.compare(a.name, b.name) || a.land.localeCompare(b.land)),
        systeme: [...jeSystem.values()].sort((a, b) => sortierung.compare(a.name, b.name) || a.land.localeCompare(b.land)),
        laender: [...jeLand].map(([l, n]) => ({ land: l, linien: n })).sort((a, b) => a.land.localeCompare(b.land)),
        gesamt: {
          familien: befahren.filter((g) => g.kurz.art === 'familie').length,
          strecken: befahren.filter((g) => g.kurz.art === 'strecke').length,
        },
      };
    },
    zaehlung: () => {
      const jeArt = { linie: 0, familie: 0, strecke: 0 };
      for (const e of eintraege.values()) jeArt[e.art]++;
      return { linien: jeArt.linie, familien: jeArt.familie, strecken: jeArt.strecke, uebersprungen, ausgeblendet: verwaltet.size - eintraege.size };
    },
    baum: (erzeugbar) => ({ ...baueBaum(verwaltet, landDer, erzeugbar), erstNachFreigabe: [...angewandt.erstNachFreigabe].sort() }),
    loesche: (ids) => {
      const unbekannt = ids.find((id) => !verwaltet.has(id));
      if (unbekannt !== undefined) throw new UnbekannteVorlage(unbekannt);
      for (const id of new Set(ids)) rmSync(verwaltet.get(id)!.eintrag.pfad, { force: true });
      liesEin();
      return new Set(ids).size;
    },
    setzeAusgeblendet: (ids, ausgeblendet) => {
      if (!sperrlistePfad) throw new Error('Ohne Sperrliste lässt sich nichts aus- oder einblenden.');
      const unbekannt = ids.find((id) => !verwaltet.has(id));
      if (unbekannt !== undefined) throw new UnbekannteVorlage(unbekannt);
      // Frisch gelesen, damit eine eben von Hand geänderte Liste nicht verloren geht.
      const liste = liesZumSchreiben(sperrlistePfad);
      // Ausblenden sperrt und nimmt die Freigabe zurück, Einblenden umgekehrt.
      const [hinein, heraus] = ausgeblendet ? [liste.gesperrt, liste.freigegeben] : [liste.freigegeben, liste.gesperrt];
      let geaendert = 0;
      for (const id of ids) {
        for (const betroffen of [id, verwaltet.get(id)!.gegenrichtungId]) {
          if (betroffen === null || (hinein.has(betroffen) && !heraus.has(betroffen))) continue;
          hinein.add(betroffen);
          heraus.delete(betroffen);
          geaendert++;
        }
      }
      if (geaendert > 0) {
        schreibeSperrliste(sperrlistePfad, liste);
        liesEin();
      }
      return geaendert;
    },
    setzeErstNachFreigabe: (arten) => {
      if (!sperrlistePfad) throw new Error('Ohne Sperrliste lässt sich nichts aus- oder einblenden.');
      const liste = liesZumSchreiben(sperrlistePfad);
      liste.erstNachFreigabe = new Set(arten);
      const vorher = verwaltet;
      schreibeSperrliste(sperrlistePfad, liste);
      liesEin();
      return [...verwaltet].filter(([id, v]) => vorher.get(id)?.ausgeblendet !== v.ausgeblendet).length;
    },
    neuEinlesen: liesEin,
    stand: () => stand,
    schliessen: () => {
      for (const w of wecker.values()) clearTimeout(w);
      for (const b of beobachter) b.close();
    },
  };
}
