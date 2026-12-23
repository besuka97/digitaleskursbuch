// Prüflauf: baut für jede Vorlage die Tabellen und meldet Dauer, Größe und Auffälligkeiten.
import { join } from 'node:path';
import type { Tabelle } from '@kursbuch/shared';
import { oeffneDb } from '../gtfs/db.js';
import { heuteIso } from '../kalender/datum.js';
import { oeffneSchulferien } from '../kalender/schulferien.js';
import type { FeiertagsGebiet } from '../kalender/feiertage.js';
import { erstelleTabellenDienst } from '../tabelle/tabelleBauen.js';
import { oeffneVerzeichnis } from '../vorlagen/verzeichnis.js';

const daten = process.env.DATA_DIR ?? './data';
const grenze = Number(process.argv[2] ?? Infinity);
const db = oeffneDb(join(daten, 'gtfs.sqlite'));
const start = Date.now();
const verzeichnis = oeffneVerzeichnis(join(daten, 'vorlagen'), db, (t) => console.log(t));
console.log(`Verzeichnis eingelesen in ${Date.now() - start} ms`);
const dienst = erstelleTabellenDienst({
  db, verzeichnis, feiertagsGebiet: (process.env.FEIERTAGE ?? 'DE') as FeiertagsGebiet, heute: heuteIso, schulferien: oeffneSchulferien(daten, console.log), protokoll: (t) => console.log(t), cacheGroesse: 1,
});

const ids: string[] = [];
for (let seite = 1; ; seite++) {
  const s = verzeichnis.linien({ seite, seitenGroesse: 500 });
  for (const l of s.linien) for (const v of l.vorlagen) ids.push(v.id);
  if (seite * 500 >= s.gesamt) break;
}
const auswahl = ids.slice(0, grenze);
const ergebnisse: { id: string; ms: number; spalten: number; fussnoten: number; mitFussnote: number; sondertage: number; leer: boolean }[] = [];
for (const id of auswahl) {
  const t0 = performance.now();
  const t = dienst.tabelle(id, { art: 'mo-fr' }) as Tabelle;
  const ms = performance.now() - t0;
  const sa = dienst.tabelle(id, { art: 'sa' }) as Tabelle;
  const so = dienst.tabelle(id, { art: 'so' }) as Tabelle;
  ergebnisse.push({
    id, ms, spalten: t.spalten.length, fussnoten: t.fussnoten.length,
    mitFussnote: t.spalten.filter((s) => s.fussnote).length, sondertage: t.sondertage.length,
    leer: t.spalten.length + sa.spalten.length + so.spalten.length === 0,
  });
}
verzeichnis.schliessen();

const zeiten = ergebnisse.map((e) => e.ms).sort((a, b) => a - b);
const spalten = ergebnisse.reduce((s, e) => s + e.spalten, 0);
const mitFussnote = ergebnisse.reduce((s, e) => s + e.mitFussnote, 0);
console.log(`Vorlagen geprüft: ${ergebnisse.length} von ${ids.length}`);
console.log(`Mo–Fr kalt: Median ${zeiten[Math.floor(zeiten.length / 2)]?.toFixed(0)} ms, 95 % ${zeiten[Math.floor(zeiten.length * 0.95)]?.toFixed(0)} ms, Maximum ${zeiten[zeiten.length - 1]?.toFixed(0)} ms`);
console.log(`Spalten gesamt ${spalten}, mit Fußnote ${mitFussnote} (${((100 * mitFussnote) / Math.max(1, spalten)).toFixed(1)} %)`);
console.log(`Ohne Fahrten an allen drei Tagesarten: ${ergebnisse.filter((e) => e.leer).length}`);
const zeige = (titel: string, liste: typeof ergebnisse) => {
  console.log(titel);
  for (const e of liste) console.log(`  ${e.ms.toFixed(0).padStart(5)} ms  ${String(e.spalten).padStart(4)} Sp.  ${String(e.fussnoten).padStart(3)} Fn.  ${String(e.sondertage).padStart(2)} Sondert.  ${e.id}`);
};
zeige('Langsamste:', [...ergebnisse].sort((a, b) => b.ms - a.ms).slice(0, 10));
zeige('Meiste Spalten:', [...ergebnisse].sort((a, b) => b.spalten - a.spalten).slice(0, 10));
zeige('Meiste Fußnoten:', [...ergebnisse].sort((a, b) => b.fussnoten - a.fussnoten).slice(0, 10));
