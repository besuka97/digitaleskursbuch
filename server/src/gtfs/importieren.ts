import { copyFileSync, existsSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import Database from 'better-sqlite3';
import { datumAusIndex, gtfsDatumZuIso, heuteIso } from '../kalender/datum.js';
import { dienstBitmaske, type KalenderAusnahme, type KalenderZeile } from '../kalender/dienstBitmaske.js';
import { berechneAbleitungen } from './ableitungen.js';
import type { FeedAngaben } from './db.js';
import { KORREKTUR_DATEI, leseVerkehrsmittelKorrekturen, type VerkehrsmittelKorrektur } from './korrekturen.js';
import { verkehrsmittelVon } from './verkehrsmittel.js';
import { landVon, leseQuellen, oeffneQuelle, ohneZugangsdaten, type FeedAngabe, type GtfsQuelle } from './quelle.js';
import { INDIZES, NUMMER_INDIZES, SCHEMA } from './schema.js';
import { nameMitOrt } from './ortsnamen.js';

export interface ImportOptionen {
  /**
   * Ordner, ZIP-Datei oder http(s)-Adresse. Mehrere Feeds als Liste, jeder wahlweise als `kennung=quelle`;
   * dann steht die Kennung vor allen IDs (`kennung:id`), damit sich die Feeds nicht in die Quere kommen.
   */
  quelle: string | string[];
  /** Statt `quelle`: die Feeds mit Kennung und Land, wie sie die Verwaltung führt. */
  feeds?: FeedAngabe[];
  zielDb: string;
  fortschritt?: (text: string) => void;
  /** Heutiges Datum (ISO); nur für Tests abweichend. */
  heute?: string;
}

const PFLICHT = ['agency.txt', 'routes.txt', 'trips.txt', 'stops.txt', 'stop_times.txt'];
const BLOCK = 50_000;

/** 'HH:MM:SS' → Sekunden (auch über 24 h); leer → null. */
export function zeitZuSekunden(text: string): number | null {
  if (text === '') return null;
  const a = text.indexOf(':');
  const b = text.indexOf(':', a + 1);
  if (a < 0 || b < 0) return null;
  const s = Number(text.slice(0, a)) * 3600 + Number(text.slice(a + 1, b)) * 60 + Number(text.slice(b + 1));
  return Number.isFinite(s) ? s : null;
}

/** Bahnhofskennung eines Halts: Elternhalt, sonst IFOPT-Präfix, sonst der Halt selbst. */
export function bahnhofVon(stopId: string, parentStation: string): string {
  if (parentStation) return parentStation;
  const m = /^([a-z]{2}:\d+:\d+)(:|$)/i.exec(stopId);
  return m ? m[1] : stopId;
}

const IFOPT = /^P?([a-z]{2}:\d+:\d+)(?:[:_]|$)/i;

/**
 * Bahnhofskennung beim Import mehrerer Feeds: die IFOPT-Kennung des Halts (sonst des Elternhalts) ohne
 * Feed-Kennung, damit derselbe Bahnhof aus zwei Feeds einer ist. Ohne IFOPT bleibt der Bahnhof im eigenen Feed.
 */
export function bahnhofUeberFeeds(stopId: string, parentStation: string, praefix: string): string {
  const m = IFOPT.exec(stopId) ?? IFOPT.exec(parentStation);
  return m ? m[1].toLowerCase() : praefix + (parentStation || stopId);
}

interface KalenderSammlung {
  zeilen: Map<string, KalenderZeile>;
  ausnahmen: Map<string, KalenderAusnahme[]>;
  /** Spätestes Datum in den Kalenderdateien aller Feeds. */
  spaet: string;
  feeds: FeedAngaben[];
}

export async function importiereGtfs(o: ImportOptionen): Promise<void> {
  const melde = o.fortschritt ?? (() => {});
  const ordner = dirname(o.zielDb);
  await mkdir(ordner, { recursive: true });
  const feeds = o.feeds ?? leseQuellen(typeof o.quelle === 'string' ? [o.quelle] : o.quelle);
  if (feeds.length === 0) throw new Error('Keine Feed-Quelle angegeben.');
  // Vor dem langen Einlesen, damit eine fehlerhafte Datei sofort auffällt.
  const korrektur = leseVerkehrsmittelKorrekturen(join(ordner, KORREKTUR_DATEI));
  const neu = `${o.zielDb}.neu`;
  try {
    rmSync(neu, { force: true });
    const db = new Database(neu);
    try {
      db.pragma('journal_mode = OFF');
      db.pragma('synchronous = OFF');
      db.pragma('cache_size = -400000');
      db.exec(SCHEMA);
      const kalender: KalenderSammlung = { zeilen: new Map(), ausnahmen: new Map(), spaet: '0000-00-00', feeds: [] };
      for (const feed of feeds) {
        const praefix = feed.kennung ? `${feed.kennung}:` : '';
        const meldeFeed = feeds.length > 1 ? (t: string) => melde(`[${feed.kennung}] ${t}`) : melde;
        meldeFeed(`Öffne Feed: ${ohneZugangsdaten(feed.quelle)}`);
        const quelle = await oeffneQuelle(feed.datei ?? feed.quelle, ordner, feed.kennung);
        try {
          for (const datei of PFLICHT) {
            if (!quelle.hat(datei)) throw new Error(`Pflichtdatei fehlt im Feed${feed.kennung ? ` ${feed.kennung}` : ''}: ${datei}`);
          }
          if (!quelle.hat('calendar.txt') && !quelle.hat('calendar_dates.txt')) {
            throw new Error('Im Feed fehlen calendar.txt und calendar_dates.txt; mindestens eine ist nötig.');
          }
          const ohne = feed.ohneVerkehrsmittel ?? [];
          await fuelle(db, quelle, meldeFeed, praefix, feeds.length > 1, { ohne: new Set(ohne), korrektur });
          kalender.feeds.push(await liesKalender(quelle, meldeFeed, praefix, kalender, {
            kennung: feed.kennung, quelle: ohneZugangsdaten(feed.quelle), land: landVon(feed), ...(ohne.length > 0 ? { ohneVerkehrsmittel: ohne } : {}), ...(feed.tabellenAb ? { tabellenAb: feed.tabellenAb } : {}),
          }));
        } finally {
          await quelle.schliessen();
        }
      }
      db.exec(`
        INSERT INTO bahnhoefe
        SELECT n.bahnhof_id, n.name, k.lat, k.lon FROM (
          SELECT bahnhof_id, name,
                 row_number() OVER (PARTITION BY bahnhof_id ORDER BY max(stop_id = bahnhof_id) DESC, count(*) DESC, name) AS rang
          FROM stops GROUP BY bahnhof_id, name
        ) n JOIN (SELECT bahnhof_id, avg(lat) AS lat, avg(lon) AS lon FROM stops GROUP BY bahnhof_id) k ON k.bahnhof_id = n.bahnhof_id
        WHERE n.rang = 1;
      `);
      schreibeKalender(db, kalender, melde, o.heute ?? heuteIso());
      melde('Berechne Linien und Laufwege …');
      berechneAbleitungen(db, melde, korrektur);
      melde('Lege Indizes an …');
      db.exec(INDIZES);
    for (const i of NUMMER_INDIZES) db.exec(i.sql);
      for (const i of NUMMER_INDIZES) db.exec(i.sql);
      db.exec('ANALYZE');
    } finally {
      db.close();
    }
    renameSync(neu, o.zielDb);
    melde('Import abgeschlossen.');
  } catch (fehler) {
    rmSync(neu, { force: true });
    throw fehler;
  }
}

/**
 * Berechnet Linien und Laufwege der vorhandenen Datenbank neu, ohne die Feeds einzulesen: nach geänderten Regeln
 * der Ableitung. Gerechnet wird auf einer Kopie; die bisherige Datenbank bleibt in Betrieb, bis die neue fertig ist.
 */
export function berechneBestandNeu(o: {
  zielDb: string; fortschritt?: (text: string) => void;
  /** Die Feed-Liste, wie sie jetzt gilt: Ihr Stichtag (`tabellenAb`) ersetzt den des letzten Imports. Ohne Angabe bleibt der. */
  feeds?: Pick<FeedAngabe, 'kennung' | 'tabellenAb'>[];
}): void {
  const melde = o.fortschritt ?? (() => {});
  const korrektur = leseVerkehrsmittelKorrekturen(join(dirname(o.zielDb), KORREKTUR_DATEI));
  const neu = `${o.zielDb}.neu`;
  try {
    rmSync(neu, { force: true });
    melde('Kopiere die Datenbank …');
    copyFileSync(o.zielDb, neu);
    const db = new Database(neu);
    try {
      db.pragma('journal_mode = OFF');
      db.pragma('synchronous = OFF');
      db.pragma('cache_size = -400000');
      if (o.feeds) {
        const geladen = JSON.parse((db.prepare("SELECT wert FROM meta WHERE schluessel = 'feeds'").pluck().get() as string | undefined) ?? '[]') as FeedAngaben[];
        const neu = geladen.map(({ tabellenAb: _alt, ...f }) => {
          const stichtag = o.feeds!.find((g) => g.kennung === f.kennung)?.tabellenAb;
          return stichtag ? { ...f, tabellenAb: stichtag } : f;
        });
        db.prepare("UPDATE meta SET wert = ? WHERE schluessel = 'feeds'").run(JSON.stringify(neu));
      }
      melde('Berechne Linien und Laufwege …');
      berechneAbleitungen(db, melde, korrektur);
      db.exec('ANALYZE');
    } finally {
      db.close();
    }
    renameSync(neu, o.zielDb);
    melde('Neuberechnung abgeschlossen.');
  } catch (fehler) {
    rmSync(neu, { force: true });
    throw fehler;
  }
}

async function tabelle(
  db: Database.Database,
  quelle: GtfsQuelle,
  datei: string,
  spalten: string[],
  sql: string,
  werte: (w: string[]) => unknown[] | null,
  melde: (t: string) => void,
): Promise<void> {
  melde(`Lese ${datei} …`);
  const einfuegen = db.prepare(sql);
  let offen = 0;
  let gesamt = 0;
  db.exec('BEGIN');
  const anzahl = await quelle.lies(datei, spalten, (w) => {
    const zeile = werte(w);
    if (!zeile) return;
    einfuegen.run(zeile);
    gesamt++;
    if (++offen >= BLOCK) {
      db.exec('COMMIT; BEGIN');
      offen = 0;
      if (gesamt % 1_000_000 === 0) melde(`  ${datei}: ${gesamt / 1_000_000} Mio. Zeilen`);
    }
  });
  db.exec('COMMIT');
  melde(`  ${datei}: ${anzahl} Zeilen`);
}

async function fuelle(
  db: Database.Database, quelle: GtfsQuelle, melde: (t: string) => void, praefix: string, mehrereFeeds: boolean,
  auslassen: { ohne: ReadonlySet<string>; korrektur: VerkehrsmittelKorrektur | null },
): Promise<void> {
  /** Verweis auf eine ID desselben Feeds; ein leerer Verweis bleibt leer. */
  const p = (id: string | undefined): string | null => (id ? praefix + id : null);
  const unternehmen: string[] = [];
  const unternehmensName = new Map<string, string>();
  await tabelle(db, quelle, 'agency.txt', ['agency_id', 'agency_name'],
    'INSERT OR IGNORE INTO agency VALUES (?, ?)', (w) => {
      unternehmen.push(w[0]);
      unternehmensName.set(w[0], w[1] ?? '');
      return [praefix + w[0], w[1]];
    }, melde);
  // Feeds mit einem einzigen Unternehmen dürfen agency_id in routes.txt weglassen.
  const einziges = unternehmen.length === 1 ? unternehmen[0] : '';
  /** Routen und Fahrten der Verkehrsmittel, die dieser Feed nicht liefern soll (IDs des Feeds, ohne Kennung). */
  const ohneRouten = new Set<string>();
  const ohneFahrten = new Set<string>();

  await tabelle(db, quelle, 'routes.txt',
    ['route_id', 'agency_id', 'route_short_name', 'route_long_name', 'route_type', 'route_color', 'route_text_color'],
    'INSERT OR IGNORE INTO routes VALUES (?, ?, ?, ?, ?, ?, ?, NULL)',
    (w) => {
      if (auslassen.ohne.size > 0) {
        // Dasselbe Verkehrsmittel, das die Ableitung der Route gäbe: aus dem Feed, dann nach den Vorgaben von Hand.
        const ausFeed = verkehrsmittelVon(Number(w[4]) || 0, w[2] ?? '');
        const vm = auslassen.korrektur?.(unternehmensName.get(w[1] || einziges) ?? '', w[2] || w[3] || '', ausFeed) ?? ausFeed;
        if (auslassen.ohne.has(vm)) {
          ohneRouten.add(w[0]);
          return null;
        }
      }
      return [praefix + w[0], praefix + (w[1] || einziges), w[2], w[3], Number(w[4]) || 0, w[5] || null, w[6] || null];
    }, melde);

  // Koordinaten dienen der Zuordnung von Feiertags- und Ferienregeln nach Lage; 0/0 und Unlesbares gelten als fehlend.
  const grad = (text: string | undefined, grenze: number): number | null => {
    const zahl = text === undefined || text.trim() === '' ? NaN : Number(text);
    return Number.isFinite(zahl) && Math.abs(zahl) <= grenze ? zahl : null;
  };
  await tabelle(db, quelle, 'stops.txt', ['stop_id', 'stop_name', 'parent_station', 'stop_lat', 'stop_lon', 'platform_code'],
    'INSERT OR IGNORE INTO stops VALUES (?, ?, ?, ?, ?, ?, ?)',
    (w) => {
      const lat = grad(w[3], 90);
      const lon = grad(w[4], 180);
      const fehlt = lat === null || lon === null || (lat === 0 && lon === 0);
      const bahnhof = mehrereFeeds ? bahnhofUeberFeeds(w[0], w[2], praefix) : praefix + bahnhofVon(w[0], w[2]);
      return [praefix + w[0], nameMitOrt(w[2] || w[0], w[1] ?? ''), p(w[2]), bahnhof, fehlt ? null : lat, fehlt ? null : lon, w[5] || null];
    }, melde);

  await tabelle(db, quelle, 'trips.txt', ['trip_id', 'route_id', 'service_id', 'trip_headsign', 'direction_id', 'trip_short_name', 'block_id', 'trip_note'],
    'INSERT OR IGNORE INTO trips VALUES (?, ?, ?, ?, ?, NULL, ?, ?, NULL, NULL, ?)',
    (w) => {
      if (ohneRouten.has(w[1])) {
        ohneFahrten.add(w[0]);
        return null;
      }
      return [praefix + w[0], praefix + w[1], praefix + w[2], w[3] || null, w[4] === '1' ? 1 : 0, w[5] || null, p(w[6]), p(w[7])];
    }, melde);
  if (auslassen.ohne.size > 0) melde(`  Ausgelassen (${[...auslassen.ohne].join(', ')}): ${ohneRouten.size} Routen, ${ohneFahrten.size} Fahrten`);

  // Hinweistexte (keine GTFS-Norm, aber verbreitet): notes.txt, darauf verweisen trip_note und stop_note,
  // z. B. „Voranmeldung mindestens 30 Min. vor Abfahrt unter Tel. …“.
  if (quelle.hat('notes.txt')) {
    await tabelle(db, quelle, 'notes.txt', ['note_id', 'note_text'], 'INSERT OR IGNORE INTO hinweise VALUES (?, ?)',
      (w) => [praefix + w[0], (w[1] ?? '').replace(/\s+/g, ' ').trim()], melde);
  }

  // verbot: 1 = kein Einstieg (pickup_type 1), 2 = kein Ausstieg (drop_off_type 1). Bedarfshalte (2, 3) sind erlaubt.
  await tabelle(db, quelle, 'stop_times.txt', ['trip_id', 'stop_sequence', 'stop_id', 'arrival_time', 'departure_time', 'pickup_type', 'drop_off_type', 'stop_note'],
    'INSERT OR IGNORE INTO stop_times VALUES (?, ?, ?, ?, ?, ?, ?)',
    (w) => {
      if (ohneFahrten.has(w[0])) return null;
      const an = zeitZuSekunden(w[3]);
      const ab = zeitZuSekunden(w[4]);
      return [praefix + w[0], Number(w[1]) || 0, praefix + w[2], an ?? ab, ab ?? an, (w[5]?.trim() === '1' ? 1 : 0) + (w[6]?.trim() === '1' ? 2 : 0), p(w[7])];
    }, melde);

}

/** Liest die Kalenderdateien eines Feeds in die Sammlung und liefert seinen Gültigkeitszeitraum. */
async function liesKalender(
  quelle: GtfsQuelle, melde: (t: string) => void, praefix: string, sammlung: KalenderSammlung, feed: { kennung: string; quelle: string | null; land: string; ohneVerkehrsmittel?: string[]; tabellenAb?: string },
): Promise<FeedAngaben> {
  let frueh = '9999-99-99';
  let spaet = '0000-00-00';
  const merke = (iso: string) => {
    if (iso < frueh) frueh = iso;
    if (iso > spaet) spaet = iso;
  };

  if (quelle.hat('calendar.txt')) {
    melde('Lese calendar.txt …');
    await quelle.lies('calendar.txt',
      ['service_id', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'start_date', 'end_date'],
      (w) => {
        if (w[8].length !== 8 || w[9].length !== 8) return;
        const von = gtfsDatumZuIso(w[8]);
        const bis = gtfsDatumZuIso(w[9]);
        sammlung.zeilen.set(praefix + w[0], {
          mo: w[1] === '1', di: w[2] === '1', mi: w[3] === '1', do: w[4] === '1', fr: w[5] === '1', sa: w[6] === '1', so: w[7] === '1',
          von, bis,
        });
        merke(von);
        merke(bis);
      });
  }
  if (quelle.hat('calendar_dates.txt')) {
    melde('Lese calendar_dates.txt …');
    await quelle.lies('calendar_dates.txt', ['service_id', 'date', 'exception_type'], (w) => {
      if (w[1].length !== 8) return;
      const datum = gtfsDatumZuIso(w[1]);
      const id = praefix + w[0];
      let liste = sammlung.ausnahmen.get(id);
      if (!liste) sammlung.ausnahmen.set(id, (liste = []));
      liste.push({ datum, faehrt: w[2] === '1' });
      merke(datum);
    });
  }

  let von = frueh;
  let bis = spaet;
  let version = '';
  let herausgeber = '';
  if (quelle.hat('feed_info.txt')) {
    await quelle.lies('feed_info.txt', ['feed_start_date', 'feed_end_date', 'feed_version', 'feed_publisher_name'], (w) => {
      if (w[0].length === 8) von = gtfsDatumZuIso(w[0]);
      if (w[1].length === 8) bis = gtfsDatumZuIso(w[1]);
      version = w[2];
      herausgeber = w[3];
    });
  }
  if (von > bis) throw new Error(`Der Feed${feed.kennung ? ` ${feed.kennung}` : ''} enthält keine Kalenderdaten; Gültigkeitszeitraum nicht bestimmbar.`);
  if (spaet > sammlung.spaet) sammlung.spaet = spaet;
  return { ...feed, herausgeber, version, von, bis };
}

/** Legt den gemeinsamen Zeitraum aller Feeds fest und schreibt die Dienste als Bitmasken über diesen Zeitraum. */
function schreibeKalender(db: Database.Database, sammlung: KalenderSammlung, melde: (t: string) => void, heute: string): void {
  const { zeilen, ausnahmen, spaet, feeds } = sammlung;
  let von = feeds.reduce((a, f) => (f.von < a ? f.von : a), '9999-99-99');
  let bis = feeds.reduce((a, f) => (f.bis > a ? f.bis : a), '0000-00-00');
  // Schutz vor unsinnig langen Zeiträumen (z. B. Dienste von 2020 bis 2099): höchstens zwei Jahre,
  // und zwar um heute herum statt ab dem frühesten Datum.
  if (bis > datumAusIndex(von, 731) && heute > von && heute <= bis) {
    const start = datumAusIndex(heute, -30);
    if (start > von) von = start;
  }
  const grenze = datumAusIndex(von, 731);
  if (bis > grenze) bis = spaet < grenze && spaet >= von ? spaet : grenze;

  const einfuegen = db.prepare('INSERT INTO dienste VALUES (?, ?)');
  db.exec('BEGIN');
  const alle = new Set([...zeilen.keys(), ...ausnahmen.keys()]);
  for (const id of alle) {
    einfuegen.run(id, Buffer.from(dienstBitmaske(zeilen.get(id) ?? null, ausnahmen.get(id) ?? [], von, bis)));
  }
  const eindeutig = (werte: string[]) => [...new Set(werte.filter(Boolean))].join(', ');
  const meta = db.prepare('INSERT INTO meta VALUES (?, ?)');
  meta.run('feed_von', von);
  meta.run('feed_bis', bis);
  meta.run('feed_version', eindeutig(feeds.map((f) => f.version)));
  meta.run('feed_herausgeber', eindeutig(feeds.map((f) => f.herausgeber)));
  meta.run('feeds', JSON.stringify(feeds));
  meta.run('importiert_am', new Date().toISOString());
  db.exec('COMMIT');
  melde(`  Dienste: ${alle.size}, Feed gültig ${von} bis ${bis}`);
}

export function dbVorhanden(pfad: string): boolean {
  return existsSync(pfad);
}

/**
 * Legt eine Datenbank ohne Fahrplandaten an: Damit startet der Server, bevor der erste Feed
 * in der Verwaltung importiert ist.
 */
export function legeLeereDbAn(pfad: string, heute: string = heuteIso()): void {
  const neu = `${pfad}.neu`;
  rmSync(neu, { force: true });
  const db = new Database(neu);
  try {
    db.exec(SCHEMA);
    db.exec(INDIZES);
    for (const i of NUMMER_INDIZES) db.exec(i.sql);
    const meta = db.prepare('INSERT INTO meta VALUES (?, ?)');
    for (const [schluessel, wert] of [['feed_von', heute], ['feed_bis', heute], ['feed_version', ''], ['feed_herausgeber', ''], ['feeds', '[]'], ['importiert_am', '']]) {
      meta.run(schluessel, wert);
    }
  } finally {
    db.close();
  }
  renameSync(neu, pfad);
}
