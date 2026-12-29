import { appendFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import type { Db } from '../gtfs/db.js';
import { importiereMinifeed, tmpOrdner } from '../testdaten/minifeed.js';
import { aeste, erzeugeVorlagen, gliedereZeilen, titelAus, vereinigeLaufwege, zeilenAus, vorlagenStamm } from './generator.js';
import { oeffneVerzeichnis } from './verzeichnis.js';
import { pruefeVorlage } from './datei.js';
import { fasseRichtungenZusammen } from './beideRichtungen.js';

let db: Db;
beforeAll(async () => {
  db = await importiereMinifeed();
});

const dateien = (ordner: string) => readdirSync(ordner, { recursive: true }).map(String).filter((d) => d.endsWith('.json')).map((d) => basename(d, '.json')).sort();

test('Spiegelbildliche Rückrichtung: Der Generator schreibt eine Vorlage für beide Richtungen und legt die Rückrichtung später nicht nach', () => {
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false, nurLinien: true });
  const tram = vorlagenStamm('1', 'r1');
  expect(dateien(ordner)).toContain(`${tram}-h`);
  expect(dateien(ordner)).not.toContain(`${tram}-r`);
  // Für Fahrgäste gibt es beide Richtungen, gegenseitig verknüpft; die Rückrichtung beginnt, wo die Hinrichtung endet.
  const v = oeffneVerzeichnis(ordner, db, () => {});
  const [hin, rueck] = [v.eintrag(`${tram}-h`)!, v.eintrag(`${tram}-h-gegen`)!];
  expect([hin.gegenrichtungId, rueck.gegenrichtungId]).toEqual([`${tram}-h-gegen`, `${tram}-h`]);
  expect(rueck.halte[0]).toBe(hin.halte[hin.halte.length - 1]);
  v.schliessen();
  // Ein weiterer Lauf (etwa nach einem Import) ergänzt nur Fehlendes: Die Rückrichtung fehlt nicht.
  expect(erzeugeVorlagen(db, ordner, { force: false, nurLinien: true }).geschrieben).toBe(0);
  expect(dateien(ordner)).not.toContain(`${tram}-r`);
});

test('Bestehende Vorlagen zusammenfassen: nur spiegelbildliche, unbearbeitete Paare; die Rückrichtung entfällt und entsteht nicht neu', () => {
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false, nurLinien: true, getrennt: true });
  const vorher = dateien(ordner);
  const tram = vorlagenStamm('1', 'r1');
  // Ohne `schreiben` wird nur gezählt.
  const gezaehlt = fasseRichtungenZusammen(ordner, { schreiben: false });
  expect(gezaehlt.zusammengefasst).toBeGreaterThan(0);
  expect(dateien(ordner)).toEqual(vorher);
  // Eine bearbeitete Vorlage schützt ihr Paar.
  const pfadVon = (id: string) => join(ordner, readdirSync(ordner, { recursive: true }).map(String).find((d) => basename(d) === `${id}.json`)!);
  const andere = vorher.find((id) => id.endsWith('-h') && id !== `${tram}-h` && vorher.includes(`${id.slice(0, -2)}-r`));
  if (andere) {
    const roh = JSON.parse(readFileSync(pfadVon(andere), 'utf8'));
    writeFileSync(pfadVon(andere), JSON.stringify({ ...roh, kursbuch: { ...roh.kursbuch, bearbeitet: true } }));
  }
  const e = fasseRichtungenZusammen(ordner, { schreiben: true });
  expect(e.zusammengefasst + e.bearbeitet + e.verschieden + e.abweichend).toBe(e.paare);
  expect(dateien(ordner)).not.toContain(`${tram}-r`);
  if (andere) expect(dateien(ordner)).toContain(`${andere.slice(0, -2)}-r`);
  const hin = JSON.parse(readFileSync(pfadVon(`${tram}-h`), 'utf8'));
  expect(hin.kursbuch).toMatchObject({ beideRichtungen: true, linie: tram });
  expect(hin.kursbuch.gegenrichtungId).toBeUndefined();
  expect(erzeugeVorlagen(db, ordner, { force: false, nurLinien: true }).geschrieben).toBe(0);
});

test('vereinigeLaufwege sortiert Halte anderer Laufwege hinter ihrem Vorgänger ein', () => {
  expect(
    vereinigeLaufwege([
      { bahnhoefe: ['A', 'B', 'C', 'D', 'E'], fahrten: 10 },
      { bahnhoefe: ['A', 'B', 'X', 'D'], fahrten: 3 },
      { bahnhoefe: ['V', 'A', 'B'], fahrten: 1 },
    ]),
  ).toEqual(['V', 'A', 'B', 'X', 'C', 'D', 'E']);
});

test('Generator schreibt je Linie und Richtung eine Vorlage und überschreibt nichts ohne force', () => {
  const ordner = tmpOrdner();
  expect(erzeugeVorlagen(db, ordner, { force: false, getrennt: true }).geschrieben).toBeGreaterThan(0);
  const v = oeffneVerzeichnis(ordner, db, () => {});
  const tram = v.linien({ verkehrsmittel: 'tram', seite: 1, seitenGroesse: 50 }).linien[0];
  expect(tram.vorlagen).toHaveLength(2);
  expect(tram.vorlagen[0].gegenrichtungId).toBe(tram.vorlagen[1].id);
  expect(v.lade(tram.vorlagen[0].id)!.kursbuch!.routeIds).toEqual(['r1']);
  expect(erzeugeVorlagen(db, ordner, { force: false })).toMatchObject({ geschrieben: 0 });
  v.schliessen();
});

test('kaputte Datei wird übersprungen, FaspuleWeb-Datei ohne kursbuch-Block wird gelesen', () => {
  const ordner = tmpOrdner();
  mkdirSync(join(ordner, 'hand'));
  writeFileSync(join(ordner, 'hand', 'kaputt.json'), '{');
  const zeile = (ref: string) => ({ kind: 'station', rowId: ref, stationId: ref, stopRef: ref, stationRowMode: 'BOTH', inSortingArea: true });
  writeFileSync(
    join(ordner, 'faspule.json'),
    JSON.stringify({
      schemaVersion: 1,
      savedAt: '2026-12-01T00:00:00Z',
      timetable: {
        id: 'x', identifier: '1', title: 'Hbf – Kronenplatz', direction: 'Kronenplatz',
        lineFilterMode: 'positive', linePrimaryText: '1', lineHardExcludeText: '', includedRouteTypes: ['0'],
        includeFullRoute: false, includeTripHeadsignAsTrainName: false,
        routeSections: [{ id: 's', name: 'Hauptstrecke', indentationLevel: 0, rows: [zeile('A'), zeile('C')] }],
      },
    }),
  );
  const meldungen: string[] = [];
  const v = oeffneVerzeichnis(ordner, db, (t) => meldungen.push(t));
  expect(v.eintrag('kaputt')).toBeUndefined();
  expect(meldungen.join()).toContain('kaputt.json');
  expect(v.eintrag('faspule')).toMatchObject({ linienName: '1', verkehrsmittel: 'tram' });
  v.schliessen();
});

test('Suche findet Linie über Haltestellennamen, Liniennummer zuerst', () => {
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const v = oeffneVerzeichnis(ordner, db, () => {});
  expect(v.linien({ suche: 'durlacher', seite: 1, seitenGroesse: 50 }).linien.map((l) => l.name)).toEqual(['1']);
  expect(v.linien({ suche: '1', seite: 1, seitenGroesse: 50 }).linien[0].name).toBe('1');
  expect(v.uebersicht().verkehrsmittel).toEqual([
    { id: 'tram', name: 'Straßenbahn', linien: 1 },
    { id: 'bus', name: 'Bus', linien: 2 },
  ]);
  v.schliessen();
});

test('Vorlage mit falschen Typen im kursbuch-Block wird übersprungen und gemeldet', () => {
  const ordner = tmpOrdner();
  const zeile = (ref: string) => ({ kind: 'station', rowId: ref, stationId: ref, stopRef: ref, stationRowMode: 'BOTH', inSortingArea: true });
  const vorlage = (kursbuch: unknown, zeilen: unknown[] = [zeile('A'), zeile('C')]) =>
    JSON.stringify({
      schemaVersion: 1,
      timetable: {
        identifier: '1', title: 'T', direction: '', lineFilterMode: 'positive', linePrimaryText: '1', lineHardExcludeText: '',
        includedRouteTypes: ['0'], routeSections: [{ id: 's', name: '', indentationLevel: 0, rows: zeilen }],
      },
      kursbuch,
    });
  writeFileSync(join(ordner, 'routen.json'), vorlage({ routeIds: 'r1' }));
  writeFileSync(join(ordner, 'mittel.json'), vorlage({ verkehrsmittel: 'quatsch' }));
  writeFileSync(join(ordner, 'firma.json'), vorlage({ unternehmen: 5 }));
  writeFileSync(join(ordner, 'gruppen.json'), vorlage({}, [{ ...zeile('A'), requiredInGroups: 1 }, zeile('C')]));
  writeFileSync(join(ordner, 'gut.json'), vorlage({ routeIds: ['r1'] }));
  const meldungen: string[] = [];
  const v = oeffneVerzeichnis(ordner, db, (t) => meldungen.push(t));
  for (const id of ['routen', 'mittel', 'firma', 'gruppen']) {
    expect(v.eintrag(id), id).toBeUndefined();
    expect(meldungen.join(), id).toContain(`${id}.json`);
  }
  expect(v.eintrag('gut')).toBeDefined();
  v.schliessen();
});

test('gleichnamige Linien eines Unternehmens bleiben getrennt, wenn die Vorlagen verschiedene Linien nennen', () => {
  const ordner = tmpOrdner();
  const zeile = (ref: string) => ({ kind: 'station', rowId: ref, stationId: ref, stopRef: ref, stationRowMode: 'BOTH', inSortingArea: true });
  const vorlage = (linie: string) =>
    JSON.stringify({
      schemaVersion: 1,
      timetable: {
        identifier: '1', title: linie, direction: '', lineFilterMode: 'positive', linePrimaryText: '1', lineHardExcludeText: '',
        includedRouteTypes: ['3'], routeSections: [{ id: 's', name: '', indentationLevel: 0, rows: [zeile('A'), zeile('C')] }],
      },
      kursbuch: { verkehrsmittel: 'bus', unternehmen: 'Stadtbus', linie },
    });
  writeFileSync(join(ordner, 'ost-h.json'), vorlage('ost'));
  writeFileSync(join(ordner, 'ost-r.json'), vorlage('ost'));
  writeFileSync(join(ordner, 'west-h.json'), vorlage('west'));
  const v = oeffneVerzeichnis(ordner, db, () => {});
  const linien = v.linien({ unternehmen: 'Stadtbus', seite: 1, seitenGroesse: 9 }).linien;
  expect(linien.map((l) => l.vorlagen.length).sort()).toEqual([1, 2]);
  expect(v.geschwister('west-h').map((g) => g.id)).toEqual(['west-h']);
  v.schliessen();
});

test('die Kennung hängt an der Route des Feeds, nicht an Namen: gleichnamige Linien unterscheiden sich, ein umbenanntes Unternehmen ändert nichts', async () => {
  const kennungen = async (routen: (text: string) => string, unternehmen: (text: string) => string = (t) => t) => {
    const feed = await importiereMinifeed({
      anpassen: (o) => {
        writeFileSync(join(o, 'routes.txt'), routen(readFileSync(join(o, 'routes.txt'), 'utf8')));
        writeFileSync(join(o, 'agency.txt'), unternehmen(readFileSync(join(o, 'agency.txt'), 'utf8')));
      },
    });
    const ordner = tmpOrdner();
    erzeugeVorlagen(feed, ordner, { force: false, nurLinien: true });
    return (readdirSync(ordner, { recursive: true, encoding: 'utf8' }) as string[]).filter((d) => d.endsWith('.json')).map((d) => basename(d, '.json')).sort();
  };
  // Zwei Linien „21“ desselben Unternehmens.
  const gleichnamig = await kennungen((t) => t.replace('r21x,C,', 'r21x,A,'));
  expect(gleichnamig).toContain(`${vorlagenStamm('21', 'r21a')}-h`);
  expect(gleichnamig).toContain(`${vorlagenStamm('21', 'r21x')}-h`);
  expect(new Set(gleichnamig).size).toBe(gleichnamig.length);
  // Anderes Verkehrsmittel und anderer Name des Unternehmens: dieselben Kennungen.
  const vorher = await kennungen((t) => t);
  const nachher = await kennungen((t) => t.replace('r1,A,1,,0,', 'r1,A,1,,3,'), (t) => t.replace('Verkehrsbetriebe A', 'Stadtwerke A'));
  expect(nachher).toEqual(vorher);
});

test('Zeilengliederung: An/Ab am Bahnhof mit längerem Aufenthalt, Trennlinie wo viele Fahrten enden, aber nicht beides zugleich', () => {
  const zeilen = gliedereZeilen(['A', 'B', 'C', 'D', 'E'], [
    { bahnhoefe: ['A', 'B', 'C', 'D', 'E'], fahrten: 10, langeHalte: [0, 0, 8, 0, 0] },
    { bahnhoefe: ['A', 'B', 'C'], fahrten: 4, langeHalte: [0, 0, 0] },
  ]);
  expect(zeilen.filter((z) => z.getrennt).map((z) => z.bahnhof)).toEqual(['C']);
  // An/Ab trennt schon mit einer Linie: Darunter kommt keine zweite, obwohl in C viele Fahrten enden.
  expect(zeilen.filter((z) => z.trennlinie).map((z) => z.bahnhof)).toEqual([]);
  // Auch über einem Bahnhof mit An/Ab steht keine: Fahrten beginnen in C, die Linie unter B entfiele sonst nicht.
  const darueber = gliedereZeilen(['A', 'B', 'C', 'D', 'E'], [
    { bahnhoefe: ['A', 'B', 'C', 'D', 'E'], fahrten: 10, langeHalte: [0, 0, 8, 0, 0] },
    { bahnhoefe: ['C', 'D', 'E'], fahrten: 4, langeHalte: [0, 0, 0] },
  ]);
  expect(darueber.filter((z) => z.getrennt).map((z) => z.bahnhof)).toEqual(['C']);
  expect(darueber.filter((z) => z.trennlinie).map((z) => z.bahnhof)).toEqual([]);
  // Ohne den langen Aufenthalt bleibt C eine Zeile und bekommt die Trennlinie.
  const ohneAufenthalt = gliedereZeilen(['A', 'B', 'C', 'D', 'E'], [
    { bahnhoefe: ['A', 'B', 'C', 'D', 'E'], fahrten: 10, langeHalte: [0, 0, 0, 0, 0] },
    { bahnhoefe: ['A', 'B', 'C'], fahrten: 4, langeHalte: [0, 0, 0] },
  ]);
  expect(ohneAufenthalt.filter((z) => z.trennlinie).map((z) => z.bahnhof)).toEqual(['C']);
});

test('Zeilengliederung: Trennlinie hinter einem eingeschobenen Abzweig, nicht um übersprungene Halte', () => {
  const zeilen = gliedereZeilen(['A', 'B', 'X', 'C', 'D'], [
    { bahnhoefe: ['A', 'B', 'C', 'D'], fahrten: 10 },
    { bahnhoefe: ['A', 'B', 'X', 'D'], fahrten: 1 },
    { bahnhoefe: ['A', 'D'], fahrten: 3 }, // Eilfahrt
  ]);
  expect(zeilen.filter((z) => z.trennlinie).map((z) => z.bahnhof)).toEqual(['X']);
  expect(zeilen.some((z) => z.getrennt)).toBe(false);
});

test('Schleife: ein mehrfach bedienter Halt steht mehrfach in der Zeilenfolge, die Trennlinie am richtigen', () => {
  const wege = [
    { bahnhoefe: ['G', 'F', 'T', 'O', 'B'], fahrten: 430 },
    { bahnhoefe: ['G', 'F', 'T', 'S', 'T'], fahrten: 342 }, // wendet über S zurück nach T
  ];
  const folge = vereinigeLaufwege(wege);
  expect(folge).toEqual(['G', 'F', 'T', 'S', 'T', 'O', 'B']);
  // Die Schleifenfahrten enden am zweiten T, nicht am ersten
  expect(gliedereZeilen(folge, wege).map((z) => z.trennlinie)).toEqual([false, false, false, false, true, false, false]);
});

test('Titel nennt die äußeren Äste nach Fahrtenzahl, nicht die Endpunkte von Kurzfahrten unterwegs', () => {
  const weg = (text: string, fahrten: number) => ({ bahnhoefe: text.split(''), fahrten });
  // Die meisten Fahrten beginnen erst in A; A liegt aber auf dem Weg von P. Hinten verzweigt die Linie nach C und D.
  expect(aeste([weg('PQRABC', 10), weg('ABC', 20), weg('PQRABD', 5), weg('RABX', 1)])).toEqual({ anfaenge: ['P'], enden: ['C', 'D'] });
});

test('vereinigeLaufwege: ein Zulauf in zwei Varianten erzeugt keinen doppelten Halt', () => {
  // Zulauf H–D mündet in die Stammstrecke: meist erst in W, selten schon in K.
  expect(
    vereinigeLaufwege([
      { bahnhoefe: [...'ABCKWP'], fahrten: 50 },
      { bahnhoefe: [...'HDWP'], fahrten: 21 },
      { bahnhoefe: [...'HDKWP'], fahrten: 2 },
    ]),
  ).toEqual([...'ABCHDKWP']);
});

test('Listen zeigen nur Linien, die von heute an noch fahren; die Tabelle bleibt abrufbar', async () => {
  // Linie 99 fährt nur am 21. und 22.12., etwa ein beendeter Ersatzverkehr.
  const feed = await importiereMinifeed({
    anpassen: (o) => {
      appendFileSync(join(o, 'calendar.txt'), 'kurz,1,1,1,1,1,0,0,20261221,20261222\n');
      appendFileSync(join(o, 'routes.txt'), 'r99,A,99,,3,,\n');
      appendFileSync(join(o, 'trips.txt'), 'r99,kurz,k1,Endstation,0\n');
      appendFileSync(join(o, 'stop_times.txt'), 'k1,07:00:00,07:00:00,A:1,1\nk1,07:05:00,07:05:00,B,2\n');
    },
  });
  const ordner = tmpOrdner();
  erzeugeVorlagen(feed, ordner, { force: false });
  let heute = '2026-12-22';
  const v = oeffneVerzeichnis(ordner, feed, () => {}, () => heute);
  const namen = () => v.linien({ seite: 1, seitenGroesse: 50 }).linien.map((l) => l.name);
  expect(namen()).toContain('99');
  heute = '2026-12-23';
  expect(namen()).toEqual(['1', '21', '21']);
  expect(v.uebersicht().verkehrsmittel.find((x) => x.id === 'bus')!.linien).toBe(2);
  expect(v.linien({ suche: '99', seite: 1, seitenGroesse: 50 }).gesamt).toBe(0);
  expect(v.eintrag(`${vorlagenStamm('99', 'r99')}-h`)).toBeDefined();
  v.schliessen();
});

test('Titel nennt das Ziel für Fahrgäste, nicht den Betriebshof dahinter', () => {
  const wege = [
    { bahnhoefe: ['A', 'B', 'Hafen'], fahrten: 10 },
    { bahnhoefe: ['A', 'B', 'Hafen', 'Hof'], fahrten: 40, fahrgast: [0, 2] as [number, number] },
  ];
  expect(titelAus(vereinigeLaufwege(wege), wege, (b) => b).titel).toBe('A → Hafen');
});

test('Generator mit force überschreibt eine bearbeitete Vorlage nicht', () => {
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const dateien = (readdirSync(ordner, { recursive: true }) as string[]).filter((d) => d.endsWith('.json')).map((d) => join(ordner, d)).sort();
  const aendere = (pfad: string, bearbeitet: boolean) => {
    const d = JSON.parse(readFileSync(pfad, 'utf8'));
    d.timetable.title = 'Von Hand';
    if (bearbeitet) d.kursbuch.bearbeitet = true;
    writeFileSync(pfad, JSON.stringify(d));
  };
  aendere(dateien[0]!, true);
  aendere(dateien[1]!, false);
  erzeugeVorlagen(db, ordner, { force: true });
  const titel = (pfad: string) => JSON.parse(readFileSync(pfad, 'utf8')).timetable.title;
  expect(titel(dateien[0]!)).toBe('Von Hand');
  expect(titel(dateien[1]!)).not.toBe('Von Hand');
});

test('Bahnhof mehrmals hintereinander: jede Wiederholung ist ein eigener Halt der Vorlage', () => {
  const folge = ['A', 'E', 'E', 'E', 'B', 'E'];
  const zeilen = zeilenAus(folge, [{ bahnhoefe: folge, fahrten: 1 }]);
  expect(zeilen.map((z) => z.stationId)).toEqual(['A', 'E', 'E#2', 'E#3', 'B', 'E']);
  expect(zeilen.map((z) => z.stopRef)).toEqual(folge);
});

test('Bahnhof mehrmals in der Haltfolge: diese Zeilen bekommen als Grundsteig den, den die meisten Fahrten dort nutzen', () => {
  // E zweimal hintereinander, T als Schleife am Anfang und Ende; A und B kommen einmal vor und bleiben Bahnhöfe.
  const folge = ['T', 'A', 'E', 'E', 'B', 'T'];
  const zeilen = zeilenAus(folge, [
    { bahnhoefe: folge, fahrten: 5, steige: ['T:1', 'A:1', 'E:3', 'E:5', 'B:1', 'T:2'] },
    { bahnhoefe: ['A', 'E', 'E', 'B'], fahrten: 2, steige: ['A:2', 'E:4', 'E:5', 'B:1'] }, // seltene Variante über einen anderen Steig
    { bahnhoefe: ['A', 'E', 'B'], fahrten: 9 }, // älterer Import: ohne Steigangaben
  ]);
  expect(zeilen.map((z) => z.stopRef)).toEqual(folge);
  expect(zeilen.map((z) => z.basePlatform)).toEqual(['T:1', undefined, 'E:3', 'E:5', undefined, 'T:2']);
  expect(zeilen[2].stationId).not.toBe(zeilen[3].stationId);
});

test('Blättern: vorige und nächste Tabelle folgen der Linienliste, Gesamttabellen blättern unter sich', () => {
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const v = oeffneVerzeichnis(ordner, db, () => {});
  // Reihenfolge wie in den Listen: Verkehrsmittel, Linienname, Unternehmen; je Linie ihre Tabellen.
  const folge = v.linien({ seite: 1, seitenGroesse: 50 }).linien.flatMap((l) => l.vorlagen.map((t) => t.id));
  expect(folge.length).toBeGreaterThan(3);
  folge.forEach((id, i) => {
    const n = v.nachbarn(id);
    expect([n.vor?.id ?? null, n.nach?.id ?? null]).toEqual([folge[i - 1] ?? null, folge[i + 1] ?? null]);
  });
  const gesamt = v.gesamt({ seite: 1, seitenGroesse: 50 }).eintraege;
  for (const g of gesamt) {
    const n = v.nachbarn(g.id);
    for (const nachbar of [n.vor, n.nach]) if (nachbar) expect(folge).not.toContain(nachbar.id);
  }
  expect(v.nachbarn('gibt-es-nicht')).toEqual({ vor: null, nach: null });
  v.schliessen();
});

test('Blättern überspringt Linien, die nicht mehr fahren', async () => {
  const mitAlter = await importiereMinifeed({
    heute: '2026-12-21',
    anpassen: (o) => {
      // Tram 0 liegt in der Reihenfolge vor Tram 1 und fuhr nur an einem vergangenen Tag.
      appendFileSync(join(o, 'routes.txt'), 'r0,A,0,,0,,\n');
      appendFileSync(join(o, 'trips.txt'), 'r0,alt,alt1,Kronenplatz,0\n');
      appendFileSync(join(o, 'stop_times.txt'), 'alt1,08:00:00,08:00:00,A:1,1\nalt1,08:10:00,08:10:00,C,2\n');
      appendFileSync(join(o, 'calendar_dates.txt'), 'alt,20261221,1\n');
    },
  });
  const ordner = tmpOrdner();
  erzeugeVorlagen(mitAlter, ordner, { force: false });
  let heute = '2026-12-21';
  const v = oeffneVerzeichnis(ordner, mitAlter, () => {}, () => heute);
  const folge = () => v.linien({ seite: 1, seitenGroesse: 50 }).linien.flatMap((l) => l.vorlagen.map((t) => t.id));
  const alt = folge()[0]!;
  const danach = folge()[1]!;
  expect(v.nachbarn(danach).vor?.id).toBe(alt);
  heute = '2026-12-23';
  expect(folge()).not.toContain(alt);
  expect(v.nachbarn(danach).vor).toBeNull();
  v.schliessen();
});

test('Linien nach Unternehmen gruppiert: Unternehmen stehen beisammen, auch über Seitengrenzen', async () => {
  const feed = await importiereMinifeed();
  const ordner = tmpOrdner();
  erzeugeVorlagen(feed, ordner, { force: false });
  const v = oeffneVerzeichnis(ordner, feed, () => {});
  const firmen = (seitenGroesse: number, seite = 1) => v.linien({ gruppe: 'unternehmen', seite, seitenGroesse }).linien.map((l) => l.unternehmen);
  const alle = firmen(50);
  expect(new Set(alle).size).toBeGreaterThan(1);
  expect(alle).toEqual([...alle].sort((a, b) => a.localeCompare(b, 'de')));
  expect(alle.flatMap((_, i) => firmen(1, i + 1))).toEqual(alle);
  // Ohne Gruppierung richtet sich die Liste nicht nach dem Unternehmen.
  expect(v.linien({ seite: 1, seitenGroesse: 50 }).linien.map((l) => l.unternehmen)).not.toEqual(alle);
  v.schliessen();
});

test('Fernverkehr: zwei Minuten Halt sind die Regel, erst darüber bekommt ein Bahnhof Ankunfts- und Abfahrtszeile', async () => {
  // Je eine Linie im Fern- und im Regionalverkehr mit gleichen Zeiten: in B zwei Minuten Halt, in C drei.
  const db = await importiereMinifeed({
    anpassen: (o) => {
      appendFileSync(join(o, 'routes.txt'), 'fern,A,ICE 9,,2,,\nregio,A,RE 9,,2,,\n');
      for (const [route, fahrt] of [['fern', 'f'], ['regio', 'g']]) {
        for (const stunde of ['10', '11']) {
          appendFileSync(join(o, 'trips.txt'), `${route},wt,${fahrt}${stunde},Y,0\n`);
          appendFileSync(
            join(o, 'stop_times.txt'),
            `${fahrt}${stunde},${stunde}:00:00,${stunde}:00:00,A:1,1\n${fahrt}${stunde},${stunde}:10:00,${stunde}:12:00,B,2\n` +
              `${fahrt}${stunde},${stunde}:20:00,${stunde}:23:00,C,3\n${fahrt}${stunde},${stunde}:30:00,${stunde}:30:00,Y,4\n`,
          );
        }
      }
    },
  });
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false, nurLinien: true });
  const getrennt = (linie: string) => {
    const pfad = readdirSync(ordner, { recursive: true }).map(String).find((p) => basename(p).startsWith(`${linie.toLowerCase().replace(' ', '-')}.`) && p.endsWith('-h.json'))!;
    const zeilen = JSON.parse(readFileSync(join(ordner, pfad), 'utf8')).timetable.routeSections[0].rows as { stationId: string; stationRowMode: string }[];
    return zeilen.filter((z) => z.stationRowMode === 'ARRIVAL').map((z) => z.stationId);
  };
  expect(getrennt('RE 9')).toEqual(['B', 'C']);
  expect(getrennt('ICE 9')).toEqual(['C']);
});

const mitAnschluessen = (anschluesse: unknown) => ({
  schemaVersion: 1,
  timetable: {
    identifier: '1', title: 'T', direction: '', lineFilterMode: 'positive', linePrimaryText: '1', lineHardExcludeText: '', includedRouteTypes: [],
    routeSections: [{ id: 's', name: '', indentationLevel: 0, rows: [{ kind: 'station', rowId: 'r1', stationId: 'r1', stopRef: 'A', stationRowMode: 'BOTH', inSortingArea: true }] }],
  },
  kursbuch: { anschluesse },
});
const leiste = {
  id: 'l1', bezug: 'r1', richtung: 'nach', lineFilterMode: 'positive', linePrimaryText: 'S31', lineHardExcludeText: '', verkehrsmittel: ['sbahn'],
  routeIds: ['r-s31'], umstieg: { stopRef: 'B', label: 'Auer Straße' }, uebergang: 5, halte: [{ stopRef: 'C' }, { stopRef: 'D', label: 'Dorf' }],
};

test('eine Vorlage mit Anschlussleiste bleibt beim Prüfen erhalten', () => {
  expect(pruefeVorlage(mitAnschluessen([leiste])).kursbuch?.anschluesse).toEqual([leiste]);
});

test('unzulässige Anschlussleisten weist die Prüfung ab', () => {
  const halte = (n: number) => Array.from({ length: n }, (_, i) => ({ stopRef: `H${i}` }));
  const falsch: unknown[] = [
    Array.from({ length: 9 }, (_, i) => ({ ...leiste, id: `l${i}` })),
    [{ ...leiste, halte: halte(13) }],
    [{ ...leiste, uebergang: 31 }],
    [{ ...leiste, richtung: 'quer' }],
    [{ ...leiste, bezug: undefined }],
  ];
  for (const f of falsch) expect(() => pruefeVorlage(mitAnschluessen(f))).toThrow(/anschluesse/);
});
