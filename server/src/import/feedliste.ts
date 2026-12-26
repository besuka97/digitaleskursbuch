import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { VERKEHRSMITTEL, type AdminFeed, type VerkehrsmittelId } from '@kursbuch/shared';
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

/** Die Verkehrsmittel, die ein Feed nicht liefern soll, als Feld für die Angabe; leer, wenn keine genannt sind. */
function ohneVerkehrsmittel(wert: unknown, kennung: string): { ohneVerkehrsmittel?: VerkehrsmittelId[] } {
  if (wert === undefined || wert === null) return {};
  if (!Array.isArray(wert)) throw new FeedlisteFehlerhaft(`Feed „${kennung}“: "ohneVerkehrsmittel" ist keine Liste.`);
  const liste = wert.map((w) => {
    const vm = VERKEHRSMITTEL.find((v) => v.id === w)?.id;
    if (!vm) throw new FeedlisteFehlerhaft(`Feed „${kennung}“: Verkehrsmittel „${String(w)}“ ist unbekannt (erlaubt: ${VERKEHRSMITTEL.map((v) => v.id).join(', ')}).`);
    return vm;
  });
  return liste.length > 0 ? { ohneVerkehrsmittel: [...new Set(liste)] } : {};
}

/** Der Stichtag eines Feeds als Feld für die Angabe; leer, wenn keiner genannt ist. */
function tabellenAb(wert: unknown, kennung: string): { tabellenAb?: string } {
  if (wert === undefined || wert === null || wert === '') return {};
  if (typeof wert !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(wert) || Number.isNaN(Date.parse(`${wert}T00:00:00Z`))) {
    throw new FeedlisteFehlerhaft(`Feed „${kennung}“: "tabellenAb" ist kein Datum der Form 2026-12-13.`);
  }
  return { tabellenAb: wert };
}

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
    ...ohneVerkehrsmittel(f.ohneVerkehrsmittel, String(f.kennung ?? '')),
    ...tabellenAb(f.tabellenAb, String(f.kennung ?? '')),
  }));
}

export function schreibeFeedliste(datenOrdner: string, feeds: FeedAngabe[]): void {
  const pfad = join(datenOrdner, FEEDLISTE_DATEI);
  writeFileSync(`${pfad}.neu`, `${JSON.stringify(feeds, null, 2)}\n`);
  renameSync(`${pfad}.neu`, pfad);
}

/** Für die Oberfläche: Adressen ohne Zugangsdaten. */
export function zeigeFeed(f: FeedAngabe, heruntergeladenAm?: string | null): AdminFeed {
  return { kennung: f.kennung, quelle: ohneZugangsdaten(f.quelle) ?? '', land: landVon(f), ...(f.tabellenAb ? { tabellenAb: f.tabellenAb } : {}), ...(f.ohneVerkehrsmittel ? { ohneVerkehrsmittel: f.ohneVerkehrsmittel } : {}), ...(heruntergeladenAm === undefined ? {} : { heruntergeladenAm }) };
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
    // Was ein Feed auslässt und sein Stichtag hängen an der Kennung und bleiben auch bei neuer Quelle. Die Oberfläche
    // setzt beide; nennt sie ein Feld nicht, bleibt der bisherige Wert.
    const { ohneVerkehrsmittel: ohne, tabellenAb: stichtag } = bisher.find((b) => b.kennung === kennung) ?? {};
    const auslassen = {
      ...('ohneVerkehrsmittel' in e ? ohneVerkehrsmittel(e.ohneVerkehrsmittel, kennung) : ohne ? { ohneVerkehrsmittel: ohne } : {}),
      ...('tabellenAb' in e ? tabellenAb(e.tabellenAb, kennung) : stichtag ? { tabellenAb: stichtag } : {}),
    };
    // Ebenso die Herkunftsadresse einer lokal abgelegten Datei: Die Oberfläche kennt sie nicht.
    if (alt) return { kennung, quelle: alt.quelle, land, ...(alt.url ? { url: alt.url } : {}), ...auslassen };
    if (istAdresse(quelle)) return { kennung, quelle, land, ...auslassen };
    if (quelle === uploadPfad(datenOrdner, kennung) && existsSync(quelle)) return { kennung, quelle, land, ...auslassen };
    throw new FeedlisteFehlerhaft(`Die Quelle von „${kennung}“ ist weder eine http(s)-Adresse noch eine hochgeladene Datei.`);
  });
}
