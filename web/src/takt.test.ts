import { expect, test } from 'vitest';
import type { Tabelle, TabellenSpalte, Zelle } from '@kursbuch/shared';
import { istTakt, mitTakt, taktText } from './takt';

const spalte = (zellen: Zelle[], mehr: Partial<TabellenSpalte> = {}): TabellenSpalte => ({
  linie: '1', linieNr: 0, zugnummer: null, von: null, nach: null, durchVon: null, durchNach: null, fussnote: null, hinweis: null, zellen, fahrten: [], ...mehr,
});
const tabelle = (spalten: TabellenSpalte[]) => ({ spalten }) as unknown as Tabelle;
const min = (m: number) => m * 60;
/** Was die Tabelle zeigt: je Spalte die erste Abfahrt in Minuten oder der Takt. */
const bild = (t: Tabelle) => t.spalten.map((s) => (istTakt(s) ? `alle ${s.takt.abschnitte[0]!.minuten} (${s.takt.fahrten})` : (s.zellen[0] as number) / 60));
/** Die Angaben der Takte, je Abschnitt mit seinen Zeilen. */
const takte = (t: Tabelle) => t.spalten.filter(istTakt).map((s) => s.takt.abschnitte.map((a) => `${a.von}-${a.bis}: ${taktText(a)}`));

test('Fahrten im gleichen Abstand: erste und letzte bleiben, dazwischen steht der Takt', () => {
  const fahrten = [360, 370, 380, 390, 400, 410].map((m) => spalte([min(m), '|', min(m + 7)]));
  // Davor eine Fahrt außerhalb des Takts, danach eine mit anderem Laufweg.
  const t = mitTakt(tabelle([spalte([min(345), min(349), min(352)]), ...fahrten, spalte([min(420), min(424), min(427)])]));
  expect(bild(t)).toEqual([345, 360, 'alle 10 (4)', 410, 420]);
});

test('zwei Linien im Wechsel werden als Gruppe zusammengefasst', () => {
  const spalten = [0, 20, 40, 60].flatMap((m) => [spalte([min(300 + m), min(310 + m)]), spalte([min(305 + m), null], { linie: '2', linieNr: 1 })]);
  const t = mitTakt(tabelle(spalten));
  expect(bild(t)).toEqual([300, 305, 'alle 20 (4)', 360, 365]);
  // Abstände von 5 und 15 Minuten sind kein Takt, den eine Spanne beschreibt: Die Tabelle rahmt die Gruppe ein und
  // nennt ihre Wiederkehr, an allen Zeilen dieselbe.
  const takt = t.spalten.find(istTakt)!.takt;
  expect(takt).toMatchObject({ gruppe: 2, wiederkehr: 20, abschnitte: [{ von: 0, bis: 1, minuten: 20 }] });
  expect(taktText(takt.abschnitte[0]!, false, true)).toBe('weiter alle 20 Min. bis');
});

test('zwei Linien im gleichmäßigen Wechsel: der Takt von Fahrt zu Fahrt, gestuft, wo nur eine Linie hält', () => {
  const spalten = [0, 20, 40, 60].flatMap((m) => [spalte([min(300 + m), min(310 + m)]), spalte([min(310 + m), null], { linie: '2', linieNr: 1 })]);
  const t = mitTakt(tabelle(spalten));
  expect(t.spalten.find(istTakt)!.takt.wiederkehr).toBeUndefined();
  expect(takte(t)).toEqual([['0-0: alle 10 Min.', '1-1: alle 20 Min.']]);
});

test('ungleiche Abstände derselben Fahrt (7, 7 und 6 Minuten) heißen nicht nach der Wiederkehr alle 20 Minuten', () => {
  const spalten = [0, 20, 40, 60].flatMap((m) => [0, 7, 14].map((n) => spalte([min(600 + m + n), min(603 + m + n)])));
  const t = mitTakt(tabelle(spalten));
  expect(takte(t)).toEqual([['0-1: alle 6–7 Min.']]);
});

test('zu wenige Fahrten, ein Ausreißer oder eine Fußnote: nichts wird zusammengefasst', () => {
  const regel = (m: number, mehr?: Partial<TabellenSpalte>) => spalte([min(m), min(m + 5)], mehr);
  const wenige = tabelle([regel(0), regel(10), regel(20), regel(30)]);
  expect(mitTakt(wenige)).toBe(wenige);
  const ausreisser = tabelle([regel(0), regel(10), spalte([min(20), min(26)]), regel(30), regel(40), regel(50)]);
  expect(mitTakt(ausreisser)).toBe(ausreisser);
  const fussnote = tabelle([regel(0), regel(10), regel(20, { fussnote: 'a' }), regel(30), regel(40), regel(50)]);
  expect(mitTakt(fussnote)).toBe(fussnote);
});

test('Zugnummern trennen Fahrten nur, solange die Tabelle sie zeigt', () => {
  const spalten = [0, 30, 60, 90, 120].map((m, i) => spalte([min(m), min(m + 9)], { zugnummer: String(100 + i) }));
  const mit = { ...tabelle(spalten), zugnummern: true } as Tabelle;
  expect(mitTakt(mit)).toBe(mit);
  expect(bild(mitTakt({ ...mit, zugnummern: false }))).toEqual([0, 'alle 30 (3)', 120]);
});

test('Fortlaufend: Zusammengefasst wird je Tag; der Takt gehört zum Tag seiner Fahrten', () => {
  const tag = (datum: string) => [0, 10, 20, 30, 40].map((m) => ({ ...spalte([min(600 + m), min(605 + m)]), datum }));
  // Die letzte Fahrt des ersten Tages und die erste des zweiten liegen zufällig auch im gleichen Abstand.
  const t = mitTakt(tabelle([...tag('2026-12-23'), ...tag('2026-12-24').map((s) => ({ ...s, zellen: s.zellen.map((z) => (z as number) + min(50)) }))]));
  expect(t.spalten.map((s) => (istTakt(s) ? 'Takt ' : '') + (s as unknown as { datum: string }).datum.slice(8))).toEqual(['23', 'Takt 23', '23', '24', 'Takt 24', '24']);
});
