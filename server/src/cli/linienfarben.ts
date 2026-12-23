import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LINIENFARBEN_ORDNER } from '../linienfarben.js';

// Holt die Linienfarben-Sammlung von Träwelling (github.com/Traewelling/line-colors, CC0) in den Datenordner.
// Der Server liest sie beim Start; im Betrieb wird nichts abgerufen.
const QUELLE = 'https://raw.githubusercontent.com/Traewelling/line-colors/main/';
const DATEIEN = ['line-colors.csv', 'line-colors-AT.csv', 'line-colors-CH.csv', 'line-colors-LU.csv', 'line-colors-SE.csv', 'line-colors-FI.csv'];

const ordner = join(process.env.DATA_DIR ?? './data', LINIENFARBEN_ORDNER);
mkdirSync(ordner, { recursive: true });
let fehler = 0;
for (const datei of DATEIEN) {
  try {
    const antwort = await fetch(QUELLE + datei);
    if (!antwort.ok) throw new Error(`Antwort ${antwort.status}`);
    const text = await antwort.text();
    if (!text.split('\n', 1)[0]!.includes('lineName')) throw new Error('unerwarteter Inhalt');
    // Erst vollständig schreiben, dann ersetzen: Ein abgebrochener Abruf lässt die alte Datei stehen.
    const ziel = join(ordner, datei);
    writeFileSync(`${ziel}.neu`, text);
    renameSync(`${ziel}.neu`, ziel);
    console.log(`${datei}: ${text.trim().split('\n').length - 1} Linien`);
  } catch (f) {
    fehler++;
    console.error(`${datei}: nicht geladen (${f instanceof Error ? f.message : f})`);
  }
}
console.log(fehler === DATEIEN.length ? 'Nichts geladen.' : `Abgelegt in ${ordner}. Danach den Server neu starten.`);
if (fehler === DATEIEN.length) process.exit(1);
