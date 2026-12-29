import { expect, test } from 'vitest';
import { markiereFluegel } from './fluegel.js';
import type { SortierZeile } from './spaltenSortierung.js';
import { fasseZusammen, type RohSpalte, type ZeitZelle } from './zusammenfassen.js';

// Zeilen: A, B, Trennbahnhof T, Ast X, Ast Y.
const zeilen: SortierZeile[] = [0, 1, 2, 3, 4].map((platz) => ({ art: 'beide', platz, inSortierung: true }));
const halt = (an: number, ab = an): ZeitZelle => ({ an, ab });

function spalte(id: string, zeiten: (ZeitZelle | null)[], tage: number[] = [1, 1, 1], mehr: Partial<RohSpalte> = {}): RohSpalte {
  return { linie: 'S1', linieSchluessel: '1', zugnummer: id, von: null, nach: null, durchVon: null, durchNach: null, tage: Uint8Array.from(tage), zeiten, ...mehr };
}
/** Je Spalte ihre Vermerke: Zeilen des gemeinsamen Laufs, Partner und gemeinsame Tage. */
const vermerke = (spalten: RohSpalte[]) => markiereFluegel(spalten, zeilen).map((s) => (s.fluegel ?? []).map((f) => `${f.von}-${f.bis} mit ${f.mit} an ${[...f.tage].join('')}`));

test('zwei Zugteile, die vereint weiterfahren: beide Spalten sind für die gemeinsamen Tage markiert; am ersten gemeinsamen Halt dürfen sie verschieden ankommen, am letzten verschieden weiterfahren', () => {
  // Von zwei Ästen (X, Y stehen hier oben): Zeilen X, Y, T, A, B.
  const vonX = spalte('x', [halt(100), null, halt(190, 240), halt(300), halt(400, 430)]);
  // Der zweite Zugteil fährt am dritten Tag nicht.
  const vonY = spalte('y', [null, halt(120), halt(220, 240), halt(300), halt(400)], [1, 1, 0]);
  expect(vermerke([vonX, vonY])).toEqual([['2-4 mit y an 110'], ['2-4 mit x an 110']]);
  // Weicht mitten im Lauf eine Zeit ab, bleibt kein Abschnitt über zwei Halte.
  expect(vermerke([vonX, { ...vonY, zeiten: vonY.zeiten.map((z, i) => (i === 3 ? halt(310) : z)) }])).toEqual([[], []]);
});

test('ein Eilzug wartet auf den anderen Zugteil: Dieselben Halte davor zu anderen Zeiten stören nicht', () => {
  // Zeilen A, B, T, X, Y: Der Eilzug lässt B aus und steht in T, bis der zweite Zugteil da ist.
  const eilzug = spalte('eil', [halt(100), null, halt(160, 240), halt(300), halt(400)]);
  const alle = spalte('alle', [halt(130), halt(180), halt(230, 240), halt(300), halt(400)]);
  expect(vermerke([eilzug, alle])).toEqual([['2-4 mit alle an 111'], ['2-4 mit eil an 111']]);
});

test('Zugteile verschiedener Linien sind ein Flügelzug, wenn sie am selben Steig halten; an verschiedenen Steigen fahren sie nur nebeneinander', () => {
  const an = (steig: string) => (z: ZeitZelle | null, i: number) => (z ? { ...z, halt: `${i}:${steig}` } : z);
  const zeiten = [halt(100), halt(200), halt(290, 300), halt(400), null];
  const s7 = spalte('s7', zeiten.map(an('1')));
  const s8 = (steig: string) => spalte('s8', [halt(100), halt(200), halt(290, 310), null, halt(450)].map(an(steig)), [1, 1, 1], { linie: 'S8', linieSchluessel: '8' });
  expect(vermerke([s7, s8('1')])).toEqual([['0-2 mit s8 an 111'], ['0-2 mit s7 an 111']]);
  expect(vermerke([s7, s8('2')])).toEqual([[], []]);
  // Nennt der Feed nur am Trennbahnhof verschiedene Steige, zählt die gemeinsame Ankunft dort trotzdem.
  const getrennt = s8('1');
  getrennt.zeiten[2] = { ...getrennt.zeiten[2]!, halt: '2:9' };
  expect(vermerke([s7, getrennt])).toEqual([['0-2 mit s8 an 111'], ['0-2 mit s7 an 111']]);
});

test('hat der erste gemeinsame Halt eine Ankunfts- und eine Abfahrtszeile, beginnt der Lauf an der Abfahrtszeile', () => {
  // Zeilen: A an, A ab, B, T, X – die Plätze 0, 0, 1, 2, 3.
  const mitAnkunft: SortierZeile[] = [0, 0, 1, 2, 3].map((platz, i) => ({ art: i === 0 ? 'an' : i === 1 ? 'ab' : 'beide', platz, inSortierung: true }));
  const a = spalte('a', [halt(100), halt(100), halt(200), halt(300, 310), halt(400)]);
  const b = spalte('b', [halt(100), halt(100), halt(200), halt(300, 320), null]);
  expect(markiereFluegel([a, b], mitAnkunft).map((s) => s.fluegel?.map((f) => [f.von, f.bis]))).toEqual([[[1, 3]], [[1, 3]]]);
});

test('kein Flügel: nur ein gemeinsamer Halt – auch wenn dort eine Fahrt zur selben Minute beginnt', () => {
  const keiner = (a: RohSpalte, b: RohSpalte) => expect(vermerke([a, b])).toEqual([[], []]);
  keiner(spalte('stamm', [halt(100), halt(200), halt(290, 300), halt(400), null]), spalte('ab T', [null, null, halt(300), null, halt(380)]));
});

test('tagesscharf: Fährt ein Zugteil an einem Tag von einem anderen Steig, ist die zusammengefasste Spalte nur für die übrigen Tage Flügelzug', () => {
  const an = (steig: string) => (z: ZeitZelle | null, i: number) => (z ? { ...z, halt: `${i}:${steig}` } : z);
  const zeiten = [halt(100), halt(200), halt(300), halt(400), null];
  const s7 = spalte('s7', zeiten.map(an('1')));
  // Dieselbe S8 als zwei Fahrten des Feeds: an den ersten beiden Tagen am Steig der S7, am dritten durchweg an Steig 2.
  const s8 = (steig: string, tage: number[]) => spalte('s8', zeiten.map(an(steig)), tage, { linie: 'S8', linieSchluessel: '8' });
  const spalten = fasseZusammen(markiereFluegel([s7, s8('1', [1, 1, 0]), s8('2', [0, 0, 1])], zeilen), zeilen);
  expect(spalten.map((s) => [s.zugnummer, [...s.tage].join(''), (s.fluegel ?? []).map((f) => [...f.tage].join(''))])).toEqual([
    ['s7', '111', ['110']],
    ['s8', '111', ['110']],
  ]);
});

test('Bus, Fähre und Seilbahn flügeln nicht: Ausgenommene Spalten bleiben ohne Vermerk, auch als Partner', () => {
  const zeiten = [halt(100), halt(200), halt(300), null, null];
  const bahn = spalte('bahn', zeiten);
  const bus = spalte('bus', zeiten, [1, 1, 1], { linie: '21', linieSchluessel: 'bus' });
  expect(markiereFluegel([bahn, bus, spalte('bus2', zeiten, [1, 1, 1], { linie: '22', linieSchluessel: 'bus' })], zeilen, (s) => s.linieSchluessel === 'bus').map((s) => s.fluegel)).toEqual([undefined, undefined, undefined]);
});

test('ein Zugteil, der in der Tabelle nur auf dem gemeinsamen Lauf steht, bekommt keine Spalte: Die andere Fahrt nennt ihn im Hinweis, tagesscharf', () => {
  const namen = ['A', 'B', 'T', 'X', 'Y'];
  const fahrt = (id: string, tage: number[]) => [{ id, gleich: id, tage: Uint8Array.from(tage) }];
  // Zeilen A, B, T, X, Y: Der Stamm fährt durch, der Zugteil kommt von außerhalb der Tabelle und fährt ab T mit.
  const stamm = spalte('stamm', [halt(100), halt(200), halt(290, 300), halt(400), halt(500)], [1, 1, 1], { fahrten: fahrt('stamm', [1, 1, 1]) });
  const teil = spalte('teil', [null, null, halt(280, 300), halt(400), halt(500)], [1, 1, 0], { von: 'Kiel', fahrten: fahrt('teil', [1, 1, 0]) });
  const bild = (spalten: RohSpalte[]) =>
    markiereFluegel(spalten, zeilen, undefined, namen).map((s) => `${s.zugnummer} an ${[...s.tage].join('')}: ${s.hinweis ?? '-'} [${(s.fahrten ?? []).map((f) => f.id).join(',')}]${s.fluegel ? ' Rahmen' : ''}`);
  // Am dritten Tag fährt der Stamm allein: eigene Spalte ohne Hinweis.
  expect(bild([stamm, teil])).toEqual(['stamm an 001: - [stamm]', 'stamm an 110: Ab T vereint mit dem Zugteil aus Kiel [stamm,teil]']);
  // Gegenrichtung (Zeilen als Y, X, T, B, A gelesen): Der Zugteil fährt bis T mit und dann aus der Tabelle hinaus.
  const zurueck = spalte('stamm', [halt(100), halt(200), halt(300, 310), halt(400), halt(500)]);
  const bisT = spalte('teil', [halt(100), halt(200), halt(300, 320), null, null], [1, 1, 1], { nach: 'Kiel' });
  expect(bild([zurueck, bisT])).toEqual(['stamm an 111: Bis T vereint mit dem Zugteil nach Kiel []']);
  // Fährt der Zugteil auch allein (an Tagen ohne den Stamm), bleibt ihm dafür seine Spalte.
  expect(bild([{ ...stamm, tage: Uint8Array.from([1, 0, 0]), fahrten: fahrt('stamm', [1, 0, 0]) }, teil])).toEqual(['stamm an 100: Ab T vereint mit dem Zugteil aus Kiel [stamm,teil]', 'teil an 010: - [teil]']);
  // Hat der Zugteil eigene Halte in der Tabelle, bleiben beide Spalten und werden eingerahmt.
  const eigenerAst = spalte('teil', [null, halt(250), halt(280, 300), halt(400), halt(500)], [1, 1, 1], { von: 'Kiel' });
  expect(bild([{ ...stamm, zeiten: stamm.zeiten.map((z, i) => (i === 1 ? null : z)) }, eigenerAst])).toEqual(['stamm an 111: - [stamm] Rahmen', 'teil an 111: - [] Rahmen']);
});
