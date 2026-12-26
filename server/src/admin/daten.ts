import { renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { GATTUNGS_VORGABEN, VERKEHRSMITTEL, type AdminDaten, type AdminLinie, type LinienErgebnis, type GattungsProbe, type GattungsProbeZeile, type EigeneLinienfarbe, type GattungsRegel, type Quellenangaben, type SystemStand, type SystemVorgabe, type SystemVorschau, type SystemVorschlag, type VerkehrsmittelId, type VerkehrsmittelErgebnis } from '@kursbuch/shared';
import { GATTUNGEN_DATEI, leseGattungen, pruefeGattungen, regelFinder } from '../gattungen.js';
import { verkehrsmittelVon } from '../gtfs/verkehrsmittel.js';
import { ZeilenFehler } from '../zeilenFehler.js';
import { feedMeta } from '../gtfs/db.js';
import type { Db } from '../gtfs/db.js';
import { korrekturAus, KORREKTUR_DATEI, leseVorgaben, pruefeVorgaben } from '../gtfs/korrekturen.js';
import { trageKorrekturenNach } from '../gtfs/korrekturNachtragen.js';
import { fuehreLinienZusammen, LinienwahlFehlerhaft, stufeLinienUm, sucheLinien } from '../gtfs/linienVonHand.js';
import { EIGENE_FARBEN_DATEI, leseEigeneFarben, leseLinienKuerzel, pruefeEigeneFarben } from '../linienfarben.js';
import { leseQuellen, ordneQuellen, QUELLEN_DATEI } from '../quellen.js';
import { leseSysteme, pruefeSysteme, SYSTEME_DATEI, zuordnungAus } from '../systeme.js';
import { systemVorschlaege, waehleVorschlaege, type VorschlagLinie } from '../systemVorschlaege.js';
import type { VerzeichnisLinie } from '../vorlagen/verzeichnis.js';

/** So viele Vorschläge für Systeme nennt die Verwaltung auf einmal. */
const VORSCHLAG_GRENZE = 200;

/** So viele Linien nennt die Vorschau eines Systems höchstens. */
const VORSCHAU_GRENZE = 200;

/** So viele Routen und Fahrten sieht sich die Probe der Gattungsregeln höchstens an. */
const PROBE_ROUTEN = 50;
const PROBE_FAHRTEN = 5000;

/** Die Eingabe passt nicht; die Meldung geht an die Oberfläche, mit der Stelle der fehlerhaften Zeile (ab 0), wenn es eine gibt. */
export class DatenFehlerhaft extends Error {
  constructor(
    meldung: string,
    public readonly zeile?: number,
  ) {
    super(meldung);
  }
}
/** Während eines Imports bleibt der Bestand unangetastet. */
export class BestandBelegt extends Error {}

/** Liest und schreibt, was die Seite „Daten“ der Verwaltung pflegt: Dateien im Datenordner. */
export interface DatenDienst {
  lies(): AdminDaten;
  /** Wirkt sofort: Die öffentliche Seite liest die Datei bei jedem Aufruf. */
  setzeQuellen(roh: unknown): Quellenangaben;
  setzeLinienfarben(roh: unknown): EigeneLinienfarbe[];
  /** Wirkt sofort: Die Gattung wird beim Rechnen der Tabelle bestimmt, nicht beim Import. */
  setzeGattungen(roh: unknown): GattungsRegel[];
  /** Welche der Regeln (`{ regeln, suche }`) entscheidet über die Fahrten dieser Linie oder Zugnummer? Schreibt nichts. */
  gattungsProbe(roh: unknown): GattungsProbe;
  /** Schreibt die Vorgaben und bringt Linien und Vorlagen des Bestands auf ihren Stand. */
  setzeVerkehrsmittel(roh: unknown): VerkehrsmittelErgebnis;
  /** Linien des Bestands zur Auswahl, nach Name und Unternehmen gesucht. */
  sucheLinien(suche: string): AdminLinie[];
  /** Von Hand, nur für den jetzigen Bestand: `{ linien: [Nummern], verkehrsmittel }`. */
  stufeLinienUm(roh: unknown): LinienErgebnis;
  /** Von Hand, nur für den jetzigen Bestand: `{ bleibt: Nummer, linien: [Nummern] }`; die übrigen gehen in `bleibt` auf. */
  fuehreLinienZusammen(roh: unknown): LinienErgebnis;
  /** Wirkt sofort: Das Verzeichnis ordnet die Linien beim Einlesen zu, nicht beim Import. */
  setzeSysteme(roh: unknown): SystemStand[];
  /** Welche Linien träfe ein System mit dieser Auswahl (`{ auswahl: [...] }`)? Schreibt nichts. */
  systemVorschau(roh: unknown): SystemVorschau;
  /** Gruppen von Linien ohne System, aus den Quellen, die der Bestand hat; höchstens 200. */
  systemVorschlaege(f: { verkehrsmittel?: VerkehrsmittelId; suche?: string }): SystemVorschlag[];
}

interface Lage {
  linieDerRoute: Map<string, number>;
  jeLinie: Map<number, { id: string; name: string }[]>;
}
const lageJeDb = new WeakMap<Db, Lage>();

/**
 * Die Bahnhöfe jeder Linie, für die Vorschläge aus dem Zusammenhang. Einmal je Datenbank gelesen: `linie_bahnhof`
 * ist nach Bahnhof geordnet, je Linie einzeln zu fragen hieße jedes Mal die ganze Tabelle lesen.
 */
function lageDerLinien(db: Db): Lage {
  let lage = lageJeDb.get(db);
  if (lage) return lage;
  lage = { linieDerRoute: new Map(), jeLinie: new Map() };
  try {
    for (const r of db.prepare('SELECT route_id, linie_id FROM routes WHERE linie_id IS NOT NULL').all() as { route_id: string; linie_id: number }[]) {
      lage.linieDerRoute.set(r.route_id, r.linie_id);
    }
    const bahnhof = new Map((db.prepare('SELECT bahnhof_id AS id, name FROM bahnhoefe').all() as { id: string; name: string }[]).map((b) => [b.id, b]));
    for (const z of db.prepare('SELECT linie_id, bahnhof_id FROM linie_bahnhof').all() as { linie_id: number; bahnhof_id: string }[]) {
      const b = bahnhof.get(z.bahnhof_id);
      if (!b) continue;
      const liste = lage.jeLinie.get(z.linie_id);
      if (liste) liste.push(b);
      else lage.jeLinie.set(z.linie_id, [b]);
    }
  } catch {
    // Datenbanken aus älteren Importen kennen die Tabellen nicht: Dann entfallen diese Vorschläge.
  }
  lageJeDb.set(db, lage);
  return lage;
}

export function erstelleDatenDienst(o: {
  daten: string;
  dbPfad: string;
  vorlagenOrdner: string;
  db: () => Db;
  importLaeuft: () => boolean;
  /** Die befahrenen Linien des geltenden Verzeichnisses. */
  linien: () => VerzeichnisLinie[];
  /** Stellt den Server auf den geänderten Bestand um (Verzeichnis, Tabellen, Farben). */
  erneuere: () => void;
}): DatenDienst {
  /** Erst vollständig schreiben, dann ersetzen. */
  const schreibe = (datei: string, inhalt: unknown) => {
    const pfad = join(o.daten, datei);
    writeFileSync(`${pfad}.neu`, `${JSON.stringify(inhalt, null, 2)}\n`);
    renameSync(`${pfad}.neu`, pfad);
  };
  const geprueft = <T>(pruefe: () => T): T => {
    try {
      return pruefe();
    } catch (fehler) {
      throw new DatenFehlerhaft(fehler instanceof Error ? fehler.message : String(fehler), fehler instanceof ZeilenFehler ? fehler.zeile : undefined);
    }
  };
  /** Eine von Hand verdorbene Datei soll die Seite nicht sperren: Sie zeigt dann eine leere Liste. */
  const oderLeer = <T>(lies: () => T[]): T[] => {
    try {
      return lies();
    } catch {
      return [];
    }
  };
  const nummern = (roh: unknown): number[] => {
    if (!Array.isArray(roh) || roh.length === 0 || roh.length > 50 || !roh.every((n) => Number.isInteger(n))) throw new DatenFehlerhaft('Die Auswahl der Linien fehlt oder ist ungültig.');
    return roh as number[];
  };
  /** Ändert Linien des Bestands über eine eigene schreibende Verbindung und stellt den Server danach um. */
  const aendereBestand = (tun: (db: Db) => LinienErgebnis): LinienErgebnis => {
    frei();
    const db = new Database(o.dbPfad, { fileMustExist: true });
    let ergebnis: LinienErgebnis;
    try {
      ergebnis = tun(db);
    } catch (fehler) {
      if (fehler instanceof LinienwahlFehlerhaft) throw new DatenFehlerhaft(fehler.message);
      throw fehler;
    } finally {
      db.close();
    }
    if (ergebnis.linien > 0) o.erneuere();
    return ergebnis;
  };
  const frei = () => {
    if (o.importLaeuft()) throw new BestandBelegt('Gerade läuft ein Import. Bitte danach noch einmal speichern.');
  };

  /** Die Systeme mit der Zahl ihrer Linien im geltenden Verzeichnis. */
  const mitStand = (systeme: SystemVorgabe[]): SystemStand[] => {
    const zahl = new Map<string, number>();
    for (const l of o.linien()) for (const name of l.systeme) zahl.set(name, (zahl.get(name) ?? 0) + 1);
    return systeme.map((s) => ({ ...s, linien: zahl.get(s.name) ?? 0 }));
  };

  /** Warum `systeme.json` nicht lesbar ist; null, wenn sie fehlt oder stimmt. */
  const systemeFehler = (): string | null => {
    try {
      leseSysteme(o.daten);
      return null;
    } catch (fehler) {
      return fehler instanceof Error ? fehler.message : String(fehler);
    }
  };

  return {
    lies: () => ({
      systeme: mitStand(oderLeer(() => leseSysteme(o.daten))),
      ...(systemeFehler() === null ? {} : { systemeFehler: systemeFehler()! }),
      verkehrsmittel: oderLeer(() => leseVorgaben(join(o.daten, KORREKTUR_DATEI))),
      quellen: leseQuellen(o.daten),
      linienfarben: oderLeer(() => leseEigeneFarben(o.daten)),
      gattungen: (() => {
        try {
          return leseGattungen(o.daten);
        } catch {
          return GATTUNGS_VORGABEN;
        }
      })(),
      feeds: feedMeta(o.db()).feeds.map((f) => f.kennung).filter((k): k is string => !!k),
      unternehmen: o.db().prepare("SELECT DISTINCT unternehmen FROM linien WHERE unternehmen IS NOT NULL AND unternehmen <> '' ORDER BY unternehmen").pluck().all() as string[],
    }),

    setzeQuellen: (roh) => {
      const liste = (roh as { quellen?: unknown } | null)?.quellen;
      const angaben = ordneQuellen(roh);
      // Was ordneQuellen stillschweigend wegließe, wäre hier eine verlorene Eingabe.
      if (!Array.isArray(liste) || angaben.quellen.length !== liste.length) {
        throw new DatenFehlerhaft('Jede Quelle braucht einen Herausgeber und eine Lizenz.');
      }
      schreibe(QUELLEN_DATEI, angaben);
      return angaben;
    },

    setzeLinienfarben: (roh) => {
      const linien = geprueft(() => pruefeEigeneFarben(roh));
      frei();
      schreibe(EIGENE_FARBEN_DATEI, { linien });
      o.erneuere();
      return linien;
    },

    setzeGattungen: (roh) => {
      const regeln = geprueft(() => pruefeGattungen(roh));
      frei();
      schreibe(GATTUNGEN_DATEI, { regeln });
      o.erneuere();
      return regeln;
    },

    gattungsProbe: (roh) => {
      const finde = regelFinder(geprueft(() => pruefeGattungen(roh)));
      const suche = String((roh as { suche?: unknown } | null)?.suche ?? '').trim().slice(0, 100);
      if (suche === '') throw new DatenFehlerhaft('Bitte eine Linie oder Zugnummer nennen.');
      const db = o.db();
      interface Fahrt { trip_id: string; zugnummer: string | null; ziel: string | null; route_id: string; linie: string | null; langname: string | null; typ: number; linie_id: number | null; unternehmen: string }
      const SPALTEN = `t.trip_id, t.short_name AS zugnummer, t.headsign AS ziel, r.route_id, r.short_name AS linie, r.long_name AS langname, r.route_type AS typ, r.linie_id, coalesce(a.name, '') AS unternehmen
        FROM trips t JOIN routes r ON r.route_id = t.route_id LEFT JOIN agency a ON a.agency_id = r.agency_id`;
      const routen = db.prepare('SELECT route_id FROM routes WHERE short_name = ? COLLATE NOCASE LIMIT ?').pluck().all(suche, PROBE_ROUTEN + 1) as string[];
      const jeRoute = db.prepare(`SELECT ${SPALTEN} WHERE t.route_id = ? LIMIT ?`);
      const fahrten = db.prepare(`SELECT ${SPALTEN} WHERE t.short_name = ? LIMIT ?`).all(suche, PROBE_FAHRTEN + 1) as Fahrt[];
      let mehr = routen.length > PROBE_ROUTEN;
      for (const route of routen.slice(0, PROBE_ROUTEN)) {
        if (fahrten.length > PROBE_FAHRTEN) break;
        fahrten.push(...(jeRoute.all(route, PROBE_FAHRTEN + 1 - fahrten.length) as Fahrt[]));
      }
      if (fahrten.length > PROBE_FAHRTEN) mehr = true;
      // Wie beim Rechnen der Tabelle: das Verkehrsmittel der Linie, sonst das aus dem Typ des Feeds.
      const sqlLinie = db.prepare('SELECT verkehrsmittel FROM linien WHERE linie_id = ?').pluck();
      const vmDerLinie = new Map<number, VerkehrsmittelId | undefined>();
      const gruppen = new Map<string, GattungsProbeZeile>();
      const gesehen = new Set<string>();
      for (const f of fahrten.slice(0, PROBE_FAHRTEN)) {
        if (gesehen.has(f.trip_id)) continue;
        gesehen.add(f.trip_id);
        if (f.linie_id !== null && !vmDerLinie.has(f.linie_id)) vmDerLinie.set(f.linie_id, sqlLinie.get(f.linie_id) as VerkehrsmittelId | undefined);
        const verkehrsmittel = (f.linie_id !== null ? vmDerLinie.get(f.linie_id) : undefined) ?? verkehrsmittelVon(f.typ, f.linie ?? '');
        const treffer = finde({
          routeId: f.route_id, unternehmen: f.unternehmen, verkehrsmittel, typ: f.typ, linie: f.linie ?? '', langname: f.langname ?? '',
          zugnummer: f.zugnummer || null, ziel: () => f.ziel ?? '',
        });
        const zeile: GattungsProbeZeile = {
          unternehmen: f.unternehmen, linie: f.linie ?? '', verkehrsmittel, regel: treffer?.regel ?? null, gattung: treffer?.name || null,
          fahrten: 1, beispiel: { zugnummer: f.zugnummer || null, ziel: f.ziel ?? '' },
        };
        const schluessel = JSON.stringify([zeile.unternehmen, zeile.linie, zeile.verkehrsmittel, zeile.regel, zeile.gattung]);
        const gruppe = gruppen.get(schluessel);
        if (gruppe) gruppe.fahrten += 1;
        else gruppen.set(schluessel, zeile);
      }
      return { zeilen: [...gruppen.values()].sort((a, b) => b.fahrten - a.fahrten).slice(0, 100), mehr };
    },

    setzeSysteme: (roh) => {
      const systeme = geprueft(() => pruefeSysteme(roh));
      frei();
      // Eine von Hand verdorbene Datei erscheint in der Verwaltung leer: Sie zu überschreiben, löschte die ganze Handpflege.
      const kaputt = systemeFehler();
      if (kaputt !== null) throw new DatenFehlerhaft(`Nicht gespeichert, weil die bestehende Datei nicht lesbar ist und sonst überschrieben würde. Bitte zuerst reparieren oder entfernen: ${kaputt}`);
      schreibe(SYSTEME_DATEI, { systeme });
      o.erneuere();
      return mitStand(systeme);
    },

    systemVorschau: (roh) => {
      const auswahl = (roh as { auswahl?: unknown } | null)?.auswahl;
      const [system] = geprueft(() => pruefeSysteme({ systeme: [{ name: 'Vorschau', auswahl }] }));
      const zuordnung = zuordnungAus([system!]);
      const treffer = o.linien().filter((l) => zuordnung(l).length > 0);
      return {
        gesamt: treffer.length,
        linien: treffer.slice(0, VORSCHAU_GRENZE).map((l) => ({ name: l.name, verkehrsmittel: l.verkehrsmittel, unternehmen: l.unternehmen })),
      };
    },

    systemVorschlaege: (f) => {
      const db = o.db();
      const kuerzel = leseLinienKuerzel(o.daten);
      const lage = lageDerLinien(db);
      const bahnhoefe = (routen: string[]): { id: string; name: string }[] => {
        const gefunden = new Map<string, { id: string; name: string }>();
        for (const route of routen) {
          for (const b of lage.jeLinie.get(lage.linieDerRoute.get(route) ?? -1) ?? []) gefunden.set(b.id, b);
        }
        return [...gefunden.values()];
      };
      // Vorschläge entstehen je Verkehrsmittel: Mit Filter braucht es die übrigen Linien nicht.
      const linien: VorschlagLinie[] = o
        .linien()
        .filter((l) => !f.verkehrsmittel || l.verkehrsmittel === f.verkehrsmittel)
        .map((l) => ({ ...l, kuerzel: kuerzel(l.unternehmen, l.name), bahnhoefe: bahnhoefe(l.routen) }));
      return waehleVorschlaege(systemVorschlaege(linien), f, VORSCHLAG_GRENZE);
    },

    sucheLinien: (suche) => sucheLinien(o.db(), suche),

    stufeLinienUm: (roh) => {
      const e = (roh ?? {}) as { linien?: unknown; verkehrsmittel?: unknown };
      const vm = VERKEHRSMITTEL.find((v) => v.id === e.verkehrsmittel)?.id;
      if (!vm) throw new DatenFehlerhaft('Das Verkehrsmittel fehlt oder ist unbekannt.');
      return aendereBestand((db) => stufeLinienUm(db, o.vorlagenOrdner, nummern(e.linien), vm));
    },

    fuehreLinienZusammen: (roh) => {
      const e = (roh ?? {}) as { linien?: unknown; bleibt?: unknown };
      const [bleibt] = nummern([e.bleibt]);
      return aendereBestand((db) => fuehreLinienZusammen(db, o.vorlagenOrdner, bleibt!, nummern(e.linien)));
    },

    setzeVerkehrsmittel: (roh) => {
      const vorgaben = geprueft(() => pruefeVorgaben(roh));
      frei();
      schreibe(KORREKTUR_DATEI, { korrekturen: vorgaben });
      // Der laufende Server liest nur; geschrieben wird über eine eigene Verbindung.
      const db = new Database(o.dbPfad, { fileMustExist: true });
      let ergebnis: VerkehrsmittelErgebnis;
      try {
        ergebnis = trageKorrekturenNach(db, o.vorlagenOrdner, korrekturAus(vorgaben));
      } finally {
        db.close();
      }
      if (ergebnis.linien > 0) o.erneuere();
      return ergebnis;
    },
  };
}
