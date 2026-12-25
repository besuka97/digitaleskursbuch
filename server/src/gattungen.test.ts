import { expect, test } from 'vitest';
import { GATTUNGS_VORGABEN } from '@kursbuch/shared';
import { gattungsFinder, pruefeGattungen, type GattungsMerkmale } from './gattungen.js';

const fahrt = (teil: Partial<GattungsMerkmale>): GattungsMerkmale => ({
  routeId: 'de-delfi:1', unternehmen: 'DB Fernverkehr AG', verkehrsmittel: 'fernverkehr', typ: 2, linie: '', langname: '', zugnummer: null, ziel: () => '', ...teil,
});

test('die Vorgaben lesen die Gattung aus Typ, Linienname und Fahrtziel', () => {
  const finde = gattungsFinder(GATTUNGS_VORGABEN);
  const gattung = (m: GattungsMerkmale) => finde(m)?.name ?? null;
  // DB Fernverkehr: Die Linie heißt nur „42“, die Gattung steckt im Typ und kann je Fahrt wechseln.
  expect(gattung(fahrt({ typ: 101, linie: '42' }))).toBe('ICE');
  expect(gattung(fahrt({ typ: 102, linie: '42' }))).toBe('IC');
  expect(gattung(fahrt({ typ: 2, linie: 'NJ' }))).toBe('NJ');
  expect(gattung(fahrt({ typ: 106, verkehrsmittel: 'regionalverkehr', linie: 'RE1' }))).toBe('RE');
  expect(gattung(fahrt({ typ: 109, verkehrsmittel: 'sbahn', linie: 'S 31' }))).toBe('S');
  expect(gattung(fahrt({ typ: 3, verkehrsmittel: 'bus', linie: 'X5' }))).toBeNull();
  expect(gattung(fahrt({ routeId: 'jp-tokyo-rail:JR-East.Chuo', verkehrsmittel: 'regionalverkehr', linie: 'JC', ziel: () => '(特急 Limited Express) 新宿 Shinjuku' }))).toBe('特急');
});

test('die erste passende Regel gilt: eine Zugnummernliste eines Unternehmens geht der allgemeinen Regel vor', () => {
  const finde = gattungsFinder([
    { unternehmen: 'Albtal-Verkehrs-Gesellschaft mbH', zugnummern: ['85012', '85100-85199'], gattung: 'E' },
    ...GATTUNGS_VORGABEN,
  ]);
  const gattung = (m: GattungsMerkmale) => finde(m)?.name ?? null;
  const avg = (zugnummer: string | null, linie = 'S4') => fahrt({ unternehmen: 'albtal-verkehrs-gesellschaft mbh', verkehrsmittel: 'sbahn', typ: 109, linie, zugnummer });
  expect(gattung(avg('085012'))).toBe('E');
  expect(gattung(avg('85150'))).toBe('E');
  expect(gattung(avg('85013'))).toBe('S');
  expect(gattung(avg(null))).toBe('S');
  // Dieselbe Nummer bei einem anderen Unternehmen bleibt, was sie war.
  expect(gattung(fahrt({ verkehrsmittel: 'sbahn', linie: 'S4', zugnummer: '85012' }))).toBe('S');
});

test('eine Regel mit leerer Gattung nimmt Fahrten aus', () => {
  const finde = gattungsFinder([{ feld: 'linie', muster: '^SEV', gattung: '' }, { verkehrsmittel: 'regionalverkehr', muster: '^([A-Z]+)', gattung: '$1' }]);
  const gattung = (m: GattungsMerkmale) => finde(m)?.name ?? null;
  expect(gattung(fahrt({ verkehrsmittel: 'regionalverkehr', linie: 'SEV RE1' }))).toBeNull();
  expect(gattung(fahrt({ verkehrsmittel: 'regionalverkehr', linie: 'RE1' }))).toBe('RE');
});

test('unbrauchbare Regeln werden mit ihrer Zeile gemeldet', () => {
  expect(() => pruefeGattungen({ regeln: [{ gattung: 'ICE', typ: [101] }, { gattung: 'X', muster: '([A-Z' }] })).toThrow(/Regel 2.*muster/i);
  expect(() => pruefeGattungen({ regeln: [{ gattung: 'E', zugnummern: ['85-'] }] })).toThrow(/Regel 1.*zugnummern/i);
  expect(() => pruefeGattungen({ regeln: [{ gattung: 'E', verkehrsmittel: 'zeppelin' }] })).toThrow(/Regel 1.*verkehrsmittel/i);
  expect(() => pruefeGattungen({ regeln: [{ gattung: 'E', farbe: 'rot' }] })).toThrow(/Regel 1.*farbe/i);
});
