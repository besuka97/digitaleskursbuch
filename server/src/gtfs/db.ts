import Database from 'better-sqlite3';
import { NUMMER_INDIZES } from './schema.js';

export type Db = Database.Database;

/**
 * Trägt Indizes nach, die eine Datenbank aus einem älteren Import noch nicht hat. Ohne sie stimmt alles,
 * manche Tabellen brauchen nur länger. Schreibt nur, wenn etwas fehlt; liefert die Namen der angelegten.
 */
export function ergaenzeIndizes(pfad: string, melde: (t: string) => void = () => {}): string[] {
  const lesend = new Database(pfad, { readonly: true, fileMustExist: true });
  let fehlend: typeof NUMMER_INDIZES;
  try {
    const vorhanden = new Set(lesend.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").pluck().all() as string[]);
    const mitNummer = lesend.prepare("SELECT 1 FROM pragma_table_info('trips') WHERE name = 'short_name'").get() !== undefined;
    fehlend = mitNummer ? NUMMER_INDIZES.filter((i) => !vorhanden.has(i.name)) : [];
  } finally {
    lesend.close();
  }
  if (fehlend.length === 0) return [];
  melde('Datenbank: Indizes für die Zugnummern werden ergänzt (einmalig) …');
  const db = new Database(pfad, { fileMustExist: true });
  try {
    for (const i of fehlend) db.exec(i.sql);
    db.exec('ANALYZE trips');
  } finally {
    db.close();
  }
  return fehlend.map((i) => i.name);
}

export function oeffneDb(pfad: string): Db {
  const db = new Database(pfad, { readonly: true, fileMustExist: true });
  db.pragma('cache_size = -200000');
  db.pragma('mmap_size = 4000000000');
  return db;
}

export interface FeedMeta {
  von: string;
  bis: string;
  version: string | null;
  herausgeber: string | null;
  importiertAm: string;
  /** Die importierten Feeds; leer bei Datenbanken aus einem Import vor dieser Angabe. */
  feeds: FeedAngaben[];
}

export interface FeedAngaben {
  /** Steht als `kennung:` vor den IDs dieses Feeds; leer bei einem einzelnen Feed ohne Kennung. */
  kennung: string;
  quelle: string | null;
  /** ISO-Kürzel in Kleinbuchstaben; fehlt bei Datenbanken aus einem Import vor dieser Angabe. */
  land?: string;
  /** Verkehrsmittel, die der Import aus diesem Feed ausgelassen hat. */
  ohneVerkehrsmittel?: string[];
  /** Stichtag, ab dem die Fahrten dieses Feeds Linien und Tabellen bilden (ISO-Datum). */
  tabellenAb?: string;
  herausgeber: string;
  version: string;
  von: string;
  bis: string;
}

export function feedMeta(db: Db): FeedMeta {
  const zeilen = db.prepare('SELECT schluessel, wert FROM meta').all() as { schluessel: string; wert: string | null }[];
  const m = new Map(zeilen.map((z) => [z.schluessel, z.wert]));
  return {
    von: m.get('feed_von') ?? '',
    bis: m.get('feed_bis') ?? '',
    version: m.get('feed_version') || null,
    herausgeber: m.get('feed_herausgeber') || null,
    importiertAm: m.get('importiert_am') ?? '',
    feeds: JSON.parse(m.get('feeds') ?? '[]') as FeedAngaben[],
  };
}
