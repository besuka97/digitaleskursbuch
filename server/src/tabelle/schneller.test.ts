import { expect, test } from 'vitest';
import type { SortierZeile } from './spaltenSortierung.js';
import { nurWoSchneller } from './schneller.js';
import type { RohSpalte } from './zusammenfassen.js';

// Vier Halte A–D, je eine Zeile; B bedient nur die S-Bahn.
const zeilen: SortierZeile[] = [0, 1, 2, 3].map((platz) => ({ art: 'beide', platz, inSortierung: true }));
const namen = ['A', 'B', 'C', 'D'];
const spalte = (linie: string, zeiten: (number | null)[], o: Partial<RohSpalte> = {}): RohSpalte => ({
  linie, linieSchluessel: linie, zugnummer: null, von: null, nach: null, durchVon: null, durchNach: null,
  tage: Uint8Array.from([1, 1]), zeiten: zeiten.map((t) => (t === null ? null : { an: t, ab: t })), ...o,
});
const sbahn = (zeiten: (number | null)[], o: Partial<RohSpalte> = {}) => spalte('S1', zeiten, { nurSchneller: true, ...o });
const zeiten = (s: RohSpalte) => s.zeiten.map((z) => z?.ab ?? null);
const filter = (spalten: RohSpalte[], tage = [0, 1], toleranz = 0) => nurWoSchneller(spalten, tage, zeilen, (i) => namen[i]!, toleranz);

test('eine überholte S-Bahn entfällt, eine nicht überholte bleibt ganz', () => {
  const re = spalte('RE1', [10, null, 30, 40]);
  // Fährt vor dem RE ab und wird in C von ihm eingeholt: Ab dort ist er früher am Ziel.
  expect(filter([re, sbahn([0, 20, 30, 60])])).toEqual([re]);
  // Fährt nach dem RE: Wer ihn verpasst hat, ist mit ihr am schnellsten.
  const spaet = sbahn([20, 40, 60, 80]);
  expect(filter([re, spaet])).toEqual([re, spaet]);
});

test('nur der Abschnitt bleibt, auf dem sie nicht überholt wird; Halte, die nur sie bedient, gehören zu ihrem Abschnitt', () => {
  // Der RE fährt erst ab C: Bis C ist die S-Bahn die einzige Verbindung, danach wird sie überholt.
  const re = spalte('RE1', [null, null, 45, 50], { von: 'Anderswo' });
  const [, , teil] = filter([re, spalte('RE2', [0, null, 5, null]), sbahn([10, 20, 40, 60])]);
  expect(zeiten(teil!)).toEqual([10, 20, 40, null]);
  // Die Fahrt geht hinter dem gezeigten Stück weiter, bis zu ihrem Ziel.
  expect(teil).toMatchObject({ von: null, nach: 'D' });
});

test('verglichen wird je Tag: Fährt der schnellere Zug nicht an allen Tagen der S-Bahn, bleibt sie stehen', () => {
  const s = sbahn([0, 20, 30, 60]);
  const nurMontags = spalte('RE1', [10, null, 30, 40], { tage: Uint8Array.from([1, 0]) });
  expect(filter([nurMontags, s])).toHaveLength(2);
  expect(filter([nurMontags, s], [0])).toHaveLength(1);
});

test('ohne anderen Verkehr an mindestens zwei ihrer Halte gibt es nichts zu vergleichen: Die S-Bahn bleibt', () => {
  const s = sbahn([0, 20, null, null]);
  expect(filter([spalte('RE1', [10, null, 30, 40]), s])).toContain(s);
});

test('Toleranz: Ein Zug, der knapp vor der S-Bahn abfährt oder knapp nach ihr ankommt, gilt als gleich schnell', () => {
  // Der RE fährt 3 vor der S-Bahn ab und kommt 2 nach ihr an.
  const re = spalte('RE1', [7, null, null, 62]);
  const s = sbahn([10, 20, 40, 60]);
  expect(filter([re, s])).toHaveLength(2);
  expect(filter([re, s], [0, 1], 5)).toEqual([re]);
  expect(filter([re, s], [0, 1], 2)).toHaveLength(2);
});

test('gekürzt wird nur an den Enden: Ein Abschnitt in der Mitte, auf dem ein anderer Zug gleich schnell ist, bleibt stehen', () => {
  // Zwischen B und C ist der RE gleich schnell, davor und danach fährt nur die S-Bahn.
  const kurz: SortierZeile[] = [0, 1, 2, 3].map((platz) => ({ art: 'beide', platz, inSortierung: true }));
  const re = spalte('RE1', [null, 20, 40, null]);
  const andere = spalte('RE2', [0, null, null, 100]);
  const s = sbahn([10, 20, 40, 60]);
  const [, , ganz, ...mehr] = nurWoSchneller([re, andere, s], [0, 1], kurz, (i) => namen[i]!);
  expect(mehr).toEqual([]);
  expect(zeiten(ganz!)).toEqual([10, 20, 40, 60]);
});

test('eine überholte S-Bahn gilt hinter der Überholung nicht wieder als schneller, auch wenn der andere Zug dort längst fort ist', () => {
  // Der RE fährt in A nach der S-Bahn ab, überholt sie vor B und ist dort 20 vor ihr wieder abgefahren.
  const re = spalte('RE1', [10, 20, null, 50]);
  const [, teil, ...mehr] = filter([re, sbahn([0, 40, 60, 80])]);
  expect(mehr).toEqual([]);
  expect(teil).toBeUndefined();
  // Bis zur Überholung bleibt sie: Der RE hält in B erst gar nicht.
  const durch = spalte('RE1', [10, null, 30, 50]);
  expect(zeiten(filter([durch, spalte('RE2', [null, 0, null, null], { von: 'X' }), spalte('RE3', [null, 5, 6, null]), sbahn([0, 15, 40, 80])])[3]!)).toEqual([0, 15, null, null]);
});

test('über Mitternacht: Ein Zug vom Vortag mit Zeiten nach 24 Uhr überholt die S-Bahn, die erst am neuen Tag zählt', () => {
  const h = 3600;
  // Die S-Bahn fährt um 0:30 am Tag 1; der RE ist am Tag 0 losgefahren und steht mit 24:40 bis 25:00 im Fahrplan.
  const re = spalte('RE1', [24 * h + 40 * 60, null, null, 25 * h], { tage: Uint8Array.from([1, 0]) });
  const s = sbahn([30 * 60, 40 * 60, 50 * 60, h + 30 * 60], { tage: Uint8Array.from([0, 1]) });
  // Am Tag 1 selbst fährt mittags ein anderer Zug: A und D sind damit Halte, an denen sich vergleichen lässt.
  const mittags = spalte('RE2', [12 * h, null, null, 13 * h], { tage: Uint8Array.from([0, 1]) });
  expect(nurWoSchneller([s], [1], zeilen, (i) => namen[i]!, 0, [re, mittags, s])).toEqual([]);
  // Fährt der RE am Vortag nicht, bleibt sie.
  expect(nurWoSchneller([s], [1], zeilen, (i) => namen[i]!, 0, [{ ...re, tage: Uint8Array.from([0, 1]) }, mittags, s])).toEqual([s]);
});

test('ein Zug, der der S-Bahn immer weiter vorausfährt, überholt sie nicht: Der spätere Abschnitt zählt für sich', () => {
  // Der RE fährt in A 6 vor ihr, in B 4 vor ihr (innerhalb der Toleranz), in C 7 vor ihr.
  const re = spalte('RE1', [4, 16, 33, 39]);
  const [, ganz] = filter([re, sbahn([10, 20, 40, 50])], [0, 1], 5);
  // A–B und C–D bleiben, B–C liegt dazwischen: eine Spalte.
  expect(zeiten(ganz!)).toEqual([10, 20, 40, 50]);
});
