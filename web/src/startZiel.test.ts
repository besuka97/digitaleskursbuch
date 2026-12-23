import { expect, test } from 'vitest';
import type { Tabelle, Zelle } from '@kursbuch/shared';
import { bekannteWahl, filtereStartZiel } from './startZiel';

function tabelleAus(zeilen: string[], spalten: Zelle[][]): Tabelle {
  return {
    zeilen: zeilen.map((name) => ({ name, art: 'beide', einrueckung: 0, trennlinie: false })),
    spalten: spalten.map((zellen, i) => ({ zugnummer: String(i), zellen })),
  } as unknown as Tabelle;
}

const nummern = (t: Tabelle) => t.spalten.map((s) => Number(s.zugnummer));

test('nur Fahrten, die erst am Start und danach am Ziel halten', () => {
  // A steht zweimal: Die Fahrt 3 kommt erst nach C dort vorbei.
  const t = tabelleAus(
    ['A', 'B', 'C', 'A'],
    [
      [100, 200, 300, null],
      [100, 200, '|', null],
      ['h', null, 'h', null],
      [null, 200, 300, 400],
      [null, 200, 300, null],
    ],
  );
  expect(nummern(filtereStartZiel(t, { von: 'A', nach: 'C' }))).toEqual([0, 2]);
  expect(nummern(filtereStartZiel(t, { von: 'C', nach: 'A' }))).toEqual([3]);
  // Solange eines fehlt, bleibt alles stehen.
  expect(filtereStartZiel(t, { von: 'A', nach: null })).toBe(t);
  // Ein Name aus einem alten Link, den die Tabelle nicht kennt, gilt als nicht gewählt.
  expect(bekannteWahl(t, 'A', 'X')).toEqual({ von: 'A', nach: null });
});
