import { join } from 'node:path';
import { oeffneDb } from '../gtfs/db.js';
import { erzeugeVorlagen } from '../vorlagen/generator.js';

const daten = process.env.DATA_DIR ?? './data';
const db = oeffneDb(join(daten, 'gtfs.sqlite'));
const ergebnis = erzeugeVorlagen(db, join(daten, 'vorlagen'), {
  force: process.argv.includes('--force'),
  // Vorgabe: nur Tabellen je Linie. Linienfamilien und Strecken dauern bei großen Feeds lange und entstehen nur auf Wunsch.
  nurLinien: !process.argv.includes('--gesamt'),
  fortschritt: (t) => console.log(t),
});
console.log(
  `Vorlagen geschrieben: ${ergebnis.geschrieben}, vorhandene belassen: ${ergebnis.uebersprungen}` +
    (ergebnis.bearbeitet > 0 ? ` (davon ${ergebnis.bearbeitet} in der Verwaltung bearbeitet und deshalb nicht überschrieben)` : ''),
);
