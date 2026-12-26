import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { KARTEN_LINIENSICHT, KARTEN_SCHEIBEN, type KartenAusschnitt } from '@kursbuch/shared';
import { importiereMinifeed, tmpOrdner } from '../testdaten/minifeed.js';
import { erstelleTabellenDienst } from '../tabelle/tabelleBauen.js';
import { erzeugeVorlagen } from '../vorlagen/generator.js';
import { oeffneVerzeichnis } from '../vorlagen/verzeichnis.js';
import { baueApp } from '../api/app.js';
import { ohneUeberspringer } from './netz.js';

let app: FastifyInstance;
const karte = async (abfrage: string): Promise<KartenAusschnitt> => (await app.inject(`/api/karte?${abfrage}`)).json();
/** Der Minifeed liegt um 49/8,4 (Karlsruhe) und mit zwei Halten um 51/6,4. */
const UM_KARLSRUHE = 'west=8&sued=48.5&ost=9&nord=49.5';

beforeAll(async () => {
  const db = await importiereMinifeed();
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const verzeichnis = oeffneVerzeichnis(ordner, db, () => {});
  const dienst = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });
  app = baueApp({ db, verzeichnis, dienst });
});

test('Verkehrsmittel erscheinen erst ab ihrer Zoomstufe', async () => {
  expect((await karte(`${UM_KARLSRUHE}&zoom=10`)).strecken).toEqual([]);
  const tram = await karte(`${UM_KARLSRUHE}&zoom=11.9`);
  expect(new Set(tram.linien.map((l) => l.verkehrsmittel))).toEqual(new Set(['tram']));
  const alle = await karte(`${UM_KARLSRUHE}&zoom=13`);
  expect(new Set(alle.linien.map((l) => l.verkehrsmittel))).toEqual(new Set(['tram', 'bus']));
  // Jede Strecke nennt nur Linien, die die Antwort auch beschreibt.
  const bekannt = new Set(alle.linien.map((l) => l.id));
  expect(alle.strecken.every((s) => s.linien.length > 0 && s.linien.every((id) => bekannt.has(id)))).toBe(true);
});

test('Eine gewählte Linie bleibt auch herausgezoomt auf der Karte, mit ihren Stationen und ohne die übrigen', async () => {
  const bus = (await karte(`${UM_KARLSRUHE}&zoom=13`)).linien.find((l) => l.verkehrsmittel === 'bus')!;
  const weit = await karte(`${UM_KARLSRUHE}&zoom=10&linie=${bus.id}`);
  expect(weit.linien.map((l) => l.id)).toEqual([bus.id]);
  expect(weit.strecken.length).toBeGreaterThan(0);
  expect(weit.strecken.every((s) => s.linien.length === 1 && s.linien[0] === bus.id)).toBe(true);
  expect(weit.stationen.length).toBeGreaterThan(0);
});

test('Stationen folgen eine Zoomstufe nach ihren Linien', async () => {
  const bei11 = await karte(`${UM_KARLSRUHE}&zoom=11`);
  expect(bei11.strecken.length).toBeGreaterThan(0);
  expect(bei11.stationen).toEqual([]);
  const bei12 = await karte(`${UM_KARLSRUHE}&zoom=12`);
  expect(bei12.stationen.map((s) => s.name)).toContain('Hauptbahnhof');
});

test('Nur der Ausschnitt, und die Linie führt zu ihrer Tabelle', async () => {
  const nrw = await karte('west=6&sued=50.5&ost=7&nord=51.5&zoom=14');
  expect(nrw.stationen.map((s) => s.name).sort()).toEqual(['Xantener Weg', 'Ypsilonplatz']);
  const tram = (await karte(`${UM_KARLSRUHE}&zoom=11`)).linien[0];
  expect((await app.inject(`/api/tabelle/${tram.tabelle}`)).statusCode).toBe(200);
});

test('Ungültige Ausschnitte lehnt der Server ab', async () => {
  expect((await app.inject('/api/karte?west=8&sued=48&ost=9&nord=49')).statusCode).toBe(400);
  expect((await app.inject('/api/karte?west=9&sued=48&ost=8&nord=49&zoom=12')).statusCode).toBe(400);
  expect((await app.inject('/api/karte?west=a&sued=48&ost=9&nord=49&zoom=12')).statusCode).toBe(400);
});

test('Ausgelassene Halte ergeben keinen eigenen Strich, ein Abzweig bleibt als Ast', () => {
  // Zeilen 0–3 Stammstrecke, 4–5 eingeschobener Ast ab Zeile 1, 6 wieder Stammstrecke hinter Zeile 3.
  const n = 7;
  const sprung = (von: number, nach: number) => von * n + nach;
  const bummel = [sprung(0, 1), sprung(1, 2), sprung(2, 3), sprung(3, 6)];
  const ast = [sprung(1, 4), sprung(4, 5)];
  const zahl = (n: number) => Float32Array.of(n);
  const fahrten = new Map<number, Float32Array>([...bummel.map((s): [number, Float32Array] => [s, zahl(10)]), [sprung(0, 3), zahl(4)], [sprung(0, 6), zahl(1)], ...ast.map((s): [number, Float32Array] => [s, zahl(2)])]);
  const bleibt = new Map(ohneUeberspringer(n, fahrten).map(([von, nach, zahlen]) => [sprung(von, nach), zahlen[0]]));
  expect([...bleibt.keys()].sort((a, b) => a - b)).toEqual([...bummel, ...ast].sort((a, b) => a - b));
  // Die Eilzüge zählen auf den Abschnitten, die sie überfahren; der Ast behält seine eigenen Fahrten.
  expect(bleibt.get(sprung(1, 2))).toBe(15);
  expect(bleibt.get(sprung(3, 6))).toBe(11);
  expect(bleibt.get(sprung(4, 5))).toBe(2);
  // Hält kein Zug dazwischen, bleibt der lange Sprung der Fahrweg.
  expect(ohneUeberspringer(n, new Map([[sprung(0, 3), zahl(1)], [sprung(3, 6), zahl(1)]])).map(([von, nach]) => [von, nach])).toEqual([[0, 3], [3, 6]]);
});

test('Eine Linie, die ab heute nicht mehr fährt, steht nicht auf der Karte', async () => {
  // Die Fähre fährt nur am 21. und 22.12., der übrige Minifeed bis in den Januar.
  const db = await importiereMinifeed({
    anpassen: (ordner) => {
      appendFileSync(join(ordner, 'calendar.txt'), 'alt,1,1,1,1,1,1,1,20261221,20261222\n');
      appendFileSync(join(ordner, 'routes.txt'), 'r9,A,F9,,4,,\n');
      appendFileSync(join(ordner, 'trips.txt'), 'r9,alt,alt1,Rathaus,0\n');
      appendFileSync(join(ordner, 'stop_times.txt'), 'alt1,07:00:00,07:00:00,A:1,1\nalt1,07:05:00,07:05:00,B,2\n');
    },
  });
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const namen = async (heute: string) => {
    const verzeichnis = oeffneVerzeichnis(ordner, db, () => {}, () => heute);
    const dienst = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: 'DE', heute: () => heute, protokoll: () => {} });
    const antwort = await baueApp({ db, verzeichnis, dienst }).inject(`/api/karte?${UM_KARLSRUHE}&zoom=14`);
    const k = antwort.json() as KartenAusschnitt;
    const bekannt = new Set(k.linien.map((l) => l.id));
    expect(k.strecken.every((s) => s.linien.length > 0 && s.linien.every((id) => bekannt.has(id)))).toBe(true);
    return k.linien.map((l) => l.name);
  };
  expect(await namen('2026-12-22')).toContain('F9');
  expect(await namen('2026-12-23')).not.toContain('F9');
});

test('Ein Halt, den nur eine Richtung bedient, erzeugt keine Vorbeifahrt als zweiten Strich', async () => {
  // Linie 8: P – Q – R. In Q hält nur eine Fahrt der Hinrichtung, die Rückrichtung nie; ihre Tabelle kennt Q nicht.
  const db = await importiereMinifeed({
    anpassen: (ordner) => {
      appendFileSync(join(ordner, 'stops.txt'), '"P","Pfalzplatz","50.0","7.0","",""\n"Q","Quellweg","50.0","7.1","",""\n"R","Rheinufer","50.0","7.2","",""\n');
      appendFileSync(join(ordner, 'routes.txt'), 'r8,A,8,,0,,\n');
      appendFileSync(join(ordner, 'trips.txt'), ['h1', 'h2', 'h3'].map((t) => `r8,wt,${t},Rheinufer,0\n`).join('') + ['z1', 'z2', 'z3'].map((t) => `r8,wt,${t},Pfalzplatz,1\n`).join(''));
      const fahrt = (id: string, halte: string[]) => halte.map((h, i) => `${id},0${6 + i}:00:00,0${6 + i}:00:00,${h},${i + 1}\n`).join('');
      appendFileSync(join(ordner, 'stop_times.txt'), fahrt('h1', ['P', 'Q', 'R']) + fahrt('h2', ['P', 'R']) + fahrt('h3', ['P', 'R']) + ['z1', 'z2', 'z3'].map((t) => fahrt(t, ['R', 'P'])).join(''));
    },
  });
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const verzeichnis = oeffneVerzeichnis(ordner, db, () => {});
  const dienst = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });
  const k = (await baueApp({ db, verzeichnis, dienst }).inject('/api/karte?west=6.9&sued=49.9&ost=7.3&nord=50.1&zoom=12')).json() as KartenAusschnitt;
  const laengen = k.strecken.map((s) => [s.von[0], s.nach[0]]).sort((a, b) => a[0] - b[0]);
  expect(laengen).toEqual([[7, 7.1], [7.1, 7.2]]);
  // Alle Fahrten zählen auf dem Weg über Q: Er ist nicht „vereinzelt“.
  expect(k.strecken.every((s) => s.selten.every((bits) => (bits & 1) === 0))).toBe(true);
});

test('Zeitscheiben: Eine Linie, die nur samstags fährt, steht nur in den Scheiben des Samstags, und die Ablage liefert dasselbe Netz', async () => {
  // Linie 6 fährt samstags um 10 Uhr und einmal um 26:10 Uhr, also in der Nacht auf Sonntag.
  const db = await importiereMinifeed({
    anpassen: (ordner) => {
      appendFileSync(join(ordner, 'stops.txt'), '"P","Pfalzplatz","50.0","7.0","",""\n"Q","Quellweg","50.0","7.1","",""\n');
      appendFileSync(join(ordner, 'routes.txt'), 'r6,A,6,,0,,\n');
      appendFileSync(join(ordner, 'trips.txt'), 'r6,sa,s1,Quellweg,0\nr6,sa,s2,Quellweg,0\n');
      appendFileSync(join(ordner, 'stop_times.txt'), 's1,10:00:00,10:00:00,P,1\ns1,10:10:00,10:10:00,Q,2\ns2,26:10:00,26:10:00,P,1\ns2,26:20:00,26:20:00,Q,2\n');
    },
  });
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const verzeichnis = oeffneVerzeichnis(ordner, db, () => {});
  const dienst = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });
  const kartenAblage = join(tmpOrdner(), 'karte-netz.cache');
  const frage = async () => (await baueApp({ db, verzeichnis, dienst, kartenAblage, heute: () => '2026-12-21' }).inject('/api/karte?west=6.9&sued=49.9&ost=7.3&nord=50.1&zoom=12')).json() as KartenAusschnitt;

  const gebaut = await frage();
  const scheiben = KARTEN_SCHEIBEN.filter((_, i) => gebaut.strecken[0]!.zeiten[0]! & (1 << (i + 1))).map((s) => `${s.gruppe} ${s.name}`);
  // Die Zeitscheiben rechnet der Server nur mit der Liniensicht; die Ablage gilt immer.
  if (KARTEN_LINIENSICHT) expect(scheiben).toEqual(['Sa 8–20', 'Nacht 2–4 auf Sa/So']);

  expect(existsSync(kartenAblage)).toBe(true);
  expect(await frage()).toEqual(gebaut);
});

test.skipIf(!KARTEN_LINIENSICHT)('Zeitscheiben je Abschnitt: Eine lange Fahrt steht auf jedem Abschnitt in der Scheibe, in der sie dort ist', async () => {
  // Samstags 6 bis 10 Uhr über drei Halte: geschätzt um 7 Uhr auf dem ersten, um 9 Uhr auf dem zweiten Abschnitt.
  const db = await importiereMinifeed({
    anpassen: (ordner) => {
      appendFileSync(join(ordner, 'stops.txt'), '"P","Pfalzplatz","50.0","7.0","",""\n"Q","Quellweg","50.0","7.1","",""\n"R","Rheinufer","50.0","7.2","",""\n');
      appendFileSync(join(ordner, 'routes.txt'), 'r7,A,7,,0,,\n');
      appendFileSync(join(ordner, 'trips.txt'), 'r7,sa,s3,Rheinufer,0\n');
      appendFileSync(join(ordner, 'stop_times.txt'), 's3,06:00:00,06:00:00,P,1\ns3,07:00:00,07:00:00,Q,2\ns3,10:00:00,10:00:00,R,3\n');
    },
  });
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const verzeichnis = oeffneVerzeichnis(ordner, db, () => {});
  const dienst = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });
  const k = (await baueApp({ db, verzeichnis, dienst, heute: () => '2026-12-21' }).inject('/api/karte?west=6.9&sued=49.9&ost=7.3&nord=50.1&zoom=12')).json() as KartenAusschnitt;

  const jeAbschnitt = [...k.strecken]
    .sort((a, b) => Math.min(a.von[0], a.nach[0]) - Math.min(b.von[0], b.nach[0]))
    .map((s) => KARTEN_SCHEIBEN.filter((_, i) => s.zeiten[0]! & (1 << (i + 1))).map((sch) => `${sch.gruppe} ${sch.name}`));
  expect(jeAbschnitt).toEqual([['Sa 4–8'], ['Sa 8–20']]);
});

test('Betriebsfahrt: Ein Stück am Ende, an dem niemand mehr aussteigen kann, steht nicht auf der Karte', async () => {
  // Linie 8 fährt P – Q – R; in R darf niemand aussteigen: Für Fahrgäste endet sie in Q.
  const db = await importiereMinifeed({
    anpassen: (ordner) => {
      const pfad = join(ordner, 'stop_times.txt');
      const zeilen = readFileSync(pfad, 'utf8').trimEnd().split('\n').map((z, i) => z + (i === 0 ? ',pickup_type,drop_off_type' : ',0,0'));
      writeFileSync(pfad, [...zeilen, 's8,10:00:00,10:00:00,P,1,0,0', 's8,10:10:00,10:10:00,Q,2,0,0', 's8,10:20:00,10:20:00,R,3,1,1', ''].join('\n'));
      appendFileSync(join(ordner, 'stops.txt'), '"P","Pfalzplatz","50.0","7.0","",""\n"Q","Quellweg","50.0","7.1","",""\n"R","Rheinufer","50.0","7.2","",""\n');
      appendFileSync(join(ordner, 'routes.txt'), 'r8,A,8,,0,,\n');
      appendFileSync(join(ordner, 'trips.txt'), 'r8,sa,s8,Quellweg,0\n');
    },
  });
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const verzeichnis = oeffneVerzeichnis(ordner, db, () => {});
  const dienst = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });
  const k = (await baueApp({ db, verzeichnis, dienst, heute: () => '2026-12-21' }).inject('/api/karte?west=6.9&sued=49.9&ost=7.3&nord=50.1&zoom=13')).json() as KartenAusschnitt;
  expect(k.strecken.map((s) => [s.von[0], s.nach[0]].sort())).toEqual([[7, 7.1]]);
});

test('Linienfamilie: Die Karte nennt bei den beteiligten Linien die Gesamttabelle, einmal für alle', async () => {
  const db = await importiereMinifeed();
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  let verzeichnis = oeffneVerzeichnis(ordner, db, () => {});
  // Eine Familie aus Tram 1 und Bus 21 derselben Verkehrsbetriebe, von Hand angelegt.
  const schluessel = (verkehrsmittel: 'tram' | 'bus') =>
    verzeichnis.eintrag(verzeichnis.linien({ unternehmen: 'Verkehrsbetriebe A', verkehrsmittel, seite: 1, seitenGroesse: 50 }).linien[0]!.vorlagen[0]!.id)!.linie;
  const rows = ['A', 'B', 'C', 'F', 'G'].map((ref) => ({ kind: 'station', rowId: ref, stationId: ref, stopRef: ref, stationRowMode: 'BOTH', inSortingArea: true }));
  writeFileSync(join(ordner, 'familie.json'), JSON.stringify({
    schemaVersion: 1, savedAt: '2026-12-01T00:00:00Z',
    timetable: { id: 'familie', identifier: '1 · 21', title: 'Beide Linien', direction: 'G', includedRouteTypes: ['0'], routeSections: [{ id: 's', name: 'Hauptstrecke', indentationLevel: 0, rows }] },
    kursbuch: { art: 'familie', linien: [schluessel('tram'), schluessel('bus')], linie: schluessel('tram'), verkehrsmittel: 'tram' },
  }));
  verzeichnis = oeffneVerzeichnis(ordner, db, () => {});
  const dienst = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });
  const k = (await baueApp({ db, verzeichnis, dienst }).inject(`/api/karte?${UM_KARLSRUHE}&zoom=13`)).json() as KartenAusschnitt;

  expect(k.gesamt?.map((g) => g.id)).toEqual(['familie']);
  const beteiligt = k.linien.filter((l) => l.gesamt?.includes(0)).map((l) => l.name).sort();
  expect(beteiligt).toEqual(['1', '21']);
});

test('Eigene Zoomstufen: Ein Verkehrsmittel erscheint früher oder gar nicht, seine Stationen eine Stufe später', async () => {
  // Üblich wäre bei Zoom 10 nichts zu sehen; hier kommt der Bus schon ab 9, die Tram ist abgeschaltet.
  const eigen = await karte(`${UM_KARLSRUHE}&zoom=10&ab=bus:9,tram:99`);
  expect(new Set(eigen.linien.map((l) => l.verkehrsmittel))).toEqual(new Set(['bus']));
  expect(eigen.stationen.length).toBeGreaterThan(0);
  // Eine Stufe davor stehen die Linien schon da, die Stationen noch nicht.
  const frueher = await karte(`${UM_KARLSRUHE}&zoom=9&ab=bus:9,tram:99`);
  expect(frueher.strecken.length).toBeGreaterThan(0);
  expect(frueher.stationen).toEqual([]);
  // Wo sonst Tram und Bus stünden, bleibt die abgeschaltete Tram weg.
  expect(new Set((await karte(`${UM_KARLSRUHE}&zoom=13&ab=tram:99`)).linien.map((l) => l.verkehrsmittel))).toEqual(new Set(['bus']));
});
