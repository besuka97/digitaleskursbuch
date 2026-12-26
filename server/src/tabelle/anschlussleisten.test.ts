import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import type { Tabelle } from '@kursbuch/shared';
import { importiereMinifeed, tmpOrdner } from '../testdaten/minifeed.js';
import { oeffneVerzeichnis } from '../vorlagen/verzeichnis.js';
import { feedMeta } from '../gtfs/db.js';
import { erstelleTabellenDienst, type TabellenDienst } from './tabelleBauen.js';

let dienst: TabellenDienst;

const uhr = (h: number, m: number) => h * 3600 + m * 60;
const DIENSTAG = '2026-12-22';
const SAMSTAG = '2026-12-26';

/**
 * Zur Tram 1 (A 8:00 – B – C 8:10 – D 8:15 – Endstation; 8:10 ohne B und D; 8:20 endet in C 8:30; 8:30) kommen:
 * die S9 ab Kronenplatz (C) nach Gartenstadt (G) und Friedhof (F) um 8:14 und 8:44, die S9 von dort an C 8:05,
 * und der Bus 77 ab Xantener Weg (X) um 8:25 nach Ypsilonplatz (Y) – alle nur werktags.
 */
function mitAnschluessen(ordner: string): void {
  appendFileSync(join(ordner, 'routes.txt'), 'rs9,A,S9,,2,,\nr77,A,77,,3,,\nrk,A,K,,0,,\nrice,A,ICE 9,,2,,\n');
  // Mit Umlauf (block_id): Die Tram K endet 9:10 in C und fährt dort 9:15 als S9 weiter. Samstags gibt es beide
  // noch einmal als eigene Fahrten des Feeds (k0a, k0b), die vor ka und kb im Feed stehen: die S9 unverändert
  // (eine Tagesvariante derselben Fahrt), die Tram eine Minute später in C.
  const fahrten = join(ordner, 'trips.txt');
  const bisher = readFileSync(fahrten, 'utf8').trimEnd().split('\n');
  writeFileSync(
    fahrten,
    [`${bisher[0]},block_id`, ...bisher.slice(1).map((z) => `${z},`), 'rs9,wt,s1,Friedhof,0,', 'rs9,wt,s2,Friedhof,0,', 'rs9,wt,z1,Kronenplatz,1,', 'r77,wt,u1,Ypsilonplatz,0,', 'rk,sa,k0a,Kronenplatz,0,b0', 'rs9,sa,k0b,Gartenstadt,0,b0', 'rk,wt,ka,Kronenplatz,0,b1', 'rs9,wt,kb,Gartenstadt,0,b1', 'rice,wt,i1,Dorf,0,', 'rice,wt,i2,Gartenstadt,0,'].join('\n') + '\n',
  );
  appendFileSync(
    join(ordner, 'stop_times.txt'),
    [
      's1,08:14:00,08:14:00,C,1', 's1,08:24:00,08:24:00,G,2', 's1,08:34:00,08:34:00,F,3',
      's2,08:44:00,08:44:00,C,1', 's2,08:54:00,08:54:00,G,2', 's2,09:04:00,09:04:00,F,3',
      'z1,07:40:00,07:40:00,F,1', 'z1,07:50:00,07:50:00,G,2', 'z1,08:05:00,08:05:00,C,3',
      'u1,08:25:00,08:25:00,X,1', 'u1,08:35:00,08:35:00,Y,2',
      // Der ICE 9 fährt 8:05 ab A über C nach D (Fahrt der Tabelle „fern“) und 8:13 ab C nach G (Abbringer vor der S9).
      'i1,08:05:00,08:05:00,A:1,1', 'i1,08:12:00,08:12:00,C,2', 'i1,08:16:00,08:16:00,D,3',
      'i2,08:13:00,08:13:00,C,1', 'i2,08:21:00,08:21:00,G,2',
      'ka,09:00:00,09:00:00,A:1,1', 'ka,09:10:00,09:10:00,C,2', 'kb,09:15:00,09:15:00,C,1', 'kb,09:25:00,09:25:00,G,2',
      'k0a,09:00:00,09:00:00,A:1,1', 'k0a,09:11:00,09:11:00,C,2', 'k0b,09:15:00,09:15:00,C,1', 'k0b,09:25:00,09:25:00,G,2',
    ].join('\n') + '\n',
  );
}

const zeile = (ref: string, art = 'BOTH', rowId = ref) => ({ kind: 'station', rowId, stationId: ref, stopRef: ref, stationRowMode: art, inSortingArea: true });
const filter = (linie: string) => ({ lineFilterMode: 'positive', linePrimaryText: linie, lineHardExcludeText: '', verkehrsmittel: [] });
/** Alle Linien dieser Kategorien, ohne Namen. */
const nurArt = (...verkehrsmittel: string[]) => ({ lineFilterMode: 'negative', linePrimaryText: '', lineHardExcludeText: '', verkehrsmittel });
const vorlage = (anschluesse: unknown[], linie = '1') => ({
  schemaVersion: 1,
  timetable: {
    identifier: '1', title: 'Mit Anschluss', direction: 'Endstation', lineFilterMode: 'positive', linePrimaryText: linie, lineHardExcludeText: '', includedRouteTypes: ['0'],
    routeSections: [{ id: 's', name: '', indentationLevel: 0, rows: [zeile('A'), zeile('C', 'ARRIVAL', 'C-an'), zeile('C', 'DEPARTURE', 'C-ab'), zeile('D'), zeile('de:1:5')] }],
  },
  kursbuch: { anschluesse },
});
const abbringer = { id: 'ab', bezug: 'C-an', richtung: 'nach', ...filter('S9'), halte: [{ stopRef: 'G' }, { stopRef: 'F' }] };
const zubringer = { id: 'zu', bezug: 'C-ab', richtung: 'von', ...filter('S9'), halte: [{ stopRef: 'F' }, { stopRef: 'G' }] };
const zuFuss = { id: 'fuss', bezug: 'D', richtung: 'nach', ...filter('77'), umstieg: { stopRef: 'X' }, uebergang: 8, halte: [{ stopRef: 'Y' }] };

beforeAll(async () => {
  const db = await importiereMinifeed({ anpassen: mitAnschluessen });
  const ordner = tmpOrdner();
  const schreibe = (name: string, anschluesse: unknown[]) => writeFileSync(join(ordner, `${name}.json`), JSON.stringify(vorlage(anschluesse)));
  schreibe('beide', [zubringer, abbringer]);
  schreibe('fuss', [zuFuss]);
  // Eine Zeile der Leiste für zwei Stationen: Ypsilonplatz (dort hält die S9 nie) und Gartenstadt.
  schreibe('mehrere', [{ ...abbringer, halte: [{ stopRef: 'Y', stops: ['Y', 'G'] }, { stopRef: 'F' }] }]);
  const fern = vorlage([{ ...abbringer, ...nurArt('sbahn', 'fernverkehr') }], '1,ICE 9');
  fern.timetable.includedRouteTypes = [];
  writeFileSync(join(ordner, 'fern.json'), JSON.stringify(fern));
  const einzeilig = (anschluesse: Record<string, unknown>[]) => {
    const v = vorlage(anschluesse.map((a) => ({ ...a, bezug: 'C' })));
    v.timetable.routeSections[0]!.rows = [zeile('A'), zeile('C'), zeile('D'), zeile('de:1:5')];
    return JSON.stringify(v);
  };
  writeFileSync(join(ordner, 'einzeilig.json'), einzeilig([zubringer, abbringer]));
  writeFileSync(join(ordner, 'einzeiligAb.json'), einzeilig([abbringer]));
  schreibe('ohne', []);
  schreibe('sbahn', [{ ...abbringer, ...nurArt('sbahn') }]);
  schreibe('regional', [{ ...abbringer, ...nurArt('regionalverkehr') }]);
  writeFileSync(join(ordner, 'kette.json'), JSON.stringify(vorlage([abbringer], 'K')));
  schreibe('verwaist', [{ ...abbringer, bezug: 'gibtsnicht' }, { ...abbringer, id: 'x', halte: [{ stopRef: 'gibtsnicht' }] }]);
  dienst = erstelleTabellenDienst({ db, verzeichnis: oeffneVerzeichnis(ordner, db), feiertagsGebiet: 'BW', heute: () => feedMeta(db).von, protokoll: () => {} });
});

const tabelle = (id: string, datum = DIENSTAG, alleZeilen = false, ohneFern = false): Tabelle => {
  const t = dienst.tabelle(id, { art: 'tag', datum }, false, false, alleZeilen, ohneFern);
  if ('fehler' in t) throw new Error(t.fehler);
  return t;
};
/** Die Spalte, die an der ersten Zeile zur genannten Zeit abfährt. */
const spalte = (t: Tabelle, ab: number) => t.spalten.find((s) => s.zellen[0] === ab)!;

test('die Leisten stehen zwischen Ankunft und Abfahrt der Bezugsstation – erst der Abbringer, dann der Zubringer –, je mit Linie und Zeiten der Anschlussfahrt', () => {
  const t = tabelle('beide');
  const an = t.zeilen.findIndex((z) => z.name === 'Kronenplatz' && z.art === 'an');
  expect(t.leisten).toEqual([
    { zeile: an + 1, richtung: 'von', zeilen: [expect.objectContaining({ name: 'Friedhof' }), expect.objectContaining({ name: 'Gartenstadt' }), expect.objectContaining({ name: 'Kronenplatz' })] },
    { zeile: an, richtung: 'nach', zeilen: [expect.objectContaining({ name: 'Kronenplatz' }), expect.objectContaining({ name: 'Gartenstadt' }), expect.objectContaining({ name: 'Friedhof' })] },
  ]);
  // 8:00 ab A ist 8:10 in C: Zubringer an 8:05, Abbringer ab 8:14. Die Bezugsstation steht mit der Zeit des Anschlusses in der Leiste.
  const [zu, ab] = spalte(t, uhr(8, 0)).leisten!;
  expect(zu).toMatchObject({ fahrt: 'z1', zellen: [uhr(7, 40), uhr(7, 50), uhr(8, 5)] });
  expect(ab).toMatchObject({ fahrt: 's1', zellen: [uhr(8, 14), uhr(8, 24), uhr(8, 34)] });
  expect(t.linien[ab!.linieNr]).toMatchObject({ name: 'S9', nurAnschluss: true });
  expect(t.linien.filter((l) => !l.nurAnschluss).map((l) => l.name)).toEqual(['1']);
  // 8:10 ab A ist 8:18 in C, 8:20 ab A 8:30: Die S9 um 8:14 ist weg, es bliebe die um 8:44. Die erreicht aber auch
  // die Fahrt um 8:30 mit kürzerem Umstieg, also steht sie nur dort.
  expect(spalte(t, uhr(8, 10)).leisten![1]).toBeNull();
  expect(spalte(t, uhr(8, 20)).leisten![1]).toBeNull();
  expect(spalte(t, uhr(8, 30)).leisten![1]).toMatchObject({ fahrt: 's2' });
  // 8:20 ab A endet in C: kein Zubringer zu einer Abfahrt, die die Tabelle nicht zeigt.
  expect(spalte(t, uhr(8, 20)).leisten![0]).toBeNull();
});

test('eine Station mit Zu- und Abbringer bekommt Ankunfts- und Abfahrtszeile, auch wenn die Vorlage nur eine Zeile nennt; mit nur einer Richtung bleibt sie ungeteilt', () => {
  const arten = (t: Tabelle) => t.zeilen.filter((z) => z.name === 'Kronenplatz').map((z) => z.art);
  const t = tabelle('einzeilig');
  expect(arten(t)).toEqual(['an', 'ab']);
  const an = t.zeilen.findIndex((z) => z.name === 'Kronenplatz');
  expect(t.leisten!.map((l) => [l.richtung, l.zeile])).toEqual([['von', an + 1], ['nach', an]]);
  // 8:00 ab A: an C 8:10 in der Ankunftszeile, die Leisten rechnen wie in der geteilten Vorlage.
  expect(spalte(t, uhr(8, 0)).zellen[an]).toBe(uhr(8, 10));
  expect(spalte(t, uhr(8, 0)).leisten).toMatchObject([{ fahrt: 'z1' }, { fahrt: 's1' }]);
  const nurAb = tabelle('einzeiligAb');
  expect(arten(nurAb)).toEqual(['beide']);
  expect(nurAb.leisten).toMatchObject([{ richtung: 'nach', zeile: an }]);
});

test('Anschluss an anderer Station rechnet mit deren Zeiten und zeigt sie als erste Zeile; ohne Halt an der Bezugsstation gibt es keinen', () => {
  const t = tabelle('fuss');
  expect(t.leisten![0]!.zeilen.map((z) => z.name)).toEqual(['Xantener Weg', 'Ypsilonplatz']);
  // an D 8:15, Bus ab X 8:25 (Übergang 8 Minuten)
  expect(spalte(t, uhr(8, 0)).leisten![0]).toMatchObject({ fahrt: 'u1', zellen: [uhr(8, 25), uhr(8, 35)] });
  // 8:10 hält nicht in D; 8:30 ist erst 8:45 dort
  expect(spalte(t, uhr(8, 10)).leisten![0]).toBeNull();
  expect(spalte(t, uhr(8, 30)).leisten![0]).toBeNull();
});

test('eine Zeile der Leiste kann mehrere Stationen tragen: Sie zeigt, wer an einer von ihnen hält, und heißt nach der ersten', () => {
  const t = tabelle('mehrere');
  expect(t.leisten![0]!.zeilen[1]).toMatchObject({ name: 'Ypsilonplatz', bahnhoefe: ['Y', 'G'] });
  expect(spalte(t, uhr(8, 0)).leisten![0]).toMatchObject({ fahrt: 's1', zellen: [uhr(8, 14), uhr(8, 24), uhr(8, 34)] });
});

test('Leisten ohne Bezugsstation oder ohne bekannten Halt lassen die Tabelle unberührt', () => {
  expect(tabelle('verwaist')).toEqual({ ...tabelle('ohne'), vorlage: expect.anything(), geschwister: expect.anything(), nachbarn: expect.anything() });
  expect(tabelle('ohne').leisten).toBeUndefined();
});

test('an einem Tag ohne Anschluss entfällt die Leiste; fortlaufend (alle Zeilen) bleibt sie leer stehen', () => {
  expect(tabelle('beide', SAMSTAG).leisten).toBeUndefined();
  const t = tabelle('beide', SAMSTAG, true);
  expect(t.leisten).toHaveLength(2);
  expect(t.spalten.length).toBeGreaterThan(0);
  for (const s of t.spalten) expect(s.leisten).toEqual([null, null]);
});

test('die Weiterfahrt desselben Fahrzeugs (Durchbindung) steht als eigene Fahrt in der Leiste, nicht als Umstieg', () => {
  const t = tabelle('kette', DIENSTAG, true);
  // K kommt 9:10 in C an und fährt 9:15 als S9 weiter; eine andere S9 gibt es danach nicht. Dass die Leiste diese S9
  // mit ihrer Samstagsvariante zu einer Fahrt zusammenfasst, ändert daran nichts.
  expect(spalte(t, uhr(9, 0)).leisten![0]).toMatchObject({ selbst: true, zellen: [uhr(9, 15), uhr(9, 25), null] });
  // Die S9 endet in Gartenstadt, einer Zeile der Leiste: Ihr Lauf steht dort, „weiter nach“ sagt nichts mehr.
  expect(spalte(t, uhr(9, 0))).toMatchObject({ nach: null, durchNach: null });
  // Ein gewöhnlicher Umstieg trägt das Kennzeichen nicht.
  expect(spalte(tabelle('beide'), uhr(8, 0)).leisten![1]).not.toHaveProperty('selbst');
});

test('der Linienfilter einer Leiste wählt nach Kategorie: Die S9 (im Feed schlicht „Eisenbahn“) ist S-Bahn, nicht Regionalverkehr', () => {
  const s = tabelle('sbahn', DIENSTAG, true);
  expect(spalte(s, uhr(8, 0)).leisten![0]).toMatchObject({ zellen: [uhr(8, 14), uhr(8, 24), uhr(8, 34)] });
  expect(s.linien[spalte(s, uhr(8, 0)).leisten![0]!.linieNr]!.name).toBe('S9');
  expect(tabelle('regional', DIENSTAG, true).spalten.every((x) => (x.leisten ?? []).every((l) => l === null))).toBe(true);
});

test('nur Nahverkehr: Der Fernverkehr fällt als Fahrt und als Anschluss weg, der nächste Nahverkehr rückt als Anschluss nach', () => {
  const mit = tabelle('fern');
  expect(mit.fernverkehr).toBe('an');
  expect(mit.spalten.some((s) => s.linie === 'ICE 9')).toBe(true);
  // 8:00 ab A ist 8:10 in C: Der ICE um 8:13 ist der nächste Abbringer.
  expect(spalte(mit, uhr(8, 0)).leisten![0]).toMatchObject({ fahrt: 'i2' });

  const ohne = tabelle('fern', DIENSTAG, false, true);
  expect(ohne.fernverkehr).toBe('aus');
  expect(ohne.spalten.map((s) => s.linie)).not.toContain('ICE 9');
  expect(ohne.spalten).toHaveLength(mit.spalten.length - 1);
  expect(spalte(ohne, uhr(8, 0)).leisten![0]).toMatchObject({ fahrt: 's1', zellen: [uhr(8, 14), uhr(8, 24), uhr(8, 34)] });
  // Zeigt die Tabelle keinen Fernverkehr, gibt es nichts zu schalten.
  expect(tabelle('beide').fernverkehr).toBeUndefined();
});
