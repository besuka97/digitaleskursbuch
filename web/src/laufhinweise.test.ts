import { expect, test } from 'vitest';
import type { Tabelle, TabellenSpalte } from '../../shared/src/index';
import { kuerzel, laufhinweise } from './laufhinweise';

const spalte = (teil: Partial<TabellenSpalte>): TabellenSpalte => ({
  linie: 'S1', linieNr: 0, zugnummer: null, von: null, nach: null, durchVon: null, durchNach: null, fussnote: null, hinweis: null, zellen: [], fahrten: [], ...teil,
});
const hinweise = (...spalten: Partial<TabellenSpalte>[]) => laufhinweise({ spalten: spalten.map(spalte) } as Tabelle);

test('Kürzel nennen bei fremden Orten den Ort, bei Halten im Ort der Tabelle den Halt', () => {
  const ettlingen = new Set(['ettlingen']);
  expect(kuerzel('Ettlingen Westbahnhof', ettlingen)).toBe('Westb');
  expect(kuerzel('Ettlingen Erbprinz / Schloss', ettlingen)).toBe('Erbpr');
  expect(kuerzel('Ettlingen Am Sportplatz', ettlingen)).toBe('Sport');
  expect(kuerzel('Bruchhausen Fère-Champenoise-Str.', ettlingen)).toBe('Bruch');
  expect(kuerzel('Ettlingen', ettlingen)).toBe('Ettli');
  // Ohne Orte der Tabelle zählt das erste Wort; ein kurzes wird aufgefüllt.
  expect(kuerzel('Karlsruhe Hauptbahnhof')).toBe('Karls');
  expect(kuerzel('Bad Herrenalb Bahnhof')).toBe('BadHe');
  expect(kuerzel('KA Hauptbahnhof (Vorplatz)', new Set(['ka']))).toBe('KAHbf');
  expect(kuerzel('Weingarten (Baden) Bf Nord Süd West Ost').length).toBeLessThanOrEqual(5);
  // Verkehrsmittel vor dem Namen zählen nicht zum Ort.
  expect(kuerzel('S+U Berlin Hauptbahnhof')).toBe('Berli');
  // „Hbf“ allein sagt nichts, auch wenn der Ort in der Tabelle vorkommt.
  expect(kuerzel('S+U Berlin Hauptbahnhof', new Set(['berlin']))).toBe('Berli');
  expect(kuerzel('U Alexanderplatz')).toBe('Alexa');
  // Zusätze in Klammern gehören nicht ins Kürzel
  expect(kuerzel('Frankfurt (Main) Riedberg', new Set(['frankfurt']))).toBe('Riedb');
  expect(kuerzel('Oberursel (Taunus)-Hohemark', new Set(['frankfurt']))).toBe('Oberu');
  expect(kuerzel('Frankfurt (Main)')).toBe('Frank');
  expect(kuerzel('')).toBe('?');
});

test('gleiches bestes Kürzel in einer Zeile: der zweite Halt bekommt Buchstaben aus seinem weiteren Namen', () => {
  const { jeSpalte } = laufhinweise({
    zeilen: [{ name: 'Ettlingen Wasen' }],
    spalten: [spalte({ von: 'Ettlingen Schloss' }), spalte({ von: 'Ettlingen Schloss Nord' }), spalte({ von: 'Malsch Schlossstraße' })],
  } as Tabelle);
  expect(jeSpalte.map((s) => s.von[0].zeichen)).toEqual(['Schlo', 'SchNo', 'Malsc']);
});

test('Linienwechsel wird in Ort und Wechsel aufgeteilt; der Ort teilt sein Kürzel mit Fahrten ohne Wechsel', () => {
  const { liste, jeSpalte } = hinweise(
    { von: 'Bruchsal' },
    { durchVon: { linie: 'S31', ort: 'Bruchsal', wechsel: 'Durlach' }, durchNach: { linie: 'S2', ort: 'Rheinstetten', wechsel: 'Marktplatz' } },
  );
  expect(jeSpalte[0].von.map((h) => h.zeichen)).toEqual(['Bruch']);
  expect(jeSpalte[1].von).toEqual([
    { zeichen: 'Bruch', text: 'kommt von Bruchsal' },
    { zeichen: 'S31', text: 'bis Durlach als Linie S31' },
  ]);
  expect(jeSpalte[1].nach.map((h) => h.text)).toEqual(['ab Marktplatz als Linie S2', 'fährt weiter nach Rheinstetten']);
  expect(liste).toHaveLength(4);
});

test('in einer Zeile sind Kürzel eindeutig; „kommt von“ und „weiter nach“ dürfen dasselbe verwenden', () => {
  const { liste, jeSpalte } = hinweise({ von: 'Bruchsal', nach: 'Bruchsal' }, { von: 'Bruchhausen' }, { durchVon: { linie: 'S1', ort: 'Bruchsal', wechsel: 'Durlach' } });
  // Bruchsal und Bruchhausen fangen gleich an und unterscheiden sich im Kürzel; derselbe Ort mit anderem Text nimmt das nächste freie.
  expect(jeSpalte.map((s) => s.von.map((h) => h.zeichen))).toEqual([['BrSal'], ['BrHau'], ['Bruch']]);
  expect(jeSpalte[0].nach.map((h) => h.zeichen)).toEqual(['Bruch']);
  expect(liste).toHaveLength(4);
});

test('Linienwechsel heißen wie die Linie; dieselbe Linie an zwei Wechselhalten bekommt den Halt dazu', () => {
  const { jeSpalte } = hinweise(
    { linie: '105', durchVon: { linie: '112', ort: 'Westbahnhof', wechsel: 'Huttenkreuzstr.' } },
    { linie: '105', durchVon: { linie: '108', ort: 'Bruchhausen', wechsel: 'Huttenkreuzstr.' } },
    { linie: '105', durchVon: { linie: '112', ort: 'Westbahnhof', wechsel: 'Erbprinz' } },
  );
  expect(jeSpalte.map((s) => s.von.map((h) => h.zeichen))).toEqual([['Westb', '112'], ['Bruch', '108'], ['Westb', '112E']]);
});

test('steht Start oder Ziel der Kette als Zeile in der Spalte, bleibt nur der Linienwechsel als Hinweis', () => {
  const { jeSpalte } = hinweise({
    linie: 'S1',
    durchVon: { linie: 'S2', ort: null, wechsel: 'Schifferstadt' },
    durchNach: { linie: 'S2', ort: null, wechsel: 'Mosbach' },
  });
  expect(jeSpalte[0].von.map((h) => h.text)).toEqual(['bis Schifferstadt als Linie S2']);
  expect(jeSpalte[0].nach.map((h) => h.text)).toEqual(['ab Mosbach als Linie S2']);
});

test('Orte mit gleichem Anfang: beide Kürzel zeigen, wo sie sich trennen, statt einer Ziffer', () => {
  const { jeSpalte } = hinweise({ von: 'Neckarelz, Bahnhof' }, { von: 'Neckarsulm' }, { von: 'Heilbronn Hbf' }, { von: 'Neckar' });
  // „Neckar“ steckt ganz in den anderen und behält sein gewöhnliches Kürzel.
  expect(jeSpalte.map((s) => s.von[0].zeichen)).toEqual(['NeElz', 'NeSul', 'Heilb', 'Necka']);
});
