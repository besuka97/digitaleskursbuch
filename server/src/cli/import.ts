import { join } from 'node:path';
import { importiereGtfs } from '../gtfs/importieren.js';
import { teileQuellen } from '../gtfs/quelle.js';

const quelle = process.argv.length > 2 ? process.argv.slice(2) : teileQuellen(process.env.GTFS_URL ?? '');
if (quelle.length === 0) {
  console.error('Aufruf: npm run import -- <URL, ZIP-Datei oder Ordner> [weitere Feeds, je wahlweise kennung=quelle]   (oder GTFS_URL setzen)');
  process.exit(1);
}
const zielDb = join(process.env.DATA_DIR ?? './data', 'gtfs.sqlite');
const start = Date.now();
importiereGtfs({ quelle, zielDb, fortschritt: (t) => console.log(t) }).then(
  () => console.log(`Fertig nach ${Math.round((Date.now() - start) / 1000)} s: ${zielDb}`),
  (fehler) => {
    console.error(`Import fehlgeschlagen: ${fehler instanceof Error ? fehler.message : fehler}`);
    process.exit(1);
  },
);
