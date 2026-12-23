import { expect, test } from 'vitest';
import { bildeFamilien, einmalJeBahnhof, ordneRichtungen, planeStrecken, type LinieDaten } from './gesamt.js';

const folge = (text: string) => text.split('');
const linie = (id: number, verkehrsmittel: string, hin: string, rueck = true): LinieDaten => ({
  id,
  verkehrsmittel,
  wege: [
    { richtung: 0, bahnhoefe: folge(hin), fahrten: 10 },
    ...(rueck ? [{ richtung: 1, bahnhoefe: folge(hin).reverse(), fahrten: 10 }] : []),
  ],
});

test('Familien entstehen nur ab der Hälfte gemeinsamer Bahnhöfe und nie über Verkehrsmittel hinweg', () => {
  const familien = bildeFamilien([
    linie(1, 'sbahn', 'ABCDEFGH'),
    linie(2, 'sbahn', 'ABCDEFXY'), // 6 von 8 gemeinsam
    linie(3, 'sbahn', 'ABCQRSTU'), // 3 von 8 gemeinsam
    linie(4, 'bus', 'ABCDEFGH'), // gleicher Weg, anderes Verkehrsmittel
  ]);
  expect(familien).toEqual([[1, 2]]);
});

test('Laufwege einer Linie mit vertauschter direction_id landen in der passenden Richtung des Trägers', () => {
  const traeger = linie(1, 'sbahn', 'ABCDEF').wege;
  // Die zweite Linie nennt die Fahrt A → F Richtung 1 und die Rückfahrt Richtung 0.
  const andere = [
    { richtung: 1, bahnhoefe: folge('ABCDX'), fahrten: 5 },
    { richtung: 0, bahnhoefe: folge('XDCBA'), fahrten: 5 },
  ];
  const jeRichtung = ordneRichtungen(traeger, andere);
  expect(jeRichtung.get(0)!.map((w) => w.bahnhoefe.join(''))).toEqual(['ABCDEF', 'ABCDX']);
  expect(jeRichtung.get(1)!.map((w) => w.bahnhoefe.join(''))).toEqual(['FEDCBA', 'XDCBA']);
});

test('Strecken: Kurzläufer bekommt keine eigene Tabelle, eine nur kreuzende Linie ist kein Partner', () => {
  const plaene = planeStrecken(
    [
      linie(1, 'sbahn', 'ABCDEFGH', false),
      linie(2, 'regionalverkehr', 'ADGHXYZW', false), // teilt vier Bahnhöfe mit Linie 1
      linie(3, 'sbahn', 'CDEF', false), // Kurzläufer von Linie 1
      linie(4, 'bus', 'PQCRSTUV', false), // kreuzt nur in C
    ],
    [],
  );
  expect(plaene.find((p) => p.traeger === 1)).toEqual({ traeger: 1, richtung: 0, partner: [2, 3] });
  expect(plaene.some((p) => p.traeger === 3)).toBe(false);
  expect(plaene.some((p) => p.traeger === 4 || p.partner.includes(4))).toBe(false);
});

test('Kurzer Laufweg auf einem Abschnitt, den der Träger nur in einer Richtung befährt, landet in der Gegenrichtung', () => {
  // Der Träger fährt P–Q–R nur in Richtung 0. Die andere Linie befährt den Abschnitt auch zurück,
  // einmal durchgehend und einmal als Kurzfahrt ab X.
  const traeger = [
    { richtung: 0, bahnhoefe: folge('PQRABC'), fahrten: 10 },
    { richtung: 1, bahnhoefe: folge('CBA'), fahrten: 10 },
  ];
  const andere = [
    { richtung: 1, bahnhoefe: folge('XRQP'), fahrten: 2 },
    { richtung: 1, bahnhoefe: folge('CBARQP'), fahrten: 8 },
  ];
  const jeRichtung = ordneRichtungen(traeger, andere);
  expect(jeRichtung.get(0)!.map((w) => w.bahnhoefe.join(''))).toEqual(['PQRABC']);
  expect(jeRichtung.get(1)!.map((w) => w.bahnhoefe.join(''))).toEqual(['CBA', 'XRQP', 'CBARQP']);
});

test('Gesamtvorlagen: zwei Steige nacheinander zählen als ein Bahnhof, der Fahrgast-Teil zeigt weiter auf dieselben Halte', () => {
  expect(einmalJeBahnhof({ bahnhoefe: ['A', 'E', 'E', 'B', 'C'], fahrten: 3, langeHalte: [0, 1, 2, 0, 0], fahrgast: [2, 3] })).toEqual({
    bahnhoefe: ['A', 'E', 'B', 'C'], fahrten: 3, langeHalte: [0, 2, 0, 0], fahrgast: [1, 2],
  });
});
