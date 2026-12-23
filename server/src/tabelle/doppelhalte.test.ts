import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import type { Tabelle } from '@kursbuch/shared';
import { importiereMinifeed, mitDoppelhalt, tmpOrdner } from '../testdaten/minifeed.js';
import { erzeugeVorlagen, vorlagenStamm } from '../vorlagen/generator.js';
import { oeffneVerzeichnis } from '../vorlagen/verzeichnis.js';
import { erstelleTabellenDienst } from './tabelleBauen.js';

test('zwei Steige desselben Bahnhofs nacheinander: zwei Zeilen mit eigenen Zeiten und Steig; die Wendeschleife bleibt ein Halt', async () => {
  const db = await importiereMinifeed({ anpassen: mitDoppelhalt });
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const zeile = (ref: string) => ({ kind: 'station', rowId: ref, stationId: ref, stopRef: ref, stationRowMode: 'BOTH', inSortingArea: true });
  writeFileSync(
    join(ordner, 'schleife.json'),
    JSON.stringify({
      schemaVersion: 1,
      timetable: {
        identifier: '7', title: 'Schleife', direction: 'Nordend', lineFilterMode: 'positive', linePrimaryText: '7',
        lineHardExcludeText: '', includedRouteTypes: ['0'],
        routeSections: [{ id: 's', name: '', indentationLevel: 0, rows: [zeile('W:2'), zeile('V'), zeile('E:5'), zeile('N')] }],
      },
    }),
  );
  writeFileSync(
    join(ordner, 'steige.json'),
    JSON.stringify({
      schemaVersion: 1,
      timetable: {
        identifier: '7', title: 'Steige', direction: 'Nordend', lineFilterMode: 'positive', linePrimaryText: '7',
        lineHardExcludeText: '', includedRouteTypes: ['0'],
        routeSections: [{ id: 's', name: '', indentationLevel: 0, rows: [zeile('V'), zeile('E:5'), zeile('N')].flatMap((z) => (z.stopRef === 'E:5' ? [zeile('E:3'), z] : [z])) }],
      },
    }),
  );
  // Wie eine Linie mit Schleife: Vorort steht unten noch einmal. Die Gegenrichtung (e3: Nordend, Europaplatz,
  // Europaplatz, Vorort) trifft damit drei Zeilen in passender Reihenfolge.
  writeFileSync(
    join(ordner, 'schleifenzeile.json'),
    JSON.stringify({
      schemaVersion: 1,
      timetable: {
        identifier: '7', title: 'Schleifenzeile', direction: 'Nordend', lineFilterMode: 'positive', linePrimaryText: '7',
        lineHardExcludeText: '', includedRouteTypes: ['0'],
        routeSections: [{
          id: 's', name: '', indentationLevel: 0,
          rows: [zeile('V'), { ...zeile('E'), rowId: 'e1', stationId: 'e1' }, { ...zeile('E'), rowId: 'e2', stationId: 'e2' }, zeile('N'), { ...zeile('V'), rowId: 'v2', stationId: 'v2' }],
        }],
      },
    }),
  );
  const verzeichnis = oeffneVerzeichnis(ordner, db, () => {});
  const dienst = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });
  // Die erzeugte Vorlage nennt am Doppelhalt je Zeile den Grundsteig.
  const erzeugt = JSON.parse(readFileSync(join(ordner, 'verkehrsbetriebe-a', `${vorlagenStamm('7', 'r7')}-h.json`), 'utf8'));
  expect(erzeugt.timetable.routeSections[0].rows.map((z: { basePlatform?: string }) => z.basePlatform)).toEqual([undefined, undefined, 'E:3', 'E:5', undefined]);
  const t = dienst.tabelle(`${vorlagenStamm('7', 'r7')}-h`, { art: 'mo-fr' }) as Tabelle;

  expect(t.zeilen.map((z) => z.name)).toEqual(['Wendeschleife', 'Vorort', 'Europaplatz', 'Europaplatz', 'Nordend']);
  expect(t.zeilen.map((z) => z.steig)).toEqual([undefined, undefined, '3', '5', undefined]);
  // e1: Abfahrt am Abfahrtssteig der Schleife (12:02), dann Steig 3 (12:10:30) und Steig 5 (12:11:30)
  expect(t.spalten[0].zellen).toEqual([43320, 43500, 43830, 43890, 44100]);
  // e2 hält nur an Steig 3
  expect(t.spalten[1].zellen).toEqual([null, 47100, 47400, '|', 47700]);
  // Die Gegenrichtung (e3) trifft nur die beiden Europaplatz-Zeilen in passender Reihenfolge: Das ist keine Fahrt dieser Tabelle.
  expect(t.spalten).toHaveLength(2);

  // Eine einzelne Zeile fasst beide Steige zusammen (Ankunft Steig 1 bzw. 3, Abfahrt Steig 2 bzw. 5): kein Steig an der Zeile.
  const schleife = dienst.tabelle('schleife', { art: 'mo-fr' }) as Tabelle;
  expect(schleife.spalten[0].zellen).toEqual([43320, 43500, 43890, 44100]);
  expect(schleife.zeilen.map((z) => z.steig)).toEqual([undefined, undefined, undefined, undefined]);

  // Steigscharf von Hand: Jede Zeile trifft nur ihren Steig. e2 hält nicht an Steig 5.
  const steige = dienst.tabelle('steige', { art: 'mo-fr' }) as Tabelle;
  expect(steige.zeilen.map((z) => z.steig)).toEqual([undefined, '3', '5', undefined]);
  expect(steige.spalten.map((s) => s.zellen)).toEqual([[43500, 43830, 43890, 44100], [47100, 47400, '|', 47700]]);

  // Eine Fahrt, die rückwärts gelesen mehr Zeilen trifft als vorwärts, gehört in die Gegenrichtung.
  const schleifenzeile = dienst.tabelle('schleifenzeile', { art: 'mo-fr' }) as Tabelle;
  expect(schleifenzeile.spalten.map((s) => s.zellen[0])).toEqual([43500, 47100]);
});
