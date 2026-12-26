import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import type { KartenAusschnitt } from '@kursbuch/shared';
import { importiereMinifeed, tmpOrdner } from '../testdaten/minifeed.js';
import { erstelleTabellenDienst } from '../tabelle/tabelleBauen.js';
import { erzeugeVorlagen } from '../vorlagen/generator.js';
import { oeffneVerzeichnis } from '../vorlagen/verzeichnis.js';
import { baueApp } from '../api/app.js';

test('Betriebshalt: Ein Halt ohne Ein- und Ausstieg mitten in der Fahrt fehlt in der Fahrtansicht und zählt auf der Karte nicht', async () => {
  // Linie 9 fährt P – Q – R und hält in Q nur betrieblich.
  const db = await importiereMinifeed({
    anpassen: (ordner) => {
      const pfad = join(ordner, 'stop_times.txt');
      const zeilen = readFileSync(pfad, 'utf8').trimEnd().split('\n').map((z, i) => z + (i === 0 ? ',pickup_type,drop_off_type' : ',0,0'));
      writeFileSync(pfad, [...zeilen, 's9,10:00:00,10:00:00,P,1,0,0', 's9,10:10:00,10:12:00,Q,2,1,1', 's9,10:20:00,10:20:00,R,3,0,0', ''].join('\n'));
      appendFileSync(join(ordner, 'stops.txt'), '"P","Pfalzplatz","50.0","7.0","",""\n"Q","Quellweg","50.0","7.1","",""\n"R","Rheinufer","50.0","7.2","",""\n');
      appendFileSync(join(ordner, 'routes.txt'), 'r9,A,9,,0,,\n');
      appendFileSync(join(ordner, 'trips.txt'), 'r9,sa,s9,Rheinufer,0\n');
    },
  });
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const verzeichnis = oeffneVerzeichnis(ordner, db, () => {});
  const dienst = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });
  const app = baueApp({ db, verzeichnis, dienst, heute: () => '2026-12-21' });

  const halte = async (mehr: string) => ((await app.inject(`/api/fahrt?id=s9${mehr}`)).json() as { halte: { name: string }[] }).halte.map((h) => h.name);
  expect(await halte('')).toEqual(['Pfalzplatz', 'Rheinufer']);
  expect(await halte('&betrieb=1')).toEqual(['Pfalzplatz', 'Quellweg', 'Rheinufer']);

  // Auf der Karte führt die Linie ohne Halt von P nach R, und die Strecke nennt ihre beiden Stationen.
  const k = (await app.inject('/api/karte?west=6.9&sued=49.9&ost=7.3&nord=50.1&zoom=13')).json() as KartenAusschnitt;
  expect(k.strecken.map((s) => [...(s.namen ?? [])].sort())).toEqual([['Pfalzplatz', 'Rheinufer']]);
});
