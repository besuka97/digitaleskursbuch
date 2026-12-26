import { createHash } from 'node:crypto';
import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { verkehrsmittelVon, type VerkehrsmittelId, type VorlagenDatei } from '@kursbuch/shared';
import type { Db } from '../gtfs/db.js';
import { linienListe, pruefeGroesse, pruefeVorlage } from './datei.js';

/** Die Vorlage besteht die Prüfung nicht; die Meldung ist für den Nutzer gedacht. */
export class VorlageFehlerhaft extends Error {}

/** Die Datei wurde geändert, seit der Aufrufer sie geladen hat. */
export class StandVeraltet extends Error {
  constructor() {
    super('Die Vorlage wurde inzwischen geändert.');
  }
}

/** Stand einer Datei: ändert sich mit jedem Byte ihres Inhalts. */
export function standVon(inhalt: string): string {
  return createHash('sha256').update(inhalt).digest('hex');
}

type Objekt = Record<string, unknown>;
const istObjekt = (x: unknown): x is Objekt => typeof x === 'object' && x !== null && !Array.isArray(x);

export interface SchreibKontext {
  db: Db;
  /** Gibt es eine Vorlage (sichtbar oder ausgeblendet) mit dieser Kennung? */
  gibtEs(id: string): boolean;
  schluesselDerRoute(routeId: string): string;
}

/**
 * Macht aus dem JSON des Editors den Inhalt der Datei: geprüft, im Umschlag, mit den Angaben, die der Server setzt.
 * Felder, die hier nicht vorkommen, bleiben, wie sie sind. Wirft VorlageFehlerhaft.
 */
export function bereiteVor(roh: unknown, id: string, k: SchreibKontext): { inhalt: string; datei: VorlagenDatei } {
  let geprueft: VorlagenDatei;
  try {
    geprueft = pruefeVorlage(roh);
  } catch (fehler) {
    throw new VorlageFehlerhaft(`Die Vorlage ist fehlerhaft: ${fehler instanceof Error ? fehler.message : fehler}`);
  }
  const zuGross = pruefeGroesse(geprueft);
  if (zuGross) throw new VorlageFehlerhaft(zuGross);

  const kopie = structuredClone(roh) as Objekt;
  // Nackte `timetable` (FaspuleWeb) bekommt den Umschlag.
  let neu: Objekt = kopie;
  if (!istObjekt(kopie.timetable)) {
    // Ihr Zusatzblock gehört neben die Tabelle, nicht hinein: Dort läse ihn später niemand.
    const { kursbuch: zusatz, ...tabelle } = kopie;
    neu = { schemaVersion: 1, timetable: tabelle, ...(istObjekt(zusatz) ? { kursbuch: zusatz } : {}) };
  }
  const timetable = neu.timetable as Objekt;
  const kursbuch: Objekt = istObjekt(neu.kursbuch) ? neu.kursbuch : {};
  neu.schemaVersion ??= 1;
  neu.savedAt = new Date().toISOString();
  neu.kursbuch = kursbuch;
  timetable.id = id;
  kursbuch.bearbeitet = true;

  // Gilt die Vorlage für beide Richtungen, entsteht die Gegenrichtung aus ihr: Ein Verweis auf eine andere entfällt.
  const gegen = geprueft.kursbuch?.beideRichtungen ? undefined : geprueft.kursbuch?.gegenrichtungId;
  if (gegen !== undefined && gegen !== '') {
    if (gegen === id) throw new VorlageFehlerhaft('Eine Vorlage kann nicht ihre eigene Gegenrichtung sein.');
    if (!k.gibtEs(gegen)) throw new VorlageFehlerhaft('Die Gegenrichtung gibt es nicht.');
  } else {
    delete kursbuch.gegenrichtungId;
  }

  const routeIds = geprueft.kursbuch?.routeIds ?? [];
  const art = geprueft.kursbuch?.art ?? 'linie';
  if (art === 'linie') {
    // Ohne Schlüssel: der einer vorhandenen Vorlage derselben Linie, sonst begründet die Vorlage eine neue Linie.
    if (!geprueft.kursbuch?.linie) kursbuch.linie = routeIds.map((r) => k.schluesselDerRoute(r)).find((s) => s !== '') ?? id;
  } else {
    const hergeleitet = beteiligteLinien(geprueft, k);
    // Lässt sich nichts herleiten (von Hand gepflegte Liste ohne Routen und Filter), bleibt die Liste stehen.
    if (hergeleitet.length > 0) {
      const bisher = (geprueft.kursbuch?.linien ?? []).filter((s) => hergeleitet.includes(s));
      kursbuch.linien = [...bisher, ...hergeleitet.filter((s) => !bisher.includes(s))];
    }
  }
  return { inhalt: JSON.stringify(neu, null, 1), datei: pruefeVorlage(neu) };
}

/** Linienschlüssel der Linien einer Gesamtvorlage, nach Zahl der Fahrten absteigend; Linien ohne Schlüssel fehlen. */
function beteiligteLinien(datei: VorlagenDatei, k: SchreibKontext): string[] {
  const { db } = k;
  const hat = (tabelle: string) => db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(tabelle) !== undefined;
  interface Route { route_id: string; short_name: string | null; route_type: number; linie_id: number | null }
  let routen: Route[];
  const ids = datei.kursbuch?.routeIds ?? [];
  if (ids.length > 0) {
    const sql = db.prepare('SELECT route_id, short_name, route_type, linie_id FROM routes WHERE route_id = ?');
    routen = ids.map((id) => sql.get(id) as Route | undefined).filter((r): r is Route => r !== undefined);
  } else {
    // Filter nach Namen: wie beim Tabellenbau die Linien, die einen Halt der Vorlage bedienen und zum Filter passen.
    const t = datei.timetable;
    const liste = new Set(linienListe(t.linePrimaryText));
    if (!hat('linie_bahnhof') || (liste.size === 0 && t.lineFilterMode === 'positive')) return [];
    const ausschluss = new Set(linienListe(t.lineHardExcludeText));
    const typen = new Set(t.includedRouteTypes.map(Number));
    const arten = new Set(datei.kursbuch?.filterVerkehrsmittel ?? []);
    const sqlArt = hat('linien') ? db.prepare('SELECT verkehrsmittel FROM linien WHERE linie_id = ?').pluck() : null;
    const artVon = (r: Route) => (r.linie_id !== null ? (sqlArt?.get(r.linie_id) as VerkehrsmittelId | undefined) : undefined) ?? verkehrsmittelVon(r.route_type, r.short_name ?? '');
    const sqlBahnhof = db.prepare('SELECT bahnhof_id FROM stops WHERE stop_id = ?').pluck();
    const sqlLinienAn = db.prepare('SELECT linie_id FROM linie_bahnhof WHERE bahnhof_id = ?').pluck();
    const sqlRouten = db.prepare('SELECT route_id, short_name, route_type, linie_id FROM routes WHERE linie_id = ?');
    const linien = new Set<number>();
    for (const a of t.routeSections) {
      for (const z of a.rows) {
        if (z.kind !== 'station') continue;
        for (const l of sqlLinienAn.all((sqlBahnhof.get(z.stopRef) as string | undefined) ?? z.stopRef) as number[]) linien.add(l);
      }
    }
    routen = [...linien].flatMap((l) => sqlRouten.all(l) as Route[]).filter((r) => {
      const name = r.short_name ?? '';
      if (ausschluss.has(name) || (typen.size > 0 && !typen.has(r.route_type)) || (arten.size > 0 && !arten.has(artVon(r)))) return false;
      return t.lineFilterMode === 'positive' ? liste.has(name) : !liste.has(name);
    });
  }
  const sqlFahrten = hat('linien') ? db.prepare('SELECT fahrten FROM linien WHERE linie_id = ?').pluck() : null;
  const fahrtenJe = new Map<string, number>();
  for (const r of routen) {
    const schluessel = k.schluesselDerRoute(r.route_id);
    if (schluessel === '' || fahrtenJe.has(schluessel)) continue;
    fahrtenJe.set(schluessel, r.linie_id !== null ? ((sqlFahrten?.get(r.linie_id) as number | undefined) ?? 0) : 0);
  }
  return [...fahrtenJe].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([s]) => s);
}

/** Schreibt über eine Zwischendatei, damit nie eine halbe Vorlage im Ordner liegt. */
export function schreibeDatei(pfad: string, inhalt: string): void {
  mkdirSync(dirname(pfad), { recursive: true });
  // Die Endung hält die Zwischendatei aus dem Einlesen heraus.
  const zwischen = `${pfad}.neu`;
  writeFileSync(zwischen, inhalt);
  renameSync(zwischen, pfad);
}
