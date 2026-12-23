import { join } from 'node:path';
import Database from 'better-sqlite3';
import { berechneAbleitungen } from '../gtfs/ableitungen.js';
import { KORREKTUR_DATEI, leseVerkehrsmittelKorrekturen } from '../gtfs/korrekturen.js';

// Berechnet Linien und Laufwege neu, ohne den Feed neu einzulesen: nach geänderten Korrekturen in verkehrsmittel.json.
const daten = process.env.DATA_DIR ?? './data';
const start = Date.now();
try {
  const korrektur = leseVerkehrsmittelKorrekturen(join(daten, KORREKTUR_DATEI));
  const db = new Database(join(daten, 'gtfs.sqlite'), { fileMustExist: true });
  db.pragma('cache_size = -400000');
  berechneAbleitungen(db, (t) => console.log(t), korrektur);
  db.exec('ANALYZE');
  db.close();
  console.log(`Fertig nach ${Math.round((Date.now() - start) / 1000)} s. Danach Vorlagen neu erzeugen und den Server neu starten.`);
} catch (fehler) {
  console.error(`Fehlgeschlagen: ${fehler instanceof Error ? fehler.message : fehler}`);
  process.exit(1);
}
