import { join } from 'node:path';
import Database from 'better-sqlite3';
import { KORREKTUR_DATEI, leseVerkehrsmittelKorrekturen } from '../gtfs/korrekturen.js';
import { trageKorrekturenNach } from '../gtfs/korrekturNachtragen.js';

// Bringt den vorhandenen Bestand auf den Stand von verkehrsmittel.json (ohne Datei: auf den des Feeds): ohne Import; neu entstehen nur die Vorlagen der betroffenen Linien.
const daten = process.env.DATA_DIR ?? './data';
try {
  const korrektur = leseVerkehrsmittelKorrekturen(join(daten, KORREKTUR_DATEI));
  const db = new Database(join(daten, 'gtfs.sqlite'), { fileMustExist: true });
  const { linien, erzeugt, angepasst } = trageKorrekturenNach(db, join(daten, 'vorlagen'), korrektur);
  db.close();
  console.log(`Verkehrsmittel geändert: ${linien} Linien; ${erzeugt} Vorlagen neu erzeugt, ${angepasst} weitere angepasst. Danach den Server neu starten.`);
} catch (fehler) {
  console.error(`Fehlgeschlagen: ${fehler instanceof Error ? fehler.message : fehler}`);
  process.exit(1);
}
