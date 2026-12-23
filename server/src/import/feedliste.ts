import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AdminFeed } from '@kursbuch/shared';
import { KENNUNG, landVon, ohneZugangsdaten, type FeedAngabe } from '../gtfs/quelle.js';

export const FEEDLISTE_DATEI = 'feeds.json';
/** Unterordner des Datenordners für hochgeladene Feeds. */
export const UPLOAD_ORDNER = 'feeds';
const HOECHSTENS_FEEDS = 200;

export class FeedlisteFehlerhaft extends Error {}

const istAdresse = (quelle: string): boolean => {
  try {
    const u = new URL(quelle);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
};

/** Wo ein hochgeladener Feed mit dieser Kennung liegt. */
export const uploadPfad = (datenOrdner: string, kennung: string): string => join(datenOrdner, UPLOAD_ORDNER, `${kennung}.zip`);

/** Die gespeicherte Feed-Liste; null, wenn es noch keine gibt. Eine unlesbare Datei ist ein Fehler, kein leerer Stand. */
export function leseFeedliste(datenOrdner: string): FeedAngabe[] | null {
  const pfad = join(datenOrdner, FEEDLISTE_DATEI);
  if (!existsSync(pfad)) return null;
  let roh: unknown;
  try {
    roh = JSON.parse(readFileSync(pfad, 'utf8'));
  } catch (fehler) {
    throw new FeedlisteFehlerhaft(`Die Feed-Liste ${pfad} ist nicht lesbar (${fehler instanceof Error ? fehler.message : fehler}).`);
  }
  if (!Array.isArray(roh)) throw new FeedlisteFehlerhaft(`Die Feed-Liste ${pfad} ist keine Liste.`);
  return roh.map((f: Partial<FeedAngabe>) => ({
    kennung: String(f.kennung ?? ''),
    quelle: String(f.quelle ?? ''),
    land: landVon({ kennung: String(f.kennung ?? ''), land: f.land }),
    ...(typeof f.url === 'string' && f.url !== '' ? { url: f.url } : {}),
  }));
}

export function schreibeFeedliste(datenOrdner: string, feeds: FeedAngabe[]): void {
  const pfad = join(datenOrdner, FEEDLISTE_DATEI);
  writeFileSync(`${pfad}.neu`, `${JSON.stringify(feeds, null, 2)}\n`);
  renameSync(`${pfad}.neu`, pfad);
}

/** Für die Oberfläche: Adressen ohne Zugangsdaten. */
export function zeigeFeed(f: FeedAngabe): AdminFeed {
  return { kennung: f.kennung, quelle: ohneZugangsdaten(f.quelle) ?? '', land: landVon(f) };
}

/**
 * Prüft eine Feed-Liste aus der Oberfläche gegen die bisherige. Neue Quellen sind nur http(s)-Adressen und
 * hochgeladene Dateien; eine Datei auf dem Server bleibt nur stehen, wenn sie schon in der Liste war. So kann
 * die Oberfläche den Import nicht auf beliebige Pfade des Servers lenken.
 */
export function pruefeFeedliste(roh: unknown, bisher: FeedAngabe[], datenOrdner: string): FeedAngabe[] {
  if (!Array.isArray(roh)) throw new FeedlisteFehlerhaft('Die Feed-Liste fehlt.');
  if (roh.length > HOECHSTENS_FEEDS) throw new FeedlisteFehlerhaft(`Höchstens ${HOECHSTENS_FEEDS} Feeds.`);
  const gesehen = new Set<string>();
  return roh.map((eintrag: unknown): FeedAngabe => {
    const e = (eintrag ?? {}) as Record<string, unknown>;
    const kennung = typeof e.kennung === 'string' ? e.kennung.trim().toLowerCase() : '';
    const quelle = typeof e.quelle === 'string' ? e.quelle.trim() : '';
    const land = typeof e.land === 'string' ? e.land.trim().toLowerCase() : '';
    // Ein einzelner Feed aus einem Import ohne Kennung darf ohne bleiben; sonst trüge er andere IDs als seine Vorlagen.
    const ohneKennung = kennung === '' && roh.length === 1 && bisher.length === 1 && bisher[0]!.kennung === '';
    if (!ohneKennung && !KENNUNG.test(kennung)) {
      throw new FeedlisteFehlerhaft(`Ungültige Kennung „${kennung}“: höchstens 16 Zeichen aus Kleinbuchstaben, Ziffern, - und _.`);
    }
    if (gesehen.has(kennung)) throw new FeedlisteFehlerhaft(`Die Kennung „${kennung}“ kommt mehrfach vor.`);
    gesehen.add(kennung);
    if (land !== '' && !/^[a-z]{2}$/.test(land)) throw new FeedlisteFehlerhaft(`Ungültiges Land „${land}“: zwei Buchstaben, z. B. de.`);

    // Unverändert übernommene Einträge behalten ihre Quelle samt Zugangsdaten, die die Oberfläche nie gesehen hat.
    const alt = bisher.find((b) => b.kennung === kennung && (b.quelle === quelle || ohneZugangsdaten(b.quelle) === quelle));
    // Ebenso die Herkunftsadresse einer lokal abgelegten Datei: Die Oberfläche kennt sie nicht.
    if (alt) return { kennung, quelle: alt.quelle, land, ...(alt.url ? { url: alt.url } : {}) };
    if (istAdresse(quelle)) return { kennung, quelle, land };
    if (quelle === uploadPfad(datenOrdner, kennung) && existsSync(quelle)) return { kennung, quelle, land };
    throw new FeedlisteFehlerhaft(`Die Quelle von „${kennung}“ ist weder eine http(s)-Adresse noch eine hochgeladene Datei.`);
  });
}
