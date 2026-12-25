import { expect, test } from 'vitest';
import { anschlussZellen, waehleAnschluss, type AnschlussKandidat } from './anschluss.js';

const uhr = (h: number, m: number) => h * 3600 + m * 60;
const TAG = 86_400;
/** Ein Kandidat mit Zeit an der Anschlussstation; `tage` als Indizes von vier Tagen. */
const kandidat = (zeit: number, tage: number[] = [0, 1, 2, 3], fahrt = `f${zeit}`): AnschlussKandidat => {
  const t = new Uint8Array(4);
  for (const i of tage) t[i] = 1;
  return { linie: 'S31', linieSchluessel: '31', tage: t, zeit, zellen: [zeit + 600, '|', zeit + 1800], fahrten: [{ id: fahrt, gleich: fahrt, tage: t }] };
};
const frage = (richtung: 'von' | 'nach', zeit: number, tage = [0]) => ({ richtung, zeit, tage, uebergang: 180, ohne: new Set<string>() });

test('Abbringer: die früheste Abfahrt nach der Übergangszeit', () => {
  const k = [kandidat(uhr(8, 20)), kandidat(uhr(8, 2)), kandidat(uhr(8, 5))];
  expect(waehleAnschluss(k, frage('nach', uhr(8, 0)))?.kandidat.zeit).toBe(uhr(8, 5));
});

test('Zubringer: die späteste Ankunft vor der Übergangszeit', () => {
  const k = [kandidat(uhr(7, 30)), kandidat(uhr(7, 59)), kandidat(uhr(7, 55))];
  expect(waehleAnschluss(k, frage('von', uhr(8, 0)))?.kandidat.zeit).toBe(uhr(7, 55));
});

test('außerhalb von 60 Minuten gibt es keinen Anschluss', () => {
  expect(waehleAnschluss([kandidat(uhr(9, 1))], frage('nach', uhr(8, 0)))).toBeNull();
  expect(waehleAnschluss([kandidat(uhr(6, 59))], frage('von', uhr(8, 0)))).toBeNull();
});

test('ein Anschluss, der an einem Tag der Spalte fehlt, zählt nicht', () => {
  const k = [kandidat(uhr(8, 5), [0]), kandidat(uhr(8, 20), [0, 1])];
  expect(waehleAnschluss(k, frage('nach', uhr(8, 0), [0, 1]))?.kandidat.zeit).toBe(uhr(8, 20));
});

test('über Mitternacht: der Anschluss des Folgetags und der im Feed über 24 Uhr gezählte werden gefunden', () => {
  const folgetag = waehleAnschluss([kandidat(uhr(0, 5), [1])], frage('nach', uhr(23, 55)));
  expect(folgetag?.versatz).toBe(1);
  expect(anschlussZellen(folgetag!.kandidat, folgetag!.versatz)).toEqual([uhr(0, 15) + TAG, '|', uhr(0, 35) + TAG]);
  const selberTag = waehleAnschluss([kandidat(uhr(24, 5), [0])], frage('nach', uhr(23, 55)));
  expect(selberTag?.versatz).toBe(0);
  // Zubringer vom Vortag zu einer Fahrt kurz nach Mitternacht
  expect(waehleAnschluss([kandidat(uhr(23, 50), [0])], frage('von', uhr(0, 5), [1]))?.versatz).toBe(-1);
});

test('fährt die Spalte selbst weiter, ist sie ihr eigener Anschluss: ohne Mindestübergang und vor jedem Umstieg, auch einem früheren', () => {
  const k = [kandidat(uhr(8, 4)), kandidat(uhr(8, 6), [0], 't1'), kandidat(uhr(8, 20))];
  const eigene = { ...frage('nach', uhr(8, 5)), ohne: new Set(['t1']) };
  expect(waehleAnschluss(k, eigene)).toMatchObject({ kandidat: { zeit: uhr(8, 6) }, selbst: true });
  // Ohne die eigene Weiterfahrt bleibt der Umstieg mit Übergangszeit.
  expect(waehleAnschluss(k, frage('nach', uhr(8, 5)))).toMatchObject({ kandidat: { zeit: uhr(8, 20) }, selbst: false });
  // An einem Tag, an dem die eigene Weiterfahrt nicht fährt, zählt sie nicht.
  expect(waehleAnschluss(k, { ...eigene, tage: [1] })).toMatchObject({ kandidat: { zeit: uhr(8, 20) }, selbst: false });
});
