import { expect, test } from 'vitest';
import {
  abschnitte, AM_ANFANG, entferneHalt, fuegeHaltEin, fuegeHaltHinzu, gegenrichtung, inUmschlag, linienwahl, setzeFilter, setzeGrundsteig, setzeHalt,
  istNurSchneller, schnellerToleranz, setzeLinien, setzeModus, setzeNurSchneller, setzeSchnellerToleranz, setzeZeilenname, verschiebe, verschiebeUm, fuegeZeilenEin, setzeKopf, teileAbschnitt, verbindeAbschnitte, verschiebeMehrere, anschluesse, anschluesseOhneBezug, fuegeAnschlussEin, leereVorlage, loesche, loescheAnschluss, setzeAnschluss, type Roh,
} from './modell';

const halt = (ref: string, modus = 'BOTH', mehr: object = {}) => ({
  kind: 'station', rowId: `z-${ref}-${modus}`, stationId: ref, stopRef: ref, stationRowMode: modus, inSortingArea: true, ...mehr,
});

function vorlage(): Roh {
  return {
    schemaVersion: 1,
    savedAt: '',
    timetable: {
      id: 'x', identifier: '1', title: 'A – C', direction: 'C', fremd: { a: 1 },
      lineFilterMode: 'positive', linePrimaryText: '1', lineHardExcludeText: '', includedRouteTypes: ['0'],
      routeSections: [
        { id: 's1', name: 'Eins', indentationLevel: 0, rows: [halt('A', 'BOTH', { fremd: 1 }), halt('B', 'ARRIVAL'), halt('B', 'DEPARTURE')] },
        { id: 's2', name: 'Zwei', indentationLevel: 1, rows: [{ kind: 'property', rowId: 'p', rowType: 'NOTES' }, halt('C', 'DEPARTURE')] },
      ],
    },
    kursbuch: { routeIds: ['r1'], linie: 'k' },
  };
}

const folge = (v: Roh) =>
  abschnitte(v).map((a) => a.zeilen.map((z) => (z.art === 'halt' ? `${z.stopRef}:${z.modus}` : `(${z.typ})`)));

test('Gegenrichtung kehrt Halte um und tauscht An und Ab', () => {
  const v = vorlage();
  const vorher = structuredClone(v);
  const g = gegenrichtung(v, 'x', (ref) => `Halt ${ref}`);
  // C war nur Abfahrt und ist jetzt nur Ankunft; B bleibt getrennt; die Eigenschaftszeile bleibt zwischen B und C.
  expect(folge(g)).toEqual([['C:an', '(NOTES)'], ['B:getrennt', 'A:beide']]);
  expect(g.kursbuch).toMatchObject({ gegenrichtungId: 'x' });
  expect(g.timetable).toMatchObject({ title: 'Halt C – Halt A', direction: 'Halt A' });
  expect(v).toEqual(vorher);
});

test('Verschieben eines getrennten Halts nimmt beide Zeilen mit', () => {
  const v = vorlage();
  const b = abschnitte(v)[0]!.zeilen[1]!;
  expect(folge(verschiebe(v, b.schluessel, { abschnitt: 0, index: 0 }))).toEqual([['B:getrennt', 'A:beide'], ['(NOTES)', 'C:ab']]);
  // Über die Abschnittsgrenze: vom Ende des ersten an den Anfang des zweiten Abschnitts.
  expect(folge(verschiebeUm(v, b.schluessel, 1))).toEqual([['A:beide'], ['B:getrennt', '(NOTES)', 'C:ab']]);
});

test('Änderungen lassen unbekannte Felder stehen', () => {
  let v = vorlage();
  const a = abschnitte(v)[0]!.zeilen[0]!;
  v = setzeModus(v, a.schluessel, 'getrennt');
  v = verschiebe(v, a.schluessel, { abschnitt: 1, index: 2 });
  v = setzeLinien(v, [{ schluessel: 'k', name: '2', verkehrsmittel: 'tram', unternehmen: '', farbe: null, textfarbe: null, routeIds: ['r2'] }]);
  const t = v.timetable as { fremd: unknown; routeSections: { rows: { fremd?: number; stopRef?: string }[] }[] };
  expect(t.fremd).toEqual({ a: 1 });
  expect(t.routeSections[1]!.rows.filter((z) => z.stopRef === 'A').map((z) => z.fremd)).toEqual([1, 1]);
  expect(v.kursbuch).toMatchObject({ routeIds: ['r2'], linie: 'k' });
});

test('Wechsel auf Filter nach Namen entfernt die Routenliste', () => {
  const v = setzeFilter(vorlage(), { mode: 'negative', primary: ['7', '8'], exclude: ['N1'], arten: ['bus'] });
  expect(v.kursbuch).not.toHaveProperty('routeIds');
  expect(v.timetable).toMatchObject({ lineFilterMode: 'negative', linePrimaryText: '7, 8', lineHardExcludeText: 'N1', includedRouteTypes: [] });
  expect(v.kursbuch).toMatchObject({ filterVerkehrsmittel: ['bus'] });
});

test('eine nackte Vorlage ohne Zeilenkennungen wird bearbeitbar', () => {
  const nackt = { title: 'T', routeSections: [{ rows: [{ kind: 'station', stopRef: 'A' }, { kind: 'station', stopRef: 'B' }] }] };
  const v = inUmschlag(nackt);
  const zeilen = abschnitte(v)[0]!.zeilen;
  expect(new Set(zeilen.map((z) => z.schluessel)).size).toBe(2);
  expect(folge(verschiebeUm(v, zeilen[1]!.schluessel, -1))).toEqual([['B:beide', 'A:beide']]);
});

test('Linien ändern behält Routen und Namen, die der Fahrplan gerade nicht kennt', () => {
  const linie = (name: string, route: string) => ({ schluessel: '', name, verkehrsmittel: 'sbahn' as const, unternehmen: 'U', farbe: null, textfarbe: null, routeIds: [route] });
  const [s1, s11, s2] = [linie('S1', 'r1'), linie('S11', 'r11'), linie('S2', 'r2')];
  const alt = setzeLinien(vorlage(), [s1, s11]);
  const wahl = (v: Roh) => ({ routen: linienwahl(v).routeIds, namen: linienwahl(v).filter.primary });

  // Nach einem Feed-Wechsel kennt der Fahrplan nur noch S11; S1 soll beim Hinzufügen von S2 nicht verloren gehen.
  expect(wahl(setzeLinien(alt, [s11, s2], [s11]))).toEqual({ routen: ['r11', 'r2', 'r1'], namen: ['S11', 'S2', 'S1'] });
  // Eine bekannte Linie zu entfernen, entfernt auch ihren Namen.
  expect(wahl(setzeLinien(alt, [], [s11]))).toEqual({ routen: ['r1'], namen: ['S1'] });
});

const zeilenVon = (v: Roh) => (v.timetable as { routeSections: { rows: Record<string, unknown>[] }[] }).routeSections.flatMap((a) => a.rows);

test('Name, weitere Halte und Grundsteig gelten für beide Zeilen eines getrennten Halts', () => {
  const b = abschnitte(vorlage())[0]!.zeilen[1]!;
  let v = setzeZeilenname(vorlage(), b.schluessel, 'Bahnhof B');
  v = fuegeHaltHinzu(v, b.schluessel, 'B2');
  v = fuegeHaltHinzu(v, b.schluessel, 'B2'); // doppelt genannt: bleibt einmal
  v = setzeGrundsteig(v, b.schluessel, 'B:1');
  const beide = zeilenVon(v).filter((z) => z.stopRef === 'B');
  expect(beide).toHaveLength(2);
  for (const z of beide) expect(z).toMatchObject({ label: 'Bahnhof B', stops: ['B', 'B2'], basePlatform: 'B:1' });
  expect(abschnitte(v)[0]!.zeilen[1]).toMatchObject({ name: 'Bahnhof B', halte: ['B', 'B2'], grundsteig: 'B:1', modus: 'getrennt' });

  // Leerer Name und kein Grundsteig entfernen die Felder wieder.
  v = setzeGrundsteig(setzeZeilenname(v, b.schluessel, ''), b.schluessel, null);
  for (const z of zeilenVon(v).filter((x) => x.stopRef === 'B')) expect(z).not.toHaveProperty('label');
  for (const z of zeilenVon(v).filter((x) => x.stopRef === 'B')) expect(z).not.toHaveProperty('basePlatform');
});

test('Halt einer Zeile entfernen: der nächste wird Regelhalt, der letzte bleibt', () => {
  const a = abschnitte(vorlage())[0]!.zeilen[0]!;
  let v = fuegeHaltHinzu(vorlage(), a.schluessel, 'A2');
  v = entferneHalt(v, a.schluessel, 'A');
  expect(zeilenVon(v)[0]).toMatchObject({ stopRef: 'A2', stops: ['A2'] });
  expect(entferneHalt(v, a.schluessel, 'A2')).toEqual(v);
});

test('Ein einzelner Steig als neuer oder ersetzter Halt trifft nur diesen Steig; ein Bahnhof alle', () => {
  const steig = fuegeHaltEin(vorlage(), 0, null, { ref: 'D:1', steig: 'Steig 1' }).vorlage;
  expect(zeilenVon(steig).find((z) => z.stopRef === 'D:1')).toMatchObject({ stops: ['D:1'] });
  const bahnhof = fuegeHaltEin(vorlage(), 0, null, { ref: 'D', steig: null }).vorlage;
  expect(zeilenVon(bahnhof).find((z) => z.stopRef === 'D')).not.toHaveProperty('stops');

  // Ersetzen verwirft weitere Halte und den Grundsteig des alten Halts.
  const a = abschnitte(vorlage())[0]!.zeilen[0]!;
  let v = setzeGrundsteig(fuegeHaltHinzu(vorlage(), a.schluessel, 'A2'), a.schluessel, 'A:1');
  v = setzeHalt(v, a.schluessel, { ref: 'X', steig: null });
  expect(zeilenVon(v)[0]).toMatchObject({ stopRef: 'X' });
  expect(zeilenVon(v)[0]).not.toHaveProperty('stops');
  expect(zeilenVon(v)[0]).not.toHaveProperty('basePlatform');
});

test('„nur wo schneller“ hängt an den Routen der Linie: gesetzt, wieder gelöst, und mit der Linie entfernt', () => {
  const linie = (name: string, routen: string[]) => ({ schluessel: '', name, verkehrsmittel: 'sbahn' as const, unternehmen: 'U', farbe: null, textfarbe: null, routeIds: routen });
  const [s1, re1] = [linie('S1', ['s1a', 's1b']), linie('RE1', ['re1'])];
  let v = setzeNurSchneller(setzeLinien(vorlage(), [s1, re1]), s1, true);
  expect(v.kursbuch).toMatchObject({ nurSchneller: ['s1a', 's1b'] });
  expect([istNurSchneller(v, s1), istNurSchneller(v, re1)]).toEqual([true, false]);
  // Ohne eigene Angabe gelten fünf Minuten; die Einstellung bleibt beim Ändern der Linien stehen.
  expect(schnellerToleranz(v)).toBe(5);
  v = setzeSchnellerToleranz(v, 8);
  expect(schnellerToleranz(setzeLinien(v, [s1, re1], [s1, re1]))).toBe(8);

  expect(setzeNurSchneller(v, s1, false).kursbuch).not.toHaveProperty('nurSchneller');
  expect(setzeLinien(v, [re1], [s1, re1]).kursbuch).not.toHaveProperty('nurSchneller');
});

test('ein Stück der Haltfolge einer anderen Vorlage landet genau an der gewählten Stelle', () => {
  const ziel = vorlage();
  const quelle = {
    timetable: {
      routeSections: [
        { id: 'q1', rows: [halt('P'), halt('Q', 'ARRIVAL', { separatorAfter: true }), { kind: 'property', rowId: 'pq', rowType: 'NOTES' }] },
        { id: 'q2', rows: [halt('R', 'ARRIVAL'), halt('R', 'DEPARTURE'), halt('S')] },
      ],
    },
  };
  // Q bis R über die Abschnittsgrenze hinweg, unter A; die Eigenschaftszeile der Quelle kommt nicht mit.
  const mitte = fuegeZeilenEin(ziel, 0, 'z-A-BOTH', quelle, { von: 1, bis: 2 });
  expect(folge(mitte)).toEqual([['A:beide', 'Q:an', 'R:getrennt', 'B:getrennt'], ['(NOTES)', 'C:ab']]);
  // Am Anfang des zweiten Abschnitts, umgekehrt: R vor Q, und Q ist jetzt nur Abfahrt.
  const vorn = fuegeZeilenEin(ziel, 1, AM_ANFANG, quelle, { von: 1, bis: 2, umgekehrt: true });
  expect(folge(vorn)[1]).toEqual(['R:getrennt', 'Q:ab', '(NOTES)', 'C:ab']);
  // Die übernommenen Zeilen sind eigene: Keine Kennung der Quelle oder des Ziels kommt doppelt vor.
  const kennungen = abschnitte(mitte).flatMap((a) => a.zeilen.map((z) => z.schluessel));
  expect(new Set(kennungen).size).toBe(kennungen.length);
  expect(kennungen).not.toContain('z-Q-ARRIVAL');
});

test('mehrere Zeilen wandern gemeinsam und in ihrer Reihenfolge an die Zielstelle', () => {
  const v = vorlage();
  // A und C vor die Eigenschaftszeile des zweiten Abschnitts.
  expect(folge(verschiebeMehrere(v, ['z-C-DEPARTURE', 'z-A-BOTH'], { abschnitt: 1, index: 0 }))).toEqual([['B:getrennt'], ['A:beide', 'C:ab', '(NOTES)']]);
  // Ans Ende des ersten Abschnitts; das Ziel zählt die Zeilen, wie sie vor dem Verschieben stehen.
  expect(folge(verschiebeMehrere(v, ['z-A-BOTH', 'p'], { abschnitt: 0, index: 2 }))).toEqual([['B:getrennt', 'A:beide', '(NOTES)'], ['C:ab']]);
});

test('Abschnitt teilen und wieder verbinden ergibt die alte Folge', () => {
  const v = vorlage();
  const geteilt = teileAbschnitt(v, 'z-B-ARRIVAL', 'Neu');
  expect(folge(geteilt)).toEqual([['A:beide'], ['B:getrennt'], ['(NOTES)', 'C:ab']]);
  expect(abschnitte(geteilt).map((a) => a.name)).toEqual(['Eins', 'Neu', 'Zwei']);
  expect(folge(verbindeAbschnitte(geteilt, 0))).toEqual(folge(v));
  // Vor der ersten Zeile gibt es nichts zu teilen.
  expect(teileAbschnitt(v, 'z-A-BOTH', 'Neu')).toBe(v);
});

test('ein getipptes -> wird in Titel und Richtung zum Pfeil, nicht in der Kennung', () => {
  const v = setzeKopf(vorlage(), { title: 'A -> C', identifier: 'a->c' });
  expect(v.timetable).toMatchObject({ title: 'A → C', identifier: 'a->c' });
});

test('wird die Bezugszeile gelöscht, bleibt die Anschlussleiste und gilt als ohne Bezugsstation', () => {
  let v = fuegeHaltEin(leereVorlage(), 0, null, { ref: 'A' }).vorlage;
  const b = fuegeHaltEin(v, 0, null, { ref: 'B' });
  v = fuegeAnschlussEin(b.vorlage, b.schluessel, 'nach');
  const [leiste] = anschluesse(v);
  expect(leiste).toMatchObject({ bezug: b.schluessel, richtung: 'nach', halte: [] });
  expect(anschluesseOhneBezug(v)).toEqual([]);
  v = setzeAnschluss(v, leiste!.id, { halte: [{ stopRef: 'C' }], uebergang: 5 });
  v = loesche(v, b.schluessel);
  expect(anschluesse(v)).toMatchObject([{ id: leiste!.id, halte: [{ stopRef: 'C' }], uebergang: 5 }]);
  expect(anschluesseOhneBezug(v)).toEqual([leiste!.id]);
  expect(anschluesse(loescheAnschluss(v, leiste!.id))).toEqual([]);
});

test('Gegenrichtung spiegelt die Anschlussleisten: Der Abbringer wird Zubringer an derselben Station, die Halte laufen umgekehrt', () => {
  let v = fuegeAnschlussEin(vorlage(), 'z-B-ARRIVAL', 'nach');
  v = setzeAnschluss(v, anschluesse(v)[0]!.id, { halte: [{ stopRef: 'X' }, { stopRef: 'Y' }] });
  const g = gegenrichtung(v, 'x', (ref) => ref);
  const [leiste] = anschluesse(g);
  expect(leiste).toMatchObject({ richtung: 'von', halte: [{ stopRef: 'Y' }, { stopRef: 'X' }] });
  // Die Leiste hängt an einer Zeile von B in der neuen Vorlage.
  expect(anschluesseOhneBezug(g)).toEqual([]);
  const zeilen = (g.timetable as { routeSections: { rows: { rowId: string; stopRef?: string }[] }[] }).routeSections.flatMap((a) => a.rows);
  expect(zeilen.find((z) => z.rowId === leiste!.bezug)?.stopRef).toBe('B');
});

test('Ein Filter nach GTFS-Typen aus einer fremden Vorlage erscheint als Kategorien: Eisenbahn steht für Fern-, Regionalverkehr und S-Bahn', () => {
  const v = vorlage();
  (v.timetable as Record<string, unknown>).includedRouteTypes = ['3', '2'];
  delete (v.kursbuch as Record<string, unknown>).routeIds;
  expect(linienwahl(v).filter.arten).toEqual(['fernverkehr', 'regionalverkehr', 'sbahn', 'bus']);
});
