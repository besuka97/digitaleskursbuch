import Database from 'better-sqlite3';

export type Db = Database.Database;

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
