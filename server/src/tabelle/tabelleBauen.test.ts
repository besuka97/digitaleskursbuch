import { appendFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import type { Tabelle, Tagesgruppe } from '@kursbuch/shared';
import { importiereMinifeed, minifeedOrdner, tmpOrdner } from '../testdaten/minifeed.js';
import { importiereGtfs } from '../gtfs/importieren.js';
import { erzeugeVorlagen, vorlagenStamm } from '../vorlagen/generator.js';
import { oeffneVerzeichnis, type VorlagenVerzeichnis } from '../vorlagen/verzeichnis.js';
import { feedMeta, oeffneDb } from '../gtfs/db.js';
import { oeffneRegeln } from '../kalender/regeln.js';
import { pruefeVorlage } from '../vorlagen/datei.js';
import { erstelleTabellenDienst, type TabellenDienst } from './tabelleBauen.js';

let dienst: TabellenDienst;
let verzeichnis: VorlagenVerzeichnis;
let id1h: string;
let idBus21xH: string;
const meldungen: string[] = [];

beforeAll(async () => {
  const db = await importiereMinifeed();
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false, getrennt: true });
  const zeile = (ref: string) => ({ kind: 'station', rowId: ref, stationId: ref, stopRef: ref, stationRowMode: 'BOTH', inSortingArea: true });
  writeFileSync(
    join(ordner, 'hand.json'),
    JSON.stringify({
      schemaVersion: 1,
      timetable: {
        identifier: '1', title: 'Hand', direction: 'Kronenplatz', lineFilterMode: 'positive', linePrimaryText: '1',
        lineHardExcludeText: '', includedRouteTypes: ['0'],
        routeSections: [{ id: 's', name: '', indentationLevel: 0, rows: [zeile('A'), zeile('gibtsnicht'), zeile('C')] }],
      },
    }),
  );
  writeFileSync(
    join(ordner, 'umweg.json'),
    JSON.stringify({
      schemaVersion: 1,
      timetable: {
        identifier: '1', title: 'Umweg', direction: 'Endstation', lineFilterMode: 'positive', linePrimaryText: '1',
        lineHardExcludeText: '', includedRouteTypes: ['0'],
        routeSections: [{ id: 's', name: '', indentationLevel: 0, rows: [zeile('A'), zeile('F'), zeile('C'), zeile('de:1:5')] }],
      },
    }),
  );
  const ohneStation = (ref: string) => ({ kind: 'station', rowId: ref, stopRef: ref, stationRowMode: 'BOTH', inSortingArea: true });
  writeFileSync(
    join(ordner, 'ohnestation.json'),
    JSON.stringify({
      schemaVersion: 1,
      timetable: {
        identifier: '1', title: 'Ohne', direction: '', lineFilterMode: 'positive', linePrimaryText: '1',
        lineHardExcludeText: '', includedRouteTypes: ['0'],
        routeSections: [{ id: 's', name: '', indentationLevel: 0, rows: [ohneStation('A'), ohneStation('B'), ohneStation('C')] }],
      },
    }),
  );
  writeFileSync(
    join(ordner, 'veraltet.json'),
    JSON.stringify({
      schemaVersion: 1,
      timetable: {
        identifier: '1', title: 'Veraltet', direction: '', lineFilterMode: 'positive', linePrimaryText: '1',
        lineHardExcludeText: '', includedRouteTypes: ['0'],
        routeSections: [{ id: 's', name: '', indentationLevel: 0, rows: [zeile('A'), zeile('C')] }],
      },
      kursbuch: { routeIds: ['route-aus-altem-feed'] },
    }),
  );
  writeFileSync(
    join(ordner, 'anab.json'),
    JSON.stringify({
      schemaVersion: 1,
      timetable: {
        identifier: '1', title: 'AnAb', direction: '', lineFilterMode: 'positive', linePrimaryText: '1',
        lineHardExcludeText: '', includedRouteTypes: ['0'],
        routeSections: [{
          id: 's', name: '', indentationLevel: 0,
          rows: [
            zeile('A'),
            { ...zeile('F'), separatorAfter: true },
            { ...zeile('C'), rowId: 'c-an', stationRowMode: 'ARRIVAL' },
            { ...zeile('C'), rowId: 'c-ab', stationRowMode: 'DEPARTURE' },
            zeile('de:1:5'),
          ],
        }],
      },
    }),
  );
  writeFileSync(
    join(ordner, 'gesamt-hand.json'),
    JSON.stringify({
      schemaVersion: 1,
      timetable: {
        identifier: 'Strecke', title: 'Hauptbahnhof → Gartenstadt', direction: 'Gartenstadt', lineFilterMode: 'positive', linePrimaryText: '1, 21',
        lineHardExcludeText: '', includedRouteTypes: ['0', '3'],
        routeSections: [{ id: 's', name: '', indentationLevel: 0, rows: ['A', 'B', 'C', 'F', 'G'].map(zeile) }],
      },
      kursbuch: { art: 'strecke', routeIds: ['r1', 'r21a'], linien: [`${vorlagenStamm('1', 'r1')}`, `${vorlagenStamm('21', 'r21a')}`, 'gibt-es-nicht'] },
    }),
  );
  verzeichnis = oeffneVerzeichnis(ordner, db, () => {});
  id1h = verzeichnis.linien({ verkehrsmittel: 'tram', unternehmen: 'Verkehrsbetriebe A', seite: 1, seitenGroesse: 9 }).linien[0].vorlagen[0].id;
  idBus21xH = verzeichnis.linien({ unternehmen: 'Busbetrieb C', seite: 1, seitenGroesse: 9 }).linien[0].vorlagen[0].id;
  dienst = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: (t) => meldungen.push(t) });
});

test('Mo–Fr: Eilfahrt, Kurzläufer, Zusammenfassung, Sondertage', () => {
  const t = dienst.tabelle(id1h, { art: 'mo-fr' }) as Tabelle;
  expect(t.zeilen.map((z) => z.name)).toEqual(['Hauptbahnhof', 'Rathaus, Markt', 'Kronenplatz', 'Durlacher Tor', 'Endstation']);
  expect(t.sondertage).toEqual([]); // 24.12. und 31.12. zählen zum Samstag
  // 8:30 nur einmal; die Nachtfahrt (Betriebstag 24:30) steht als 0:30 des Folgetags vorn
  expect(t.spalten.map((s) => s.zellen[0])).toEqual([1800, 28800, 29400, 30000, 30600]);
  expect(t.spalten[2].zellen).toEqual([29400, '|', 29880, '|', 30360]); // Eilfahrt
  expect(t.spalten[3].zellen.slice(3)).toEqual([null, null]); // Kurzläufer endet am Kronenplatz
  // Die Nachtfahrt fährt nicht montags (kein Betrieb in der Nacht davor), der Rest täglich
  expect(t.spalten.map((s) => s.fussnote !== null)).toEqual([true, false, false, false, false]);
  expect(t.tage.anzahl).toBe(6);
});

test('Tagesarten gelten ab heute, auf Wunsch ab Feed-Beginn', async () => {
  const db = await importiereMinifeed();
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const d = erstelleTabellenDienst({ db, verzeichnis: oeffneVerzeichnis(ordner, db, () => {}), feiertagsGebiet: 'DE', heute: () => '2026-12-30', protokoll: () => {} });
  const abHeute = d.tabelle(id1h, { art: 'mo-fr' }) as Tabelle;
  const mitVergangenen = d.tabelle(id1h, { art: 'mo-fr' }, false, true) as Tabelle;
  expect(abHeute.tage.von >= '2026-12-30').toBe(true);
  expect(mitVergangenen.tage.von).toBe('2026-12-21');
  expect(mitVergangenen.tage.anzahl).toBeGreaterThan(abHeute.tage.anzahl);
  // Eine Tagesgruppe, die ganz in der Vergangenheit liegt, gibt es nur mit vergangenen Tagen.
  const heutige = new Set((d.tagesgruppen(id1h) as Tagesgruppe[]).map((g) => g.id));
  const vorbei = (d.tagesgruppen(id1h, true) as Tagesgruppe[]).find((g) => !heutige.has(g.id))!;
  expect((d.tabelle(id1h, { art: 'gruppen', ids: [vorbei.id] }, false, true) as Tabelle).tage.von).toBe(vorbei.beispielTag);
  expect(d.tabelle(id1h, { art: 'gruppen', ids: [vorbei.id] })).toEqual({ fehler: 'gruppe-unbekannt' });
});

test('Einzeltag 24.12. zeigt den Sonderfahrplan ohne Fußnoten', () => {
  const t = dienst.tabelle(id1h, { art: 'tag', datum: '2026-12-24' }) as Tabelle;
  expect(t.spalten.map((s) => s.zellen[0])).toEqual([1800, 32400]); // 0:30 aus dem Betriebstag 23.12.
  expect(t.fussnoten).toEqual([]);
  expect(t.sondertage).toEqual([]);
});

test('Bereich über Werktag und Feiertag erzeugt Beschränkungen', () => {
  const t = dienst.tabelle(id1h, { art: 'bereich', von: '2026-12-23', bis: '2026-12-25' }) as Tabelle;
  expect(t.spalten.every((s) => s.fussnote !== null)).toBe(true);
  expect(t.fussnoten.length).toBe(4);
  const zeichen = new Set(t.fussnoten.map((f) => f.zeichen));
  expect(t.spalten.every((s) => zeichen.has(s.fussnote!))).toBe(true);
});

test('Tage ohne Fahrten → leere Tabelle, kein Fehler', () => {
  const t = dienst.tabelle(idBus21xH, { art: 'so' }) as Tabelle;
  expect(t.spalten).toEqual([]);
  expect(t.zeilen.length).toBeGreaterThan(0);
});

test('Vorlage mit unbekanntem stopRef: Zeile fehlt, Rest steht', () => {
  const t = dienst.tabelle('hand', { art: 'mo-fr' }) as Tabelle;
  expect(t.zeilen).toHaveLength(2);
  expect(t.spalten.length).toBeGreaterThan(0);
  expect(t.spalten[0].nach).toBe('Endstation'); // Fahrt geht über die Tabelle hinaus
  expect(meldungen.join()).toContain('gibtsnicht');
});

test('Tagesgruppen-Auswahl liefert genau die Tage der Gruppe', () => {
  const g = dienst.tagesgruppen(id1h) as Tagesgruppe[];
  // 24.12. und 31.12. bilden eine Gruppe: Sonderfahrt um 9:00 und die Nachtfahrt aus dem Vortag
  const tabellen = g.filter((x) => x.anzahl === 2).map((x) => dienst.tabelle(id1h, { art: 'gruppen', ids: [x.id] }) as Tabelle);
  const t = tabellen.find((x) => x.spalten.some((s) => s.zellen[0] === 32400))!;
  expect(t.spalten.map((s) => s.zellen[0])).toEqual([1800, 32400]);
  expect(t.tage.anzahl).toBe(2);
  expect(dienst.tabelle(id1h, { art: 'gruppen', ids: ['00000000'] })).toEqual({ fehler: 'gruppe-unbekannt' });
});

test('unbekannte Vorlage', () => {
  expect(dienst.tabelle('nix', { art: 'sa' })).toEqual({ fehler: 'vorlage-unbekannt' });
});

test('Zeilen, an denen in dieser Ansicht keine Fahrt hält, werden ausgeblendet', () => {
  const t = dienst.tabelle('umweg', { art: 'mo-fr' }) as Tabelle;
  expect(t.zeilen.map((z) => z.name)).toEqual(['Hauptbahnhof', 'Kronenplatz', 'Endstation']); // Friedhof fehlt
  expect(t.spalten[1].zellen).toEqual([28800, 29400, 30000]);
});

test('auf Wunsch bleiben auch Zeilen ohne Halt stehen: So haben alle Tage dieselben Zeilen', () => {
  const t = dienst.tabelle('umweg', { art: 'mo-fr' }, false, false, true) as Tabelle;
  expect(t.zeilen.map((z) => z.name)).toContain('Friedhof');
  expect(t.zeilen).toHaveLength(4);
  for (const s of t.spalten) expect(s.zellen).toHaveLength(4);
  // Die übliche Ansicht bleibt davon unberührt (eigener Platz im Zwischenspeicher).
  expect((dienst.tabelle('umweg', { art: 'mo-fr' }) as Tabelle).zeilen).toHaveLength(3);
});

test('Haltzeilen ohne stationId fallen nicht zu einer Zeile zusammen', () => {
  expect(dienst.tabelle('ohnestation', { art: 'mo-fr' })).toMatchObject({ zeilen: [{}, {}, {}] });
  expect((dienst.tabelle('ohnestation', { art: 'mo-fr' }) as Tabelle).spalten.length).toBeGreaterThan(0);
});

test('Routenliste aus einem alten Feed: Linienfilter greift, der Fall wird gemeldet', () => {
  expect((dienst.tabelle('veraltet', { art: 'mo-fr' }) as Tabelle).spalten.length).toBeGreaterThan(0);
  expect(meldungen.join()).toContain('veraltet');
});

test('Halt ohne Zeitangabe im Feed wird als Halt gezeigt, nicht als Durchfahrt', async () => {
  const db = await importiereMinifeed({
    anpassen: (o) => {
      const pfad = join(o, 'stop_times.txt');
      writeFileSync(pfad, readFileSync(pfad, 'utf8').replace('t0800,08:10:00,08:10:00,C,3', 't0800,,,C,3'));
    },
  });
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const verzeichnis = oeffneVerzeichnis(ordner, db, () => {});
  const d = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });
  const t = d.tabelle(id1h, { art: 'mo-fr' }) as Tabelle;
  const acht = t.spalten.find((s) => s.zellen[0] === 8 * 3600)!;
  expect(acht.zellen[2]).toBe('h');
  verzeichnis.schliessen();
});

test('Fahrten nach Mitternacht gehören zum Kalendertag und stehen vorn', () => {
  // „nacht“ fährt laut Feed am Betriebstag Mo–Fr um 24:30, also dienstags bis samstags um 0:30.
  const dienstag = dienst.tabelle(id1h, { art: 'tag', datum: '2026-12-22' }) as Tabelle;
  expect(dienstag.spalten[0].zellen[0]).toBe(30 * 60);
  const montag = dienst.tabelle(id1h, { art: 'tag', datum: '2026-12-21' }) as Tabelle;
  expect(montag.spalten.some((s) => s.zellen[0] === 30 * 60 || s.zellen[0] === 24 * 3600 + 30 * 60)).toBe(false);
});

test('Wendeschleife: zweiter Halt am Endbahnhof ist kein „weiter nach …“', async () => {
  const db = await importiereMinifeed({
    anpassen: (o) => {
      const pfad = join(o, 'stop_times.txt');
      // t0800 fährt nach der Ankunft (8:20) noch zum Abfahrtssteig desselben Bahnhofs (8:22)
      writeFileSync(pfad, readFileSync(pfad, 'utf8').trimEnd() + '\nt0800,08:22:00,08:22:00,de:1:5:0:2,6\n');
    },
  });
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const verzeichnis = oeffneVerzeichnis(ordner, db, () => {});
  const d = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });
  const acht = (d.tabelle(id1h, { art: 'mo-fr' }) as Tabelle).spalten.find((s) => s.zellen[0] === 8 * 3600)!;
  expect(acht.nach).toBeNull();
  expect(acht.zellen[4]).toBe(8 * 3600 + 20 * 60); // Ankunft, nicht die Zeit am Abfahrtssteig
  verzeichnis.schliessen();
});

test('getrennte An-/Ab-Zeilen zeigen Ankunft und Abfahrt; Trennlinie einer ausgeblendeten Zeile wandert zur Zeile davor', () => {
  const t = dienst.tabelle('anab', { art: 'mo-fr' }) as Tabelle;
  expect(t.zeilen.map((z) => `${z.name} ${z.art}${z.trennlinie ? ' /' : ''}`)).toEqual([
    'Hauptbahnhof ab /', // erster Halt: nur Abfahrt. Friedhof (ausgeblendet) trug die Trennlinie
    'Kronenplatz an /', // zwischen Ankunft und Abfahrt steht immer eine Trennlinie
    'Kronenplatz ab',
    'Endstation an', // letzter Halt: nur Ankunft
  ]);
  const acht = t.spalten.find((s) => s.zellen[0] === 8 * 3600)!;
  expect(acht.zellen.slice(1, 3)).toEqual([8 * 3600 + 600, 8 * 3600 + 600]);
  const kurz = t.spalten.find((s) => s.zellen[0] === 8 * 3600 + 20 * 60)!; // endet am Kronenplatz
  expect(kurz.zellen.slice(1)).toEqual([8 * 3600 + 30 * 60, null, null]);
});

test('Zugnummer und Durchbindung über block_id: Weiterfahrt als andere Linie ja, Wende zurück nein', async () => {
  const db = await importiereMinifeed({
    anpassen: (o) => {
      const trips = join(o, 'trips.txt');
      const zeilen = readFileSync(trips, 'utf8').trim().split('\n');
      const zusatz: Record<string, string> = { t0800: '4711,u1', t0830: '0077,u2', r0900: '0077,u2', t0810: '500,' };
      writeFileSync(
        trips,
        [
          `${zeilen[0]},trip_short_name,block_id`,
          ...zeilen.slice(1).map((z) => `${z},${zusatz[z.split(',')[2]] ?? ','}`),
          'r9,wt,weiter,Xantener Weg,0,4712,u1',
          'r9,wt,gleicheNummer,Xantener Weg,0,500,', // ohne Umlauf, aber Zugnummer wie t0810
          // Zwei Züge ohne Umlauf mit derselben Zugnummer: RE 5 endet am Kronenplatz, RB 7 fährt dort zehn Minuten später weiter.
          'rz1,wt,zugA,Kronenplatz,0,900,',
          'rz2,wt,zugB,Ypsilonplatz,0,900,',
          // Dasselbe mit Nummer 901, die Weiterfahrt aber nur mittwochs.
          'rz1,wt,zugD,Kronenplatz,0,901,',
          'rz2,mi,zugE,Ypsilonplatz,0,901,',
        ].join('\n') + '\n',
      );
      appendFileSync(join(o, 'calendar.txt'), 'mi,0,0,1,0,0,0,0,20261221,20270103\n');
      writeFileSync(join(o, 'routes.txt'), readFileSync(join(o, 'routes.txt'), 'utf8').trimEnd() + '\nr9,A,9,,0,,\nrz1,A,RE 5,,2,,\nrz2,A,RB 7,,2,,\n');
      // „weiter“ übernimmt das Fahrzeug von t0800 an der Endstation (an 8:20) und fährt um 8:25 als Linie 9 weiter
      writeFileSync(
        join(o, 'stop_times.txt'),
        readFileSync(join(o, 'stop_times.txt'), 'utf8').trimEnd() + '\nweiter,08:25:00,08:25:00,de:1:5:0:2,1\nweiter,08:40:00,08:40:00,X,2\n' +
          'gleicheNummer,08:30:00,08:30:00,de:1:5:0:2,1\ngleicheNummer,08:45:00,08:45:00,X,2\n' +
          'zugA,09:00:00,09:00:00,A:1,1\nzugA,09:10:00,09:10:00,B,2\nzugA,09:20:00,09:20:00,C,3\n' +
          'zugB,09:30:00,09:30:00,C,1\nzugB,09:40:00,09:40:00,X,2\nzugB,09:50:00,09:50:00,Y,3\n' +
          'zugD,11:00:00,11:00:00,A:1,1\nzugD,11:20:00,11:20:00,C,2\n' +
          'zugE,11:30:00,11:30:00,C,1\nzugE,11:50:00,11:50:00,Y,2\n',
      );
    },
  });
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const zeile = (ref: string) => ({ kind: 'station', rowId: ref, stationId: ref, stopRef: ref, stationRowMode: 'BOTH', inSortingArea: true });
  const vorlage = (ganzeRoute: boolean, routeIds?: string[]) =>
    JSON.stringify({
      kursbuch: routeIds ? { art: 'strecke', routeIds } : undefined,
      schemaVersion: 1,
      timetable: {
        identifier: '1', title: 'Durch', direction: '', lineFilterMode: 'positive', linePrimaryText: '1', lineHardExcludeText: '',
        includedRouteTypes: ['0'], includeFullRoute: ganzeRoute,
        routeSections: [{ id: 's', name: '', indentationLevel: 0, rows: [zeile('A'), zeile('C'), zeile('de:1:5'), zeile('X')] }],
      },
    });
  writeFileSync(join(ordner, 'ganz.json'), vorlage(true));
  writeFileSync(join(ordner, 'teil.json'), vorlage(false));
  writeFileSync(join(ordner, 'nullen.json'), JSON.stringify({ ...JSON.parse(vorlage(false)), kursbuch: { zugnummernMitNullen: true } }));
  writeFileSync(join(ordner, 'beide-1-9.json'), vorlage(true, ['r1', 'r9']));
  writeFileSync(join(ordner, 'beide-9-1.json'), vorlage(true, ['r9', 'r1']));
  const verzeichnis = oeffneVerzeichnis(ordner, db, () => {});
  const d = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });
  const t = d.tabelle(id1h, { art: 'mo-fr' }) as Tabelle;
  const um = (sekunden: number) => t.spalten.find((s) => s.zellen[0] === sekunden)!;
  expect(um(8 * 3600)).toMatchObject({ zugnummer: '4711', durchNach: { linie: '9', ort: 'Xantener Weg' }, durchVon: null });
  // Gleiche Zugnummer allein (t0810 an 8:26, „gleicheNummer“ ab 8:30 am selben Bahnhof) zählt bei der Straßenbahn nicht:
  // Dort ist sie oft eine laufende Nummer, die auch fremde Linien tragen.
  expect(um(8 * 3600 + 10 * 60)).toMatchObject({ zugnummer: '500', durchNach: null });
  // Bei der Eisenbahn gilt sie hilfsweise: RE 5 fährt als RB 7 weiter.
  const re5 = verzeichnis.linien({ suche: 'RE 5', seite: 1, seitenGroesse: 5 }).linien.find((l) => l.name === 'RE 5')!;
  const zug = (d.tabelle(re5.vorlagen[0]!.id, { art: 'mo-fr' }) as Tabelle).spalten.find((s) => s.zugnummer === '900')!;
  expect(zug.durchNach).toMatchObject({ linie: 'RB 7' });
  // Die Einzelansicht der Fahrt nennt die Weiterfahrt mit ihrem Laufweg, und umgekehrt die Fahrt davor.
  const kette = d.fahrt('zugA')!.ketten;
  expect(kette).toHaveLength(1);
  expect(kette[0]).toMatchObject({ davor: [], immer: true, danach: [{ id: 'zugB', linie: 'RB 7', zugnummer: '900' }] });
  expect(kette[0]!.danach[0]!.halte.map((h) => h.ab)).toEqual([9.5 * 3600, 9 * 3600 + 40 * 60, 9 * 3600 + 50 * 60]);
  expect(d.fahrt('zugB')!.ketten[0]).toMatchObject({ davor: [{ id: 'zugA', linie: 'RE 5' }], danach: [] });
  // Fährt die Weiterfahrt nur an manchen Tagen, steht das dabei. Für einen bestimmten Tag gefragt, nennt die
  // Einzelansicht nur, was an diesem Tag gilt: mittwochs die Weiterfahrt, montags keine.
  expect(d.fahrt('zugD')!.ketten).toMatchObject([{ immer: false, danach: [{ id: 'zugE' }] }]);
  expect(d.fahrt('zugD', '2026-12-23')!.ketten).toMatchObject([{ immer: true, danach: [{ id: 'zugE' }] }]);
  expect(d.fahrt('zugD', '2026-12-21')!.ketten).toEqual([]);
  // Eine Straßenbahn mit zufällig gleicher Nummer ist auch dort keine Durchbindung.
  expect(d.fahrt('t0810')!.ketten).toEqual([]);
  // Die Gültigkeit gilt genau dieser Fahrt: Muster zwischen ihrem ersten und letzten Verkehrstag, nicht das der Tabelle.
  expect(d.fahrt('t0810')!.gueltigkeit).toEqual({ text: 'Mo-Do[vS+S]', von: '2026-12-21', bis: '2026-12-30', anzahl: 6 });
  // t0830 und die Rückfahrt r0900 teilen Umlauf und Zugnummer (Wagennummer im Feed), aber das Fahrzeug wendet nur
  expect(um(8 * 3600 + 30 * 60)).toMatchObject({ zugnummer: '77', durchNach: null });
  // Im Feed heißt sie „0077“: Die führenden Nullen stehen nur, wenn die Vorlage es wünscht.
  expect((d.tabelle('nullen', { art: 'mo-fr' }) as Tabelle).spalten.find((s) => s.zellen[0] === 8 * 3600 + 30 * 60)!.zugnummer).toBe('0077');
  // „Ganze Route einschließen“: Die Weiterfahrt als Linie 9 füllt die Zeile Xantener Weg derselben Spalte
  const ganz = (d.tabelle('ganz', { art: 'mo-fr' }) as Tabelle).spalten.find((s) => s.zellen[0] === 8 * 3600)!;
  expect(ganz.zellen).toEqual([8 * 3600, 8 * 3600 + 600, 8 * 3600 + 25 * 60, 8 * 3600 + 40 * 60]); // Endstation: Abfahrt der Weiterfahrt
  // Das Ziel steht als Zeile in der Spalte: Der Hinweis nennt nur noch den Linienwechsel, nicht mehr den Ort.
  expect(ganz).toMatchObject({ linie: '1', nach: null, durchNach: { linie: '9', ort: null, wechsel: 'Endstation' } });
  // Stehen beide Linien der Kette in der Vorlage, bleibt es eine Spalte; sie zählt zur Linie mit den
  // meisten Zeilen, gleich in welcher Reihenfolge die Routen in der Vorlage stehen.
  for (const id of ['beide-1-9', 'beide-9-1']) {
    const beide = (d.tabelle(id, { art: 'mo-fr' }) as Tabelle).spalten.filter((s) => s.zellen[0] === 8 * 3600);
    expect(beide).toHaveLength(1);
    expect(beide[0]).toMatchObject({ linie: '1', zugnummer: '4711', durchVon: null, durchNach: { linie: '9', wechsel: 'Endstation' } });
  }
  // ohne die Option endet die Spalte an der Endstation; die Zeile Xantener Weg bleibt leer und fällt weg
  const teil = d.tabelle('teil', { art: 'mo-fr' }) as Tabelle;
  expect(teil.zeilen).toHaveLength(3);
  expect(teil.spalten.find((s) => s.zellen[0] === 8 * 3600)!.zellen[2]).toBe(8 * 3600 + 20 * 60);
  verzeichnis.schliessen();
});

test('24.12. und 31.12. stehen im Samstagsfahrplan; ein abweichender Tag wird als Sondertag genannt', () => {
  const t = dienst.tabelle(id1h, { art: 'sa' }) as Tabelle;
  // Im Minifeed stellen die beiden Sonderfahrpläne die Mehrheit der drei Samstage, der 2.1. weicht ab
  expect(t.spalten.map((s) => s.zellen[0])).toEqual([1800, 32400]);
  expect(t.tage.anzahl).toBe(2);
  expect(t.sondertage).toEqual(['2027-01-02']);
});

test('Gesamttabelle: jede Spalte verweist auf ihre Linie, Linien- und Gesamttabelle sind je Richtung verknüpft', () => {
  const t = dienst.tabelle('gesamt-hand', { art: 'mo-fr' }) as Tabelle;
  expect(t.art).toBe('strecke');
  const linieDer = (spalte: number) => t.linien[t.spalten[spalte].linieNr];
  const tram = t.spalten.findIndex((s) => s.linie === '1');
  const bus = t.spalten.findIndex((s) => s.linie === '21');
  expect(linieDer(tram)).toMatchObject({ verkehrsmittel: 'tram', farbe: 'e30613', vorlageId: `${vorlagenStamm('1', 'r1')}-h` });
  expect(linieDer(bus)).toMatchObject({ verkehrsmittel: 'bus', farbe: '0069b9', vorlageId: `${vorlagenStamm('21', 'r21a')}-h` });
  // Die Tram hält nur bis Kronenplatz, der Bus erst ab dort.
  expect(t.spalten[tram].zellen.slice(3)).toEqual([null, null]);
  expect(t.spalten[bus].zellen.slice(0, 2)).toEqual([null, null]);

  // Die Gesamttabelle ist keine Linie, aber von der Linientabelle gleicher Richtung aus erreichbar.
  const alleVorlagen = verzeichnis.linien({ seite: 1, seitenGroesse: 99 }).linien.flatMap((l) => l.vorlagen.map((v) => v.id));
  expect(alleVorlagen).not.toContain('gesamt-hand');
  expect(verzeichnis.gesamt({ seite: 1, seitenGroesse: 9 }).eintraege.map((g) => g.id)).toEqual(['gesamt-hand']);
  expect((dienst.tabelle(`${vorlagenStamm('1', 'r1')}-h`, { art: 'mo-fr' }) as Tabelle).gesamt.map((g) => g.id)).toEqual(['gesamt-hand']);
  expect((dienst.tabelle(`${vorlagenStamm('1', 'r1')}-r`, { art: 'mo-fr' }) as Tabelle).gesamt).toEqual([]);
});

test('Kalenderregeln je Linie: Ausnahme, Lage und Vorgabe bestimmen, welche Tage Werktage sind', async () => {
  const db = await importiereMinifeed();
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const regelOrdner = join(tmpOrdner(), 'regeln');
  mkdirSync(join(regelOrdner, 'feiertage'), { recursive: true });
  const rechteck = (w: number, s: number, o: number, n: number) => ({ type: 'Polygon', coordinates: [[[w, s], [o, s], [o, n], [w, n], [w, s]]] });
  // Mittwoch, 23.12.2026: Feiertag nur in der Regel „ort“. Die Halte X und Y (Bus 21 von Busbetrieb C) liegen im Gebiet „nord“.
  writeFileSync(join(regelOrdner, 'feiertage', 'ort.json'), JSON.stringify({ name: 'Ortsregel', grundlage: 'DE', zusaetzlich: ['2026-12-23'] }));
  writeFileSync(join(regelOrdner, 'feiertage', 'nord.json'), JSON.stringify({ name: 'Nord', grundlage: 'DE', zusaetzlich: ['2026-12-22', '2026-12-23'], gebiet: rechteck(6, 50, 7, 52) }));
  writeFileSync(join(regelOrdner, 'feiertage', 'land.json'), JSON.stringify({ name: 'Land', grundlage: 'DE' }));
  writeFileSync(join(regelOrdner, 'zuordnung.json'), JSON.stringify({ vorgabe: { feiertage: 'land' }, ausnahmen: [{ linie: '1', feiertage: 'ort' }] }));
  const verzeichnis = oeffneVerzeichnis(ordner, db, () => {});
  const meta = feedMeta(db);
  const regeln = oeffneRegeln({ ordner: regelOrdner, feiertagsGebiet: 'DE', feedVon: meta.von, feedBis: meta.bis, protokoll: () => {} });
  const d = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {}, regeln });
  const moFr = (id: string) => d.tabelle(id, { art: 'mo-fr' }) as Tabelle;
  const tram = moFr(`${vorlagenStamm('1', 'r1')}-h`);
  const bus = moFr(`${vorlagenStamm('21', 'r21a')}-h`);
  const busNord = moFr(idBus21xH);
  expect(tram.regeln.feiertage).toBe('Ortsregel'); // Ausnahme für die Linie
  expect(bus.regeln.feiertage).toBe('Land'); // Vorgabe
  expect(busNord.regeln.feiertage).toBe('Nord'); // nach Lage
  expect(bus.tage.anzahl - tram.tage.anzahl).toBe(1);
  expect(bus.tage.anzahl - busNord.tage.anzahl).toBe(2);
  verzeichnis.schliessen();
});

test('Mo–Fr teilt sich in Schule und Ferien, wenn der Fahrplan verschieden ist; ohne Angabe gilt die nächste Art', async () => {
  // Zusätzliche Fahrt der Linie 1 nur vom 21. bis 23.12.; Ferien ab dem 28.12.
  const db = await importiereMinifeed({
    anpassen: (o) => {
      appendFileSync(join(o, 'calendar.txt'), 'schul,1,1,1,1,1,0,0,20261221,20261223\n');
      appendFileSync(join(o, 'trips.txt'), 'r1,schul,s0700,Endstation,0\n');
      appendFileSync(join(o, 'stop_times.txt'), 's0700,07:00:00,07:00:00,A:1,1\ns0700,07:05:00,07:05:00,B,2\n');
    },
  });
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const v = oeffneVerzeichnis(ordner, db, () => {});
  const grund = { db, verzeichnis: v, feiertagsGebiet: 'DE' as const, protokoll: () => {} };
  const ferien = () => ({ stand: 1, quelle: 'schulferien.json', tage: new Set(['2026-12-28', '2026-12-29', '2026-12-30']) });
  const id = `${vorlagenStamm('1', 'r1')}-h`;
  const um7 = (t: Tabelle) => t.spalten.filter((s) => s.zellen[0] === 7 * 3600).length;

  const d = erstelleTabellenDienst({ ...grund, heute: () => '2026-12-21', schulferien: ferien });
  const auto = d.tabelle(id, { art: 'mo-fr' }) as Tabelle;
  expect(auto.tage).toMatchObject({ auswahl: 'mo-fr-schule', anzahl: 3, tagesarten: ['mo-fr-schule', 'mo-fr-ferien', 'sa', 'so'] });
  expect(um7(auto)).toBe(1);
  const inFerien = d.tabelle(id, { art: 'mo-fr-ferien' }) as Tabelle;
  expect(inFerien.tage).toMatchObject({ auswahl: 'mo-fr-ferien', anzahl: 3, von: '2026-12-28' });
  expect(um7(inFerien)).toBe(0);
  expect(inFerien.fussnoten.map((f) => f.text).join()).not.toMatch(/Schulferien/);

  // Sind die Schultage vorbei, zeigt Mo–Fr von selbst den Ferienfahrplan.
  const spaeter = erstelleTabellenDienst({ ...grund, heute: () => '2026-12-27', schulferien: ferien });
  expect((spaeter.tabelle(id, { art: 'mo-fr' }) as Tabelle).tage).toMatchObject({ auswahl: 'mo-fr', tagesarten: ['mo-fr', 'sa', 'so'] });

  // Ohne hinterlegte Ferien bleibt Mo–Fr ungeteilt, auch wenn eine Adresse noch „Ferien“ nennt.
  const ohne = erstelleTabellenDienst({ ...grund, heute: () => '2026-12-21' });
  expect((ohne.tabelle(id, { art: 'mo-fr-ferien' }) as Tabelle).tage).toMatchObject({ auswahl: 'mo-fr', tagesarten: ['mo-fr', 'sa', 'so'] });
  v.schliessen();
});

test('abweichende Tage stehen nicht im Regelfahrplan ihrer Tagesart, sondern einzeln zur Wahl', () => {
  // Samstage im Minifeed: 24.12. und 31.12. (Sonderfahrplan) und der 2.1. mit anderem Fahrplan.
  const t = dienst.tabelle(id1h, { art: 'sa' }) as Tabelle;
  expect(t.tage.abweichend).toEqual([['2027-01-02']]);
  expect(t.sondertage).toEqual(['2027-01-02']);
  expect(t.fussnoten).toEqual([]);
});

test('Betriebsfahrt-Stück am Fahrtende (kein Ein- und Ausstieg mehr) ist ausgeblendet und lässt sich zuschalten', async () => {
  // Fahrt 8:40 ab A: in D nur noch Ausstieg, danach bis zum letzten Halt weder Ein- noch Ausstieg.
  const db = await importiereMinifeed({
    anpassen: (o) => {
      const pfad = join(o, 'stop_times.txt');
      const [kopf, ...rest] = readFileSync(pfad, 'utf8').split('\n');
      writeFileSync(pfad, [`${kopf.trim()},pickup_type,drop_off_type`, ...rest].join('\n'));
      appendFileSync(pfad, 'bf,08:40:00,08:40:00,A:1,1,0,0\nbf,08:50:00,08:50:00,C,2,0,0\nbf,08:55:00,08:55:00,D,3,1,0\nbf,09:00:00,09:00:00,de:1:5:0:1,4,1,1\n');
      appendFileSync(join(o, 'trips.txt'), 'r1,wt,bf,Endstation,0\n');
    },
  });
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const v = oeffneVerzeichnis(ordner, db, () => {});
  const d = erstelleTabellenDienst({ db, verzeichnis: v, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });
  const fahrt = (betrieb: boolean) => {
    const t = d.tabelle(`${vorlagenStamm('1', 'r1')}-h`, { art: 'mo-fr' }, betrieb) as Tabelle;
    const s = t.spalten.find((x) => x.zellen[0] === 8 * 3600 + 40 * 60)!;
    return { letzteZeit: Math.max(...s.zellen.filter((z): z is number => typeof z === 'number')), nach: s.nach };
  };
  expect(fahrt(false)).toEqual({ letzteZeit: 8 * 3600 + 55 * 60, nach: null });
  expect(fahrt(true).letzteZeit).toBe(9 * 3600);
  v.schliessen();
});

test('„weiter nach“ einer Durchbindung endet ohne Betriebsfahrten am letzten Halt mit Ausstieg; eine reine Betriebsfahrt zählt nicht', async () => {
  const db = await importiereMinifeed({
    anpassen: (o) => {
      const trips = join(o, 'trips.txt');
      const zeilen = readFileSync(trips, 'utf8').trim().split('\n');
      const umlauf: Record<string, string> = { t0800: 'u1', t0830: 'u3' };
      writeFileSync(
        trips,
        [
          `${zeilen[0]},trip_short_name,block_id`,
          ...zeilen.slice(1).map((z) => `${z},,${umlauf[z.split(',')[2]] ?? ''}`),
          'r9,wt,weiter,Depot,0,,u1',
          'r9,wt,einrueck,Depot,0,,u3',
        ].join('\n') + '\n',
      );
      writeFileSync(join(o, 'routes.txt'), readFileSync(join(o, 'routes.txt'), 'utf8').trimEnd() + '\nr9,A,9,,0,,\nrz1,A,RE 5,,2,,\nrz2,A,RB 7,,2,,\n');
      const zeiten = join(o, 'stop_times.txt');
      const [kopf, ...rest] = readFileSync(zeiten, 'utf8').trim().split('\n');
      writeFileSync(
        zeiten,
        [
          `${kopf.trim()},pickup_type,drop_off_type`,
          ...rest,
          // „weiter“ übernimmt das Fahrzeug von t0800: bis X mit Fahrgästen, danach leer nach Y.
          'weiter,08:25:00,08:25:00,de:1:5:0:2,1,0,0',
          'weiter,08:40:00,08:40:00,X,2,1,0',
          'weiter,08:50:00,08:50:00,Y,3,1,1',
          // „einrueck“ übernimmt das Fahrzeug von t0830 und fährt ganz ohne Fahrgäste.
          'einrueck,08:55:00,08:55:00,de:1:5:0:2,1,1,1',
          'einrueck,09:10:00,09:10:00,X,2,1,1',
        ].join('\n') + '\n',
      );
    },
  });
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const v = oeffneVerzeichnis(ordner, db, () => {});
  const d = erstelleTabellenDienst({ db, verzeichnis: v, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });
  const nach = (betrieb: boolean, sekunden: number) =>
    (d.tabelle(id1h, { art: 'mo-fr' }, betrieb) as Tabelle).spalten.find((s) => s.zellen[0] === sekunden)!.durchNach;

  expect(nach(false, 8 * 3600)).toMatchObject({ linie: '9', ort: 'Xantener Weg' });
  expect(nach(true, 8 * 3600)).toMatchObject({ linie: '9', ort: 'Ypsilonplatz' });
  expect(nach(false, 8 * 3600 + 30 * 60)).toBeNull();
  expect(nach(true, 8 * 3600 + 30 * 60)).toMatchObject({ linie: '9', ort: 'Xantener Weg' });
  v.schliessen();
});

test('letzte Zeile einer Fahrt zeigt die Ankunft, auch wenn die Fahrt hinter der Tabelle weiterfährt', async () => {
  // Fahrt steht in C fünf Minuten und fährt weiter nach D; die Tabelle endet in C.
  const db = await importiereMinifeed({
    anpassen: (o) => {
      appendFileSync(join(o, 'trips.txt'), 'r1,wt,steht,Endstation,0\n');
      appendFileSync(join(o, 'stop_times.txt'), 'steht,10:00:00,10:00:00,A:1,1\nsteht,10:10:00,10:15:00,C,2\nsteht,10:20:00,10:20:00,D,3\n');
    },
  });
  const ordner = tmpOrdner();
  const zeile = (ref: string) => ({ kind: 'station', rowId: ref, stationId: ref, stopRef: ref, stationRowMode: 'BOTH', inSortingArea: true });
  writeFileSync(
    join(ordner, 'kurz.json'),
    JSON.stringify({
      schemaVersion: 1,
      timetable: {
        identifier: '1', title: 'Kurz', direction: 'C', lineFilterMode: 'positive', linePrimaryText: '1',
        lineHardExcludeText: '', includedRouteTypes: ['0'],
        routeSections: [{ id: 's', name: '', indentationLevel: 0, rows: [zeile('A'), zeile('C')] }],
      },
    }),
  );
  const v = oeffneVerzeichnis(ordner, db, () => {});
  const d = erstelleTabellenDienst({ db, verzeichnis: v, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });
  const t = d.tabelle('kurz', { art: 'mo-fr' }) as Tabelle;
  const s = t.spalten.find((x) => x.zellen[0] === 10 * 3600)!;
  expect(s.zellen[1]).toBe(10 * 3600 + 10 * 60);
  expect(s.nach).not.toBeNull();
  v.schliessen();
});

test('Hinweise des Feeds: je Fahrt als Zeichen an der Spalte, je Halt an der Zeit; gilt einer für alle Fahrten, steht er ohne Zeichen', async () => {
  const db = await importiereMinifeed({
    anpassen: (o) => {
      writeFileSync(join(o, 'notes.txt'), 'note_id,note_text\nruf,"Voranmeldung 30 Min. vor Abfahrt, Tel. 123"\nHA,nur zum Aussteigen\n');
      const ersetze = (datei: string, kopf: string, zeile: (z: string) => string) => {
        const [alt, ...rest] = readFileSync(join(o, datei), 'utf8').trimEnd().split('\n');
        writeFileSync(join(o, datei), `${[`${alt.trim()},${kopf}`, ...rest.map(zeile)].join('\n')}\n`);
      };
      // Tram 1: nur die Fahrt 8:00 braucht Voranmeldung und hält in C nur zum Aussteigen. Bus 21 (Busbetrieb C): die einzige Fahrt braucht sie.
      ersetze('trips.txt', 'trip_note', (z) => `${z},${/,(t0800|x1),/.test(z) ? 'ruf' : ''}`);
      ersetze('stop_times.txt', 'stop_note', (z) => `${z},${z.startsWith('t0800,') && z.includes(',C,') ? 'HA' : ''}`);
    },
  });
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const v = oeffneVerzeichnis(ordner, db, () => {});
  const d = erstelleTabellenDienst({ db, verzeichnis: v, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });

  const tram = d.tabelle(`${vorlagenStamm('1', 'r1')}-h`, { art: 'mo-fr' }) as Tabelle;
  expect(tram.hinweise).toEqual([
    { zeichen: 'A', text: 'Voranmeldung 30 Min. vor Abfahrt, Tel. 123' },
    { zeichen: 'B', text: 'nur zum Aussteigen' },
  ]);
  const um8 = tram.spalten.find((s) => s.zellen[0] === 8 * 3600)!;
  expect(um8.hinweis).toBe('A');
  // C ist die dritte Zeile; nur dort steht das Zeichen.
  expect(um8.zellenHinweise).toEqual(um8.zellen.map((_, i) => (i === 2 ? 'B' : null)));
  expect(tram.spalten.filter((s) => s.hinweis !== null || s.zellenHinweise)).toEqual([um8]);

  const bus = d.tabelle(idBus21xH, { art: 'mo-fr' }) as Tabelle;
  expect(bus.hinweise).toEqual([{ zeichen: null, text: 'Voranmeldung 30 Min. vor Abfahrt, Tel. 123' }]);
  expect(bus.spalten.every((s) => s.hinweis === null)).toBe(true);
  v.schliessen();
});

test('Familie nennt alle gewählten Linien, auch die ohne Fahrt in der Ansicht; das gilt auch für eine mitgeschickte Vorlage', () => {
  const zeile = (ref: string) => ({ kind: 'station', rowId: ref, stationId: ref, stopRef: ref, stationRowMode: 'BOTH', inSortingArea: true });
  // Der Bus 21 fährt erst ab Kronenplatz: Zwischen A und B hat er keine Spalte.
  const datei = pruefeVorlage({
    schemaVersion: 1,
    timetable: {
      identifier: '1 · 21', title: 'Familie', direction: '', lineFilterMode: 'positive', linePrimaryText: '1, 21', lineHardExcludeText: '',
      includedRouteTypes: ['0', '3'], routeSections: [{ id: 's', name: '', indentationLevel: 0, rows: [zeile('A'), zeile('B')] }],
    },
    kursbuch: { art: 'familie', routeIds: ['r1', 'r21a'] },
  });
  const t = dienst.tabelleAus(datei, { art: 'mo-fr' }) as Tabelle;
  expect(t.spalten.length).toBeGreaterThan(0);
  expect(new Set(t.spalten.map((s) => t.linien[s.linieNr].name))).toEqual(new Set(['1']));
  expect(t.linien.map((l) => l.name)).toEqual(['1', '21']);
  expect(t.linien[1]).toMatchObject({ verkehrsmittel: 'bus', farbe: '0069b9' });
});

test('eine mitgeschickte Vorlage mit unbekanntem Halt wird gerechnet, schreibt aber nichts ins Protokoll', () => {
  const zeile = (ref: string) => ({ kind: 'station', rowId: ref, stationId: ref, stopRef: ref, stationRowMode: 'BOTH', inSortingArea: true });
  const datei = pruefeVorlage({
    schemaVersion: 1,
    timetable: {
      identifier: '1', title: 'Frei', direction: '', lineFilterMode: 'positive', linePrimaryText: '1', lineHardExcludeText: '', includedRouteTypes: ['0'],
      routeSections: [{ id: 's', name: '', indentationLevel: 0, rows: [zeile('A'), zeile('von\naußen gewählter Text'), zeile('C')] }],
    },
  });
  const vorher = meldungen.length;
  const t = dienst.tabelleAus(datei, { art: 'mo-fr' }) as Tabelle;
  expect(t.zeilen.map((z) => z.name)).toEqual(['Hauptbahnhof', 'Kronenplatz']);
  expect(meldungen.length).toBe(vorher);
});

test('zwei Feeds: dieselbe Linie bleibt je Feed eine eigene, und Mo–Fr endet mit dem Feed der Linie', async () => {
  const laenger = join(tmpOrdner(), 'feed');
  cpSync(minifeedOrdner, laenger, { recursive: true });
  for (const datei of ['feed_info.txt', 'calendar.txt']) {
    writeFileSync(join(laenger, datei), readFileSync(join(laenger, datei), 'utf8').replaceAll('20270103', '20270110'));
  }
  const ziel = join(tmpOrdner(), 'gtfs.sqlite');
  await importiereGtfs({ quelle: [`kurz=${minifeedOrdner}`, `lang=${laenger}`], zielDb: ziel });
  const db = oeffneDb(ziel);
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const verzeichnis = oeffneVerzeichnis(ordner, db, () => {});
  const d = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });
  const linien = verzeichnis.linien({ verkehrsmittel: 'tram', unternehmen: 'Verkehrsbetriebe A', seite: 1, seitenGroesse: 9 }).linien;
  const tabellen = linien.map((l) => d.tabelle(l.vorlagen[0].id, { art: 'mo-fr' }) as Tabelle);
  const enden = tabellen.map((t) => t.tage.bis!).sort();
  expect(enden).toHaveLength(2);
  expect(enden[0] <= '2027-01-03').toBe(true);
  expect(enden[1]).toBe('2027-01-08');
  // Die Woche nach dem Ende des kürzeren Feeds ist für dessen Linie kein Sondertag, sondern außerhalb.
  expect(tabellen.flatMap((t) => t.sondertage).filter((tag) => tag > '2027-01-03')).toEqual([]);
});

test('eine Spalte nennt ihre Fahrten: gleiche Fahrten nur einmal, außerhalb der Tabelle abweichende je mit ihren Tagen; der Laufweg reicht über die Tabelle hinaus', async () => {
  // „eil“ fährt mittwochs wie t0800 durch die Tabelle (Hauptbahnhof 8:00, Kronenplatz 8:10), lässt danach aber das Durlacher Tor aus
  // und gehört einem anderen Unternehmen.
  const db = await importiereMinifeed({
    anpassen: (o) => {
      appendFileSync(join(o, 'routes.txt'), 'r1b,B,1,,0,,\n');
      appendFileSync(join(o, 'calendar.txt'), 'mi,0,0,1,0,0,0,0,20261221,20270103\n');
      // „doppelt“ ist auf ganzer Länge dieselbe Fahrt wie t0810, nur mit eigenem Kalender.
      appendFileSync(join(o, 'trips.txt'), 'r1b,mi,eil,Endstation,0\nr1,mi,doppelt,Endstation,0\n');
      appendFileSync(join(o, 'stop_times.txt'), 'eil,08:00:00,08:00:00,A:1,1\neil,08:10:00,08:10:00,C,2\neil,08:20:00,08:20:00,de:1:5:0:1,3\n');
      const halte = readFileSync(join(o, 'stop_times.txt'), 'utf8').split('\n').filter((z) => z.startsWith('t0810,'));
      appendFileSync(join(o, 'stop_times.txt'), halte.map((z) => z.replace('t0810,', 'doppelt,')).join('\n') + '\n');
    },
  });
  const ordner = tmpOrdner();
  const zeile = (ref: string) => ({ kind: 'station', rowId: ref, stationId: ref, stopRef: ref, stationRowMode: 'BOTH', inSortingArea: true });
  writeFileSync(
    join(ordner, 'kurz.json'),
    JSON.stringify({
      schemaVersion: 1,
      timetable: {
        identifier: '1', title: 'Kurz', direction: 'C', lineFilterMode: 'positive', linePrimaryText: '1',
        lineHardExcludeText: '', includedRouteTypes: ['0'],
        routeSections: [{ id: 's', name: '', indentationLevel: 0, rows: [zeile('A'), zeile('C')] }],
      },
    }),
  );
  const v = oeffneVerzeichnis(ordner, db, () => {});
  const d = erstelleTabellenDienst({ db, verzeichnis: v, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });
  const moFr = d.tabelle('kurz', { art: 'mo-fr' }) as Tabelle;
  const um8 = moFr.spalten.filter((x) => x.zellen[0] === 8 * 3600);
  expect(um8).toHaveLength(1);
  expect(um8[0].fahrten).toEqual([{ id: 't0800', tage: '' }, { id: 'eil', tage: 'Mi' }]);
  expect(moFr.spalten.find((x) => x.zellen[0] === 8 * 3600 + 10 * 60)!.fahrten).toEqual([{ id: 't0810', tage: '' }]);
  // An einem Montag gilt nur die Fahrt, die montags fährt.
  const montag = d.tabelle('kurz', { art: 'tag', datum: '2026-12-21' }) as Tabelle;
  expect(montag.spalten.find((x) => x.zellen[0] === 8 * 3600)!.fahrten).toEqual([{ id: 't0800', tage: '' }]);

  const eil = d.fahrt('eil')!;
  expect(eil.unternehmen).toBe('Taxi B');
  expect(eil.halte.map((h) => h.name)).toEqual(['Hauptbahnhof', 'Kronenplatz', 'Endstation']);
  expect(eil.halte[2]).toMatchObject({ an: 8 * 3600 + 20 * 60 });
  expect(d.fahrt('t0800')!.unternehmen).toBe('Verkehrsbetriebe A');
  expect(d.fahrt('t0800')!.halte).toHaveLength(5);
  expect(d.fahrt('gibt-es-nicht')).toBeNull();
  v.schliessen();
});

test('Ausschlussgruppe: Fahrten, die nur zwischen ihrer ersten und letzten Zeile halten, bekommen keine Spalte', () => {
  const roh = verzeichnis.ladeVerwaltet(id1h)!.roh as { timetable: { routeSections: { rows: Record<string, unknown>[] }[] } };
  const mit = (ausschluss: (zeile: number, anzahl: number) => boolean): Tabelle => {
    const kopie = structuredClone(roh);
    const zeilen = kopie.timetable.routeSections.flatMap((a) => a.rows);
    zeilen.forEach((z, i) => {
      if (ausschluss(i, zeilen.length)) z.excludedInGroups = [1];
    });
    return dienst.tabelleAus(pruefeVorlage(kopie), { art: 'mo-fr' }, { alleZeilen: true }) as Tabelle;
  };
  const alle = mit(() => false);
  expect(alle.zeilen.length).toBeGreaterThan(3);
  const haeltAb = (s: Tabelle['spalten'][number], ab: number) => s.zellen.some((z, i) => i >= ab && typeof z === 'number');
  // „−A“ an den ersten beiden Zeilen und an der vierten: Die dritte liegt dazwischen und zählt mit. Es bleibt, wer auch danach hält.
  const bleibt = alle.spalten.filter((s) => haeltAb(s, 4));
  expect(bleibt.length).toBeGreaterThan(0);
  expect(mit((i) => i < 2 || i === 3).spalten.map((s) => s.zellen)).toEqual(bleibt.map((s) => s.zellen));
  // Reicht die Gruppe von der ersten bis zur letzten Zeile, bleibt keine Fahrt.
  expect(mit((i, n) => i === 0 || i === n - 1).spalten).toEqual([]);
});
