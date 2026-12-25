import { expect, test } from 'vitest';
import type { TabellenSpalte } from '@kursbuch/shared';
import { formatZeit, spalteZurZeit, stundenMarken } from './zeit.js';

const spalten = (...zeiten: number[]) => zeiten.map((t) => ({ zellen: [null, '|', t] }) as TabellenSpalte);

test('Zeiten nach Mitternacht', () => {
  expect(formatZeit(88200)).toBe('0:30');
  expect(formatZeit(28800)).toBe('8:00');
  expect(formatZeit(29100)).toBe('8:05');
});

test('Sprung zur Uhrzeit', () => {
  const s = spalten(28800, 30600, 88200);
  expect(spalteZurZeit(s, 30000)).toBe(1);
  expect(spalteZurZeit(s, 90000)).toBe(2);
  expect(spalteZurZeit([], 0)).toBe(-1);
});

test('Stundenmarken: erste Spalte je Stunde, Nachtfahrten als eigene Stunde 0', () => {
  expect(stundenMarken(spalten(28800, 30600, 32400, 88200))).toEqual([
    { stunde: 8, spalte: 0 },
    { stunde: 9, spalte: 2 },
    { stunde: 0, spalte: 3 },
  ]);
});

test('Stunden richten sich nach der meistbedienten Haltestelle, nicht nach später einsetzenden Fahrten', () => {
  // Zeile 1 bedienen alle; die erste Fahrt setzt erst dort ein (5:02), die zweite beginnt um 4:26 und ist dort um 5:10.
  const s = [
    { zellen: [null, 18120] },
    { zellen: [16000, 18600] },
    { zellen: [19000, 21700] },
  ] as TabellenSpalte[];
  expect(stundenMarken(s)).toEqual([
    { stunde: 5, spalte: 0 },
    { stunde: 6, spalte: 2 },
  ]);
  expect(spalteZurZeit(s, 18300)).toBe(1);
});

test('formatZeit: eine Zeit vor Mitternacht des Vortags (negativ) ist eine Uhrzeit, kein Minuszeichen', () => {
  expect(formatZeit(-1800)).toBe('23:30');
  expect(formatZeit(-60)).toBe('23:59');
});
