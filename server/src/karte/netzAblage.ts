import { createHash } from 'node:crypto';
import { readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { deserialize, serialize } from 'node:v8';
import { KARTEN_LINIENSICHT, KARTEN_SCHEIBEN, KARTEN_ZOOM } from '@kursbuch/shared';
import type { Db } from '../gtfs/db.js';
import { datumAusIndex, wochentag } from '../kalender/datum.js';
import { baueNetzdaten, kartennetzAus, type Kartennetz, type Linientabelle, type Netzdaten } from './netz.js';

/** Datei im Datenordner mit dem gebauten Netz der Karte. Sie darf jederzeit gelöscht werden. */
export const KARTENNETZ_DATEI = 'karte-netz.cache';
/** Hochzählen, wenn sich ändert, wie das Netz gebaut wird: Ältere Ablagen gelten dann nicht mehr. */
const FASSUNG = 7;

/**
 * Wovon das Netz abhängt: Datenbank, Linientabellen, Zoomstufen, Zeitscheiben und die Woche, ab der die üblichen
 * Tage gezählt werden. Stimmt der Schlüssel der Ablage, ist ihr Inhalt das Netz, das ein Neubau ergäbe.
 */
function schluesselVon(db: Db, tabellen: Linientabelle[], heute: string): string {
  const h = createHash('sha1');
  const datei = db.memory ? null : statSync(db.name);
  h.update(JSON.stringify([FASSUNG, KARTEN_ZOOM, KARTEN_LINIENSICHT ? KARTEN_SCHEIBEN : null, datei ? [datei.size, datei.mtimeMs] : null, datumAusIndex(heute, -wochentag(heute))]));
  for (const t of tabellen) h.update(`${t.routen.join(',')}|${t.halte.join(',')}|${t.nebenhalte ? JSON.stringify(t.nebenhalte) : ''}\n`);
  return h.digest('hex');
}

/**
 * Das Netz der Karte: aus der Ablage, wenn sie zum Stand passt, sonst neu gebaut und abgelegt. Ohne `pfad` wird
 * immer gebaut. Eine unlesbare Ablage ist kein Fehler, nur ein Neubau.
 */
export async function ladeKartennetz(db: Db, tabellen: Linientabelle[], heute: string, pfad?: string, melde: (t: string) => void = () => {}): Promise<Kartennetz> {
  const schluessel = pfad ? schluesselVon(db, tabellen, heute) : '';
  if (pfad) {
    try {
      const ablage = deserialize(readFileSync(pfad)) as { schluessel: string; daten: Netzdaten };
      if (ablage.schluessel === schluessel) return kartennetzAus(ablage.daten);
    } catch {
      // Keine oder eine unbrauchbare Ablage: neu bauen.
    }
  }
  const beginn = Date.now();
  const daten = await baueNetzdaten(db, tabellen, heute);
  if (pfad) {
    try {
      writeFileSync(`${pfad}.neu`, serialize({ schluessel, daten }));
      renameSync(`${pfad}.neu`, pfad);
      melde(`Karte: Liniennetz neu gebaut und abgelegt (${Math.round((Date.now() - beginn) / 100) / 10} s)`);
    } catch (fehler) {
      melde(`Karte: Das Liniennetz ließ sich nicht ablegen (${fehler instanceof Error ? fehler.message : fehler})`);
    }
  }
  return kartennetzAus(daten);
}
