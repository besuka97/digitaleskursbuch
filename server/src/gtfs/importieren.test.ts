import { appendFileSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { importiereMinifeed, minifeedOrdner, tmpOrdner } from '../testdaten/minifeed.js';
import { feedMeta, oeffneDb } from './db.js';
import { importiereGtfs } from './importieren.js';
import { leseQuellen } from './quelle.js';

test('Import des Minifeeds', async () => {
  const db = await importiereMinifeed();
  expect(feedMeta(db)).toMatchObject({ von: '2026-12-21', bis: '2027-01-03' });
  expect(db.prepare("SELECT ab FROM stop_times WHERE trip_id='nacht' AND seq=1").pluck().get()).toBe(88200);
  expect(db.prepare("SELECT bahnhof_id FROM stops WHERE stop_id='de:1:5:0:2'").pluck().get()).toBe('de:1:5');
  expect(db.prepare("SELECT bahnhof_id FROM stops WHERE stop_id='A:2'").pluck().get()).toBe('A');
  expect(db.prepare("SELECT name FROM bahnhoefe WHERE bahnhof_id='B'").pluck().get()).toBe('Rathaus, Markt');
  const wt = db.prepare("SELECT bitmaske FROM dienste WHERE service_id='wt'").pluck().get() as Buffer;
  expect([...wt].slice(0, 7)).toEqual([1, 1, 1, 0, 0, 0, 0]); // 24.12. und 25.12. fallen aus
});

test('Feed ohne calendar.txt und ohne feed_info.txt', async () => {
  const db = await importiereMinifeed({ ohne: ['calendar.txt', 'feed_info.txt'] });
  expect(feedMeta(db)).toMatchObject({ von: '2026-12-24', bis: '2027-01-01' }); // nur calendar_dates
});

test('fehlende Pflichtdatei bricht ab und lässt vorhandene Datenbank stehen', async () => {
  const vorhandeneDb = (await importiereMinifeed()).name;
  await expect(importiereMinifeed({ ohne: ['stop_times.txt'], ziel: vorhandeneDb })).rejects.toThrow(/stop_times/);
  expect(feedMeta(oeffneDb(vorhandeneDb)).von).toBe('2026-12-21');
});

test('ein Dienst mit Laufzeit 2020–2099 verschiebt den Fahrplanzeitraum nicht aus der Gegenwart', async () => {
  const db = await importiereMinifeed({
    ohne: ['feed_info.txt'],
    heute: '2026-12-22',
    anpassen: (ordner) => appendFileSync(join(ordner, 'calendar.txt'), 'ewig,1,1,1,1,1,1,1,20200101,20991231\n'),
  });
  const { von, bis } = feedMeta(db);
  expect(von <= '2026-12-21' && von >= '2026-11-01').toBe(true);
  expect(bis >= '2027-01-03').toBe(true);
  const wt = db.prepare("SELECT bitmaske FROM dienste WHERE service_id='wt'").pluck().get() as Buffer;
  expect([...wt].filter(Boolean).length).toBeGreaterThan(0);
});

test('zwei Feeds: IDs bleiben getrennt, Bahnhöfe mit IFOPT fallen zusammen, der Zeitraum umfasst beide', async () => {
  const spaeter = join(tmpOrdner(), 'feed');
  cpSync(minifeedOrdner, spaeter, { recursive: true });
  // Der zweite Feed gilt eine Woche länger.
  writeFileSync(join(spaeter, 'feed_info.txt'), readFileSync(join(spaeter, 'feed_info.txt'), 'utf8').replace('20270103', '20270110'));
  const ziel = join(tmpOrdner(), 'gtfs.sqlite');
  await importiereGtfs({ quelle: [`a=${minifeedOrdner}`, `b=${spaeter}`], zielDb: ziel });
  const db = oeffneDb(ziel);
  const zahl = (sql: string) => db.prepare(sql).pluck().get() as number;

  const fahrten = zahl('SELECT count(*) FROM trips');
  expect(fahrten).toBe(2 * zahl("SELECT count(*) FROM trips WHERE trip_id LIKE 'a:%'"));
  // Jede Fahrt findet Route, Dienst und Halte ihres eigenen Feeds.
  expect(zahl('SELECT count(*) FROM trips t JOIN routes r USING (route_id) JOIN dienste d USING (service_id)')).toBe(fahrten);
  expect(zahl('SELECT count(*) FROM stop_times st LEFT JOIN stops s USING (stop_id) WHERE s.stop_id IS NULL')).toBe(0);

  expect(db.prepare("SELECT DISTINCT bahnhof_id FROM stops WHERE stop_id IN ('a:de:1:5:0:2', 'b:de:1:5:0:2')").pluck().all()).toEqual(['de:1:5']);
  expect(db.prepare("SELECT bahnhof_id FROM stops WHERE stop_id IN ('a:A:2', 'b:A:2') ORDER BY 1").pluck().all()).toEqual(['a:A', 'b:A']);

  expect(feedMeta(db)).toMatchObject({ von: '2026-12-21', bis: '2027-01-10', feeds: [{ kennung: 'a', bis: '2027-01-03' }, { kennung: 'b', bis: '2027-01-10' }] });
  expect((db.prepare("SELECT bitmaske FROM dienste WHERE service_id='a:wt'").pluck().get() as Buffer).length).toBe(21);
});

test('ein Feed ohne ein Verkehrsmittel: dessen Routen, Fahrten und Halte entfallen nur dort', async () => {
  const ziel = join(tmpOrdner(), 'gtfs.sqlite');
  await importiereGtfs({
    quelle: [],
    feeds: [{ kennung: 'a', quelle: minifeedOrdner }, { kennung: 'b', quelle: minifeedOrdner, ohneVerkehrsmittel: ['tram'] }],
    zielDb: ziel,
  });
  const db = oeffneDb(ziel);
  const zahl = (sql: string) => db.prepare(sql).pluck().get() as number;
  // Die Linie 1 des Minifeeds ist die einzige Straßenbahn.
  expect(db.prepare("SELECT route_id FROM routes WHERE short_name = '1'").pluck().all()).toEqual(['a:r1']);
  expect(zahl("SELECT count(*) FROM trips WHERE route_id = 'a:r1'")).toBeGreaterThan(0);
  expect(zahl("SELECT count(*) FROM trips WHERE trip_id LIKE 'b:%'")).toBe(zahl("SELECT count(*) FROM trips WHERE trip_id LIKE 'a:%' AND route_id <> 'a:r1'"));
  expect(zahl('SELECT count(*) FROM stop_times st LEFT JOIN trips t USING (trip_id) WHERE t.trip_id IS NULL')).toBe(0);
  expect(feedMeta(db).feeds.map((f) => f.ohneVerkehrsmittel)).toEqual([undefined, ['tram']]);
});

test('Kennungen der Feeds: aus dem Dateinamen, doppelte werden abgelehnt', () => {
  expect(leseQuellen(['https://example.org/gtfs/de_KVV.gtfs.zip', 'delfi=/daten/x.zip'])).toEqual([
    { kennung: 'de-kvv', quelle: 'https://example.org/gtfs/de_KVV.gtfs.zip' },
    { kennung: 'delfi', quelle: '/daten/x.zip' },
  ]);
  expect(leseQuellen(['/daten/feed.zip'])).toEqual([{ kennung: '', quelle: '/daten/feed.zip' }]);
  expect(() => leseQuellen(['/a/feed.zip', '/b/feed.zip'])).toThrow(/mehrfach/);
});

test('Stichtag eines Feeds: Was vorher endet, bildet keine Linie, die Fahrten bleiben', async () => {
  const feed = join(tmpOrdner(), 'feed');
  cpSync(minifeedOrdner, feed, { recursive: true });
  // Die Linie 9 fährt nur bis zum 22.12., die übrigen bis in den Januar.
  appendFileSync(join(feed, 'calendar.txt'), 'alt,1,1,1,1,1,1,1,20261221,20261222\n');
  appendFileSync(join(feed, 'routes.txt'), 'r9,A,9,,3,,\n');
  appendFileSync(join(feed, 'trips.txt'), 'r9,alt,alt1,Rathaus,0\n');
  appendFileSync(join(feed, 'stop_times.txt'), 'alt1,07:00:00,07:00:00,A:1,1\nalt1,07:05:00,07:05:00,B,2\n');
  const linien = async (tabellenAb?: string) => {
    const ziel = join(tmpOrdner(), 'gtfs.sqlite');
    await importiereGtfs({ quelle: [], feeds: [{ kennung: 'a', quelle: feed, ...(tabellenAb ? { tabellenAb } : {}) }], zielDb: ziel });
    const db = oeffneDb(ziel);
    return { namen: db.prepare('SELECT name FROM linien ORDER BY name').pluck().all() as string[], fahrten: db.prepare("SELECT count(*) FROM trips WHERE route_id = 'a:r9'").pluck().get() };
  };
  const ohne = await linien();
  expect(ohne.namen).toContain('9');
  const mit = await linien('2026-12-23');
  expect(mit.namen).toEqual(ohne.namen.filter((n) => n !== '9'));
  expect(mit.fahrten).toBe(1);
  // Der Stichtag am letzten Verkehrstag lässt die Linie noch gelten.
  expect((await linien('2026-12-22')).namen).toContain('9');
});
