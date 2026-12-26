import { expect, test } from 'vitest';
import { pruefeSysteme, trifft, zuordnungAus, type SystemLinie } from './systeme.js';

const linie = (teil: Partial<SystemLinie> = {}): SystemLinie => ({
  feeds: ['de-delfi'],
  unternehmen: 'DB Regio AG NRW',
  verkehrsmittel: 'sbahn',
  name: 'S6',
  halte: new Set(['köln hbf', 'essen hbf']),
  ...teil,
});

test('eine Linie gehört zu jedem System, dessen Auswahl zutrifft', () => {
  const zuordnung = zuordnungAus(
    pruefeSysteme({
      systeme: [
        { name: 'S-Bahn Rheinland', auswahl: [{ unternehmen: 'db regio ag nrw ', linien: ['S6', 'S11'] }] },
        { name: 'S-Bahn Rhein-Ruhr', auswahl: [{ unternehmen: 'db regio ag nrw ', linien: ['S6', 'S1'] }] },
      ],
    }),
  );
  expect(zuordnung(linie())).toEqual(['S-Bahn Rheinland', 'S-Bahn Rhein-Ruhr']);
  expect(zuordnung(linie({ name: 'S1' }))).toEqual(['S-Bahn Rhein-Ruhr']);
  expect(zuordnung(linie({ name: 'S9' }))).toEqual([]);
});

test('alle Bedingungen einer Auswahl müssen zutreffen, ohne nimmt aus', () => {
  const auswahl = { verkehrsmittel: 'sbahn' as const, muster: '^S\\d', ohne: ['S6'] };
  expect(trifft(auswahl, linie({ name: 'S1' }))).toBe(true);
  expect(trifft(auswahl, linie({ name: 'S6' }))).toBe(false);
  expect(trifft(auswahl, linie({ name: 'RE1' }))).toBe(false);
  expect(trifft(auswahl, linie({ name: 'S1', verkehrsmittel: 'bus' }))).toBe(false);
});

test('halt trennt gleichnamige Linien', () => {
  const auswahl = { unternehmen: 'DB Regio AG NRW', linien: ['S6'], halt: 'Köln Hbf' };
  expect(trifft(auswahl, linie())).toBe(true);
  expect(trifft(auswahl, linie({ halte: new Set(['dresden hbf']) }))).toBe(false);
});

test('feed trifft nur Linien dieses Feeds, ohne Kennung nichts', () => {
  expect(trifft({ feed: 'de-kvv' }, linie({ feeds: ['de-kvv'] }))).toBe(true);
  expect(trifft({ feed: 'de-kvv' }, linie())).toBe(false);
  expect(trifft({ feed: 'de-kvv' }, linie({ feeds: [] }))).toBe(false);
});

test('fehlerhafte Angaben werden mit Ort abgelehnt', () => {
  const mit = (auswahl: unknown, name: unknown = 'X') => () => pruefeSysteme({ systeme: [{ name, auswahl }] });
  expect(mit([{ unternehmen: 'A' }], '')).toThrow(/System 1/);
  expect(mit([{}])).toThrow(/System 1, Auswahl 1/);
  expect(mit([{ ohne: ['S1'] }])).toThrow(/System 1, Auswahl 1/);
  expect(mit([])).toThrow(/System 1/);
  expect(mit([{ muster: '(' }])).toThrow(/System 1, Auswahl 1/);
  expect(mit([{ verkehrsmittel: 'zeppelin' }])).toThrow(/System 1, Auswahl 1/);
  expect(() =>
    pruefeSysteme({ systeme: [{ name: 'Netz', auswahl: [{ unternehmen: 'A' }] }, { name: 'netz', auswahl: [{ unternehmen: 'B' }] }] }),
  ).toThrow(/System 2/);
  expect(() => pruefeSysteme({})).toThrow();
});
