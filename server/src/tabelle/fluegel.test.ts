import { expect, test } from 'vitest';
import { markiereFluegel } from './fluegel.js';
import type { SortierZeile } from './spaltenSortierung.js';
import type { RohSpalte, ZeitZelle } from './zusammenfassen.js';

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
});

test('kein Flügel: nur ein gemeinsamer Halt – auch wenn dort eine Fahrt zur selben Minute beginnt', () => {
  const keiner = (a: RohSpalte, b: RohSpalte) => expect(vermerke([a, b])).toEqual([[], []]);
  keiner(spalte('stamm', [halt(100), halt(200), halt(290, 300), halt(400), null]), spalte('ab T', [null, null, halt(300), null, halt(380)]));
});
