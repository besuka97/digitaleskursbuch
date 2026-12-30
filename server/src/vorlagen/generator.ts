import type { ErzeugeAuftrag, ErzeugeErgebnis } from '@kursbuch/shared';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { abgeleiteteGegenrichtung, taktUeblich, type ExportRowStation, type VerkehrsmittelId, type VorlagenDatei } from '@kursbuch/shared';
import type { Db } from '../gtfs/db.js';
import { ordneZu, type HaltDerFahrt } from '../tabelle/zuordnung.js';
import { erzeugeGesamtvorlagen } from './gesamt.js';
import { istBearbeitet } from './datei.js';
import { REGELHALT_FERNVERKEHR, zaehleLangeHalte } from './standzeiten.js';

/**
 * Vereinigt die Laufwege einer Linie und Richtung zu einer Zeilenfolge.
 * Grundlage ist der Laufweg mit den meisten Bahnhöfen; Halte anderer Laufwege
 * werden hinter ihrem Vorgänger einsortiert. Einfaches Verfahren für Testmaterial.
 */
export function vereinigeLaufwege(wege: { bahnhoefe: string[]; fahrten: number }[]): string[] {
  if (wege.length === 0) return [];
  const sortiert = [...wege].sort((a, b) => b.bahnhoefe.length - a.bahnhoefe.length || b.fahrten - a.fahrten);
  // Längere Laufwege zuerst: Ein Laufweg, der einen kürzeren ganz enthält, legt dessen Halte schon an die
  // richtige Stelle; umgekehrt entstünden Halte doppelt (Zulauf, der mal früher, mal später einmündet).
  const rest = sortiert.slice(1);
  // Ein Halt darf mehrfach vorkommen (Schleifen), deshalb wird in Reihenfolge zugeordnet statt nach Namen.
  const folge = [...sortiert[0].bahnhoefe];
  for (const weg of rest) {
    const stelleVon = lageInFolge(weg.bahnhoefe, folge);
    let versatz = 0;
    let davor = -1;
    weg.bahnhoefe.forEach((b, i) => {
      if (stelleVon[i] >= 0) {
        davor = stelleVon[i] + versatz;
        return;
      }
      let stelle = davor + 1;
      if (davor < 0) {
        const naechster = stelleVon.findIndex((s, k) => k > i && s >= 0);
        stelle = naechster < 0 ? folge.length : stelleVon[naechster] + versatz;
      }
      folge.splice(stelle, 0, b);
      versatz++;
      davor = stelle;
    });
  }
  return folge;
}

/** Je Bahnhof eines Laufwegs seine Zeile in der Folge (in Reihenfolge, meiste Treffer), sonst -1. */
export function lageInFolge(bahnhoefe: string[], folge: string[]): number[] {
  return ordneZu(
    bahnhoefe.map((b) => ({ treffer: (h: HaltDerFahrt) => h.bahnhofId === b })),
    folge.map((b) => ({ stopId: b, bahnhofId: b, an: null, ab: null })),
  );
}

export interface LaufwegDaten {
  bahnhoefe: string[];
  fahrten: number;
  /** Je Bahnhof: Fahrten mit längerer Standzeit (fehlt bei Datenbanken aus älteren Importen). */
  langeHalte?: number[];
  /** Teil für Fahrgäste als [von, bis] in `bahnhoefe`; davor und danach Betriebsfahrt. Fehlt: der ganze Laufweg. */
  fahrgast?: [number, number];
  /** Je Bahnhof der meistgenutzte Halt (stop_id, Steig). Fehlt bei älteren Importen. */
  steige?: (string | null)[];
}

export interface ZeilenGliederung {
  bahnhof: string;
  /** Eigene Ankunfts- und Abfahrtszeile. */
  getrennt: boolean;
  /** Trennlinie unter diesem Bahnhof. */
  trennlinie: boolean;
}

/** Ab diesem Anteil der durchfahrenden Fahrten mit längerer Standzeit wird ein Bahnhof in An/Ab geteilt. */
const ANTEIL_AUFENTHALT = 0.3;
/** Ab diesem Anteil aller Fahrten, die an einem Bahnhof enden oder beginnen, steht dort eine Trennlinie. */
const ANTEIL_ENDPUNKT = 0.15;

/**
 * Gliedert die Zeilen einer erzeugten Vorlage.
 * - An/Ab: wo ein spürbarer Teil der Fahrten länger steht (Knoten, Anschlüsse).
 * - Trennlinie: wo viele Fahrten enden oder beginnen (Teilstrecken) und hinter einem
 *   eingeschobenen Abzweig, d. h. wo keine Fahrt von einer Zeile direkt zur nächsten fährt.
 *   Nicht unter und nicht über einem Bahnhof mit An/Ab: Dort steht zwischen den beiden Zeilen schon eine.
 */
export function gliedereZeilen(folge: string[], wege: LaufwegDaten[]): ZeilenGliederung[] {
  const gesamt = wege.reduce((s, w) => s + w.fahrten, 0);
  // Gezählt wird je Zeile, nicht je Bahnhof: bei Schleifen steht ein Bahnhof mehrfach in der Folge.
  const null0 = () => folge.map(() => 0);
  const enden = null0();
  const beginnen = null0();
  const durch = null0();
  const lang = null0();
  const direkt = new Set<number>(); // Zeile i, von der eine Fahrt direkt zur Zeile i + 1 fährt
  const lagen: number[][] = [];
  for (const w of wege) {
    const lage = lageInFolge(w.bahnhoefe, folge);
    const treffer = lage.filter((l) => l >= 0);
    if (treffer.length === 0) continue;
    lagen.push(treffer);
    beginnen[treffer[0]] += w.fahrten;
    enden[treffer[treffer.length - 1]] += w.fahrten;
    lage.forEach((l, i) => {
      if (l < 0) return;
      if (i > 0 && lage[i - 1] === l - 1) direkt.add(l - 1);
      if (i > 0 && i < lage.length - 1) {
        durch[l] += w.fahrten;
        lang[l] += w.langeHalte?.[i] ?? 0;
      }
    });
  }
  const istGetrennt = (i: number) => i > 0 && i < folge.length - 1 && durch[i] > 0 && lang[i] / durch[i] >= ANTEIL_AUFENTHALT;
  return folge.map((bahnhof, i) => {
    const letzte = i === folge.length - 1;
    const getrennt = istGetrennt(i);
    const teilstrecke = enden[i] >= ANTEIL_ENDPUNKT * gesamt || (!letzte && beginnen[i + 1] >= ANTEIL_ENDPUNKT * gesamt);
    // Abzweig endet: Zeile i wird verlassen, Zeile i + 1 wird erreicht, aber keine Fahrt bedient beide.
    const abzweigEndet =
      !letzte &&
      !direkt.has(i) &&
      lagen.some((l) => l.includes(i) && l[l.length - 1] !== i) &&
      lagen.some((l) => l.includes(i + 1) && l[0] !== i + 1) &&
      !lagen.some((l) => l.includes(i) && l.includes(i + 1));
    // Ankunft und Abfahrt in zwei Zeilen trennt die Tabelle schon mit einer Linie: Eine zweite darunter oder
    // unmittelbar darüber wäre zu viel.
    const anAnAb = getrennt || istGetrennt(i + 1);
    return { bahnhof, getrennt, trennlinie: !letzte && !anAnAb && gesamt > 0 && (teilstrecke || abzweigEndet) };
  });
}

/** Ein Ast zählt ab diesem Anteil aller Fahrten zum Titel. */
const ANTEIL_AST = 0.05;
/** So viele Äste nennt der Titel höchstens je Seite. */
const AESTE_JE_SEITE = 3;

/**
 * Wichtige Äste für den Titel: die äußeren Anfangs- und Endbahnhöfe der Laufwege, nach Fahrtenzahl.
 * Außen heißt: Kein Laufweg fährt dort durch. Endpunkte von Kurzfahrten unterwegs (z. B. Söllingen
 * auf dem Weg nach Pforzheim) zählen deshalb nicht, Abzweige wie Wörth und Germersheim schon.
 */
export function aeste(wege: LaufwegDaten[]): { anfaenge: string[]; enden: string[] } {
  const nichtAnfang = new Set<string>();
  const nichtEnde = new Set<string>();
  let gesamt = 0;
  for (const w of wege) {
    gesamt += w.fahrten;
    w.bahnhoefe.forEach((b, i) => {
      if (i > 0 && b !== w.bahnhoefe[0]) nichtAnfang.add(b);
      if (i < w.bahnhoefe.length - 1 && b !== w.bahnhoefe[w.bahnhoefe.length - 1]) nichtEnde.add(b);
    });
  }
  const wichtige = (rand: (w: LaufwegDaten) => string, innen: Set<string>): string[] => {
    const fahrten = new Map<string, number>();
    for (const w of wege) {
      const b = rand(w);
      if (b !== undefined && !innen.has(b)) fahrten.set(b, (fahrten.get(b) ?? 0) + w.fahrten);
    }
    const sortiert = [...fahrten].sort((a, b) => b[1] - a[1]);
    const ab = sortiert.filter(([, n]) => n >= ANTEIL_AST * gesamt);
    return (ab.length > 0 ? ab : sortiert.slice(0, 1)).slice(0, AESTE_JE_SEITE).map(([b]) => b);
  };
  return {
    anfaenge: wichtige((w) => w.bahnhoefe[0], nichtAnfang),
    enden: wichtige((w) => w.bahnhoefe[w.bahnhoefe.length - 1], nichtEnde),
  };
}

/** Titel und Ziel einer erzeugten Vorlage: wichtige Äste, mehrere mit „/“ getrennt; ohne äußere Enden (Ring) erste und letzte Zeile. */
export function titelAus(folge: string[], wege: LaufwegDaten[], name: (bahnhof: string) => string): { titel: string; ziel: string } {
  // Der Titel nennt, wohin Fahrgäste kommen: Betriebsfahrt-Stücke (etwa zum Betriebshof) zählen nicht als Ast.
  const a = aeste(wege.map((w) => (w.fahrgast ? { ...w, bahnhoefe: w.bahnhoefe.slice(w.fahrgast[0], w.fahrgast[1] + 1) } : w)));
  const text = (bahnhoefe: string[], ersatz: string) => [...new Set((bahnhoefe.length > 0 ? bahnhoefe : [ersatz]).map(name))].join(' / ');
  const ziel = text(a.enden, folge[folge.length - 1]);
  return { titel: `${text(a.anfaenge, folge[0])} → ${ziel}`, ziel };
}

export function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/** Haltzeilen einer erzeugten Vorlage aus der Bahnhofsfolge: An/Ab-Teilung und Trennlinien nach `gliedereZeilen`. */
export function zeilenAus(folge: string[], wege: LaufwegDaten[]): ExportRowStation[] {
  // Kommt ein Bahnhof mehrmals in der Folge vor (zwei Steige nacheinander, Schleife), bekommen seine Zeilen als
  // Grundsteig den, den die meisten Fahrten dort nutzen: Wer nur an einem der Steige hält, landet in dessen Zeile,
  // und wer ausnahmsweise einen anderen nutzt, bleibt in der Tabelle (der Steig steht dann an der Zeit).
  const anzahl = new Map<string, number>();
  for (const b of folge) anzahl.set(b, (anzahl.get(b) ?? 0) + 1);
  const stimmen = folge.map(() => new Map<string, number>());
  for (const w of wege) {
    if (!w.steige) continue;
    lageInFolge(w.bahnhoefe, folge).forEach((l, i) => {
      const steig = w.steige![i];
      if (l >= 0 && steig) stimmen[l].set(steig, (stimmen[l].get(steig) ?? 0) + w.fahrten);
    });
  }
  const grundsteig = folge.map((b, i) =>
    anzahl.get(b) === 1 ? undefined : [...stimmen[i]].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))[0]?.[0],
  );
  // Folgt ein Halt unmittelbar auf sich selbst, braucht die Wiederholung eine eigene stationId:
  // Zeilen gleicher stationId hintereinander gelten als An- und Ab-Zeile eines Halts.
  let wiederholung = 1;
  return gliedereZeilen(folge, wege).flatMap((z, i): ExportRowStation[] => {
    wiederholung = i > 0 && folge[i - 1] === z.bahnhof ? wiederholung + 1 : 1;
    const stationId = wiederholung > 1 ? `${z.bahnhof}#${wiederholung}` : z.bahnhof;
    // Ein Bahnhof ohne eigene Steige ist selbst der Halt: kein Grundsteig nötig.
    const basis = grundsteig[i] && grundsteig[i] !== z.bahnhof ? { basePlatform: grundsteig[i] } : {};
    const zeile = { kind: 'station' as const, stationId, stopRef: z.bahnhof, inSortingArea: true, ...basis };
    const linie = z.trennlinie ? { separatorAfter: true } : {};
    if (!z.getrennt) return [{ ...zeile, rowId: `z${i + 1}`, stationRowMode: 'BOTH', ...linie }];
    return [
      { ...zeile, rowId: `z${i + 1}an`, stationRowMode: 'ARRIVAL' },
      { ...zeile, rowId: `z${i + 1}ab`, stationRowMode: 'DEPARTURE', ...linie },
    ];
  });
}

/**
 * Ist die Rückrichtung das Spiegelbild der Hinrichtung? Dann hat die aus `hin` abgeleitete Gegenrichtung genau die
 * Zeilen von `rueck`: dieselben Halte in umgekehrter Folge, dieselbe Teilung in Ankunft und Abfahrt, dieselben
 * Steige. Trennlinien und die Kennungen der Zeilen zählen nicht.
 */
export function istSpiegelbild(hin: VorlagenDatei, rueck: VorlagenDatei): boolean {
  const zeilen = (d: VorlagenDatei) =>
    d.timetable.routeSections.flatMap((a) => a.rows).map((z) => (z.kind === 'station' ? `${z.stopRef}|${z.stationRowMode}|${z.basePlatform ?? ''}` : z.kind));
  const a = zeilen(abgeleiteteGegenrichtung(hin, hin.timetable.id));
  const b = zeilen(rueck);
  return a.length === b.length && a.every((z, i) => z === b[i]);
}

/**
 * Macht aus der Vorlage der Hinrichtung eine für beide Richtungen (`kursbuch.beideRichtungen`); die der Rückrichtung
 * entfällt. Titel und Ziel der Rückrichtung bleiben erhalten, wo sie sich nicht schon aus dem Titel ergeben.
 */
export function fuerBeideRichtungen(hin: VorlagenDatei, rueck: VorlagenDatei): VorlagenDatei {
  const abgeleitet = abgeleiteteGegenrichtung(hin, hin.timetable.id).timetable;
  const { gegenrichtungId: _, ...kursbuch } = hin.kursbuch ?? { routeIds: [] };
  return {
    ...hin,
    kursbuch: {
      ...kursbuch,
      beideRichtungen: true,
      ...(rueck.timetable.title !== abgeleitet.title ? { gegenTitel: rueck.timetable.title } : {}),
      ...(rueck.timetable.direction !== abgeleitet.direction ? { gegenRichtung: rueck.timetable.direction } : {}),
    },
  };
}

/** Gilt die Vorlage in dieser Datei für beide Richtungen? Fehlend oder unlesbar gilt als nein. */
function giltFuerBeide(pfad: string): boolean {
  try {
    return (JSON.parse(readFileSync(pfad, 'utf8')) as { kursbuch?: { beideRichtungen?: unknown } } | null)?.kursbuch?.beideRichtungen === true;
  } catch {
    return false;
  }
}

interface LinieZeile {
  linie_id: number;
  verkehrsmittel: VerkehrsmittelId;
  name: string;
  unternehmen: string;
  farbe: string | null;
  textfarbe: string | null;
  erste_route: string;
}

/**
 * Stamm der Kennung einer Linie: `<linie>.<kürzel>`, daraus `<stamm>-h` und `<stamm>-r` für die Richtungen.
 * Der Linienname dient nur der Lesbarkeit. Eindeutig macht den Stamm das Kürzel aus der ersten route_id der
 * Linie, der technischen ID des Feeds. Unternehmen, Verkehrsmittel und Endhalte stehen nicht darin: Sie können
 * sich ändern (andere Einordnung, umbenanntes Unternehmen), ohne dass die Linie eine neue Adresse bekommt.
 * `laenge`: Zeichen des Kürzels; mehr als sechs nur, wenn zwei Linien sonst denselben Stamm bekämen.
 */
export function vorlagenStamm(linienName: string, ersteRoute: string, laenge = 6): string {
  const kuerzel = BigInt(`0x${createHash('sha1').update(ersteRoute).digest('hex')}`).toString(36).slice(0, laenge);
  return `${slug(linienName) || 'linie'}.${kuerzel}`;
}

/** Stamm je Linie der Datenbank, siehe `vorlagenStamm`. */
function staemmeDerLinien(linien: LinieZeile[]): Map<number, string> {
  const vergeben = new Set<string>();
  const staemme = new Map<number, string>();
  for (const linie of linien) {
    // Eine Linie ohne Route gibt es im Normalfall nicht; dann trägt ihre Nummer das Kürzel.
    const quelle = linie.erste_route ?? `linie-${linie.linie_id}`;
    let laenge = 6;
    let stamm = vorlagenStamm(linie.name, quelle, laenge);
    while (vergeben.has(stamm) && laenge < 30) stamm = vorlagenStamm(linie.name, quelle, (laenge += 2));
    vergeben.add(stamm);
    staemme.set(linie.linie_id, stamm);
  }
  return staemme;
}

/**
 * Führt einen Auftrag aus der Verwaltung aus. Ohne Auftrag entstehen nur fehlende Vorlagen. Linienfamilien und
 * Strecken entstehen ohne Auswahl nur, wenn der Auftrag sie verlangt oder es schon welche gibt (`gesamtVorhanden`).
 */
export function erzeugeNachAuftrag(db: Db, ordner: string, auftrag: ErzeugeAuftrag | undefined, o: { gesamtVorhanden: boolean; fortschritt?: (t: string) => void }): ErzeugeErgebnis {
  return erzeugeVorlagen(db, ordner, {
    force: auftrag?.ueberschreiben === true,
    auchBearbeitete: auftrag?.auchBearbeitete === true,
    kennungen: auftrag?.ids ? new Set(auftrag.ids) : undefined,
    nurLinien: !(auftrag?.gesamt === true || o.gesamtVorhanden),
    fortschritt: o.fortschritt,
  });
}

/** Die Dateien, in denen die erzeugten Vorlagen dieser Linien liegen (je Richtung eine), ob es sie gibt oder nicht. */
export function vorlagenDateien(db: Db, ordner: string, linien: ReadonlySet<number>): string[] {
  const alle = db
    .prepare('SELECT l.*, (SELECT min(route_id) FROM routes r WHERE r.linie_id = l.linie_id) AS erste_route FROM linien l ORDER BY erste_route')
    .all() as LinieZeile[];
  const stammDer = staemmeDerLinien(alle);
  return alle
    .filter((l) => linien.has(l.linie_id))
    .flatMap((l) => ['h', 'r'].map((richtung) => join(ordner, slug(l.unternehmen) || 'unbekannt', `${stammDer.get(l.linie_id)}-${richtung}.json`)));
}

/**
 * Kennungen aller Linienvorlagen, die der Generator aus dieser Datenbank anlegen würde. Eine erzeugte Vorlage, die
 * hier fehlt, ist verwaist: Ihre Linie gibt es in den Fahrplandaten nicht mehr (oder unter anderer Kennung).
 */
export function erzeugbareKennungen(db: Db): Set<string> {
  const linien = db
    .prepare('SELECT l.*, (SELECT min(route_id) FROM routes r WHERE r.linie_id = l.linie_id) AS erste_route FROM linien l ORDER BY erste_route')
    .all() as LinieZeile[];
  const stammDer = staemmeDerLinien(linien);
  const kennungen = new Set<string>();
  for (const { linie_id, direction_id } of db.prepare('SELECT DISTINCT linie_id, direction_id FROM laufwege').all() as { linie_id: number; direction_id: number }[]) {
    const stamm = stammDer.get(linie_id);
    if (stamm) kennungen.add(`${stamm}-${direction_id === 0 ? 'h' : 'r'}`);
  }
  return kennungen;
}

/**
 * Erzeugt je Linie und Richtung eine Vorlage, dazu die Gesamtvorlagen (Linienfamilien und Strecken). Ist die
 * Rückrichtung das Spiegelbild der Hinrichtung, entsteht nur eine Vorlage, die für beide Richtungen gilt.
 * Bestehende Dateien bleiben ohne `force` unangetastet.
 */
export function erzeugeVorlagen(
  db: Db,
  ordner: string,
  o: {
    force: boolean; fortschritt?: (t: string) => void; /** Keine Gesamtvorlagen (Linienfamilien und Strecken) anlegen. */ nurLinien?: boolean;
    /** Nur die Vorlagen dieser Linien (`linie_id`) anlegen, keine Gesamtvorlagen. */
    linien?: ReadonlySet<number>;
    /** Nur die Vorlagen mit diesen Kennungen anlegen, Linien wie Gesamtvorlagen. */
    kennungen?: ReadonlySet<string>;
    /** Mit `force` auch Vorlagen überschreiben, die in der Verwaltung bearbeitet wurden. */
    auchBearbeitete?: boolean;
    /** Je Richtung eine eigene Vorlage, auch wo die Rückrichtung das Spiegelbild der Hinrichtung ist. */
    getrennt?: boolean;
  },
): ErzeugeErgebnis {
  const linien = db
    .prepare(
      `SELECT l.*, (SELECT min(route_id) FROM routes r WHERE r.linie_id = l.linie_id) AS erste_route
       FROM linien l ORDER BY erste_route`,
    )
    .all() as LinieZeile[];
  const routenVon = db.prepare('SELECT route_id, route_type FROM routes WHERE linie_id = ? ORDER BY route_id');
  const mitFahrgast = (db.prepare("SELECT 1 FROM pragma_table_info('laufwege') WHERE name = 'fahrgast'").get() as unknown) !== undefined;
  const mitAufenthalt = (db.prepare("SELECT 1 FROM pragma_table_info('laufwege') WHERE name = 'lange_halte'").get() as unknown) !== undefined;
  const mitSteigen = (db.prepare("SELECT 1 FROM pragma_table_info('laufwege') WHERE name = 'steige'").get() as unknown) !== undefined;
  const wegeVon = db.prepare(
    `SELECT laufweg_id, direction_id, bahnhoefe, fahrten, ${mitAufenthalt ? 'lange_halte' : 'NULL AS lange_halte'}, ${mitFahrgast ? 'fahrgast' : 'NULL AS fahrgast'}, ${mitSteigen ? 'steige' : 'NULL AS steige'} FROM laufwege WHERE linie_id = ? ORDER BY laufweg_id`,
  );
  const bahnhofName = db.prepare('SELECT name FROM bahnhoefe WHERE bahnhof_id = ?').pluck();

  const stammDer = staemmeDerLinien(linien);
  const stammVon = new Map<number, string>();
  let geschrieben = 0;
  let uebersprungen = 0;
  /** Davon mit force verschont, weil in der Verwaltung bearbeitet. */
  let bearbeitet = 0;
  /** Verlangte Kennungen, die es in den Fahrplandaten gibt. */
  const gesehen = new Set<string>();

  // Gesamtvorlagen brauchen die Stämme aller befahrenen Linien; ohne sie genügt der Blick auf die gewählten.
  const nurGewaehlteLinien = o.kennungen !== undefined && ![...o.kennungen].some((id) => /^(familie|strecke)\./.test(id));
  for (const linie of linien) {
    // Erst hier auswählen: Die Kürzel oben hängen von allen Linien ab.
    if (o.linien && !o.linien.has(linie.linie_id)) continue;
    const unternehmenSlug = slug(linie.unternehmen) || 'unbekannt';
    // Nur gewählte Linienvorlagen: Die Laufwege der übrigen Linien braucht es dann nicht.
    if (nurGewaehlteLinien && !o.kennungen!.has(`${stammDer.get(linie.linie_id)}-h`) && !o.kennungen!.has(`${stammDer.get(linie.linie_id)}-r`)) continue;
    const wege = wegeVon.all(linie.linie_id) as { laufweg_id: number; direction_id: number; bahnhoefe: string; fahrten: number; lange_halte: string | null; fahrgast: string | null; steige: string | null }[];
    // Fernverkehr: Zwei Minuten Halt sind dort die Regel und noch kein Grund für eine Ankunfts- und Abfahrtszeile.
    const stamm = stammDer.get(linie.linie_id)!;
    if (wege.length > 0) stammVon.set(linie.linie_id, stamm);
    const richtungen = [...new Set(wege.map((w) => w.direction_id))].sort();
    const idVon = (richtung: number) => `${stamm}-${richtung === 0 ? 'h' : 'r'}`;
    if (o.kennungen && !richtungen.some((r) => o.kennungen!.has(idVon(r)))) continue;
    const routen = routenVon.all(linie.linie_id) as { route_id: string; route_type: number }[];
    const laenger = linie.verkehrsmittel === 'fernverkehr' && mitAufenthalt ? zaehleLangeHalte(db, linie.linie_id, REGELHALT_FERNVERKEHR) : null;

    const unterordner = join(ordner, unternehmenSlug);
    const name = (b: string) => (bahnhofName.get(b) as string | undefined) || 'Halt ohne Namen';
    const neu: { richtung: number; pfad: string; datei: VorlagenDatei }[] = [];
    for (const richtung of richtungen) {
      const wegeDerRichtung: LaufwegDaten[] = wege
        .filter((w) => w.direction_id === richtung)
        .map((w) => ({
          bahnhoefe: JSON.parse(w.bahnhoefe) as string[],
          fahrten: w.fahrten,
          langeHalte: laenger?.get(w.laufweg_id) ?? (w.lange_halte ? (JSON.parse(w.lange_halte) as number[]) : undefined),
          fahrgast: w.fahrgast ? (JSON.parse(w.fahrgast) as [number, number]) : undefined,
          steige: w.steige ? (JSON.parse(w.steige) as (string | null)[]) : undefined,
        }));
      const folge = vereinigeLaufwege(wegeDerRichtung);
      if (folge.length < 2) continue;
      const id = idVon(richtung);
      if (o.kennungen && !o.kennungen.has(id)) continue;
      gesehen.add(id);
      const pfad = join(unterordner, `${id}.json`);
      // Bearbeitete Vorlagen bleiben auch mit force stehen, wenn nicht ausdrücklich anders verlangt.
      if (existsSync(pfad) && (!o.force || (!o.auchBearbeitete && istBearbeitet(pfad)))) {
        uebersprungen++;
        if (o.force) bearbeitet++;
        continue;
      }
      // Bleibt die Vorlage der Hinrichtung stehen und gilt sie für beide Richtungen, gibt es die Rückrichtung schon:
      // Sie entsteht aus ihr.
      if (richtung !== 0 && !neu.some((n) => n.richtung === 0) && giltFuerBeide(join(unterordner, `${idVon(0)}.json`))) {
        uebersprungen++;
        continue;
      }
      const zeilen = zeilenAus(folge, wegeDerRichtung);
      const gegen = richtungen.find((r) => r !== richtung);
      const titel = titelAus(folge, wegeDerRichtung, name);
      const datei: VorlagenDatei = {
        schemaVersion: 1,
        savedAt: new Date().toISOString(),
        timetable: {
          id,
          identifier: linie.name,
          title: titel.titel,
          direction: titel.ziel,
          lineFilterMode: 'positive',
          linePrimaryText: linie.name,
          lineHardExcludeText: '',
          includedRouteTypes: [...new Set(routen.map((r) => String(r.route_type)))],
          // Durchgebundene Fahrten zeigen auch die Halte, die sie unter anderer Liniennummer bedienen.
          includeFullRoute: true,
          includeTripHeadsignAsTrainName: false,
          routeSections: [{ id: 'hauptstrecke', name: 'Hauptstrecke', indentationLevel: 0, rows: zeilen }],
        },
        kursbuch: {
          verkehrsmittel: linie.verkehrsmittel,
          unternehmen: linie.unternehmen,
          linienFarbe: linie.farbe ?? undefined,
          linienTextfarbe: linie.textfarbe ?? undefined,
          routeIds: routen.map((r) => r.route_id),
          gegenrichtungId: gegen !== undefined ? idVon(gegen) : undefined,
          linie: stamm,
          ...(taktUeblich(linie.verkehrsmittel) ? { takt: true } : {}),
        },
      };
      neu.push({ richtung, pfad, datei });
    }
    // Ist die Rückrichtung das Spiegelbild der Hinrichtung, genügt eine Vorlage für beide: Die Rückrichtung entsteht
    // bei jedem Aufruf aus ihr und muss nicht eigens gepflegt werden.
    const hin = neu.find((n) => n.richtung === 0);
    const rueck = neu.find((n) => n.richtung !== 0);
    if (!o.getrennt && hin && rueck && neu.length === 2 && istSpiegelbild(hin.datei, rueck.datei)) {
      hin.datei = fuerBeideRichtungen(hin.datei, rueck.datei);
      rmSync(rueck.pfad, { force: true });
      neu.splice(neu.indexOf(rueck), 1);
    }
    for (const n of neu) {
      mkdirSync(unterordner, { recursive: true });
      writeFileSync(n.pfad, JSON.stringify(n.datei, null, 1));
      geschrieben++;
      if (geschrieben % 5000 === 0) o.fortschritt?.(`  ${geschrieben} Vorlagen geschrieben`);
    }
  }
  const fehlend = () => (o.kennungen ? { fehlend: [...o.kennungen].filter((id) => !gesehen.has(id)) } : {});
  // Mit Kennungen entstehen Gesamtvorlagen nur, wenn welche verlangt sind: Sie zu berechnen dauert.
  const gesamtVerlangt = o.kennungen ? [...o.kennungen].some((id) => !gesehen.has(id) && /^(familie|strecke)\./.test(id)) : !o.nurLinien;
  if (o.linien || !gesamtVerlangt) return { geschrieben, uebersprungen, bearbeitet, ...fehlend() };
  const gesamt = erzeugeGesamtvorlagen(db, ordner, { ...o, gesehen }, stammVon);
  return { geschrieben: geschrieben + gesamt.geschrieben, uebersprungen: uebersprungen + gesamt.uebersprungen, bearbeitet: bearbeitet + gesamt.bearbeitet, ...fehlend() };
}
