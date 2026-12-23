// Kontrolle der Kalenderregeln: Welche Linie bekommt über welchen Schritt welche Feiertags- und Schulferienregel?
import { join } from 'node:path';
import { feedMeta, oeffneDb } from '../gtfs/db.js';
import { heuteIso } from '../kalender/datum.js';
import type { FeiertagsGebiet } from '../kalender/feiertage.js';
import { oeffneRegeln, type Schritt } from '../kalender/regeln.js';
import { oeffneSchulferien } from '../kalender/schulferien.js';
import { erstelleTabellenDienst } from '../tabelle/tabelleBauen.js';
import { oeffneVerzeichnis } from '../vorlagen/verzeichnis.js';

const daten = process.env.DATA_DIR ?? './data';
const einzeln = process.argv.includes('--linien');
const db = oeffneDb(join(daten, 'gtfs.sqlite'));
const melde = (t: string) => console.log(t);
const verzeichnis = oeffneVerzeichnis(join(daten, 'vorlagen'), db, melde);
const gebiet = (process.env.FEIERTAGE ?? 'DE').toUpperCase() as FeiertagsGebiet;
const schulferien = oeffneSchulferien(daten, melde);
const meta = feedMeta(db);
const aus = (process.env.KALENDERREGELN ?? '').trim().toLowerCase() === 'aus';
const regeln = oeffneRegeln({ ordner: aus ? null : join(daten, 'regeln'), feiertagsGebiet: gebiet, schulferien, feedVon: meta.von, feedBis: meta.bis, protokoll: melde });
const dienst = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: gebiet, heute: heuteIso, protokoll: melde, schulferien, regeln });
console.log(`Betriebsart: ${regeln.betriebsart()}\n`);

const SCHRITT: Record<Schritt, string> = { ausnahme: 'Ausnahme', fernverkehr: 'Fernverkehr', lage: 'Lage', vorgabe: 'Vorgabe', fest: 'festes Regime' };
const zaehler = { feiertage: new Map<string, number>(), schulferien: new Map<string, number>() };
const zaehle = (art: 'feiertage' | 'schulferien', name: string | null, schritt: Schritt) => {
  const text = `${name ?? 'keine'} (${SCHRITT[schritt]})`;
  zaehler[art].set(text, (zaehler[art].get(text) ?? 0) + 1);
};
let linien = 0;
for (let seite = 1; ; seite++) {
  const s = verzeichnis.linien({ seite, seitenGroesse: 500 });
  for (const l of s.linien) {
    const r = dienst.regelnFuer(l.vorlagen[0].id);
    if (!r) continue;
    linien++;
    zaehle('feiertage', r.feiertageName, r.schritte.feiertage);
    zaehle('schulferien', r.schulferienName, r.schritte.schulferien);
    if (einzeln) {
      console.log(
        `${l.name.padEnd(12)} ${l.unternehmen.slice(0, 40).padEnd(40)} Feiertage: ${r.feiertageName} (${SCHRITT[r.schritte.feiertage]}) · Schulferien: ${r.schulferienName ?? 'keine'} (${SCHRITT[r.schritte.schulferien]})`,
      );
    }
  }
  if (seite * 500 >= s.gesamt) break;
}
if (einzeln) console.log('');
console.log(`${linien} Linien`);
for (const [art, titel] of [['feiertage', 'Feiertage'], ['schulferien', 'Schulferien']] as const) {
  console.log(`\n${titel}:`);
  for (const [text, n] of [...zaehler[art]].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(6)}  ${text}`);
}
verzeichnis.schliessen();
