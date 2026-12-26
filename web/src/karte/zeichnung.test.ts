import { expect, test } from 'vitest';
import type { KartenLinie } from '@kursbuch/shared';
import { kategorieMerkmale, signetKetten, SPUREN_HOECHSTENS, streckenMerkmale, verteileSignets } from './zeichnung';

const linie = (id: number): KartenLinie => ({ id, name: String(id), verkehrsmittel: 'tram', unternehmen: '', farbe: null, textfarbe: null, tabelle: null });
const versatz = (anzahl: number): number[] => {
  const ids = Array.from({ length: anzahl }, (_, i) => i + 1);
  return streckenMerkmale({ linien: ids.map(linie), strecken: [{ von: [8, 49], nach: [9, 49], linien: ids, zeiten: ids.map(() => 1), selten: ids.map(() => 0) }] }, () => '#000000').map((m) => m.properties.versatz);
};

test('Die Linien einer Strecke liegen nebeneinander, um die Mitte verteilt', () => {
  expect(versatz(1)).toEqual([0]);
  expect(versatz(3)).toEqual([-1, 0, 1]);
  expect(versatz(2)).toEqual([-0.5, 0.5]);
});

test('Ein großes Bündel wird nicht breiter als die Höchstzahl an Spuren', () => {
  const v = versatz(40);
  expect(v[v.length - 1] - v[0]).toBeLessThanOrEqual(SPUREN_HOECHSTENS);
  expect(new Set(v).size).toBe(40);
});

test('In einer Zeitscheibe fehlen die Linien, die dann nicht fahren, und die übrigen rücken zusammen', () => {
  const ids = [1, 2, 3];
  // Linie 2 fährt nur in der Gesamtsicht (Bit 0), die anderen auch in Scheibe 5; Linie 3 dort nur vereinzelt.
  const strecke = { von: [8, 49] as [number, number], nach: [9, 49] as [number, number], linien: ids, zeiten: [0b100001, 0b000001, 0b100001], selten: [0, 0, 0b100000] };
  const in5 = streckenMerkmale({ linien: ids.map(linie), strecken: [strecke] }, () => '#000000', 5).map((m) => m.properties);
  expect(in5.map((m) => [m.linie, m.versatz, m.vereinzelt])).toEqual([[1, -0.5, false], [3, 0.5, true]]);
  expect(streckenMerkmale({ linien: ids.map(linie), strecken: [strecke] }, () => '#000000', 0)).toHaveLength(3);
});

test('Nach Verkehrsmittel: Die Linien einer Strecke bilden je Verkehrsmittel ein Band, die Bänder liegen nebeneinander', () => {
  const linien: KartenLinie[] = [{ ...linie(1), verkehrsmittel: 'sbahn' }, linie(2), linie(3)];
  // Linie 2 fährt nur vereinzelt, Linie 3 nicht: Das Band der Straßenbahn ist deshalb nicht vereinzelt.
  const strecke = { von: [8, 49] as [number, number], nach: [9, 49] as [number, number], linien: [1, 2, 3], zeiten: [1, 1, 1], selten: [0, 1, 0] };
  const baender = kategorieMerkmale({ linien, strecken: [strecke] }, (vm) => vm).map((m) => m.properties);
  expect(baender.map((b) => [b.farbe, b.linien, b.versatz, b.vereinzelt])).toEqual([['sbahn', [1], -0.5, false], ['tram', [2, 3], 0.5, false]]);
});

test('Signets stehen je Stück des Wegs: Strecken mit denselben Linien hängen zusammen, bis sich die Linien ändern', () => {
  // Vier Halte in einer Reihe; Linie 1 fährt durch, Linie 2 nur über die ersten beiden Strecken.
  const ort = (i: number): [number, number] => [8 + i / 10, 49];
  const strecke = (i: number, linien: number[]) => ({ von: ort(i), nach: ort(i + 1), linien, zeiten: linien.map(() => 1), selten: linien.map(() => 0) });
  const ketten = signetKetten([strecke(1, [1, 2]), strecke(0, [1, 2]), strecke(2, [1])]).map((k) => [k.linien, k.orte.map((o) => o[0]).sort()]);
  expect(ketten).toEqual([[[1, 2], [8, 8.1, 8.2]], [[1], [8.2, 8.3]]]);
});

test('Signets bleiben zusammen, wo die Reihe zwischen zwei Stationen passt, auch wenn davor Platz für einzelne wäre', () => {
  // Auf die erste Strecke passte eines, auf die zweite passen alle drei: Sie stehen dort zusammen.
  expect(verteileSignets([60, 100], [20, 20, 20]).map((s) => [s.signet, s.strecke])).toEqual([[0, 1], [1, 1], [2, 1]]);
});

test('Passt die Reihe nirgends am Stück, verteilen sich die Signets auf die Strecken zwischen den Stationen; was nirgends passt, fehlt', () => {
  // Drei Signets von 20 Pixeln: Auf 60 Pixel zwischen zwei Stationen passt mit Luft zu den Stationen je eines, in der Mitte.
  expect(verteileSignets([60, 60, 60], [20, 20, 20]).map((s) => [s.signet, s.strecke, s.stelle])).toEqual([[0, 0, 30], [1, 1, 30], [2, 2, 30]]);
  // Die erste Strecke ist zu kurz, auf die zweite passen zwei; für das dritte bleibt kein Platz.
  expect(verteileSignets([40, 80], [20, 20, 20]).map((s) => [s.signet, s.strecke])).toEqual([[0, 1], [1, 1]]);
  // Auf einer langen Strecke wiederholt sich die Reihe.
  expect(verteileSignets([1200], [20]).length).toBeGreaterThan(1);
});
