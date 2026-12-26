import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { erstelleMeldungen } from '../admin/meldungen.js';
import { erstelleZugang } from '../admin/zugang.js';
import { baueBetrieb, type Betrieb } from '../betrieb.js';
import { oeffneDb } from '../gtfs/db.js';
import { berechneBestandNeu, importiereGtfs, legeLeereDbAn } from '../gtfs/importieren.js';
import { bereiteFeeds } from '../import/ablage.js';
import type { ImportLauf } from '../import/auftrag.js';
import { erzeugeVorlagen } from '../vorlagen/generator.js';
import { ADMIN_TEST_PASSWORT } from './adminApp.js';
import { importiereMinifeed, minifeedOrdner, tmpOrdner } from './minifeed.js';

export const BETRIEB_HEUTE = '2026-12-21';

/** Der Import im selben Prozess statt als eigener: gleiche Schritte, ohne Prozessstart. */
export const importImProzess: ImportLauf = async (a, melde, vorVorlagen) => {
  if (a.optionen.ohneEinlesen) berechneBestandNeu({ zielDb: a.dbPfad, fortschritt: melde });
  else {
    const { herunterladen, nurFeed } = a.optionen;
    const feeds = await bereiteFeeds(a.feeds, dirname(a.dbPfad), { holen: herunterladen ? 'alle' : 'fehlende', nurFeed: herunterladen === 'nur' ? nurFeed : undefined, melde });
    if (herunterladen === 'nur') return;
    await importiereGtfs({ quelle: [], feeds, zielDb: a.dbPfad, fortschritt: melde, heute: BETRIEB_HEUTE });
  }
  vorVorlagen();
  const db = oeffneDb(a.dbPfad);
  try {
    erzeugeVorlagen(db, a.vorlagenOrdner, { force: a.optionen.vorlagen === 'alle', nurLinien: a.optionen.nurLinien });
  } finally {
    db.close();
  }
};

/** Ein Server ohne Fahrplandaten, wie nach dem ersten Start mit Verwaltung. `schliesse` nach dem Test rufen. */
export function leererBetrieb(o: { katalog?: Parameters<typeof baueBetrieb>[0]['katalog'] } = {}): Betrieb & { daten: string } {
  const daten = tmpOrdner();
  legeLeereDbAn(join(daten, 'gtfs.sqlite'), BETRIEB_HEUTE);
  return betriebUeber(daten, o);
}

/** Ein Server mit dem importierten Minifeed und seinen Vorlagen. `vorStart` legt vorher Dateien in den Datenordner. `schliesse` nach dem Test rufen. */
export async function minifeedBetrieb(vorStart?: (daten: string) => void): Promise<Betrieb & { daten: string }> {
  const daten = tmpOrdner();
  (await importiereMinifeed({ ziel: join(daten, 'gtfs.sqlite'), heute: BETRIEB_HEUTE })).close();
  vorStart?.(daten);
  return betriebUeber(daten);
}

function betriebUeber(daten: string, o: { katalog?: Parameters<typeof baueBetrieb>[0]['katalog'] } = {}): Betrieb & { daten: string } {
  const betrieb = baueBetrieb({
    daten, feiertagsGebiet: 'DE', regelnAus: true, meldungen: erstelleMeldungen({ ausgabe: () => {} }),
    zugang: erstelleZugang({ passwort: ADMIN_TEST_PASSWORT, warte: async () => {} }),
    importLauf: importImProzess, katalog: o.katalog ?? (async () => []),
    einstellungen: { feiertage: 'DE', kalenderregeln: 'aus', gtfsUrl: null, datenOrdner: daten, port: 0, proxyVertrauen: false },
    version: '0.0.0', gestartetAm: '2026-12-21T00:00:00.000Z', heute: () => BETRIEB_HEUTE, schonfristMs: 0,
  });
  return Object.assign(betrieb, { daten });
}

/** Der Minifeed ein zweites Mal, als Feed eines anderen Landes mit eigenen Unternehmen. */
export function zweiterFeed(): string {
  const ordner = join(tmpOrdner(), 'feed');
  cpSync(minifeedOrdner, ordner, { recursive: true });
  const pfad = join(ordner, 'agency.txt');
  writeFileSync(pfad, readFileSync(pfad, 'utf8').replace('Verkehrsbetriebe A', 'Régie A').replace('Taxi B', 'Taxi Lyon').replace('Busbetrieb C', 'Cars C'));
  return ordner;
}
