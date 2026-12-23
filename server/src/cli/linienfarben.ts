import { join } from 'node:path';
import { LINIENFARBEN_ORDNER } from '../linienfarben.js';
import { ladeLinienfarben } from '../linienfarbenLaden.js';

// Holt die Linienfarben-Sammlung neu in den Datenordner, etwa um sie zu aktualisieren. Der Server holt sie
// beim Start selbst, solange der Ordner fehlt, und liest sie nur beim Start.
const daten = process.env.DATA_DIR ?? './data';
const geladen = await ladeLinienfarben(daten, console.error);
console.log(geladen === 0 ? 'Nichts geladen.' : `${geladen} Dateien abgelegt in ${join(daten, LINIENFARBEN_ORDNER)}. Danach den Server neu starten.`);
if (geladen === 0) process.exit(1);
