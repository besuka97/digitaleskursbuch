import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import type { KartenAusschnitt, KartenWeg } from '@kursbuch/shared';
import { importiereMinifeed, tmpOrdner } from '../testdaten/minifeed.js';
import { erstelleTabellenDienst } from '../tabelle/tabelleBauen.js';
import { erzeugeVorlagen } from '../vorlagen/generator.js';
import { oeffneVerzeichnis } from '../vorlagen/verzeichnis.js';
import { baueApp } from '../api/app.js';

test('Weg für eine Tabelle: über alle Halte der Bahn statt über den Sprung der Eillinie oder den Bus, mit den Linien, die zwei Stationen des Wegs bedienen', async () => {
  // Tram 9 hält P – Q – R – S, die Eillinie 9E fährt P – S ohne Halt, Bus 90 fährt P – X – S nebenher.
  const db = await importiereMinifeed({
    anpassen: (ordner) => {
      appendFileSync(
        join(ordner, 'stops.txt'),
        '"P","Pfalzplatz","50.0","7.0","",""\n"Q","Quellweg","50.0","7.05","",""\n"R","Rheinufer","50.0","7.1","",""\n"S","Südtor","50.0","7.15","",""\n"XA","Xaverweg","50.005","7.07","",""\n',
      );
      appendFileSync(join(ordner, 'routes.txt'), 'r9,A,9,,0,,\nr9e,A,9E,,0,,\nr90,A,90,,3,,\n');
      appendFileSync(join(ordner, 'trips.txt'), 'r9,sa,s9,Südtor,0\nr9e,sa,s9e,Südtor,0\nr90,sa,s90,Südtor,0\n');
      const pfad = join(ordner, 'stop_times.txt');
      writeFileSync(pfad, [
        readFileSync(pfad, 'utf8').trimEnd(),
        's9,10:00:00,10:00:00,P,1', 's9,10:05:00,10:05:00,Q,2', 's9,10:10:00,10:10:00,R,3', 's9,10:15:00,10:15:00,S,4',
        's9e,11:00:00,11:00:00,P,1', 's9e,11:10:00,11:10:00,S,2',
        's90,12:00:00,12:00:00,P,1', 's90,12:10:00,12:10:00,XA,2', 's90,12:20:00,12:20:00,S,3', '',
      ].join('\n'));
    },
  });
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const verzeichnis = oeffneVerzeichnis(ordner, db, () => {});
  const dienst = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });
  const app = baueApp({ db, verzeichnis, dienst, heute: () => '2026-12-21' });

  const k = (await app.inject('/api/karte?west=6.9&sued=49.9&ost=7.3&nord=50.1&zoom=14')).json() as KartenAusschnitt;
  const id = (name: string) => k.stationen.find((s) => s.name === name)!.id;
  const weg = (await app.inject(`/api/karte/weg?ueber=${encodeURIComponent([id('Pfalzplatz'), id('Südtor')].join(','))}`)).json() as KartenWeg;
  expect(weg.stationen.map((s) => s.name)).toEqual(['Pfalzplatz', 'Quellweg', 'Rheinufer', 'Südtor']);
  // Der Bus bedient zwar beide Enden, gehört aber nicht zum Verkehrsmittel des Wegs.
  expect(weg.linien.map((l) => l.name).sort()).toEqual(['9', '9E']);
  expect(weg.linien.every((l) => l.routeIds.length > 0)).toBe(true);

  // Ein Zwischenpunkt lenkt den Weg um; wohin nichts fährt, dahin führt keiner.
  const ueberX = (await app.inject(`/api/karte/weg?ueber=${encodeURIComponent([id('Pfalzplatz'), id('Xaverweg'), id('Südtor')].join(','))}`)).json() as KartenWeg;
  expect(ueberX.stationen.map((s) => s.name)).toEqual(['Pfalzplatz', 'Xaverweg', 'Südtor']);
  const fern = (await app.inject('/api/karte?west=6&sued=50.5&ost=7&nord=51.5&zoom=14')).json() as KartenAusschnitt;
  expect((await app.inject(`/api/karte/weg?ueber=${encodeURIComponent([id('Pfalzplatz'), fern.stationen[0]!.id].join(','))}`)).statusCode).toBe(404);
});
