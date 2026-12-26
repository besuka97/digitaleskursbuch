import { expect, test } from 'vitest';
import { gleicheFahrtenAb, type VergleichsFahrt } from './feedvergleich.js';

const HBF = { lat: 52.3768, lon: 9.741 };
const MINDEN = { lat: 52.2901, lon: 8.9347 };
const fahrt = (ab: number, an: number, tage: number[], von = HBF, nach = MINDEN): VergleichsFahrt => ({ ab, an, von, nach, rest: Uint8Array.from(tage), gemeinsam: 0 });
const offen = (f: VergleichsFahrt) => [...f.rest];

test('dieselbe Fahrt deckt sich nur an gemeinsamen Tagen und nur einmal je Tag', () => {
  const a = [fahrt(600, 660, [1, 1, 1, 0])];
  // Leicht versetzte Bahnhofslage, zwei gleiche Fahrten im anderen Feed: Am ersten Tag bleibt eine davon übrig.
  const nahbei = { lat: HBF.lat + 0.001, lon: HBF.lon };
  const b = [fahrt(600, 660, [1, 0, 0, 1], nahbei), fahrt(600, 660, [1, 1, 0, 0], nahbei)];
  gleicheFahrtenAb(a, b, { radius: 400, toleranz: 0 });
  expect(a[0]!.gemeinsam).toBe(2);
  expect(offen(a[0]!)).toEqual([0, 0, 1, 0]);
  expect(b.map(offen)).toEqual([[0, 0, 0, 1], [1, 0, 0, 0]]);
});

test('anderer Endbahnhof oder andere Minute ist eine andere Fahrt; die Toleranz lässt die Minute zu', () => {
  const woanders = { lat: 52.42, lon: 9.0 };
  const a = [fahrt(600, 660, [1]), fahrt(700, 760, [1])];
  const b = [fahrt(600, 660, [1], HBF, woanders), fahrt(701, 760, [1])];
  gleicheFahrtenAb(a, b, { radius: 400, toleranz: 0 });
  expect(a.map((f) => f.gemeinsam)).toEqual([0, 0]);
  gleicheFahrtenAb(a, b, { radius: 400, toleranz: 1 });
  expect(a.map((f) => f.gemeinsam)).toEqual([0, 1]);
});
