import { expect, test } from 'vitest';
import { ordneZu, teileRing, type HaltDerFahrt, type Platz } from './zuordnung.js';
import { fasseZusammen, randzeiten, sichtbareZellen, type RohSpalte } from './zusammenfassen.js';
import { sortiereSpalten, type SortierZeile } from './spaltenSortierung.js';

const P = (id: string): Platz => ({ treffer: (h) => h.bahnhofId === id });
const H = (id: string, t: number): HaltDerFahrt => ({ stopId: id, bahnhofId: id, an: t, ab: t });

test('Eilfahrt ohne benachbarte Halte wird zugeordnet', () => {
  expect(ordneZu(['A', 'B', 'C', 'D', 'E'].map(P), [H('A', 0), H('C', 5), H('E', 9)])).toEqual([0, -1, 1, -1, 2]);
});

test('Schleife: wiederholter Bahnhof kostet keine Zeile', () => {
  expect(ordneZu(['B', 'A', 'C'].map(P), [H('A', 0), H('B', 1), H('A', 2), H('C', 3)])).toEqual([1, 2, 3]);
});

test('Vorlage nennt denselben Bahnhof zweimal (Ring)', () => {
  expect(ordneZu(['A', 'B', 'C', 'A'].map(P), [H('A', 0), H('B', 1), H('C', 2), H('A', 3)])).toEqual([0, 1, 2, 3]);
});

test('gleiche Zeiten werden zusammengefasst, Tage vereinigt', () => {
  const s = (tage: number[], t: number): RohSpalte => ({ linie: '1', von: null, nach: null, tage: Uint8Array.from(tage), zeiten: [{ an: t, ab: t }] });
  const r = fasseZusammen([s([1, 0, 0], 100), s([0, 1, 0], 100), s([0, 0, 1], 200)], [{ art: 'beide', platz: 0, inSortierung: true }]);
  expect(r).toHaveLength(2);
  expect([...r[0].tage]).toEqual([1, 1, 0]);
});

test('zusammengefasst wird nach dem, was die Tabelle zeigt: eine abweichende Ankunft trennt nur, wenn eine Zeile sie nennt', () => {
  // Drei Halte; am mittleren kommt die zweite Fahrt eine Minute früher an und fährt gleich ab.
  const s = (tage: number[], anMitte: number): RohSpalte => ({
    linie: '1', von: null, nach: null, tage: Uint8Array.from(tage),
    zeiten: [{ an: 0, ab: 0 }, { an: anMitte, ab: 120 }, { an: 300, ab: 300 }],
  });
  const fahrten = [s([1, 0], 120), s([0, 1], 60)];
  const zeile = (art: SortierZeile['art'], platz: number): SortierZeile => ({ art, platz, inSortierung: true });

  const nurAbfahrt = fasseZusammen(fahrten, [zeile('beide', 0), zeile('beide', 1), zeile('beide', 2)]);
  expect(nurAbfahrt).toHaveLength(1);
  expect([...nurAbfahrt[0].tage]).toEqual([1, 1]);

  const mitAnkunft = fasseZusammen(fahrten, [zeile('beide', 0), zeile('an', 1), zeile('ab', 1), zeile('beide', 2)]);
  expect(mitAnkunft).toHaveLength(2);
});

const zeilen: SortierZeile[] = [0, 1, 2, 3].map((platz) => ({ art: 'beide', platz, inSortierung: true }));
const spalte = (name: string, zeiten: (number | null)[]): RohSpalte => ({
  linie: name, von: null, nach: null, tage: Uint8Array.of(1),
  zeiten: zeiten.map((t) => (t === null ? null : { an: t * 60, ab: t * 60 })),
});
const h = (std: number, min: number) => std * 60 + min;

test('Sortierung: Überholung und Kurzläufer', () => {
  const x = spalte('x', [h(8, 0), h(8, 10), h(8, 20), h(8, 40)]);
  const y = spalte('y', [h(8, 5), null, null, h(8, 30)]); // Eilfahrt überholt x: 1:1 → Leitzeit entscheidet
  const z = spalte('z', [null, null, h(8, 25), h(8, 45)]); // Kurzläufer ab C
  expect(sortiereSpalten(zeilen, [z, y, x]).map((s) => s.linie)).toEqual(['x', 'y', 'z']);
});

test('Sortierung: widersprüchliche Reihenfolgen (Zyklus) werden aufgelöst', () => {
  const x = spalte('x', [h(8, 0), h(8, 10), null, h(8, 40)]);
  const y = spalte('y', [h(8, 5), null, null, h(8, 30)]);
  const z = spalte('z', [null, null, h(8, 20), h(8, 35)]);
  // x vor y (1:1, unsicher), y vor z, z vor x → die unsichere Kante fällt
  expect(sortiereSpalten(zeilen, [x, y, z]).map((s) => s.linie)).toEqual(['y', 'z', 'x']);
});

test('An-/Ab-Zeilen am Tabellenrand: keine Ankunft ohne Abfahrt davor, keine Abfahrt ohne Ankunft danach', () => {
  const zeilen = [
    { art: 'beide', platz: 0, inSortierung: true },
    { art: 'an', platz: 1, inSortierung: true },
    { art: 'ab', platz: 1, inSortierung: true },
    { art: 'beide', platz: 2, inSortierung: true },
  ] as const;
  const halt = (t: number) => ({ an: t, ab: t + 60 });
  const spalte = (zeiten: ({ an: number; ab: number } | null)[], von: string | null, nach: string | null) =>
    ({ linie: '1', linieSchluessel: '1', zugnummer: null, von, nach, durchVon: null, durchNach: null, tage: new Uint8Array(1), zeiten }) as RohSpalte;
  // Kommt von außerhalb und trifft die Tabelle erst am Halt mit zwei Zeilen: Die Ankunft stünde allein.
  expect(sichtbareZellen(spalte([null, halt(100), halt(100), halt(500)], 'Anderswo', null), [...zeilen])).toEqual([null, null, 160, 500]);
  // Verlässt die Tabelle an diesem Halt: Die Abfahrt stünde allein.
  expect(sichtbareZellen(spalte([halt(0), halt(100), halt(100), null], null, 'Anderswo'), [...zeilen])).toEqual([60, 100, null, null]);
  // Mitten in der Fahrt stehen beide.
  expect(sichtbareZellen(spalte([halt(0), halt(100), halt(100), halt(500)], null, 'Anderswo'), [...zeilen])).toEqual([60, 100, 160, 500]);

  // Auf Wunsch zeigt die Tabelle die weggelassene Zeit doch: Sie steht als Randzeit an ihrer Zeile – nur wenn die
  // Fahrt wirklich von außerhalb kommt bzw. dorthin weiterfährt, nicht wenn sie hier beginnt oder endet.
  const einscherer = spalte([null, halt(100), halt(100), halt(500)], 'Anderswo', null);
  expect(randzeiten(einscherer, [...zeilen])).toEqual([null, 100, null, null]);
  expect(randzeiten(spalte([halt(0), halt(100), halt(100), null], null, 'Anderswo'), [...zeilen])).toEqual([null, null, 160, null]);
  expect(randzeiten(spalte([null, halt(100), halt(100), halt(500)], null, null), [...zeilen])).toBeUndefined();
  // Am Halt mit nur einer Zeile ist kein Platz dafür.
  expect(randzeiten(spalte([halt(0), halt(100), halt(100), halt(500)], 'Anderswo', 'Anderswo'), [...zeilen])).toBeUndefined();
  // Zwei Fahrten, die sich nur in dieser Ankunft unterscheiden, bleiben getrennte Spalten: Die Zeit gälte sonst nicht an allen Tagen.
  const frueher = spalte([null, { an: 40, ab: 160 }, { an: 40, ab: 160 }, halt(500)], 'Anderswo', null);
  expect(fasseZusammen([einscherer, frueher], [...zeilen])).toHaveLength(2);
});

test('Ringlinie: eine Fahrt über das Ende der Runde hinaus wird an der Naht geteilt, der Halt dort steht in beiden Stücken', () => {
  // Runde A–B–C–D–A; die Fahrt kommt von außerhalb (X), steigt in C ein und fährt gut anderthalb Runden bis B, dann nach Y.
  const ring = ['A', 'B', 'C', 'D', 'A'].map(P);
  const fahrt = [H('X', 0), H('C', 1), H('D', 2), { ...H('A', 3), ab: 4 }, H('B', 5), H('C', 6), H('D', 7), { ...H('A', 8), ab: 9 }, H('B', 10), H('Y', 11)];
  const stuecke = teileRing(ring, fahrt);
  expect(stuecke.map((s) => s.map((h) => h.bahnhofId).join(''))).toEqual(['XCDA', 'ABCDA', 'ABY']);
  // An der Naht: unten die Ankunft, oben die Abfahrt.
  expect([stuecke[0].at(-1), stuecke[1][0], stuecke[1].at(-1), stuecke[2][0]].map((h) => [h!.an, h!.ab])).toEqual([[3, 3], [4, 4], [8, 8], [9, 9]]);
  // Jedes Stück läuft für sich von oben nach unten durch die Zeilen.
  expect(stuecke.map((s) => ordneZu(ring, s).filter((h) => h >= 0).length)).toEqual([3, 5, 2]);
  // Eine Fahrt innerhalb einer Runde bleibt ganz.
  expect(teileRing(ring, [H('B', 0), H('C', 1), H('D', 2)])).toHaveLength(1);
});
