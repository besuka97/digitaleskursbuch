import { expect, test } from 'vitest';
import type { Tabelle, TabellenSpalte, Zelle } from '@kursbuch/shared';
import { mitRandzeiten } from './randzeiten';

const spalte = (zellen: Zelle[], zellenRand?: (number | null)[]): TabellenSpalte =>
  ({ linie: '1', linieNr: 0, zugnummer: null, von: null, nach: null, durchVon: null, durchNach: null, fussnote: null, hinweis: null, zellen, fahrten: [], ...(zellenRand ? { zellenRand } : {}) }) as TabellenSpalte;
const zeile = (name: string, art: 'an' | 'ab' | 'beide') => ({ name, art, einrueckung: 0, trennlinie: false });

test('Randzeiten: Eingeschaltet steht die Ankunft der einscherenden Fahrt in ihrer Zeile; ausgeschaltet fällt eine Zeile weg, die nur ihretwegen da ist', () => {
  // Knoten an/ab, dann Ziel. Die erste Fahrt kommt von außen (Ankunft 100 als Randzeit), die zweite beginnt im Knoten.
  const zeilen = [zeile('Knoten', 'an'), zeile('Knoten', 'ab'), zeile('Ziel', 'beide')];
  const tabelle = { zeilen, spalten: [spalte([null, 160, 500], [100, null, null]), spalte([null, 260, 600])] } as unknown as Tabelle;

  const mit = mitRandzeiten(tabelle, true);
  expect(mit.zeilen).toHaveLength(3);
  expect(mit.spalten.map((s) => s.zellen)).toEqual([[100, 160, 500], [null, 260, 600]]);

  const ohne = mitRandzeiten(tabelle, false);
  expect(ohne.zeilen.map((z) => z.art)).toEqual(['ab', 'beide']);
  expect(ohne.spalten.map((s) => s.zellen)).toEqual([[160, 500], [260, 600]]);

  // Steht in der Ankunftszeile ohnehin eine Zeit (eine dritte Fahrt hält durchgehend), bleibt die Zeile in beiden Fällen.
  const voll = { zeilen, spalten: [...tabelle.spalten, spalte([300, 360, 700])] } as unknown as Tabelle;
  expect(mitRandzeiten(voll, false).zeilen).toHaveLength(3);
  expect(mitRandzeiten(voll, false).spalten[0]!.zellen).toEqual([null, 160, 500]);
});
