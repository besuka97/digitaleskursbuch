import { expect, test } from 'vitest';
import { wochentag } from './datum.js';
import { dienstBitmaske } from './dienstBitmaske.js';
import { feiertage } from './feiertage.js';

test('Bitmaske aus Wochentagen mit Ausnahmen', () => {
  const m = dienstBitmaske(
    { mo: true, di: true, mi: true, do: true, fr: true, sa: false, so: false, von: '2026-12-21', bis: '2026-12-27' },
    [{ datum: '2026-12-24', faehrt: false }, { datum: '2026-12-26', faehrt: true }],
    '2026-12-21', '2026-12-27');
  expect([...m]).toEqual([1, 1, 1, 0, 1, 1, 0]);
});

test('Dienst nur aus Ausnahmen, Tage außerhalb des Feeds werden verworfen', () => {
  const m = dienstBitmaske(null, [{ datum: '2026-12-22', faehrt: true }, { datum: '2027-03-01', faehrt: true }], '2026-12-21', '2026-12-23');
  expect([...m]).toEqual([0, 1, 0]);
});

test('Kalenderzeile reicht über den Feed hinaus', () => {
  const m = dienstBitmaske({ mo: true, di: true, mi: true, do: true, fr: true, sa: true, so: true, von: '2026-01-01', bis: '2027-12-31' }, [], '2026-12-21', '2026-12-22');
  expect([...m]).toEqual([1, 1]);
});

test('Feiertage', () => {
  const de = feiertage('DE', '2027-01-01', '2027-12-31');
  expect(de.has('2027-03-26')).toBe(true); // Karfreitag
  expect(de.has('2027-05-06')).toBe(true); // Christi Himmelfahrt
  expect(de.has('2027-01-06')).toBe(false);
  expect(feiertage('BW', '2027-01-01', '2027-12-31').has('2027-05-27')).toBe(true); // Fronleichnam
});

test('Wochentag ohne Zeitzonenfehler', () => {
  expect(wochentag('2026-12-24')).toBe(3);
});
