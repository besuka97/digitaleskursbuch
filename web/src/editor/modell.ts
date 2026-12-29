/**
 * Die Vorlage, wie der Editor sie bearbeitet: das rohe JSON der Datei. Alle Funktionen hier sind rein und
 * fassen nur die Felder an, die sie nennen; alles andere im JSON bleibt, wie es ist.
 */
import { SCHNELLER_TOLERANZ_VORGABE, VERKEHRSMITTEL, buendleZeilen, istHaltzeile, kehreZeilenUm, verkehrsmittelVon, type AnschlussHalt, type Anschlussleiste, type EditorLinie, type LineFilterMode, type SignetWahl, type VerkehrsmittelId, type VorlagenArt } from '@kursbuch/shared';

export type Roh = Record<string, unknown>;
type Zeile = Record<string, unknown>;
interface Abschnitt extends Record<string, unknown> {
  rows: Zeile[];
}

export type HaltModus = 'beide' | 'an' | 'ab' | 'getrennt';

export type EditorZeile =
  | {
      art: 'halt';
      /** Kennung der (ersten) Zeile in der Datei. */
      schluessel: string;
      stopRef: string;
      /** Eigener Name der Zeile; leer: der Name des Bahnhofs. */
      name: string;
      /** Alle Halte, die die Zeile trifft; der erste ist der Regelhalt (`stopRef`). */
      halte: string[];
      /** Grundsteig (stop_id) oder null. */
      grundsteig: string | null;
      modus: HaltModus;
      trennlinie: boolean;
      /** Bedienungsgruppen, in der Datei Zahlen ab 1. */
      gruppen: number[];
      /** Ausschlussgruppen („−A“ …), in der Datei Zahlen ab 1; eigene Zählung. */
      ausschluss: number[];
      /** Zählt die Zeile für die Sortierung der Spalten? */
      sortierung: boolean;
    }
  | { art: 'eigenschaft'; schluessel: string; typ: string };

export interface EditorAbschnitt {
  id: string;
  name: string;
  einrueckung: number;
  zeilen: EditorZeile[];
}

const istObjekt = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const neueKennung = (): string => crypto.randomUUID();
const text = (x: unknown): string => (typeof x === 'string' ? x : '');
const liste = (x: unknown): string[] => (Array.isArray(x) ? x.filter((e): e is string => typeof e === 'string') : []);
/** In Titeln und Namen wird das getippte `->` zum Pfeil. */
const mitPfeil = (t: string): string => t.replaceAll('->', '→');
const ausText = (t: unknown): string[] => text(t).split(',').map((s) => s.trim()).filter(Boolean);

function timetable(v: Roh): Record<string, unknown> {
  return istObjekt(v.timetable) ? v.timetable : {};
}
function kursbuch(v: Roh): Record<string, unknown> {
  return istObjekt(v.kursbuch) ? v.kursbuch : {};
}
function sektionen(v: Roh): Abschnitt[] {
  const s = timetable(v).routeSections;
  return Array.isArray(s) ? (s as Abschnitt[]) : [];
}

/** Kopie mit geänderten Abschnitten. */
function mitAbschnitten(v: Roh, neu: Abschnitt[]): Roh {
  return { ...v, timetable: { ...timetable(v), routeSections: neu } };
}
function mitTimetable(v: Roh, felder: Record<string, unknown>): Roh {
  return { ...v, timetable: { ...timetable(v), ...felder } };
}
/** Setzt Felder im Zusatzblock; `undefined` und der leere Text entfernen das Feld. */
function mitKursbuch(v: Roh, felder: Record<string, unknown>): Roh {
  const k = { ...kursbuch(v) };
  for (const [feld, wert] of Object.entries(felder)) {
    if (wert === undefined || wert === '' || wert === null) delete k[feld];
    else k[feld] = wert;
  }
  return { ...v, kursbuch: k };
}

function leererAbschnitt(name: string): Abschnitt {
  return { id: neueKennung(), name, indentationLevel: 0, rows: [] };
}

/**
 * Bringt gelesenes JSON in die Form, mit der der Editor arbeitet: im Umschlag (auch eine nackte `timetable`),
 * mit mindestens einem Abschnitt und einer Kennung an jeder Zeile. Wirft bei etwas, das keine Vorlage sein kann.
 */
export function inUmschlag(roh: unknown): Roh {
  if (!istObjekt(roh)) throw new Error('Das ist keine Vorlage (kein JSON-Objekt).');
  let v: Roh;
  if (istObjekt(roh.timetable)) v = { ...roh };
  else {
    // Nackte Tabelle: Ihr Zusatzblock gehört neben die Tabelle, nicht hinein.
    const { kursbuch: zusatz, ...tabelle } = roh;
    v = { schemaVersion: 1, savedAt: '', timetable: tabelle, ...(istObjekt(zusatz) ? { kursbuch: zusatz } : {}) };
  }
  const t = timetable(v);
  if (t.routeSections !== undefined && !Array.isArray(t.routeSections)) throw new Error('"routeSections" ist keine Liste.');
  const abschnitte = sektionen(v).map((a) => {
    if (!istObjekt(a) || !Array.isArray(a.rows)) throw new Error('Ein Abschnitt hat keine Zeilen.');
    return {
      ...a,
      rows: a.rows.map((z) => {
        if (!istObjekt(z)) throw new Error('Eine Zeile ist kein Objekt.');
        const mitId = text(z.rowId) ? z : { ...z, rowId: neueKennung() };
        // Ohne stationId steht jede Zeile für ihren eigenen Halt (wie beim Einlesen auf dem Server).
        return mitId.kind === 'station' && !text(mitId.stationId) ? { ...mitId, stationId: mitId.stopRef } : mitId;
      }),
    };
  });
  const ergebnis = mitAbschnitten(v, abschnitte.length > 0 ? abschnitte : [leererAbschnitt('Hauptstrecke')]);
  return { ...ergebnis, kursbuch: kursbuch(ergebnis) };
}

export function leereVorlage(): Roh {
  return {
    schemaVersion: 1,
    savedAt: '',
    timetable: {
      id: '',
      identifier: '',
      title: '',
      direction: '',
      lineFilterMode: 'positive',
      linePrimaryText: '',
      lineHardExcludeText: '',
      includedRouteTypes: [],
      includeFullRoute: true,
      includeTripHeadsignAsTrainName: false,
      routeSections: [leererAbschnitt('Hauptstrecke')],
    },
    // Eine neue Tabelle gilt zunächst für beide Richtungen.
    kursbuch: { routeIds: [], beideRichtungen: true },
  };
}

/** Ausgangspunkt für eine neue Vorlage aus einer vorhandenen: ohne das, was nur zur alten gehört. */
export function kopieVon(roh: unknown): Roh {
  const v = inUmschlag(structuredClone(roh));
  const k = { ...kursbuch(v) };
  delete k.gegenrichtungId;
  delete k.bearbeitet;
  // Die Kopie steht zunächst für beide Richtungen; eine Ringlinie hat nur eine.
  if (k.ring !== true) k.beideRichtungen = true;
  return { ...mitTimetable(v, { id: '' }), kursbuch: k };
}

// ---- Lesen ----

export interface Kopf {
  titel: string;
  richtung: string;
  /** Linienbezeichnung, bei Gesamttabellen deren Bezeichnung. */
  bezeichnung: string;
  art: VorlagenArt;
  verkehrsmittel: VerkehrsmittelId | '';
  unternehmen: string;
  linie: string;
  gegenrichtungId: string;
  /** Die Tabelle gilt für beide Richtungen; die Gegenrichtung entsteht aus ihr. */
  beideRichtungen: boolean;
  /** Dazu: eigener Titel und eigene Zielangabe der Gegenrichtung, leer = aus dem Titel. */
  gegenTitel: string;
  gegenRichtung: string;
  ordner: string;
  ganzeRoute: boolean;
  ring: boolean;
  takt: boolean;
  fluegel: boolean;
  /** null = nach Verkehrsmittel (nur Eisenbahn). */
  zugnummern: boolean | null;
  /** null = nur in Tabellen mit Fernverkehr. */
  gattungen: boolean | null;
  /** Führende Nullen der Zugnummern weglassen (Vorgabe). */
  ohneNullen: boolean;
}

export function kopf(v: Roh): Kopf {
  const t = timetable(v);
  const k = kursbuch(v);
  return {
    titel: text(t.title),
    richtung: text(t.direction),
    bezeichnung: text(t.identifier),
    art: k.art === 'familie' || k.art === 'strecke' ? k.art : 'linie',
    verkehrsmittel: text(k.verkehrsmittel) as VerkehrsmittelId | '',
    unternehmen: text(k.unternehmen),
    linie: text(k.linie),
    gegenrichtungId: text(k.gegenrichtungId),
    beideRichtungen: k.beideRichtungen === true,
    gegenTitel: text(k.gegenTitel),
    gegenRichtung: text(k.gegenRichtung),
    ordner: text(k.ordner),
    ganzeRoute: t.includeFullRoute === true,
    ring: k.ring === true,
    takt: k.takt === true,
    fluegel: k.fluegel === true,
    zugnummern: typeof k.zugnummern === 'boolean' ? k.zugnummern : null,
    gattungen: typeof k.gattungen === 'boolean' ? k.gattungen : null,
    ohneNullen: k.zugnummernMitNullen !== true,
  };
}

export interface Linienwahl {
  /** Bestimmte Linien (Routenliste) oder Filter nach Liniennamen. */
  modus: 'bestimmte' | 'namen';
  routeIds: string[];
  /** `arten`: nur Linien dieser Kategorien (leer = alle). */
  filter: { mode: LineFilterMode; primary: string[]; exclude: string[]; arten: VerkehrsmittelId[] };
}

const istArt = (x: unknown): x is VerkehrsmittelId => VERKEHRSMITTEL.some((v) => v.id === x);
/** In der Reihenfolge des Kursbuchs, ohne Unbekanntes und Doppeltes. */
const geordnet = (arten: unknown[]): VerkehrsmittelId[] => VERKEHRSMITTEL.map((v) => v.id).filter((id) => arten.includes(id));
/**
 * Die Kategorien des Filters. Eine fremde Vorlage nennt stattdessen GTFS-Typen: Sie erscheinen als die Kategorien,
 * die sie umfassen („Eisenbahn“ = Fern-, Regionalverkehr und S-Bahn), und werden beim nächsten Ändern so gespeichert.
 */
function artenVon(eigene: unknown, typen: unknown): VerkehrsmittelId[] {
  if (Array.isArray(eigene)) return geordnet(eigene.filter(istArt));
  if (!Array.isArray(typen)) return [];
  return geordnet(typen.map(Number).filter(Number.isFinite).flatMap((t): VerkehrsmittelId[] => (t === 2 ? ['fernverkehr', 'regionalverkehr', 'sbahn'] : [verkehrsmittelVon(t, '')])));
}

export function linienwahl(v: Roh): Linienwahl {
  const t = timetable(v);
  const k = kursbuch(v);
  return {
    modus: Array.isArray(k.routeIds) ? 'bestimmte' : 'namen',
    routeIds: liste(k.routeIds),
    filter: {
      mode: t.lineFilterMode === 'negative' ? 'negative' : 'positive',
      primary: ausText(t.linePrimaryText),
      exclude: ausText(t.lineHardExcludeText),
      arten: artenVon(k.filterVerkehrsmittel, t.includedRouteTypes),
    },
  };
}

const istHalt = istHaltzeile;
const buendel = buendleZeilen<Zeile>;
const kehreUm = kehreZeilenUm<Zeile>;

/** Die Halte einer Zeile: `stops`, sonst der eine aus `stopRef`. */
function halteVon(z: Zeile): string[] {
  const genannt = liste(z.stops);
  return genannt.length > 0 ? genannt : [text(z.stopRef)];
}

function alsEintrag(b: Zeile[]): EditorZeile {
  const erste = b[0]!;
  const schluessel = text(erste.rowId);
  if (!istHalt(erste)) return { art: 'eigenschaft', schluessel, typ: text(erste.rowType) };
  const modus: HaltModus = b.length === 2 ? 'getrennt' : erste.stationRowMode === 'ARRIVAL' ? 'an' : erste.stationRowMode === 'DEPARTURE' ? 'ab' : 'beide';
  const zahlen = (wert: unknown): number[] => (Array.isArray(wert) ? wert.filter((n): n is number => typeof n === 'number') : []);
  const gruppen = zahlen(erste.requiredInGroups);
  return {
    art: 'halt', schluessel, stopRef: text(erste.stopRef), modus,
    name: text(erste.label),
    halte: halteVon(erste),
    grundsteig: text(erste.basePlatform) || null,
    trennlinie: b[b.length - 1]!.separatorAfter === true,
    gruppen,
    ausschluss: zahlen(erste.excludedInGroups),
    sortierung: erste.inSortingArea !== false,
  };
}

/** Die Abschnitte mit ihren Einträgen, wie das Formular sie zeigt. */
export function abschnitte(v: Roh): EditorAbschnitt[] {
  return sektionen(v).map((a, i) => ({
    id: text(a.id) || String(i),
    name: text(a.name),
    einrueckung: Number(a.indentationLevel) || 0,
    zeilen: buendel(a.rows).map(alsEintrag),
  }));
}

/** Kennungen (`stopRef`) aller Haltzeilen in Reihenfolge der Datei; so nummeriert auch die Auskunft des Servers. */
export function haltzeilen(v: Roh): { rowId: string; stopRef: string }[] {
  return sektionen(v).flatMap((a) => a.rows.filter(istHalt).map((z) => ({ rowId: text(z.rowId), stopRef: text(z.stopRef) })));
}

// ---- Zeilen ändern ----

interface Fundort {
  abschnitt: number;
  /** Index im gebündelten Abschnitt. */
  index: number;
  buendel: Zeile[][];
}

function finde(v: Roh, schluessel: string): Fundort | null {
  const alle = sektionen(v);
  for (let a = 0; a < alle.length; a++) {
    const b = buendel(alle[a]!.rows);
    const index = b.findIndex((e) => text(e[0]!.rowId) === schluessel);
    if (index >= 0) return { abschnitt: a, index, buendel: b };
  }
  return null;
}

/** Ersetzt die gebündelten Einträge eines Abschnitts. */
function mitBuendel(v: Roh, abschnitt: number, neu: Zeile[][]): Roh {
  return mitAbschnitten(v, sektionen(v).map((a, i) => (i === abschnitt ? { ...a, rows: neu.flat() } : a)));
}

/** Wendet `tun` auf die Zeilen eines Eintrags an; unbekannter Schlüssel ändert nichts. */
function aendere(v: Roh, schluessel: string, tun: (zeilen: Zeile[]) => Zeile[]): Roh {
  const ort = finde(v, schluessel);
  if (!ort) return v;
  return mitBuendel(v, ort.abschnitt, ort.buendel.map((b, i) => (i === ort.index ? tun(b) : b)));
}

/** Ein gewählter Halt: der Bahnhof (`steig` leer) oder einer seiner Steige. */
export interface Haltwahl {
  ref: string;
  steig?: string | null;
}

/** Ein einzelner Steig steht genau für sich (`stops`); ein Bahnhof für alle seine Steige. */
const genau = (halt: Haltwahl): { stops?: string[] } => (halt.steig ? { stops: [halt.ref] } : {});

function neueHaltzeile(halt: Haltwahl): Zeile {
  // Eigene stationId je Eintrag: Zwei gleiche Halte hintereinander bleiben zwei Zeilen der Tabelle.
  return { kind: 'station', rowId: neueKennung(), stationId: `${halt.ref}#${neueKennung().slice(0, 8)}`, stopRef: halt.ref, ...genau(halt), stationRowMode: 'BOTH', inSortingArea: true };
}

/** Als `nach` beim Einfügen: vor dem ersten Eintrag des Abschnitts. */
export const AM_ANFANG = '';

/** Fügt Einträge hinter dem Eintrag `nach` ein, ohne ihn am Ende des Abschnitts, mit `AM_ANFANG` an dessen Anfang. */
function fuegeEin(v: Roh, abschnitt: number, nach: string | null, neu: Zeile[][]): Roh {
  const alle = sektionen(v);
  if (!alle[abschnitt]) return v;
  const b = buendel(alle[abschnitt].rows);
  const stelle = nach === null ? -1 : b.findIndex((e) => text(e[0]!.rowId) === nach);
  const ziel = nach === AM_ANFANG ? 0 : stelle < 0 ? b.length : stelle + 1;
  return mitBuendel(v, abschnitt, [...b.slice(0, ziel), ...neu, ...b.slice(ziel)]);
}

/** Neuer Halt; `ref` ist die Kennung des Bahnhofs oder eines seiner Steige. Liefert auch den Schlüssel des Eintrags. */
export function fuegeHaltEin(v: Roh, abschnitt: number, nach: string | null, halt: Haltwahl): { vorlage: Roh; schluessel: string } {
  const zeile = neueHaltzeile(halt);
  return { vorlage: fuegeEin(v, abschnitt, nach, [[zeile]]), schluessel: text(zeile.rowId) };
}

/** Die Halteinträge einer anderen Vorlage über alle Abschnitte hinweg, wie `fuegeZeilenEin` sie zählt. */
function halteintraege(quelle: unknown): Zeile[][] {
  return buendel(sektionen(inUmschlag(structuredClone(quelle))).flatMap((a) => a.rows.filter(istHalt)));
}

/**
 * Die Haltfolge einer anderen Vorlage, um ein Stück daraus zu wählen. `zeile` zählt die Haltzeilen der Datei und
 * findet so den Namen in der Auskunft des Servers; `name` ist der eigene Name der Zeile, sonst leer.
 */
export function haltfolge(quelle: unknown): { zeile: number; stopRef: string; name: string }[] {
  let zeile = 0;
  return halteintraege(quelle).map((b) => {
    const eintrag = { zeile, stopRef: text(b[0]!.stopRef), name: text(b[0]!.label) };
    zeile += b.length;
    return eintrag;
  });
}

/** Ein Stück der Haltfolge: Einträge `von` bis `bis` (beide eingeschlossen), auf Wunsch in umgekehrter Reihenfolge. */
export interface Stueck {
  von: number;
  bis: number;
  umgekehrt?: boolean;
}

/**
 * Übernimmt die Haltzeilen einer anderen Vorlage (ohne Eigenschaftszeilen), mit neuen Kennungen: alle oder nur
 * ein `stueck` der Folge.
 */
export function fuegeZeilenEin(v: Roh, abschnitt: number, nach: string | null, quelle: unknown, stueck?: Stueck): Roh {
  const alle = halteintraege(quelle);
  const teil = stueck ? alle.slice(Math.max(0, Math.min(stueck.von, stueck.bis)), Math.max(stueck.von, stueck.bis) + 1) : alle;
  const neu = (stueck?.umgekehrt ? kehreUm(teil) : teil).map((b) => {
    const stationId = `${text(b[0]!.stopRef)}#${neueKennung().slice(0, 8)}`;
    return b.map((z) => ({ ...z, rowId: neueKennung(), stationId }));
  });
  return fuegeEin(v, abschnitt, nach, neu);
}

export function setzeModus(v: Roh, schluessel: string, modus: HaltModus): Roh {
  return aendere(v, schluessel, (zeilen) => {
    const erste = zeilen[0]!;
    if (!istHalt(erste)) return zeilen;
    const trennlinie = zeilen[zeilen.length - 1]!.separatorAfter === true;
    if (modus !== 'getrennt') {
      return [{ ...erste, stationRowMode: modus === 'an' ? 'ARRIVAL' : modus === 'ab' ? 'DEPARTURE' : 'BOTH', separatorAfter: trennlinie }];
    }
    // Beide Zeilen brauchen dieselbe, nicht leere stationId, sonst gelten sie als zwei Halte.
    const stationId = text(erste.stationId) || `${text(erste.stopRef)}#${neueKennung().slice(0, 8)}`;
    const zweite = zeilen[1] ?? { ...erste, rowId: neueKennung() };
    return [
      { ...erste, stationId, stationRowMode: 'ARRIVAL', separatorAfter: false },
      { ...zweite, stationId, stationRowMode: 'DEPARTURE', separatorAfter: trennlinie },
    ];
  });
}

export function setzeTrennlinie(v: Roh, schluessel: string, an: boolean): Roh {
  return aendere(v, schluessel, (zeilen) => zeilen.map((z, i) => (i === zeilen.length - 1 ? { ...z, separatorAfter: an } : z)));
}

export function setzeGruppen(v: Roh, schluessel: string, gruppen: number[], feld: 'requiredInGroups' | 'excludedInGroups' = 'requiredInGroups'): Roh {
  const sortiert = [...new Set(gruppen)].sort((a, b) => a - b);
  return aendere(v, schluessel, (zeilen) =>
    zeilen.map((z) => {
      if (!istHalt(z)) return z;
      if (sortiert.length > 0) return { ...z, [feld]: sortiert };
      const { [feld]: _weg, ...rest } = z;
      return rest;
    }),
  );
}

/** Stand einer Zeile in der Gruppe `nr`: nötig („A“), Ausschluss („−A“) oder keins von beiden. */
export type GruppenStand = 'aus' | 'noetig' | 'ausschluss';

/** Setzt den Stand einer Zeile in der Gruppe `nr`; „A“ und „−A“ sind verschiedene Gruppen, eine Zeile hat je Buchstabe nur eine davon. */
export function setzeGruppenStand(v: Roh, z: { schluessel: string; gruppen: number[]; ausschluss: number[] }, nr: number, stand: GruppenStand): Roh {
  const mit = (liste: number[], an: boolean) => (an ? [...liste, nr] : liste.filter((g) => g !== nr));
  return setzeGruppen(setzeGruppen(v, z.schluessel, mit(z.gruppen, stand === 'noetig')), z.schluessel, mit(z.ausschluss, stand === 'ausschluss'), 'excludedInGroups');
}

export function setzeSortierung(v: Roh, schluessel: string, an: boolean): Roh {
  return aendere(v, schluessel, (zeilen) => zeilen.map((z) => (istHalt(z) ? { ...z, inSortingArea: an } : z)));
}

/** Ersetzt den Halt eines Eintrags (etwa wenn der Fahrplan ihn nicht mehr kennt); weitere Halte und der Grundsteig des alten entfallen. */
export function setzeHalt(v: Roh, schluessel: string, halt: Haltwahl): Roh {
  return aendere(v, schluessel, (zeilen) =>
    zeilen.map((z) => {
      if (!istHalt(z)) return z;
      const { stops: _halte, basePlatform: _steig, ...rest } = z;
      return { ...rest, stopRef: halt.ref, ...genau(halt) };
    }),
  );
}

/** Setzt Felder an allen Zeilen eines Halts (An- und Ab-Zeile tragen dasselbe); `undefined` entfernt das Feld. */
function setzeAmHalt(v: Roh, schluessel: string, felder: (erste: Zeile) => Record<string, unknown>): Roh {
  return aendere(v, schluessel, (zeilen) => {
    if (!istHalt(zeilen[0]!)) return zeilen;
    const neu = felder(zeilen[0]!);
    return zeilen.map((z) => {
      const ergebnis: Zeile = { ...z };
      for (const [feld, wert] of Object.entries(neu)) {
        if (wert === undefined) delete ergebnis[feld];
        else ergebnis[feld] = wert;
      }
      return ergebnis;
    });
  });
}

/** Eigener Name der Zeile in der Tabelle; leer: wieder der Name des Bahnhofs. */
export function setzeZeilenname(v: Roh, schluessel: string, name: string): Roh {
  return setzeAmHalt(v, schluessel, () => ({ label: name === '' ? undefined : mitPfeil(name) }));
}

/** Die Zeile trifft zusätzlich diesen Halt (Bahnhof oder Steig). */
export function fuegeHaltHinzu(v: Roh, schluessel: string, ref: string): Roh {
  return setzeAmHalt(v, schluessel, (erste) => {
    const halte = halteVon(erste);
    return halte.includes(ref) ? {} : { stops: [...halte, ref] };
  });
}

/** Nimmt einen Halt aus der Zeile; der letzte bleibt. War es der Regelhalt, rückt der nächste nach. */
export function entferneHalt(v: Roh, schluessel: string, ref: string): Roh {
  return setzeAmHalt(v, schluessel, (erste) => {
    const halte = halteVon(erste);
    const rest = halte.filter((h) => h !== ref);
    return rest.length === 0 || rest.length === halte.length ? {} : { stops: rest, stopRef: rest[0] };
  });
}

/** Grundsteig der Zeile (stop_id); null: keiner. */
export function setzeGrundsteig(v: Roh, schluessel: string, steig: string | null): Roh {
  return setzeAmHalt(v, schluessel, () => ({ basePlatform: steig ?? undefined }));
}

export function dupliziere(v: Roh, schluessel: string): Roh {
  const ort = finde(v, schluessel);
  if (!ort) return v;
  const stationId = `${text(ort.buendel[ort.index]![0]!.stopRef)}#${neueKennung().slice(0, 8)}`;
  const kopie = ort.buendel[ort.index]!.map((z) => ({ ...z, rowId: neueKennung(), ...(istHalt(z) ? { stationId } : {}) }));
  return mitBuendel(v, ort.abschnitt, [...ort.buendel.slice(0, ort.index + 1), kopie, ...ort.buendel.slice(ort.index + 1)]);
}

export function loesche(v: Roh, schluessel: string): Roh {
  const ort = finde(v, schluessel);
  return ort ? mitBuendel(v, ort.abschnitt, ort.buendel.filter((_, i) => i !== ort.index)) : v;
}

export function loescheMehrere(v: Roh, schluessel: string[]): Roh {
  return schluessel.reduce(loesche, v);
}

/**
 * Verschiebt mehrere Einträge gemeinsam, in ihrer bisherigen Reihenfolge, vor den Eintrag `index` des Zielabschnitts
 * (gezählt, wie er jetzt dasteht; `index` gleich seiner Länge: ans Ende).
 */
export function verschiebeMehrere(v: Roh, schluessel: string[], ziel: { abschnitt: number; index: number }): Roh {
  const alle = sektionen(v);
  if (!alle[ziel.abschnitt]) return v;
  const gewaehlt = new Set(schluessel);
  const bewegtSich = (b: Zeile[]) => gewaehlt.has(text(b[0]!.rowId));
  const gebuendelt = alle.map((a) => buendel(a.rows));
  const bewegt = gebuendelt.flat().filter(bewegtSich);
  if (bewegt.length === 0) return v;
  const stelle = gebuendelt[ziel.abschnitt]!.slice(0, Math.max(0, ziel.index)).filter((b) => !bewegtSich(b)).length;
  return mitAbschnitten(
    v,
    alle.map((a, i) => {
      const rest = gebuendelt[i]!.filter((b) => !bewegtSich(b));
      return { ...a, rows: (i === ziel.abschnitt ? [...rest.slice(0, stelle), ...bewegt, ...rest.slice(stelle)] : rest).flat() };
    }),
  );
}

/** Verschiebt einen Eintrag; `index` zählt im Zielabschnitt ohne den verschobenen Eintrag. */
export function verschiebe(v: Roh, schluessel: string, ziel: { abschnitt: number; index: number }): Roh {
  const ort = finde(v, schluessel);
  if (!ort || !sektionen(v)[ziel.abschnitt]) return v;
  const eintrag = ort.buendel[ort.index]!;
  const ohne = mitBuendel(v, ort.abschnitt, ort.buendel.filter((_, i) => i !== ort.index));
  const b = buendel(sektionen(ohne)[ziel.abschnitt]!.rows);
  const index = Math.max(0, Math.min(ziel.index, b.length));
  return mitBuendel(ohne, ziel.abschnitt, [...b.slice(0, index), eintrag, ...b.slice(index)]);
}

/** Einen Platz nach oben (-1) oder unten (1), am Rand in den Nachbarabschnitt. */
export function verschiebeUm(v: Roh, schluessel: string, richtung: -1 | 1): Roh {
  const ort = finde(v, schluessel);
  if (!ort) return v;
  const ziel = ort.index + richtung;
  if (ziel >= 0 && ziel < ort.buendel.length) return verschiebe(v, schluessel, { abschnitt: ort.abschnitt, index: ziel });
  const nachbar = ort.abschnitt + richtung;
  const alle = sektionen(v);
  if (!alle[nachbar]) return v;
  return verschiebe(v, schluessel, { abschnitt: nachbar, index: richtung === 1 ? 0 : buendel(alle[nachbar].rows).length });
}

// ---- Abschnitte ----

export function fuegeAbschnittEin(v: Roh, name: string): Roh {
  return mitAbschnitten(v, [...sektionen(v), leererAbschnitt(name)]);
}

export function setzeAbschnitt(v: Roh, abschnitt: number, felder: { name?: string; indentationLevel?: number }): Roh {
  const neu = felder.name === undefined ? felder : { ...felder, name: mitPfeil(felder.name) };
  return mitAbschnitten(v, sektionen(v).map((a, i) => (i === abschnitt ? { ...a, ...neu } : a)));
}

export function verschiebeAbschnitt(v: Roh, abschnitt: number, richtung: -1 | 1): Roh {
  const alle = [...sektionen(v)];
  const ziel = abschnitt + richtung;
  if (!alle[abschnitt] || !alle[ziel]) return v;
  [alle[abschnitt], alle[ziel]] = [alle[ziel]!, alle[abschnitt]!];
  return mitAbschnitten(v, alle);
}

/** Teilt einen Abschnitt: Der Eintrag und alle folgenden kommen in einen neuen Abschnitt `name` gleich dahinter. */
export function teileAbschnitt(v: Roh, schluessel: string, name: string): Roh {
  const ort = finde(v, schluessel);
  if (!ort || ort.index === 0) return v;
  const alle = sektionen(v);
  const alt = alle[ort.abschnitt]!;
  const neu = { ...leererAbschnitt(name), indentationLevel: alt.indentationLevel, rows: ort.buendel.slice(ort.index).flat() };
  return mitAbschnitten(v, [...alle.slice(0, ort.abschnitt), { ...alt, rows: ort.buendel.slice(0, ort.index).flat() }, neu, ...alle.slice(ort.abschnitt + 1)]);
}

/** Hängt die Einträge des folgenden Abschnitts an diesen an; der folgende entfällt. */
export function verbindeAbschnitte(v: Roh, abschnitt: number): Roh {
  const alle = sektionen(v);
  const a = alle[abschnitt];
  const b = alle[abschnitt + 1];
  if (!a || !b) return v;
  return mitAbschnitten(v, [...alle.slice(0, abschnitt), { ...a, rows: [...a.rows, ...b.rows] }, ...alle.slice(abschnitt + 2)]);
}

/** Der letzte Abschnitt bleibt immer stehen. */
export function loescheAbschnitt(v: Roh, abschnitt: number): Roh {
  const alle = sektionen(v);
  return alle.length > 1 ? mitAbschnitten(v, alle.filter((_, i) => i !== abschnitt)) : v;
}

// ---- Kopf und Linien ----

export function setzeKopf(v: Roh, felder: { title?: string; direction?: string; identifier?: string }): Roh {
  return mitTimetable(v, Object.fromEntries(Object.entries(felder).map(([k, w]) => [k, k === 'identifier' ? w : mitPfeil(w)])));
}

export interface Zuordnung {
  art?: VorlagenArt;
  verkehrsmittel?: VerkehrsmittelId | '';
  unternehmen?: string;
  linienFarbe?: string | null;
  linienTextfarbe?: string | null;
  linie?: string;
}

/** Wozu die Vorlage gehört. Nur genannte Felder ändern sich; ein leerer Wert entfernt das Feld. */
export function setzeZuordnung(v: Roh, z: Zuordnung): Roh {
  const felder: Record<string, unknown> = {};
  for (const [feld, wert] of Object.entries(z)) felder[feld] = wert ?? '';
  // Gesamttabellen haben keinen eigenen Linienschlüssel, Linientabellen keine Liste beteiligter Linien.
  if (z.art === 'linie') felder.linien = '';
  if (z.art === 'familie' || z.art === 'strecke') felder.linie = '';
  return mitKursbuch(v, felder);
}

export function setzeGegenrichtung(v: Roh, id: string | null): Roh {
  // Eine eigens gepflegte Gegenrichtung und die abgeleitete schließen sich aus.
  return mitKursbuch(v, id ? { gegenrichtungId: id, beideRichtungen: undefined, gegenTitel: '', gegenRichtung: '' } : { gegenrichtungId: '' });
}

/** Die Tabelle gilt für beide Richtungen (die Gegenrichtung entsteht aus ihr) oder nur für diese. */
export function setzeBeideRichtungen(v: Roh, an: boolean): Roh {
  return mitKursbuch(v, an ? { beideRichtungen: true, gegenrichtungId: '' } : { beideRichtungen: undefined, gegenTitel: '', gegenRichtung: '' });
}

/** Titel und Zielangabe der abgeleiteten Gegenrichtung; der leere Text überlässt sie dem Titel. */
export function setzeGegenKopf(v: Roh, felder: { gegenTitel?: string; gegenRichtung?: string }): Roh {
  return mitKursbuch(v, felder);
}

export function setzeOrdner(v: Roh, ordner: string): Roh {
  return mitKursbuch(v, { ordner: ordner.trim() });
}

/**
 * Bestimmte Linien: ihre Routen, dazu die Namen als Rückfall für einen anderen Fahrplanstand.
 * `bekannt` = die bisher gewählten Linien, die der Fahrplan kennt. Mit dieser Angabe bleiben Routen und Namen
 * stehen, die zu keiner davon gehören: Linien, die der Fahrplan gerade nicht kennt, gehen so nicht verloren.
 */
export function setzeLinien(v: Roh, linien: EditorLinie[], bekannt?: EditorLinie[]): Roh {
  let routen = linien.flatMap((l) => l.routeIds);
  let namen = linien.map((l) => l.name);
  if (bekannt) {
    const alt = linienwahl(v);
    const bekannteRouten = new Set(bekannt.flatMap((l) => l.routeIds));
    const bekannteNamen = new Set(bekannt.map((l) => l.name));
    routen = [...routen, ...alt.routeIds.filter((r) => !bekannteRouten.has(r))];
    namen = [...namen, ...alt.filter.primary.filter((n) => !bekannteNamen.has(n))];
  }
  const k: Record<string, unknown> = { ...kursbuch(v), routeIds: [...new Set(routen)] };
  // Selbst gewählte Signets: Mit einer abgewählten Linie geht auch ihr Signet.
  const signete = signetwahl(v);
  if (signete && bekannt) {
    const entfernt = bekannt.filter((b) => !linien.some((l) => gleicheLinie(l, b)));
    k.signete = signete.filter((s) => !entfernt.some((l) => gleicheLinie(l, s)));
  }
  // Die Angabe „nur wo schneller“ hängt an den Routen: Mit der Linie geht auch sie.
  const schneller = liste(k.nurSchneller).filter((r) => routen.includes(r));
  if (schneller.length > 0) k.nurSchneller = schneller;
  else delete k.nurSchneller;
  return { ...mitTimetable(v, { lineFilterMode: 'positive', linePrimaryText: [...new Set(namen)].join(', ') }), kursbuch: k };
}

/** Dieselbe Linie: Name, Verkehrsmittel und Unternehmen stimmen überein. */
export const gleicheLinie = (a: SignetWahl, b: SignetWahl): boolean => a.name === b.name && a.verkehrsmittel === b.verkehrsmittel && a.unternehmen === b.unternehmen;

/** Die selbst gewählten Signets der Tabelle in ihrer Reihenfolge; null = sie ergeben sich aus den Linien. */
export function signetwahl(v: Roh): SignetWahl[] | null {
  const s = kursbuch(v).signete;
  if (!Array.isArray(s)) return null;
  return s
    .filter((x): x is Record<string, unknown> => istObjekt(x) && typeof x.name === 'string' && typeof x.verkehrsmittel === 'string')
    .map((x) => ({ name: x.name as string, verkehrsmittel: x.verkehrsmittel as VerkehrsmittelId, unternehmen: text(x.unternehmen), ...(x.haupt === true ? { haupt: true as const } : {}) }));
}

/** `null` gibt die Wahl an die Tabelle zurück. */
export function setzeSignete(v: Roh, signete: SignetWahl[] | null): Roh {
  const k: Record<string, unknown> = { ...kursbuch(v) };
  if (signete) k.signete = signete.map((s) => ({ name: s.name, verkehrsmittel: s.verkehrsmittel, unternehmen: s.unternehmen, ...(s.haupt ? { haupt: true as const } : {}) }));
  else delete k.signete;
  return { ...v, kursbuch: k };
}

/** Routen, deren Fahrten nur dort stehen, wo sie die schnellste Verbindung sind. */
export function nurSchnellerRouten(v: Roh): string[] {
  return liste(kursbuch(v).nurSchneller);
}

/** Ist diese Linie nur dort zu zeigen, wo sie die schnellste Verbindung ist? */
export function istNurSchneller(v: Roh, l: EditorLinie): boolean {
  const routen = new Set(nurSchnellerRouten(v));
  return l.routeIds.length > 0 && l.routeIds.every((r) => routen.has(r));
}

export function setzeNurSchneller(v: Roh, l: EditorLinie, an: boolean): Roh {
  const ohne = nurSchnellerRouten(v).filter((r) => !l.routeIds.includes(r));
  const k: Record<string, unknown> = { ...kursbuch(v) };
  const neu = an ? [...ohne, ...l.routeIds] : ohne;
  if (neu.length > 0) k.nurSchneller = neu;
  else delete k.nurSchneller;
  return { ...v, kursbuch: k };
}

/** Toleranz in Minuten, siehe `KursbuchZusatz.schnellerToleranz`. */
export function schnellerToleranz(v: Roh): number {
  const t = kursbuch(v).schnellerToleranz;
  return typeof t === 'number' && Number.isFinite(t) ? t : SCHNELLER_TOLERANZ_VORGABE;
}

export function setzeSchnellerToleranz(v: Roh, minuten: number): Roh {
  return { ...v, kursbuch: { ...kursbuch(v), schnellerToleranz: Math.min(120, Math.max(0, Math.round(minuten))) } };
}

/** Filter nach Liniennamen; die Routenliste entfällt, weil sie sonst Vorrang hätte. */
export function setzeFilter(v: Roh, f: Linienwahl['filter']): Roh {
  const k: Record<string, unknown> = { ...kursbuch(v) };
  delete k.routeIds;
  delete k.nurSchneller;
  if (f.arten.length > 0) k.filterVerkehrsmittel = geordnet(f.arten);
  else delete k.filterVerkehrsmittel;
  return {
    ...mitTimetable(v, {
      lineFilterMode: f.mode,
      linePrimaryText: f.primary.join(', '),
      lineHardExcludeText: f.exclude.join(', '),
      includedRouteTypes: [],
    }),
    kursbuch: k,
  };
}

export function setzeGanzeRoute(v: Roh, an: boolean): Roh {
  return mitTimetable(v, { includeFullRoute: an });
}

/** Taktverkehr zusammenfassen, siehe `KursbuchZusatz.takt`. */
export function setzeTakt(v: Roh, an: boolean): Roh {
  const k: Record<string, unknown> = { ...kursbuch(v) };
  if (an) k.takt = true;
  else delete k.takt;
  return { ...v, kursbuch: k };
}

/** Flügelungen vermuten, siehe `KursbuchZusatz.fluegel`. */
export function setzeFluegel(v: Roh, an: boolean): Roh {
  const k: Record<string, unknown> = { ...kursbuch(v) };
  if (an) k.fluegel = true;
  else delete k.fluegel;
  return { ...v, kursbuch: k };
}

/** Zeile „Zugnummer“, siehe `KursbuchZusatz.zugnummern`; null überlässt es dem Verkehrsmittel. */
export function setzeZugnummern(v: Roh, an: boolean | null): Roh {
  const k: Record<string, unknown> = { ...kursbuch(v) };
  if (an === null) delete k.zugnummern;
  else k.zugnummern = an;
  return { ...v, kursbuch: k };
}

/** Zeile „Gattung“, siehe `KursbuchZusatz.gattungen`; null zeigt sie nur in Tabellen mit Fernverkehr. */
export function setzeGattungen(v: Roh, an: boolean | null): Roh {
  const k: Record<string, unknown> = { ...kursbuch(v) };
  if (an === null) delete k.gattungen;
  else k.gattungen = an;
  return { ...v, kursbuch: k };
}

/** Führende Nullen der Zugnummern, siehe `KursbuchZusatz.zugnummernMitNullen`. */
export function setzeOhneNullen(v: Roh, ohne: boolean): Roh {
  const k: Record<string, unknown> = { ...kursbuch(v) };
  if (ohne) delete k.zugnummernMitNullen;
  else k.zugnummernMitNullen = true;
  return { ...v, kursbuch: k };
}

/** Ringlinie, siehe `KursbuchZusatz.ring`. */
export function setzeRing(v: Roh, an: boolean): Roh {
  const k: Record<string, unknown> = { ...kursbuch(v) };
  if (an) k.ring = true;
  else delete k.ring;
  return { ...v, kursbuch: k };
}

// ---- Gegenrichtung ----

/**
 * Ausgangspunkt für die Gegenrichtung: Abschnitte und Einträge in umgekehrter Reihenfolge, Ankunft und Abfahrt
 * getauscht, Trennlinien zwischen denselben Nachbarn. `name` liefert den Namen eines Halts für Titel und Richtung.
 */
export function gegenrichtung(v: Roh, ausgangId: string, name: (stopRef: string) => string): Roh {
  const neueZeile = new Map<string, string>();
  const neu = [...sektionen(v)].reverse().map((a) => ({
    ...a,
    id: neueKennung(),
    rows: kehreUm(buendel(a.rows)).flat().map((z): Zeile => {
      const rowId = neueKennung();
      neueZeile.set(text(z.rowId), rowId);
      return { ...z, rowId };
    }),
  }));
  const halte = neu.flatMap((a) => a.rows.filter(istHalt));
  const erster = halte[0] ? name(text(halte[0].stopRef)) : '';
  const letzter = halte.length > 0 ? name(text(halte[halte.length - 1]!.stopRef)) : '';
  const k: Record<string, unknown> = { ...kursbuch(v), gegenrichtungId: ausgangId };
  delete k.bearbeitet;
  // Anschlüsse gespiegelt: Wer in der einen Richtung weiterfährt, kommt in der anderen von dort an.
  const leisten = anschluesse(v).map((a): Anschlussleiste => ({
    ...a, id: neueKennung(), bezug: neueZeile.get(a.bezug) ?? a.bezug, richtung: a.richtung === 'von' ? 'nach' : 'von', halte: [...a.halte].reverse(),
  }));
  if (leisten.length > 0) k.anschluesse = leisten;
  return {
    ...mitTimetable(mitAbschnitten(v, neu), { id: '', title: erster && letzter ? `${erster} – ${letzter}` : text(timetable(v).title), direction: letzter }),
    kursbuch: k,
  };
}

// ---- Anschlussleisten ----

const istLeiste = (x: unknown): x is Record<string, unknown> => istObjekt(x) && typeof x.id === 'string' && Array.isArray(x.halte);
const haltDerLeiste = (h: unknown): AnschlussHalt => {
  const o = istObjekt(h) ? h : {};
  const stationen = liste(o.stops);
  return { stopRef: text(o.stopRef), ...(text(o.label) ? { label: text(o.label) } : {}), ...(stationen.length > 0 ? { stops: stationen } : {}) };
};

/** Die Anschlussleisten der Vorlage in ihrer Reihenfolge. */
export function anschluesse(v: Roh): Anschlussleiste[] {
  const a = kursbuch(v).anschluesse;
  if (!Array.isArray(a)) return [];
  return a.filter(istLeiste).map((x) => ({
    id: text(x.id),
    bezug: text(x.bezug),
    richtung: x.richtung === 'von' ? 'von' : 'nach',
    lineFilterMode: x.lineFilterMode === 'negative' ? 'negative' : 'positive',
    linePrimaryText: text(x.linePrimaryText),
    lineHardExcludeText: text(x.lineHardExcludeText),
    verkehrsmittel: Array.isArray(x.verkehrsmittel) ? geordnet(x.verkehrsmittel) : [],
    ...(Array.isArray(x.routeIds) ? { routeIds: liste(x.routeIds) } : {}),
    ...(istObjekt(x.umstieg) && text(x.umstieg.stopRef) ? { umstieg: haltDerLeiste(x.umstieg) } : {}),
    ...(typeof x.uebergang === 'number' ? { uebergang: x.uebergang } : {}),
    halte: (x.halte as unknown[]).map(haltDerLeiste).filter((h) => h.stopRef !== ''),
  }));
}

const mitAnschluessen = (v: Roh, neu: Anschlussleiste[]): Roh => mitKursbuch(v, { anschluesse: neu.length > 0 ? neu : undefined });

/** Neue Leiste an der Zeile `bezug` (Schlüssel eines Halteintrags): noch ohne Halte, mit leerem Linienfilter. */
export function fuegeAnschlussEin(v: Roh, bezug: string, richtung: 'von' | 'nach'): Roh {
  const neu: Anschlussleiste = { id: neueKennung(), bezug, richtung, lineFilterMode: 'positive', linePrimaryText: '', lineHardExcludeText: '', verkehrsmittel: [], routeIds: [], halte: [] };
  return mitAnschluessen(v, [...anschluesse(v), neu]);
}

/** Setzt Felder einer Leiste; `undefined` entfernt ein wahlfreies Feld (`routeIds`, `umstieg`, `uebergang`). */
export function setzeAnschluss(v: Roh, id: string, felder: Partial<Omit<Anschlussleiste, 'id'>>): Roh {
  return mitAnschluessen(
    v,
    anschluesse(v).map((a) => {
      if (a.id !== id) return a;
      const neu: Record<string, unknown> = { ...a, ...felder };
      for (const feld of Object.keys(neu)) if (neu[feld] === undefined) delete neu[feld];
      return neu as unknown as Anschlussleiste;
    }),
  );
}

export function loescheAnschluss(v: Roh, id: string): Roh {
  return mitAnschluessen(v, anschluesse(v).filter((a) => a.id !== id));
}

export function verschiebeAnschluss(v: Roh, id: string, richtung: -1 | 1): Roh {
  const alle = anschluesse(v);
  const i = alle.findIndex((a) => a.id === id);
  const j = i + richtung;
  if (i < 0 || j < 0 || j >= alle.length) return v;
  [alle[i], alle[j]] = [alle[j]!, alle[i]!];
  return mitAnschluessen(v, alle);
}

/** Leisten, deren Bezugsstation es in der Vorlage nicht (mehr) gibt: Sie bleiben stehen, zeigen aber nichts. */
export function anschluesseOhneBezug(v: Roh): string[] {
  const zeilen = new Set(haltzeilen(v).map((z) => z.rowId));
  return anschluesse(v).filter((a) => !zeilen.has(a.bezug)).map((a) => a.id);
}
