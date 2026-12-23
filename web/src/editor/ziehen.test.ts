import { expect, test } from 'vitest';
import { zielStelle } from './ziehen';

test('zielStelle: obere Hälfte einer Zeile heißt davor, untere danach; zwischen Abschnitten zählt der nähere', () => {
  const abschnitte = [
    { oben: 0, unten: 100, zeilen: [{ oben: 20, unten: 40 }, { oben: 40, unten: 60 }] },
    { oben: 120, unten: 200, zeilen: [] },
  ];
  expect(zielStelle(25, abschnitte)).toEqual({ abschnitt: 0, index: 0 });
  expect(zielStelle(35, abschnitte)).toEqual({ abschnitt: 0, index: 1 });
  // Unter der letzten Zeile: ans Ende des Abschnitts.
  expect(zielStelle(90, abschnitte)).toEqual({ abschnitt: 0, index: 2 });
  // Im Zwischenraum näher am leeren zweiten Abschnitt, und weit darunter ebenfalls.
  expect(zielStelle(115, abschnitte)).toEqual({ abschnitt: 1, index: 0 });
  expect(zielStelle(900, abschnitte)).toEqual({ abschnitt: 1, index: 0 });
  expect(zielStelle(50, [])).toBeNull();
});
