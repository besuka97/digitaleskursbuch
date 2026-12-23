import { expect, test } from 'vitest';
import { datumAusIndex, tagIndex } from '../kalender/datum.js';
import { feiertage } from '../kalender/feiertage.js';
import { beschreibeRelativ, beschreibeTage, type TageKontext } from '../verkehrstage/beschreibung.js';
import { abweichendeTage, einzeltage, gleicheTage, fensterTage, presetTage, sondertage, tagesgruppen, type Zeitfenster } from './tagesauswahl.js';
import type { RohSpalte } from './zusammenfassen.js';

const VON = '2026-12-21';
const z: Zeitfenster = { feedVon: VON, feedBis: '2027-01-03', heute: VON, feiertage: feiertage('DE', VON, '2027-01-03') };
const k: TageKontext = { feedVon: VON, tageImFeed: 14, feiertage: z.feiertage };
const iso = (a: number[]) => a.map((i) => datumAusIndex(VON, i));
const spalte = (...daten: string[]): RohSpalte => {
  const tage = new Uint8Array(14);
  for (const d of daten) tage[tagIndex(VON, d)] = 1;
  return { linie: '1', zugnummer: null, von: null, nach: null, durchVon: null, durchNach: null, tage, zeiten: [] };
};
const regel1 = spalte('2026-12-21', '2026-12-22', '2026-12-23', '2026-12-28', '2026-12-29', '2026-12-30');
const regel2 = spalte('2026-12-21', '2026-12-22', '2026-12-23', '2026-12-28', '2026-12-29', '2026-12-30');
const hl = spalte('2026-12-24', '2026-12-31');
const freitag = spalte('2026-12-25', '2027-01-01');
const nurMontag = spalte('2026-12-21', '2026-12-28');
const sa = spalte('2027-01-02');
const so = spalte('2026-12-25', '2026-12-26', '2026-12-27', '2027-01-01', '2027-01-03');

test('Presets: Feiertage zählen zu So', () => {
  expect(iso(presetTage('mo-fr', z))).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-28', '2026-12-29', '2026-12-30']);
  expect(iso(presetTage('so', z))).toEqual(['2026-12-25', '2026-12-26', '2026-12-27', '2027-01-01', '2027-01-03']);
  // 24.12. und 31.12. gelten als Samstag (hier beide Donnerstag); der 26.12. ist Feiertag
  expect(iso(presetTage('sa', z))).toEqual(['2026-12-24', '2026-12-31', '2027-01-02']);
});

test('heute außerhalb des Feeds → ganzer Feed', () => {
  expect(fensterTage({ ...z, heute: '2028-05-01' })).toHaveLength(14);
  expect(fensterTage({ ...z, heute: '2026-12-30' })).toHaveLength(5);
});

test('Sondertage: 24.12. und 31.12. mit eigenem Fahrplan', () => {
  // alle Werktage Mo–Fr der beiden Wochen, einschließlich 24.12. und 31.12.
  expect(iso(sondertage([regel1, regel2, hl, freitag], [0, 1, 2, 3, 7, 8, 9, 10]))).toEqual(['2026-12-24', '2026-12-31']);
});

test('Beschränkung relativ zur Auswahl', () => {
  const moFr = presetTage('mo-fr', z).filter((i) => ![3, 10].includes(i)); // ohne Sondertage
  expect(beschreibeRelativ(regel1.tage, moFr, k)).toBe('');
  expect(beschreibeRelativ(nurMontag.tage, moFr, k)).toBe('Mo');
  expect(beschreibeRelativ(hl.tage, [3], k)).toBe('');
});

test('Tagesgruppen legen Tage mit gleichem Fahrtenbild zusammen', () => {
  const g = tagesgruppen([regel1, regel2, hl, sa, so], fensterTage(z), k);
  expect(g.map((x) => x.tage.length)).toEqual([6, 5, 2, 1]); // Mo–Fr regulär, So+Feiertage, 24./31.12., Sa
  expect(new Set(g.map((x) => x.id)).size).toBe(4);
  expect(tagesgruppen([regel1, regel2, hl, sa, so], fensterTage(z), k)[0].id).toBe(g[0].id);
  expect(g.map((x) => x.text).slice(1)).toEqual(['S', 'Do', 'nur 2.1.']);
});

test('beschreibeTage benennt eine Tagesmenge', () => {
  expect(beschreibeTage([3, 10], fensterTage(z), k)).toBe('Do');
});

test('Kennung einer Tagesgruppe bleibt gleich, wenn ein Tag der Gruppe vergangen ist', () => {
  const spalten = [regel1, regel2, hl, sa, so];
  const gestern = tagesgruppen(spalten, fensterTage(z), k);
  const heute = tagesgruppen(spalten, fensterTage({ ...z, heute: '2026-12-22' }), k);
  expect(heute[0].tage).toHaveLength(5);
  expect(heute[0].id).toBe(gestern[0].id);
});

test('Schulferien: Fahrten nur an Schultagen oder nur in den Ferien werden so benannt', () => {
  const ferien = new Set([7, 8, 9, 10, 11, 12, 13]); // ab 28.12.
  const kf: TageKontext = { ...k, schulferien: ferien };
  const moFr = presetTage('mo-fr', z); // 21.–23.12. Schule, 28.–30.12. Ferien
  expect(beschreibeRelativ(spalte('2026-12-21', '2026-12-22', '2026-12-23').tage, moFr, kf)).toBe('nicht in den Schulferien');
  expect(beschreibeRelativ(spalte('2026-12-28', '2026-12-29', '2026-12-30').tage, moFr, kf)).toBe('nur in den Schulferien');
  // ein einzelner Tag wird beim Namen genannt, ohne Ferienzusatz
  expect(beschreibeRelativ(spalte('2026-12-21').tage, moFr, kf)).toBe('nur 21.12.');
  // in den Ferien täglich, sonst nur an einzelnen Tagen
  expect(beschreibeRelativ(spalte('2026-12-21', '2026-12-28', '2026-12-29', '2026-12-30').tage, moFr, kf)).toBe('nur 21.12.; auch in den Schulferien');
  // fährt in beiden Zeiten: die Ferien spielen keine Rolle
  expect(beschreibeRelativ(nurMontag.tage, moFr, kf)).toBe('Mo');
});

test('Abweichende Tage: einzelner Tag und Baustellenwoche ja, Wochentagsmuster nein', () => {
  // Acht Wochen Mo–Fr ab Montag, 4.1.2027; Index 0 = Montag.
  const moFr = Array.from({ length: 56 }, (_, i) => i).filter((i) => i % 7 < 5);
  const fahrt = (faehrt: (i: number) => boolean): RohSpalte => ({ ...spalte(), tage: Uint8Array.from({ length: 56 }, (_, i) => (moFr.includes(i) && faehrt(i) ? 1 : 0)) });
  const ausfall = new Set([9, 28, 29, 30, 31, 32]); // ein Mittwoch und eine ganze Woche
  const regel = [1, 2, 3, 4].map(() => fahrt((i) => !ausfall.has(i)));
  const freitags = [1, 2].map(() => fahrt((i) => i % 7 === 4 && !ausfall.has(i)));
  const alle = [...regel, ...freitags];
  const tage = abweichendeTage(alle, [moFr], '2027-01-04');
  expect(tage).toEqual([9, 28, 29, 30, 31, 32]);
  // Tage mit gleichem Fahrtenbild (hier: nichts fährt) bilden eine Gruppe.
  expect(gleicheTage(alle, tage)).toEqual([[9, 28, 29, 30, 31, 32]]);
});

test('fehlen nur einzelne gewählte Tage, nennt die Fußnote diese Tage statt des Wochentags der Tabelle', () => {
  // Tagesart Samstag: 24.12. und 31.12. (Donnerstage) und drei echte Samstage.
  const kontext: TageKontext = { feedVon: VON, tageImFeed: 28, feiertage: new Set() };
  const samstag = ['2026-12-24', '2026-12-31', '2027-01-02', '2027-01-09', '2027-01-16'].map((d) => tagIndex(VON, d));
  const tage = (...daten: string[]) => {
    const maske = new Uint8Array(28);
    for (const d of daten) maske[tagIndex(VON, d)] = 1;
    return maske;
  };
  expect(beschreibeRelativ(tage('2027-01-02', '2027-01-09', '2027-01-16'), samstag, kontext)).toBe('nicht 24.12., 31.12.');
  expect(beschreibeRelativ(tage('2026-12-31', '2027-01-02', '2027-01-09', '2027-01-16'), samstag, kontext)).toBe('nicht 24.12.');
  // Fährt die Fahrt an den wenigsten Tagen, bleibt es bei der Angabe, wann sie fährt.
  expect(beschreibeRelativ(tage('2026-12-24'), samstag, kontext)).toBe('nur 24.12.');
});

test('Einzeltage: ein Tag, dessen Fahrtenbild es nur einmal gibt; nicht, wenn die Tage ohnehin alle verschieden sind', () => {
  const lang = Array.from({ length: 10 }, (_, i) => i);
  const voll = (...zusatz: number[]): RohSpalte => {
    const s = spalte();
    for (const i of zusatz) s.tage[i] = 1;
    return s;
  };
  // Zehn gleiche Tage, am fünften fährt eine Fahrt mehr, am zwölften gar nichts.
  expect(einzeltage([voll(...lang), voll(4)], [[...lang, 11]])).toEqual([4]);
  // Jeder Tag mit eigener Fahrt: kein Regelbild, von dem einer abwiche.
  expect(einzeltage(lang.map((i) => voll(i)), [lang])).toEqual([]);
});
