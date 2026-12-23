import { join } from 'node:path';
import Database from 'better-sqlite3';
import { ergaenzeOrtsnamen } from '../gtfs/ortsnamen.js';

// Ergänzt fehlende Orte in Haltnamen einer vorhandenen Datenbank, ohne den Feed neu einzulesen: nach einer neuen Regel in ortsnamen.ts.
const daten = process.env.DATA_DIR ?? './data';
try {
  const db = new Database(join(daten, 'gtfs.sqlite'), { fileMustExist: true });
  const geaendert = ergaenzeOrtsnamen(db);
  db.close();
  console.log(`${geaendert} Namen ergänzt. Danach den Server neu starten.`);
} catch (fehler) {
  console.error(`Fehlgeschlagen: ${fehler instanceof Error ? fehler.message : fehler}`);
  process.exit(1);
}
