import { expect, test } from 'vitest';
import type { Tabelle, TabellenSpalte, TabellenZeile, Zelle } from '@kursbuch/shared';
import { abstaende, fahrtlinien, gegenJeFahrt, halteAus, laufAusserhalb, ordneGegen, zeilenZuHalt } from './bild';
import type { LaufendeSpalte } from './laufend';

const zeile = (name: string, art: TabellenZeile['art'] = 'beide'): TabellenZeile => ({ name, art, einrueckung: 0, trennlinie: false });
const zeilen = (...namen: string[]) => namen.map((n) => zeile(n));

function spalte(zellen: Zelle[], mehr: Partial<LaufendeSpalte> = {}): TabellenSpalte {
  return { linie: 'L', linieNr: 0, zugnummer: null, von: null, nach: null, durchVon: null, durchNach: null, fussnote: null, hinweis: null, zellen, fahrten: [], ...mehr };
}

function tabelle(z: TabellenZeile[], spalten: TabellenSpalte[]): Tabelle {
  return { zeilen: z, spalten, linien: [{ name: 'L', verkehrsmittel: 'bus', unternehmen: '', farbe: null, textfarbe: null }] } as unknown as Tabelle;
}

test('Ankunft und Abfahrt desselben Halts sind ein Halt; derselbe Name an anderer Stelle ist ein eigener', () => {
  const halte = halteAus([zeile('A'), zeile('B', 'an'), zeile('B', 'ab'), zeile('C'), zeile('A')]);
  expect(halte.map((h) => [h.name, h.zeilen])).toEqual([['A', [0]], ['B', [1, 2]], ['C', [3]], ['A', [4]]]);
  expect(zeilenZuHalt(halte, 5)).toEqual([0, 1, 1, 2, 3]);
});

test('Gegenrichtung: umgekehrte Reihenfolge, fehlende Namen fallen weg, nichts überkreuzt', () => {
  const achse = halteAus(zeilen('A', 'B', 'C', 'D'));
  expect(ordneGegen(achse, [zeile('D'), zeile('X'), zeile('C'), zeile('B', 'an'), zeile('B', 'ab'), zeile('A')])).toEqual([3, -1, 2, 1, 1, 0]);

  // Die Gegenrichtung nennt die Halte in einer Folge, die nicht ganz passt: Was zugeordnet wird, läuft rückwärts.
  const verdreht = ordneGegen(halteAus(zeilen('A', 'B', 'C')), zeilen('C', 'A', 'B'));
  const zugeordnet = verdreht.filter((h) => h >= 0);
  expect(zugeordnet).toHaveLength(2);
  expect(zugeordnet[0]).toBeGreaterThan(zugeordnet[1]!);

  expect(ordneGegen(halteAus(zeilen('A', 'B')), zeilen('X', 'Y'))).toEqual([-1, -1]);
});

test('Fahrtlinien: Aufenthalt, Durchfahrt, Mitternacht, Folgetag, Platzhalter', () => {
  const z = [zeile('A'), zeile('B', 'an'), zeile('B', 'ab'), zeile('C'), zeile('D')];
  const zuHalt = zeilenZuHalt(halteAus(z), z.length);
  const punkte = (s: TabellenSpalte, bezug: string | null = null) => fahrtlinien(tabelle(z, [s]), zuHalt, 'hin', bezug).map((l) => l.punkte.map((p) => [p.halt, p.zeit]));

  expect(punkte(spalte([3600, 3900, 3960, '|', 4500]))).toEqual([[[0, 3600], [1, 3900], [1, 3960], [3, 4500]]]);
  // Eine Fahrt des zweiten Tages, die über Mitternacht fährt.
  expect(punkte(spalte([86000, null, null, null, 87000], { datum: '2026-12-24' }), '2026-12-23')).toEqual([[[0, 86400 + 86000], [3, 86400 + 87000]]]);
  // Eine Fahrt des Folgetags im Block des Tages davor: Ihre Zeiten zählen schon ab 24 Uhr.
  expect(punkte(spalte([86700, null, null, null, 87000], { datum: '2026-12-23', folgetag: '2026-12-24' }), '2026-12-23')).toEqual([[[0, 86700], [3, 87000]]]);
  expect(punkte(spalte([null, null, null, null, null], { datum: '2026-12-23', leer: true }), '2026-12-23')).toEqual([]);
  // Nur ein Halt: keine Linie, auch nicht mit Ankunft und Abfahrt dort.
  expect(punkte(spalte([null, 3900, 3960, null, null]))).toEqual([]);

  expect(fahrtlinien(tabelle(z, [spalte([0, null, null, null, 60], { fussnote: 'a' })]), zuHalt, 'hin', null)[0]!.gestrichelt).toBe(true);
});

test('Gegenrichtung, deren Halte nicht passen: Ihre Fahrten entfallen, ohne Fehler', () => {
  const gegen = zeilen('X', 'Y', 'A');
  const zuHalt = ordneGegen(halteAus(zeilen('A', 'B')), gegen);
  expect(fahrtlinien(tabelle(gegen, [spalte([0, 60, 120])]), zuHalt, 'gegen', null)).toEqual([]);
});

test('Bahnhof steht mehrmals (zwei Äste): Der Laufweg der Fahrt entscheidet, welcher Halt gemeint ist', () => {
  // Achse: Stamm F, dann Ast über H nach Berlin, dann Ast über E nach Berlin.
  const halte = halteAus(zeilen('F', 'H', 'Berlin', 'Ost', 'E', 'Süd', 'Berlin'));
  // Die Gegenrichtung nennt ihre Äste in anderer Folge: erst der über H, dann der über E.
  const gz = zeilen('Ost', 'Berlin', 'H', 'Berlin', 'Süd', 'E', 'F');
  const ueberE = spalte([null, null, null, 0, 60, 120, 180]);
  const ueberH = spalte([0, 60, 120, null, null, null, 180]);
  const linien = fahrtlinien(tabelle(gz, [ueberE, ueberH]), gegenJeFahrt(halte, gz), 'gegen', null);
  // Beide Fahrten beginnen in Berlin, jede am Berlin ihres Astes, und keine verliert einen Halt.
  expect(linien.map((l) => l.punkte.map((p) => p.halt))).toEqual([[6, 5, 4, 0], [3, 2, 1, 0]]);
});

test('Abstände: Median der Fahrzeiten beider Richtungen; ohne Fahrt der Median aller; fest bleibt fest', () => {
  const z = zeilen('A', 'B', 'C', 'D');
  const halte = halteAus(z);
  const hin = fahrtlinien(tabelle(z, [spalte([0, 120, 420, null]), spalte([0, 600, 900, null])]), zeilenZuHalt(halte, 4), 'hin', null);
  const gz = zeilen('D', 'C', 'B', 'A');
  const gegen = fahrtlinien(tabelle(gz, [spalte([null, 0, 300, 480])]), ordneGegen(halte, gz), 'gegen', null);
  // A–B: 120, 600, 180 → 180; B–C: 300, 300, 300 → 300; C–D: keine Fahrt → Median aller (180, 300 → 240).
  const erst = abstaende(halte, [...hin, ...gegen]);
  expect(erst.werte).toEqual([180, 300, 240]);

  // Beim Nachladen kommt ein Halt dazu: Er bekommt den Ersatzwert, die übrigen Abstände bleiben.
  const mehr = halteAus(zeilen('A', 'N', 'B', 'C', 'D'));
  expect(abstaende(mehr, [], erst.fest).werte).toEqual([240, 240, 300, 240]);
});

test('Abstände: Mit bekannter Lage zählt die Luftlinie; ein Paar ohne Lage fügt sich über die Fahrzeit maßstäblich ein', () => {
  // A, B und C liegen auf einem Meridian: A–B ein Zehntelgrad (rund 11,1 km), B–C doppelt so weit. D hat keine Lage.
  const z = [{ ...zeile('A'), lage: [49, 8] }, { ...zeile('B'), lage: [49.1, 8] }, { ...zeile('C'), lage: [49.3, 8] }, zeile('D')] as TabellenZeile[];
  const halte = halteAus(z);
  // Die Fahrzeiten widersprechen der Lage (A–B dauert länger als B–C): Maßgeblich ist die Entfernung.
  const hin = fahrtlinien(tabelle(z, [spalte([0, 600, 900, 1200])]), zeilenZuHalt(halte, 4), 'hin', null);
  const { werte } = abstaende(halte, hin);
  expect(werte[0]).toBeCloseTo(11.12, 1);
  expect(werte[1]! / werte[0]!).toBeCloseTo(2, 2);
  // C–D: 300 s beim mittleren Tempo der beiden bekannten Paare (11,12 km in 600 s und 22,24 km in 300 s).
  const tempo = (werte[0]! / 600 + werte[1]! / 300) / 2;
  expect(werte[2]).toBeCloseTo(300 * tempo, 5);
});

test('Fahrtlinien: Steht nur die Abfahrt in der Tabelle, hat der Halt mit Aufenthalt trotzdem Ankunft und Abfahrt', () => {
  // B nennt nur die Abfahrt (Ankunft 20 Minuten früher), C hat eigene Zeilen für Ankunft und Abfahrt.
  const z = [zeile('A'), zeile('B'), zeile('C', 'an'), zeile('C', 'ab'), zeile('D')];
  const t = tabelle(z, [spalte([3600, 6000, 7200, 7500, 9000], { zellenGegenzeit: [null, 4800, 7500, 7200, null] })]);
  const [l] = fahrtlinien(t, zeilenZuHalt(halteAus(z), z.length), 'hin', null);
  expect(l!.punkte).toEqual([
    { halt: 0, zeit: 3600 },
    { halt: 1, zeit: 4800 },
    { halt: 1, zeit: 6000 },
    { halt: 2, zeit: 7200 },
    { halt: 2, zeit: 7500 },
    { halt: 3, zeit: 9000 },
  ]);
});

test('Fahrtlinien: Eine Durchbindung über zwei Linien hat je Linie einen Abschnitt; am Wechsel schließen sie aneinander an', () => {
  // A–B fährt die Fahrt als L (Ankunft B 10:00), ab B (10:05) als M weiter nach D.
  const z = [zeile('A'), zeile('B', 'an'), zeile('B', 'ab'), zeile('C'), zeile('D')];
  const t = tabelle(z, [spalte([3000, 3600, 3900, 4500, 5100], { zellenLinie: [0, 0, 1, 1, 1] }), spalte([6000, 6600, 6900, 7500, 8100])]);
  (t.linien as unknown[]).push({ name: 'M', verkehrsmittel: 'bus', unternehmen: '', farbe: '00FF00', textfarbe: null });
  const [durch, einfach] = fahrtlinien(t, zeilenZuHalt(halteAus(z), z.length), 'hin', null);
  expect(durch!.teile!.map((x) => [x.linie.name, x.punkte.map((p) => p.zeit)])).toEqual([
    ['L', [3000, 3600]],
    ['M', [3600, 3900, 4500, 5100]],
  ]);
  // Ohne Linienwechsel bleibt es bei einem Linienzug.
  expect(einfach!.teile).toBeUndefined();
});

test('Start und Ziel außerhalb der Tabelle: nur die zutreffende Seite, Durchbindung mit ihrer Linie', () => {
  expect(laufAusserhalb(spalte([]))).toBeNull();
  expect(laufAusserhalb(spalte([], { von: 'A' }))).toBe('von A');
  expect(laufAusserhalb(spalte([], { von: 'A', nach: 'Z' }))).toBe('von A · weiter nach Z');
  // Die Durchbindung geht vor; ohne Ort steht ihr Ende schon als Zeile in der Tabelle.
  expect(laufAusserhalb(spalte([], { nach: 'Z', durchNach: { linie: 'S 5', ort: 'Y', wechsel: 'W' } }))).toBe('weiter als S 5 nach Y');
  expect(laufAusserhalb(spalte([], { durchVon: { linie: 'L', ort: 'A', wechsel: 'W' }, durchNach: { linie: 'S 5', ort: null, wechsel: 'W' } }))).toBe('von A');
});
