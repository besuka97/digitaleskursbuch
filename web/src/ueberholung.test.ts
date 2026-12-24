import { expect, test } from 'vitest';
import type { Tabelle, TabellenSpalte, Zelle } from '@kursbuch/shared';
import { mitUeberholungen, wechselGruppen } from './ueberholung';

function spalte(zugnummer: string, zellen: Zelle[], nach: string | null = null): TabellenSpalte {
  return { linie: 'L', linieNr: 0, zugnummer, von: null, nach, durchVon: null, durchNach: null, fussnote: null, hinweis: null, zellen, fahrten: [] };
}
function tabelle(zeilen: number, spalten: TabellenSpalte[]): Tabelle {
  return { zeilen: Array.from({ length: zeilen }, (_, i) => ({ name: `H${i}`, art: 'beide', einrueckung: 0, trennlinie: false })), spalten } as unknown as Tabelle;
}
const zellen = (t: Tabelle) => t.spalten.map((s) => s.zellen);

test('Überholung: Ab der Zeile, in der die Reihenfolge wechselt, tauschen die beiden Fahrten die Spalten', () => {
  const bummel = spalte('1', [600, 660, 900, 960], 'Ende A');
  const eil = spalte('2', [630, 700, 780, 810], 'Ende B');
  const { tabelle: t, wechsel } = mitUeberholungen(tabelle(4, [bummel, eil]));
  expect(zellen(t)).toEqual([
    [600, 660, 780, 810],
    [630, 700, 900, 960],
  ]);
  // Der Kopf gilt für die Fahrt oben, „weiter nach“ für die Fahrt unten.
  expect(t.spalten.map((s) => [s.zugnummer, s.nach])).toEqual([['1', 'Ende B'], ['2', 'Ende A']]);
  expect([...wechsel]).toEqual([[2, [{ von: 1, nach: 0, linieNr: 0 }, { von: 0, nach: 1, linieNr: 0 }]]]);
});

test('Keine Überholung: Fahrten, die schon an ihrer ersten gemeinsamen Zeile andersherum stehen, bleiben stehen', () => {
  // Die rechte Fahrt beginnt erst in H2 und ist dort früher: Das ist die Sortierung, kein Überholen.
  const t = tabelle(4, [spalte('1', [600, 700, 800, 900]), spalte('2', [null, null, 750, 850])]);
  const ergebnis = mitUeberholungen(t);
  expect(ergebnis.tabelle).toBe(t);
  expect(ergebnis.wechsel.size).toBe(0);
});

test('Eine Fahrt überholt zwei: Sie rückt zwei Plätze nach links, eine Fahrt ohne Halt dazwischen behält ihren Platz', () => {
  const a = spalte('a', [600, 800]);
  const fremd = spalte('x', [null, null]);
  const b = spalte('b', [610, 810]);
  const schnell = spalte('s', [620, 700]);
  const { tabelle: t, wechsel } = mitUeberholungen(tabelle(2, [a, fremd, b, schnell]));
  expect(zellen(t).map((z) => z[1])).toEqual([700, null, 800, 810]);
  expect(wechselGruppen(wechsel.get(1)!)).toEqual([[0, 3]]);
});

test('Gruppen: Wechsel, die sich nicht berühren, kreuzen getrennt', () => {
  const w = (von: number, nach: number) => ({ von, nach, linieNr: 0 });
  expect(wechselGruppen([w(0, 1), w(1, 0), w(5, 3), w(3, 4), w(4, 5)])).toEqual([[0, 1], [3, 5]]);
});

test('Tagesvarianten desselben Zugs (gleiche Zugnummer) überholen sich nicht', () => {
  const t = tabelle(2, [spalte('4711', [600, 800]), spalte('4711', [610, 790])]);
  expect(mitUeberholungen(t).wechsel.size).toBe(0);
});

test('Durchfahrt: Der Tausch liegt an dem Halt, an dem die langsamere Fahrt wartet, nicht erst am nächsten gemeinsamen', () => {
  // Der Bummelzug kommt um 0:11 in H1 an und wartet bis 0:14; der Eilzug fährt dort etwa um 0:12 durch.
  const t = tabelle(4, [spalte('1', [600, 660, 840, 960]), spalte('2', [630, '|', '|', 810])]);
  t.zeilen[1]!.name = t.zeilen[2]!.name = 'Wartehalt';
  const { tabelle: neu, wechsel } = mitUeberholungen(t);
  expect([...wechsel.keys()]).toEqual([2]);
  expect(zellen(neu)).toEqual([
    [600, 660, '|', 810],
    [630, '|', 840, 960],
  ]);
});

test('Durchfahrt: Fahrten, die an ihren gemeinsamen Halten die Reihenfolge behalten, kreuzen nicht durch die Schätzung', () => {
  // Üblich ist H0–H1 kurz, H1–H2 lang. Fahrt 3 braucht bis H1 lange; Fahrt 4 fährt eine Minute dahinter durch und
  // läge geschätzt in H1 weit vor ihr – in H2 ist sie aber wieder dahinter.
  const t = tabelle(3, [spalte('1', [0, 100, 600]), spalte('2', [10, 110, 610]), spalte('3', [600, 1000, 1200]), spalte('4', [660, '|', 1260])]);
  expect(mitUeberholungen(t).wechsel.size).toBe(0);
});

test('Überholung: Der Anschluss einer Leiste gehört zur Fahrt, die in der Zeile der Bezugsstation steht', () => {
  const anschluss = (fahrt: string) => ({ linieNr: 0, fahrt, zellen: [1000] });
  const bummel = { ...spalte('1', [600, 660, 900, 960]), leisten: [anschluss('nach-bummel')] };
  const eil = { ...spalte('2', [630, 700, 780, 810]), leisten: [anschluss('nach-eil')] };
  // Die Leiste hängt an der letzten Zeile; dort steht nach der Überholung die Eilfahrt links.
  const mit = { ...tabelle(4, [bummel, eil]), leisten: [{ zeile: 3, richtung: 'nach' as const, zeilen: [{ name: 'X' }] }] };
  const { tabelle: t } = mitUeberholungen(mit);
  expect(t.spalten.map((s) => s.leisten![0]!.fahrt)).toEqual(['nach-eil', 'nach-bummel']);
});
