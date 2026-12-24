import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import type { Db } from '../gtfs/db.js';
import { feedMeta } from '../gtfs/db.js';
import { importiereMinifeed } from '../testdaten/minifeed.js';
import { erstelleTafel, grosseRichtungen } from './tafel.js';

let db: Db;
let tafel: ReturnType<typeof erstelleTafel>;
beforeAll(async () => {
  db = await importiereMinifeed();
  tafel = erstelleTafel({ db, feedVon: feedMeta(db).von, signet: (_u, _l, farbe, textfarbe) => ({ farbe, textfarbe, form: null, rand: null }) });
});

const zeiten = (datum: string) => tafel(['A'], datum)!.fahrten.map((f) => [f.id, f.an, f.ab]);

test('Tafel eines Tags: Abfahrten in zeitlicher Folge, die endende Fahrt nur mit Ankunft und Herkunft', () => {
  const t = tafel(['A'], '2026-12-21')!;
  expect(t.fahrten.map((f) => [f.id, f.an, f.ab])).toEqual([
    ['t0800', null, 28800],
    ['t0810', null, 29400],
    ['t0820', null, 30000],
    ['t0830', null, 30600],
    ['r0900', 33600, null],
  ]);
  const endet = t.fahrten[4];
  expect([endet.von, endet.nach, endet.richtung]).toEqual(['Endstation', null, null]);
  expect(t.fahrten[0].nach).toBe('Endstation');
});

test('Nach Mitternacht: Die Fahrt des Vortags steht am Folgetag um 0:30, am eigenen Tag nicht', () => {
  // Montag ist der erste Tag des Fahrplans; die Nachtfahrt vom Montag (24:30) gehört zum Dienstag.
  expect(zeiten('2026-12-21').some(([id]) => id === 'nacht')).toBe(false);
  expect(zeiten('2026-12-22')[0]).toEqual(['nacht', null, 1800]);
  // Am 25.12. verkehrt der Werktagsdienst nicht, die Nachtfahrt vom 23. auf den 24. aber schon.
  expect(zeiten('2026-12-24').map(([id]) => id)).toContain('nacht');
  expect(zeiten('2026-12-25').map(([id]) => id)).not.toContain('nacht');
});

test('Wenden: Die endende Fahrt und die nächste beginnende desselben Umlaufs am selben Halt gehören zusammen', async () => {
  const mitUmlauf = await importiereMinifeed({
    anpassen: (ordner) => {
      const pfad = join(ordner, 'trips.txt');
      const zeilen = readFileSync(pfad, 'utf8').trimEnd().split('\n');
      writeFileSync(
        pfad,
        [
          `${zeilen[0]},block_id`,
          ...zeilen.slice(1).map((z) => `${z},`),
          // w1 endet an A:2; w2 beginnt dort im selben Umlauf, w3 an einem anderen Halt, w4 in einem anderen Umlauf.
          'r1,wt,w1,Hauptbahnhof,1,u1', 'r1,wt,w2,Endstation,0,u1', 'r1,wt,w3,Endstation,0,u1', 'r1,wt,w4,Endstation,0,u2',
        ].join('\n') + '\n',
      );
      appendFileSync(
        join(ordner, 'stop_times.txt'),
        ['w1,09:50:00,09:50:00,B,1', 'w1,10:00:00,10:00:00,A:2,2', 'w2,10:12:00,10:12:00,A:2,1', 'w2,10:20:00,10:20:00,B,2', 'w3,10:05:00,10:05:00,A:1,1', 'w3,10:15:00,10:15:00,B,2', 'w4,10:06:00,10:06:00,A:2,1', 'w4,10:16:00,10:16:00,B,2'].join('\n') + '\n',
      );
    },
  });
  const t = erstelleTafel({ db: mitUmlauf, feedVon: feedMeta(mitUmlauf).von, signet: (_u, _l, farbe, textfarbe) => ({ farbe, textfarbe, form: null, rand: null }) })(['A'], '2026-12-21')!;
  expect(t.wenden.map(([ende, beginn]) => [t.fahrten[ende].id, t.fahrten[beginn].id])).toEqual([['w1', 'w2']]);
});

test('Unbekannte Station', () => {
  expect(tafel(['gibt-es-nicht'], '2026-12-21')).toBeNull();
});

test('Große Richtungen: gemeinsam angefahrene Halte bilden eine Richtung, benannt nach dem fernsten gemeinsamen', () => {
  const lauf = (...danach: string[]) => ({ danach });
  const { jeLauf, namen } = grosseRichtungen([
    lauf('Deutz', 'Leverkusen', 'Düsseldorf', 'Duisburg'),
    lauf('Deutz', 'Düsseldorf'),
    // Der Schnellzug lässt Deutz aus und gehört trotzdem dazu.
    lauf('Düsseldorf', 'Duisburg', 'Essen'),
    lauf('Süd', 'Bonn', 'Koblenz'),
    lauf('Süd', 'Bonn'),
    lauf(),
  ]);
  expect(jeLauf).toEqual([0, 0, 0, 1, 1, -1]);
  expect(namen).toEqual(['Düsseldorf', 'Bonn']);
});

test('Große Richtungen: Der Schnellzug, der den meistbedienten Halt auslässt, gehört zur Richtung, deren Namenshalt er erreicht', () => {
  const lauf = (...danach: string[]) => ({ danach });
  const { jeLauf, namen } = grosseRichtungen([
    lauf('Neustadt'),
    lauf('Neustadt', 'Mannheim'),
    lauf('Hochspeyer', 'Neustadt', 'Mannheim'),
    lauf('Neustadt', 'Mannheim'),
    lauf('Neustadt', 'Mannheim', 'Heidelberg'),
    lauf('Mannheim', 'Frankfurt'),
  ]);
  expect(jeLauf).toEqual([0, 0, 0, 0, 0, 0]);
  expect(namen).toEqual(['Mannheim']);
});

test('Große Richtungen: Fernzüge ohne Halt an den Stationen der S-Bahn stehen bei den Zügen derselben Strecke, fremde Ziele bleiben für sich', () => {
  const lauf = (...danach: string[]) => ({ danach });
  const { jeLauf, namen } = grosseRichtungen([
    // S-Bahn bis Landstuhl, jede dritte Fahrt als Regionalzug weiter nach Saarbrücken.
    lauf('Einsiedlerhof', 'Landstuhl'),
    lauf('Einsiedlerhof', 'Landstuhl'),
    lauf('Einsiedlerhof', 'Landstuhl', 'Homburg', 'Saarbrücken'),
    lauf('Einsiedlerhof', 'Landstuhl'),
    lauf('Einsiedlerhof', 'Landstuhl'),
    lauf('Einsiedlerhof', 'Landstuhl', 'Homburg', 'Saarbrücken'),
    // Der Fernzug hält an keinem Halt der S-Bahn.
    lauf('Saarbrücken', 'Paris'),
    // Andere Strecke.
    lauf('Pirmasens'),
    lauf('Pirmasens'),
  ]);
  expect(jeLauf).toEqual([0, 0, 0, 0, 0, 0, 0, 1, 1]);
  expect(namen).toEqual(['Landstuhl', 'Pirmasens']);
});

test('Große Richtungen mit Fahrzeiten: Jede heißt nach dem ersten Knoten ihrer Strecke, nicht nach dem nahen Halt aller oder dem fernen Ziel', () => {
  const min = (...m: number[]) => m.map((x) => x * 60);
  const lauf = (danach: string[], dauer: number[]) => ({ danach, dauer });
  const gewicht = (name: string) => ({ Bruchsal: 40, Heidelberg: 70, Mannheim: 80, 'Graben-Neudorf': 20, Pforzheim: 9, Stuttgart: 50 })[name] ?? 3;
  const { jeLauf, namen } = grosseRichtungen(
    [
      lauf(['Durlach', 'Weingarten', 'Bruchsal', 'Heidelberg', 'Mannheim'], min(4, 12, 20, 45, 60)),
      lauf(['Durlach', 'Bruchsal', 'Heidelberg'], min(4, 16, 35)),
      lauf(['Durlach', 'Weingarten', 'Bruchsal', 'Odenheim'], min(4, 12, 20, 40)),
      // Über Graben-Neudorf geht es auch nach Mannheim, aber auf einer anderen Strecke.
      lauf(['Blankenloch', 'Graben-Neudorf', 'Mannheim'], min(8, 18, 55)),
      lauf(['Blankenloch', 'Graben-Neudorf', 'Speyer'], min(8, 18, 40)),
      lauf(['Durlach', 'Pforzheim', 'Stuttgart'], min(4, 20, 50)),
      lauf(['Durlach', 'Grötzingen', 'Pforzheim'], min(4, 8, 30)),
      // Kein ferner Halt: bleibt beim meistbedienten.
      lauf(['Durlach'], min(4)),
    ],
    gewicht,
  );
  expect(namen).toEqual(['Bruchsal', 'Graben-Neudorf', 'Pforzheim', 'Durlach']);
  expect(jeLauf).toEqual([0, 0, 0, 1, 1, 2, 2, 3]);
});

test('Große Richtungen: Der Schnellzug ohne Zwischenhalt steht bei der Strecke, die schneller zu seinem Ziel führt', () => {
  const min = (...m: number[]) => m.map((x) => x * 60);
  const lauf = (danach: string[], dauer: number[]) => ({ danach, dauer });
  const { jeLauf, namen } = grosseRichtungen([
    // Über Bruchsal und Heidelberg dauert es nach Mannheim länger …
    lauf(['Bruchsal', 'Heidelberg', 'Mannheim'], min(18, 45, 65)),
    lauf(['Bruchsal', 'Heidelberg', 'Mannheim'], min(18, 45, 65)),
    lauf(['Bruchsal', 'Heidelberg', 'Mannheim'], min(18, 45, 65)),
    // … als über Graben-Neudorf.
    lauf(['Graben-Neudorf', 'Mannheim'], min(18, 50)),
    lauf(['Graben-Neudorf', 'Mannheim'], min(18, 50)),
    lauf(['Mannheim', 'Frankfurt'], min(23, 60)),
  ]);
  expect(namen).toEqual(['Bruchsal', 'Graben-Neudorf']);
  expect(jeLauf).toEqual([0, 0, 0, 1, 1, 1]);
});

test('Große Richtungen: Läufe, die vor dem Knoten enden, gehören zur Richtung ihrer Strecke; die heißt dann nach dem Halt, den fast alle erreichen', () => {
  const min = (...m: number[]) => m.map((x) => x * 60);
  const lauf = (danach: string[], dauer: number[]) => ({ danach, dauer });
  const { jeLauf, namen } = grosseRichtungen([
    lauf(['Wittenbergplatz', 'Zoo', 'Theodor-Heuss-Platz', 'Neu-Westend', 'Ruhleben'], min(2, 5, 14, 16, 19)),
    lauf(['Wittenbergplatz', 'Zoo', 'Theodor-Heuss-Platz', 'Neu-Westend', 'Ruhleben'], min(2, 5, 14, 16, 19)),
    // Enden vor dem ersten fernen Halt.
    lauf(['Wittenbergplatz', 'Zoo', 'Theodor-Heuss-Platz'], min(2, 5, 14)),
    lauf(['Wittenbergplatz', 'Zoo', 'Theodor-Heuss-Platz'], min(2, 5, 14)),
    // Andere Strecke über denselben ersten Halt.
    lauf(['Wittenbergplatz', 'Kurfürstendamm', 'Uhlandstr.'], min(2, 4, 5)),
  ]);
  expect(namen).toEqual(['Theodor-Heuss-Platz', 'Uhlandstr.']);
  expect(jeLauf).toEqual([0, 0, 0, 0, 1]);
});
