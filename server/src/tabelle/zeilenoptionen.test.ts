import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import type { Tabelle } from '@kursbuch/shared';
import { importiereMinifeed, mitDoppelhalt, tmpOrdner } from '../testdaten/minifeed.js';
import { oeffneVerzeichnis } from '../vorlagen/verzeichnis.js';
import { erstelleTabellenDienst, type TabellenDienst } from './tabelleBauen.js';

/**
 * Tram 7 aus `mitDoppelhalt`, dazu: e4 hält statt am Europaplatz an der Nachbarstation „Europaplatz oben“ (Steig 7),
 * e5 hält am Europaplatz nur an Steig 5.  Abfahrten: e1 12:xx, e2 13:xx, e4 15:xx, e5 16:xx.
 */
let dienst: TabellenDienst;
const E1 = 0, E2 = 1, E4 = 2, E5 = 3;

beforeAll(async () => {
  const db = await importiereMinifeed({
    anpassen: (o) => {
      mitDoppelhalt(o);
      appendFileSync(join(o, 'stops.txt'), '"O","Europaplatz oben","49.0","8.4","1","",""\n"O:7","Europaplatz oben","49.0","8.4","","O","7"\n');
      appendFileSync(join(o, 'trips.txt'), 'r7,wt,e4,Nordend,0\nr7,wt,e5,Nordend,0\n');
      appendFileSync(
        join(o, 'stop_times.txt'),
        'e4,15:05:00,15:05:00,V,1\ne4,15:10:00,15:10:00,O:7,2\ne4,15:15:00,15:15:00,N,3\n' +
          'e5,16:05:00,16:05:00,V,1\ne5,16:10:00,16:10:00,E:5,2\ne5,16:15:00,16:15:00,N,3\n',
      );
    },
  });
  const ordner = tmpOrdner();
  const zeile = (ref: string, mehr: object = {}) => ({ kind: 'station', rowId: ref, stationId: ref, stopRef: ref, stationRowMode: 'BOTH', inSortingArea: true, ...mehr });
  const vorlage = (name: string, rows: object[]) =>
    writeFileSync(
      join(ordner, `${name}.json`),
      JSON.stringify({
        schemaVersion: 1,
        timetable: {
          identifier: '7', title: name, direction: 'Nordend', lineFilterMode: 'positive', linePrimaryText: '7',
          lineHardExcludeText: '', includedRouteTypes: ['0'], routeSections: [{ id: 's', name: '', indentationLevel: 0, rows }],
        },
      }),
    );
  vorlage('zusammen', [zeile('V'), zeile('E', { stops: ['E', 'O'], basePlatform: 'E:3', label: 'Europaplatz (alle)' }), zeile('N')]);
  vorlage('zwei', [zeile('V'), zeile('E', { stationId: 'e-a', rowId: 'a', basePlatform: 'E:3' }), zeile('E', { stationId: 'e-b', rowId: 'b', basePlatform: 'E:5' }), zeile('N')]);
  vorlage('streng', [zeile('V'), zeile('E:5', { stops: ['E:5'] }), zeile('N')]);
  const verzeichnis = oeffneVerzeichnis(ordner, db, () => {});
  dienst = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });
});

const tabelle = (id: string) => dienst.tabelle(id, { art: 'mo-fr' }) as Tabelle;
const zelle = (t: Tabelle, spalte: number, zeile: number) => [t.spalten[spalte].zellen[zeile], t.spalten[spalte].zellenSteige?.[zeile] ?? null];

test('eine Zeile für zwei Stationen mit Grundsteig: eigener Name, abweichende Steige stehen an der Zeit', () => {
  const t = tabelle('zusammen');
  expect(t.zeilen[1]).toMatchObject({ name: 'Europaplatz (alle)', steig: '3' });
  expect(zelle(t, E1, 1)).toEqual([43890, null]); // hält an Steig 3 und 5: ein Halt, der Grundsteig ist dabei
  expect(zelle(t, E2, 1)).toEqual([47400, null]); // Grundsteig
  expect(zelle(t, E4, 1)).toEqual([54600, '7']); // die andere Station
  expect(zelle(t, E5, 1)).toEqual([58200, '5']); // anderer Steig derselben Station
});

test('zwei Zeilen desselben Bahnhofs mit Grundsteig: wer nur einmal hält, steht in der Zeile seines Steigs', () => {
  const t = tabelle('zwei');
  expect(t.zeilen.map((z) => z.steig)).toEqual([undefined, '3', '5', undefined]);
  expect(t.spalten[E1].zellen).toEqual([43500, 43830, 43890, 44100]);
  expect(t.spalten[E2].zellen).toEqual([47100, 47400, '|', 47700]);
  expect(t.spalten[E5].zellen).toEqual([57900, '|', 58200, 58500]);
  expect(t.spalten.every((s) => !s.zellenSteige?.some(Boolean))).toBe(true);
});

test('Zeile mit festgelegtem Steig trifft nur diesen', () => {
  const t = tabelle('streng');
  expect(t.spalten.map((s) => s.zellen[1])).toEqual([43890, '|', '|', 58200]);
});
