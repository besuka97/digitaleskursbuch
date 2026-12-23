import { appendFileSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importiereGtfs } from '../gtfs/importieren.js';
import { oeffneDb, type Db } from '../gtfs/db.js';

export const minifeedOrdner = join(dirname(fileURLToPath(import.meta.url)), 'minifeed');

export function tmpOrdner(): string {
  return mkdtempSync(join(tmpdir(), 'kursbuch-test-'));
}

/** Importiert den Minifeed (optional ohne einzelne Dateien) in eine temporäre Datenbank. */
export async function importiereMinifeed(o: { ohne?: string[]; ziel?: string; anpassen?: (ordner: string) => void; heute?: string } = {}): Promise<Db> {
  let quelle = minifeedOrdner;
  if (o.ohne?.length || o.anpassen) {
    quelle = join(tmpOrdner(), 'feed');
    cpSync(minifeedOrdner, quelle, { recursive: true });
    for (const datei of o.ohne ?? []) rmSync(join(quelle, datei));
    o.anpassen?.(quelle);
  }
  const ziel = o.ziel ?? join(tmpOrdner(), 'gtfs.sqlite');
  await importiereGtfs({ quelle, zielDb: ziel, heute: o.heute });
  return oeffneDb(ziel);
}

/**
 * Ergänzt den Feed (über `anpassen`) um die Tram 7 mit Steigangaben: Wendeschleife am Anfang (zwei Steige,
 * ein Halt) und Europaplatz mitten in der Fahrt (zwei Steige nacheinander, zwei Halte). `e2` hält dort nur einmal,
 * `e3` fährt die Gegenrichtung.
 */
export function mitDoppelhalt(ordner: string): void {
  const pfad = join(ordner, 'stops.txt');
  const zeilen = readFileSync(pfad, 'utf8').trimEnd().split('\n');
  const halt = (id: string, name: string, eltern: string, steig: string) => `"${id}","${name}","49.0","8.4","${eltern ? '' : '1'}","${eltern}","${steig}"`;
  writeFileSync(
    pfad,
    [
      `${zeilen[0]},platform_code`,
      ...zeilen.slice(1).map((z) => `${z},""`),
      halt('E', 'Europaplatz', '', ''), halt('E:3', 'Europaplatz', 'E', '3'), halt('E:5', 'Europaplatz', 'E', '5'),
      halt('W', 'Wendeschleife', '', ''), halt('W:1', 'Wendeschleife', 'W', '1'), halt('W:2', 'Wendeschleife', 'W', '2'),
      halt('V', 'Vorort', '', ''), halt('N', 'Nordend', '', ''),
    ].join('\n') + '\n',
  );
  appendFileSync(join(ordner, 'routes.txt'), 'r7,A,7,,0,,\n');
  appendFileSync(join(ordner, 'trips.txt'), 'r7,wt,e1,Nordend,0\nr7,wt,e2,Nordend,0\nr7,wt,e3,Vorort,1\n');
  appendFileSync(
    join(ordner, 'stop_times.txt'),
    [
      'e1,12:00:00,12:00:00,W:1,1', 'e1,12:02:00,12:02:00,W:2,2', 'e1,12:05:00,12:05:00,V,3',
      'e1,12:10:00,12:10:30,E:3,4', 'e1,12:11:00,12:11:30,E:5,5', 'e1,12:15:00,12:15:00,N,6',
      'e2,13:05:00,13:05:00,V,1', 'e2,13:10:00,13:10:00,E:3,2', 'e2,13:15:00,13:15:00,N,3',
      'e3,14:00:00,14:00:00,N,1', 'e3,14:05:00,14:05:00,E:5,2', 'e3,14:06:00,14:06:00,E:3,3', 'e3,14:10:00,14:10:00,V,4',
    ].join('\n') + '\n',
  );
}
