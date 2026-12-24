import { expect, test } from 'vitest';
import type { Tabelle, TabellenLinie, TabellenSpalte, Zelle } from '@kursbuch/shared';
import { bedienteZeilen, folgetagZellen, fuegeZusammen, zellenTage, nurZeilen, HOECHSTENS_TAGE, naechsterSchritt, formatLaufend, parseLaufend, startTag, ZeilenWeichenAb, type Messung } from './laufend';

function spalte(zellen: Zelle[], o: Partial<TabellenSpalte> = {}): TabellenSpalte {
  return { linie: '1', linieNr: 0, zugnummer: null, von: null, nach: null, durchVon: null, durchNach: null, fussnote: null, hinweis: null, zellen, fahrten: [], ...o };
}

function linie(name: string): TabellenLinie {
  return { name, verkehrsmittel: 'bus', unternehmen: 'Testbus', vorlageId: null } as unknown as TabellenLinie;
}

function tab(spalten: TabellenSpalte[], o: Partial<Tabelle> = {}): Tabelle {
  const zeile = (name: string) => ({ name, art: 'beide' as const, einrueckung: 0, trennlinie: false });
  return {
    zeilen: [zeile('A'), zeile('B')],
    spalten,
    linien: [linie('1')],
    hinweise: [],
    fussnoten: [],
    sondertage: [],
    ...o,
  } as Tabelle;
}

test('parseLaufend liest Start und Sprungziel', () => {
  expect(parseLaufend('laufend')).toEqual({ ab: null, zeit: null });
  expect(parseLaufend('laufend:2026-12-25')).toEqual({ ab: '2026-12-25', zeit: null });
  // Mit Uhrzeit, auch nach Mitternacht des Betriebstags; so schreibt sie auch formatLaufend.
  expect(parseLaufend('laufend:2026-12-25T06:01')).toEqual({ ab: '2026-12-25', zeit: 6 * 3600 + 60 });
  expect(parseLaufend(formatLaufend('2026-12-25', 25 * 3600 + 600))).toEqual({ ab: '2026-12-25', zeit: 25 * 3600 + 600 });
  for (const x of ['mo-fr', 'laufend:', 'laufend:2026-13-40', '2026-12-25', 'laufend:2026-12-25T', 'laufend:2026-12-25T06:61', 'laufend:2026-12-25T06:01T07:00']) expect(parseLaufend(x)).toBeNull();
});

test('startTag bleibt im Fahrplanzeitraum', () => {
  const feed = { von: '2026-12-21', bis: '2027-01-03' };
  expect(startTag({ ab: null, zeit: null }, '2026-12-22', feed)).toBe('2026-12-22');
  expect(startTag({ ab: null, zeit: null }, '2027-02-01', feed)).toBe('2027-01-03');
  expect(startTag({ ab: '2026-11-01', zeit: null }, '2026-12-22', feed)).toBe('2026-12-21');
});

test('fuegeZusammen: Linien und Hinweiszeichen zweier Tage zeigen nach dem Zusammenführen auf das Richtige', () => {
  const tag1 = tab([spalte([100, 200], { linie: '1', linieNr: 0, hinweis: 'A' }), spalte([300, 400], { linie: '2', linieNr: 1 })], {
    linien: [linie('1'), linie('2')],
    hinweise: [{ zeichen: 'A', text: 'Voranmeldung' }],
  });
  const tag2 = tab([spalte([100, 200], { linie: '2', linieNr: 0, hinweis: 'A' }), spalte([300, 400], { linie: '1', linieNr: 1, zellenHinweise: [null, 'A'] })], {
    linien: [linie('2'), linie('1')],
    hinweise: [{ zeichen: 'A', text: 'nur zum Einstieg' }],
  });
  const t = fuegeZusammen([
    { datum: '2026-12-22', tabelle: tag1 },
    { datum: '2026-12-23', tabelle: tag2 },
  ]);
  expect(t.spalten.map((s) => s.datum)).toEqual(['2026-12-22', '2026-12-22', '2026-12-23', '2026-12-23']);
  expect(t.spalten.map((s) => t.linien[s.linieNr]!.name)).toEqual(['1', '2', '2', '1']);
  const text = (zeichen: string | null | undefined) => t.hinweise.find((h) => h.zeichen === zeichen)?.text;
  expect(text(t.spalten[0]!.hinweis)).toBe('Voranmeldung');
  expect(text(t.spalten[2]!.hinweis)).toBe('nur zum Einstieg');
  expect(text(t.spalten[3]!.zellenHinweise?.[1])).toBe('nur zum Einstieg');
  expect(t.spalten[0]!.hinweis).not.toBe(t.spalten[2]!.hinweis);
});

test('fuegeZusammen: ein Hinweis für alle Fahrten nur eines Tages hängt danach an dessen Fahrten', () => {
  const t = fuegeZusammen([
    { datum: '2026-12-22', tabelle: tab([spalte([100, 200])], { hinweise: [{ zeichen: null, text: 'Voranmeldung' }] }) },
    { datum: '2026-12-23', tabelle: tab([spalte([100, 200])]) },
  ]);
  const h = t.hinweise.find((x) => x.text === 'Voranmeldung')!;
  expect(h.zeichen).not.toBeNull();
  expect(t.spalten.map((s) => s.hinweis)).toEqual([h.zeichen, null]);
});

test('fuegeZusammen: ein Tag ohne Fahrt bleibt als leere Spalte mit Datum stehen', () => {
  const t = fuegeZusammen([
    { datum: '2026-12-22', tabelle: tab([spalte([100, 200]), spalte([300, 400])]) },
    { datum: '2026-12-23', tabelle: tab([]) },
    { datum: '2026-12-24', tabelle: tab([spalte([100, 200])]) },
  ]);
  expect(t.spalten).toHaveLength(4);
  expect(t.spalten[2]).toMatchObject({ leer: true, datum: '2026-12-23', zellen: [null, null] });
});

test('fuegeZusammen wirft bei abweichender Zeilenzahl', () => {
  const anders = tab([spalte([100])], { zeilen: tab([]).zeilen.slice(0, 1) });
  expect(() =>
    fuegeZusammen([
      { datum: '2026-12-22', tabelle: tab([spalte([100, 200])]) },
      { datum: '2026-12-23', tabelle: anders },
    ]),
  ).toThrow(ZeilenWeichenAb);
});

test('folgetagZellen: Zeiten ab 24 Uhr gehören zum Folgetag, Zellen ohne Zeit zur Zeit über ihnen', () => {
  expect(folgetagZellen(spalte([null, 85_800, '|', 86_500, null, 86_700]))).toEqual([false, false, false, true, true, true]);
  expect(folgetagZellen(spalte([80_000, '|', null]))).toEqual([false, false, false]);
  // Zweiter Abschnitt der Tabelle mit früheren Zeiten: wieder der Tag selbst.
  expect(folgetagZellen(spalte([86_000, 86_500, 85_000, 'h']))).toEqual([false, true, false, false]);
});

test('naechsterSchritt', () => {
  const m = (o: Partial<Messung>): Messung => ({ links: 5000, rechts: 5000, breite: 1000, ersterTag: 1000, letzterTag: 1000, ...o });
  const offen = { links: true, rechts: true };
  // Der erste Tag liegt ganz mehr als drei Fensterbreiten links: Er fällt weg.
  expect(naechsterSchritt(m({}), 3, offen)).toEqual({ art: 'verwirf', seite: 'links' });
  expect(naechsterSchritt(m({ links: 3500, rechts: 1500 }), 3, offen)).toEqual({ art: 'lade', seite: 'rechts' });
  expect(naechsterSchritt(m({ links: 3500, rechts: 1500 }), 3, { links: true, rechts: false })).toBeNull();
  // Alles passt ins Fenster: geladen wird bis zur Obergrenze, dann ist Schluss.
  // Tabelle schmaler als das Fenster (Tage ohne Fahrt): nur rechts, auch während dort schon geladen wird; ein Tag
  // links schöbe den Starttag vom Rand weg. Erst wenn rechts nichts mehr kommt, wird links geladen.
  expect(naechsterSchritt(m({ links: 0, rechts: 0 }), 30, offen)).toEqual({ art: 'lade', seite: 'rechts' });
  expect(naechsterSchritt(m({ links: 0, rechts: 0 }), 30, { links: true, rechts: false }, true)).toBeNull();
  expect(naechsterSchritt(m({ links: 0, rechts: 0 }), 30, { links: true, rechts: false })).toEqual({ art: 'lade', seite: 'links' });
  expect(naechsterSchritt(m({ links: 0, rechts: 0 }), HOECHSTENS_TAGE, offen)).toBeNull();
  // Dünner Fahrplan an der Obergrenze: Nah am rechten Rand fällt links ein Tag weg, der nicht zu sehen ist; so ist
  // wieder Platz zum Laden. Das Fenster wandert, statt am Rand stehen zu bleiben.
  const duenn = m({ links: 2500, rechts: 300, ersterTag: 100, letzterTag: 100 });
  expect(naechsterSchritt(duenn, HOECHSTENS_TAGE, offen)).toEqual({ art: 'verwirf', seite: 'links' });
  expect(naechsterSchritt(duenn, HOECHSTENS_TAGE - 1, offen)).toEqual({ art: 'lade', seite: 'rechts' });
  // Gibt es rechts nichts mehr zu laden, bleibt links alles stehen.
  expect(naechsterSchritt(duenn, HOECHSTENS_TAGE, { links: true, rechts: false })).toBeNull();
  // Liegen beide Ränder nah beieinander, wandert nichts: Sonst fiele weg, was eben erst geladen wurde.
  expect(naechsterSchritt(m({ links: 550, rechts: 300, ersterTag: 100, letzterTag: 100 }), HOECHSTENS_TAGE, offen)).toBeNull();
  // Der einzige geladene Tag fällt nie weg.
  expect(naechsterSchritt(m({}), 1, { links: false, rechts: false })).toBeNull();
});

test('Zeilen ohne Halt fallen weg, ihre Trennlinie wandert zur Zeile davor; einmal gezeigte Zeilen können bleiben', () => {
  const zeile = (name: string, trennlinie = false) => ({ name, art: 'beide' as const, einrueckung: 0, trennlinie });
  const t = tab([spalte([100, null, '|', 400], { zellenHinweise: ['A', null, null, 'B'] })], { zeilen: [zeile('A'), zeile('B', true), zeile('C'), zeile('D')] });
  expect([...bedienteZeilen(t)]).toEqual([0, 3]);
  const kurz = nurZeilen(t, bedienteZeilen(t));
  expect(kurz.zeilen.map((z) => [z.name, z.trennlinie])).toEqual([['A', true], ['D', false]]);
  expect(kurz.spalten[0]).toMatchObject({ zellen: [100, 400], zellenHinweise: ['A', 'B'] });
  // Zeile C war schon zu sehen: Sie bleibt, auch wenn gerade keine Fahrt dort hält.
  expect(nurZeilen(t, new Set([0, 2, 3])).zeilen.map((z) => z.name)).toEqual(['A', 'C', 'D']);
});

test('zellenTage: Die Datumsgrenze bleibt von Zeile zu Zeile stehen und weicht nur einer Zeit, je Tag für sich', () => {
  const ueberMitternacht = spalte([85_000, 85_800, 86_500, 86_900]);
  const endetVorher = spalte([85_200, 86_000, null, null]);
  // Die zweite Spalte endet vor Mitternacht: Ihre leeren Zellen zählen wie die der Spalte links.
  expect(zellenTage([ueberMitternacht, endetVorher], [0, 0])).toEqual([[0, 0, 1, 1], [0, 0, 1, 1]]);
  // Durchfahrt und später Beginn folgen der Grenze; eine Zeit vor Mitternacht rechts davon gilt weiter für ihre Zelle.
  const durchfahrt = spalte([85_400, '|', '|', 87_000]);
  const beginntSpaeter = spalte([null, null, 86_700, 87_100]);
  const vorMitternacht = spalte([85_900, 86_100, 86_300, null]);
  expect(zellenTage([ueberMitternacht, durchfahrt, beginntSpaeter, vorMitternacht], [0, 0, 0, 0])).toEqual([
    [0, 0, 1, 1],
    [0, 0, 1, 1],
    [0, 0, 1, 1],
    [0, 0, 0, 1],
  ]);
  // Die Fahrt über Mitternacht endet mitten in der Tabelle: Darunter bleibt die Grenze links stehen, auch in einer
  // Zeile ganz ohne Zeiten. Erst eine Zeit vor Mitternacht (zweiter Abschnitt der Tabelle) holt sie nach rechts.
  const endetFrueh = spalte([85_800, 86_500, null, null, null]);
  const spaeter = spalte([86_000, 86_900, null, 87_300, 86_100]);
  expect(zellenTage([endetFrueh, spaeter], [0, 0])).toEqual([
    [0, 1, 1, 1, 0],
    [0, 1, 1, 1, 0],
  ]);

  expect(zellenTage([ueberMitternacht, endetVorher], [0, 1])[1]).toEqual([1, 1, 1, 1]);
});

test('fuegeZusammen: Eine Fahrt kurz nach Mitternacht wandert vor die noch laufende Fahrt des Vortags und zählt dort ab 24 Uhr', () => {
  const h = 3600;
  // Vortag: eine Fahrt um 23 Uhr, eine über Mitternacht (B um 0:50). Neuer Tag: B um 0:30 (früher), dann eine um 6 Uhr.
  const gestern = tab([spalte([23 * h, 23 * h + 600]), spalte([23 * h + 50 * 60, 24 * h + 50 * 60])]);
  const heute = tab([spalte([null, 30 * 60], { zugnummer: 'früh', zellenGegenzeit: [null, 20 * 60] }), spalte([6 * h, 6 * h + 600])]);
  const t = fuegeZusammen([
    { datum: '2026-12-22', tabelle: gestern },
    { datum: '2026-12-23', tabelle: heute },
  ]);
  expect(t.spalten.map((s) => [s.datum, s.zugnummer, s.zellen[1]])).toEqual([
    ['2026-12-22', null, 23 * h + 600],
    ['2026-12-22', 'früh', 24 * h + 30 * 60],
    ['2026-12-22', null, 24 * h + 50 * 60],
    ['2026-12-23', null, 6 * h + 600],
  ]);
  expect(t.spalten[1]!.folgetag).toBe('2026-12-23');
  // Die nicht gezeigte Ankunft wandert mit: Sonst läge sie im Bildfahrplan einen Tag vor der Abfahrt.
  expect(t.spalten[1]!.zellenGegenzeit).toEqual([null, 24 * h + 20 * 60]);
  // Liegt ein Tag dazwischen, bleibt jede Spalte in ihrem Tag.
  const mitLuecke = fuegeZusammen([
    { datum: '2026-12-22', tabelle: gestern },
    { datum: '2026-12-24', tabelle: heute },
  ]);
  expect(mitLuecke.spalten.map((s) => s.datum)).toEqual(['2026-12-22', '2026-12-22', '2026-12-24', '2026-12-24']);
});

const anschluss = (linieNr: number, zellen: Zelle[]) => ({ linieNr, fahrt: 'x', zellen });
const leisteBeiB = { zeile: 1, richtung: 'nach' as const, zeilen: [{ name: 'X' }] };

test('fortlaufend bleiben die Anschlüsse an ihren Spalten, mit den Linien der zusammengefügten Tabelle', () => {
  // Tag 1 nennt die Anschlusslinie S9 als zweite, Tag 2 als erste Linie.
  const tag1 = tab([spalte([100, 200], { leisten: [anschluss(1, [500])] })], { linien: [linie('1'), linie('S9')], leisten: [leisteBeiB] });
  const tag2 = tab([spalte([100, 200], { linieNr: 1, leisten: [anschluss(0, [600])] }), spalte([300, 400], { linieNr: 1, leisten: [null] })], {
    linien: [linie('S9'), linie('1')],
    leisten: [leisteBeiB],
  });
  const t = fuegeZusammen([{ datum: '2026-12-22', tabelle: tag1 }, { datum: '2026-12-23', tabelle: tag2 }]);
  expect(t.leisten).toEqual([leisteBeiB]);
  expect(t.spalten.map((s) => s.leisten?.[0] && [t.linien[s.leisten[0].linieNr]!.name, s.leisten[0].zellen])).toEqual([['S9', [500]], ['S9', [600]], null]);
});

test('fuegeZusammen wirft, wenn ein Tag andere Anschlussleisten hat', () => {
  const mit = tab([spalte([100, 200], { leisten: [null] })], { leisten: [leisteBeiB] });
  expect(() => fuegeZusammen([{ datum: '2026-12-22', tabelle: mit }, { datum: '2026-12-23', tabelle: tab([spalte([100, 200])]) }])).toThrow(ZeilenWeichenAb);
});

test('fuegeZusammen: Wandert eine Fahrt über die Tagesgrenze, zählt auch ihr Anschluss ab 24 Uhr', () => {
  const abends = tab([spalte([24 * 3600 + 1500, 25 * 3600], { leisten: [null] })], { leisten: [leisteBeiB] });
  const frueh = tab([spalte([600, 1200], { leisten: [anschluss(0, [1800])] }), spalte([8 * 3600, 9 * 3600], { leisten: [null] })], { leisten: [leisteBeiB] });
  const t = fuegeZusammen([{ datum: '2026-12-22', tabelle: abends }, { datum: '2026-12-23', tabelle: frueh }]);
  expect(t.spalten[0]!.folgetag).toBe('2026-12-23');
  expect(t.spalten[0]!.leisten![0]!.zellen).toEqual([1800 + 86_400]);
});

test('fällt eine Zeile vor der Bezugsstation weg, bleibt die Leiste an ihrer Station; fällt die Station, fällt die Leiste', () => {
  const zeile = (name: string) => ({ name, art: 'beide' as const, einrueckung: 0, trennlinie: false });
  const t = tab([spalte([100, null, 300], { leisten: [anschluss(0, [500]), anschluss(0, [700])] })], {
    zeilen: [zeile('A'), zeile('B'), zeile('C')],
    leisten: [{ zeile: 2, richtung: 'nach', zeilen: [{ name: 'X' }] }, { zeile: 1, richtung: 'von', zeilen: [{ name: 'Y' }] }],
  });
  const ohneB = nurZeilen(t, new Set([0, 2]));
  expect(ohneB.leisten).toEqual([{ zeile: 1, richtung: 'nach', zeilen: [{ name: 'X' }] }]);
  expect(ohneB.spalten[0]!.leisten).toEqual([anschluss(0, [500])]);
});
