import { join } from 'node:path';
import { VERKEHRSMITTEL } from '@kursbuch/shared';
import { oeffneDb } from '../gtfs/db.js';
import { erzeugeVorlagen } from '../vorlagen/generator.js';

const daten = process.env.DATA_DIR ?? './data';
const db = oeffneDb(join(daten, 'gtfs.sqlite'));
// --verkehrsmittel=fernverkehr: nur die Linien dieses Verkehrsmittels (ohne Gesamtvorlagen), etwa nach einer
// Änderung am Generator, die nur sie betrifft.
const nur = process.argv.find((a) => a.startsWith('--verkehrsmittel='))?.slice('--verkehrsmittel='.length);
if (nur !== undefined && !VERKEHRSMITTEL.some((v) => v.id === nur)) {
  console.error(`Unbekanntes Verkehrsmittel "${nur}". Erlaubt: ${VERKEHRSMITTEL.map((v) => v.id).join(', ')}`);
  process.exit(1);
}
const linien = nur === undefined ? undefined : new Set(db.prepare('SELECT linie_id FROM linien WHERE verkehrsmittel = ?').pluck().all(nur) as number[]);
const ergebnis = erzeugeVorlagen(db, join(daten, 'vorlagen'), {
  linien,
  force: process.argv.includes('--force'),
  // --getrennt: je Richtung eine eigene Vorlage, auch wo die Rückrichtung das Spiegelbild der Hinrichtung ist.
  getrennt: process.argv.includes('--getrennt'),
  // Vorgabe: nur Tabellen je Linie. Linienfamilien und Strecken dauern bei großen Feeds lange und entstehen nur auf Wunsch.
  nurLinien: !process.argv.includes('--gesamt'),
  fortschritt: (t) => console.log(t),
});
console.log(
  `Vorlagen geschrieben: ${ergebnis.geschrieben}, vorhandene belassen: ${ergebnis.uebersprungen}` +
    (ergebnis.bearbeitet > 0 ? ` (davon ${ergebnis.bearbeitet} in der Verwaltung bearbeitet und deshalb nicht überschrieben)` : ''),
);
