import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, expect, test } from 'vitest';
import { linienImBaum } from '@kursbuch/shared';
import type { Db } from '../gtfs/db.js';
import { importiereMinifeed, tmpOrdner } from '../testdaten/minifeed.js';
import { erzeugeVorlagen } from './generator.js';
import { leereSperrliste, leseSperrliste, schreibeSperrliste } from './sperrliste.js';
import { oeffneVerzeichnis, SperrlisteFehlerhaft, UnbekannteVorlage, type VorlagenVerzeichnis } from './verzeichnis.js';

let db: Db;
beforeAll(async () => {
  db = await importiereMinifeed();
});

const offen: VorlagenVerzeichnis[] = [];
afterEach(() => offen.splice(0).forEach((v) => v.schliessen()));

const seite = { seite: 1, seitenGroesse: 50 };

/** Vorlagen aus dem Minifeed samt Sperrliste in eigenen Ordnern; `v` und `g` sind die beiden Richtungen der Tram 1. */
function bereiteVor() {
  const ordner = tmpOrdner();
  // Je Richtung eine Datei: Hier geht es um Paare aus Hin- und Rückrichtung.
  erzeugeVorlagen(db, ordner, { force: false, getrennt: true });
  const pfad = join(tmpOrdner(), 'vorlagen-gesperrt.json');
  const meldungen: string[] = [];
  const oeffne = () => {
    const neu = oeffneVerzeichnis(ordner, db, (t) => meldungen.push(t), undefined, pfad);
    offen.push(neu);
    return neu;
  };
  const verzeichnis = oeffne();
  const [v, g] = verzeichnis.linien({ verkehrsmittel: 'tram', ...seite }).linien[0].vorlagen.map((x) => x.id);
  return { ordner, pfad, meldungen, oeffne, verzeichnis, v, g };
}

const ausgeblendeteZeilen = (verzeichnis: VorlagenVerzeichnis) =>
  linienImBaum(verzeichnis.baum()).flatMap((l) => l.vorlagen).filter((z) => z.ausgeblendet);

/** Legt von Hand eine Familie aus Tram 1 und dem Bus 21 derselben Verkehrsbetriebe in beiden Richtungen an. */
function legeGesamtAn(ordner: string, linien: string[], routeIds?: string[], mehr: Record<string, unknown> = {}) {
  for (const [id, gegenrichtungId, halte] of [
    ['gesamt-h', 'gesamt-r', ['A', 'B', 'C', 'F', 'G']],
    ['gesamt-r', 'gesamt-h', ['G', 'F', 'C', 'B', 'A']],
  ] as const) {
    const rows = halte.map((ref) => ({ kind: 'station', rowId: ref, stationId: ref, stopRef: ref, stationRowMode: 'BOTH', inSortingArea: true }));
    writeFileSync(
      join(ordner, `${id}.json`),
      JSON.stringify({
        schemaVersion: 1,
        savedAt: '2026-12-01T00:00:00Z',
        timetable: {
          id, identifier: '1 · 21', title: id, direction: halte[halte.length - 1], includedRouteTypes: ['0'],
          routeSections: [{ id: 's', name: 'Hauptstrecke', indentationLevel: 0, rows }],
        },
        kursbuch: { art: 'familie', linien, linie: linien[0], verkehrsmittel: 'tram', gegenrichtungId, ...(routeIds ? { routeIds } : {}), ...mehr },
      }),
    );
  }
}

test('ausgeblendete Vorlage gibt es für Fahrgäste nicht, die Gegenrichtung geht mit', () => {
  const { verzeichnis, v, g } = bereiteVor();
  const titel = verzeichnis.eintrag(v)!.titel;
  const linienVorher = verzeichnis.linien(seite);
  const uebersichtVorher = verzeichnis.uebersicht();
  const zaehlungVorher = verzeichnis.zaehlung();
  const stand = verzeichnis.stand();

  expect(verzeichnis.setzeAusgeblendet([v], true)).toBe(2);

  expect(verzeichnis.stand()).toBeGreaterThan(stand);
  for (const id of [v, g]) {
    expect(verzeichnis.eintrag(id)).toBeUndefined();
    expect(verzeichnis.lade(id)).toBeUndefined();
    expect(verzeichnis.geschwister(id)).toEqual([]);
  }
  expect(verzeichnis.linien(seite).gesamt).toBe(linienVorher.gesamt - 1);
  expect(verzeichnis.linien({ suche: titel, ...seite }).linien).toEqual([]);
  expect(verzeichnis.uebersicht().verkehrsmittel.find((x) => x.id === 'tram')).toBeUndefined();
  expect(verzeichnis.zaehlung()).toMatchObject({ linien: zaehlungVorher.linien - 2, ausgeblendet: 2 });
  const verwaltung = verzeichnis.baum();
  expect(ausgeblendeteZeilen(verzeichnis).map((z) => z.ids)).toEqual([[v, g]]);
  expect(verwaltung.zahlen).toEqual({ sichtbar: zaehlungVorher.linien - 2, ausgeblendet: 2 });

  expect(verzeichnis.setzeAusgeblendet([v], true)).toBe(0);
  expect(verzeichnis.setzeAusgeblendet([v], false)).toBe(2);
  expect(verzeichnis.linien(seite)).toEqual(linienVorher);
  expect(verzeichnis.uebersicht()).toEqual(uebersichtVorher);
  expect(verzeichnis.zaehlung()).toEqual(zaehlungVorher);
});

test('nur eine Richtung ausgeblendet (Sperrliste von Hand): die andere nennt keine Gegenrichtung', () => {
  const { pfad, oeffne, v, g } = bereiteVor();
  schreibeSperrliste(pfad, { ...leereSperrliste(), gesperrt: new Set([g]) });
  const verzeichnis = oeffne();
  expect(verzeichnis.eintrag(v)!.gegenrichtungId).toBeNull();
  // Die Verwaltung fasst das Paar laut Datei weiter zusammen.
  expect(ausgeblendeteZeilen(verzeichnis).map((z) => z.ids)).toEqual([[v, g]]);
  expect(verzeichnis.geschwister(v).map((x) => [x.id, x.gegenrichtungId])).toEqual([[v, null]]);
  expect(verzeichnis.setzeAusgeblendet([v], true)).toBe(1);
  expect(verzeichnis.eintrag(v)).toBeUndefined();
});

test('ausgeblendete Gesamttabelle erscheint nicht bei den beteiligten Linien', () => {
  const { ordner, verzeichnis, v } = bereiteVor();
  const bus = verzeichnis.linien({ unternehmen: 'Verkehrsbetriebe A', verkehrsmittel: 'bus', ...seite }).linien[0].vorlagen[0].id;
  legeGesamtAn(ordner, [verzeichnis.eintrag(v)!.linie, verzeichnis.eintrag(bus)!.linie]);
  verzeichnis.neuEinlesen();
  expect(verzeichnis.gesamtFuer(v).map((x) => x.id)).toEqual(['gesamt-h']);
  expect(verzeichnis.gesamt(seite).gesamt).toBe(1);

  expect(verzeichnis.setzeAusgeblendet(['gesamt-h'], true)).toBe(2);

  expect(verzeichnis.gesamtFuer(v)).toEqual([]);
  expect(verzeichnis.gesamt(seite).eintraege).toEqual([]);
  expect(verzeichnis.linienVon('gesamt-h')).toEqual([]);
  expect(verzeichnis.uebersicht().gesamt.familien).toBe(0);
});

test('Linienfamilie steht in der Liste des Unternehmens einmal, hinter ihrer ersten Linie, und geht mit dem Ausblenden', () => {
  const { ordner, verzeichnis, v } = bereiteVor();
  const firma = { unternehmen: 'Verkehrsbetriebe A', ...seite };
  const bus = verzeichnis.linien({ ...firma, verkehrsmittel: 'bus' }).linien[0].vorlagen[0].id;
  const vorher = verzeichnis.linien(firma);
  legeGesamtAn(ordner, [verzeichnis.eintrag(v)!.linie, verzeichnis.eintrag(bus)!.linie]);
  verzeichnis.neuEinlesen();

  const liste = verzeichnis.linien(firma);
  expect(liste).toMatchObject({ gesamt: vorher.gesamt + 1, familien: 1 });
  const stelle = liste.linien.findIndex((l) => l.familie);
  expect(liste.linien[stelle].vorlagen.map((x) => x.id)).toEqual(['gesamt-h']);
  expect(liste.linien[stelle].familie!.map((l) => l.name)).toEqual(['1', '21']);
  expect(liste.linien[stelle - 1]).toMatchObject({ name: '1', verkehrsmittel: 'tram' });
  // Nach System gegliedert steht die Familie vor den einzelnen Linien ihres Verkehrsmittels.
  const gruppe = verzeichnis.linien({ gruppe: 'system', ...seite }).linien.filter((l) => l.unternehmen === 'Verkehrsbetriebe A' && l.verkehrsmittel === 'tram');
  expect(gruppe.map((l) => (l.familie ? 'Familie' : l.name)).slice(0, 2)).toEqual(['Familie', '1']);
  // Die Suche ohne Gliederung (Editor) nennt nur Linien; gegliedert steht die Familie in ihrer Gruppe, und die Gruppen stehen beisammen.
  expect(verzeichnis.linien({ suche: '1', ...seite }).familien).toBe(0);
  const gesucht = verzeichnis.linien({ suche: '1', gruppe: 'unternehmen', ...seite });
  expect(gesucht.familien).toBe(1);
  const firmen = gesucht.linien.map((l) => l.unternehmen);
  expect(firmen).toEqual([...firmen].sort((a, b) => a.localeCompare(b, 'de')));

  verzeichnis.setzeAusgeblendet(['gesamt-h'], true);
  expect(verzeichnis.linien(firma)).toEqual(vorher);
});

test('ausgeblendete Linie fehlt bei der Gesamttabelle, deren Kalenderregeln sich weiter nach ihr richten', () => {
  const { ordner, verzeichnis, v } = bereiteVor();
  const bus = verzeichnis.linien({ unternehmen: 'Verkehrsbetriebe A', verkehrsmittel: 'bus', ...seite }).linien[0].vorlagen[0].id;
  legeGesamtAn(ordner, [verzeichnis.eintrag(v)!.linie, verzeichnis.eintrag(bus)!.linie]);
  verzeichnis.neuEinlesen();

  verzeichnis.setzeAusgeblendet([v], true);

  expect(verzeichnis.linienVon('gesamt-h').map((l) => l.name)).toEqual(['21']);
  expect(verzeichnis.eintrag('gesamt-h')!.regelLinie.name).toBe('1');
});

test('Sperrliste übersteht einen Neustart; fehlerhafte Datei lässt die bisherige gelten', () => {
  const { pfad, meldungen, oeffne, verzeichnis, v } = bereiteVor();
  verzeichnis.setzeAusgeblendet([v], true);
  verzeichnis.schliessen();
  const neu = oeffne();
  expect(neu.eintrag(v)).toBeUndefined();

  for (const inhalt of ['{', '{ "gesperrt": "alles" }']) {
    meldungen.length = 0;
    writeFileSync(pfad, inhalt);
    neu.neuEinlesen();
    expect(neu.eintrag(v)).toBeUndefined();
    expect(meldungen.join('\n')).toContain('vorlagen-gesperrt.json');
  }
});

test('unlesbare Sperrliste wird nicht überschrieben', () => {
  const { pfad, oeffne, v } = bereiteVor();
  writeFileSync(pfad, '{');
  const verzeichnis = oeffne();
  expect(() => verzeichnis.setzeAusgeblendet([v], true)).toThrow(SperrlisteFehlerhaft);
  expect(readFileSync(pfad, 'utf8')).toBe('{');
  expect(verzeichnis.eintrag(v)).toBeDefined();

  writeFileSync(pfad, JSON.stringify({ gesperrt: [] }));
  verzeichnis.neuEinlesen();
  expect(verzeichnis.setzeAusgeblendet([v], true)).toBe(2);
});

test('von Hand geänderte Sperrliste wirkt ohne Neustart', async () => {
  const { pfad, verzeichnis, v, g } = bereiteVor();
  writeFileSync(pfad, JSON.stringify({ gesperrt: [v] }));
  await expect.poll(() => verzeichnis.eintrag(v), { timeout: 4000 }).toBeUndefined();
  expect(verzeichnis.eintrag(g)).toBeDefined();
});

test('Kennungen ohne Datei bleiben beim Schreiben stehen, geschrieben wird sortiert', () => {
  const { pfad, verzeichnis, v, g } = bereiteVor();
  schreibeSperrliste(pfad, { ...leereSperrliste(), gesperrt: new Set(['zz-fehlt']) });
  verzeichnis.setzeAusgeblendet([v], true);
  expect((JSON.parse(readFileSync(pfad, 'utf8')) as { gesperrt: string[] }).gesperrt).toEqual([v, g, 'zz-fehlt']);
  expect(leseSperrliste(join(tmpOrdner(), 'fehlt.json'))).toEqual(leereSperrliste());
});

test('unbekannte Kennung ändert nichts', () => {
  const { pfad, verzeichnis, v } = bereiteVor();
  expect(() => verzeichnis.setzeAusgeblendet([v, 'gibts-nicht'], true)).toThrow(UnbekannteVorlage);
  expect(verzeichnis.eintrag(v)).toBeDefined();
  expect(leseSperrliste(pfad).gesperrt.size).toBe(0);
});

test('Datei im alten Format gilt; unbekannte Vorlagenart macht sie fehlerhaft und sie bleibt stehen', () => {
  const { pfad, oeffne, v } = bereiteVor();
  writeFileSync(pfad, JSON.stringify({ gesperrt: [v] }));
  const verzeichnis = oeffne();
  expect(verzeichnis.eintrag(v)).toBeUndefined();

  for (const zusatz of [{ erstNachFreigabe: ['linie'] }, { erstNachFreigabe: 'strecke' }, { freigegeben: [1] }]) {
    const inhalt = JSON.stringify({ gesperrt: [], ...zusatz });
    writeFileSync(pfad, inhalt);
    expect(() => verzeichnis.setzeAusgeblendet([v], false)).toThrow(SperrlisteFehlerhaft);
    expect(() => verzeichnis.setzeErstNachFreigabe(['strecke'])).toThrow(SperrlisteFehlerhaft);
    expect(readFileSync(pfad, 'utf8')).toBe(inhalt);
  }
});

test('von Hand eingetragene Schalter und Freigaben wirken ohne Neustart', async () => {
  const { ordner, pfad, verzeichnis, v } = bereiteVor();
  legeGesamtAn(ordner, [verzeichnis.eintrag(v)!.linie]);
  verzeichnis.neuEinlesen();

  writeFileSync(pfad, JSON.stringify({ gesperrt: [], erstNachFreigabe: ['familie'] }));
  await expect.poll(() => verzeichnis.eintrag('gesamt-h'), { timeout: 4000 }).toBeUndefined();
  writeFileSync(pfad, JSON.stringify({ gesperrt: [], erstNachFreigabe: ['familie'], freigegeben: ['gesamt-h'] }));
  await expect.poll(() => verzeichnis.eintrag('gesamt-h'), { timeout: 4000 }).toBeDefined();
});

test('Linienfamilie zeigt auch das Signet einer gewählten Linie, die keine eigene Tabelle hat', () => {
  const { ordner, verzeichnis, v } = bereiteVor();
  const firma = { unternehmen: 'Verkehrsbetriebe A', ...seite };
  const bus = verzeichnis.linien({ ...firma, verkehrsmittel: 'bus' }).linien[0];
  const tram = verzeichnis.eintrag(v)!;
  const busRouten = verzeichnis.eintrag(bus.vorlagen[0].id)!.routen;
  for (const x of bus.vorlagen) rmSync(verzeichnis.eintrag(x.id)!.pfad);
  legeGesamtAn(ordner, [tram.linie], [...tram.routen, ...busRouten]);
  verzeichnis.neuEinlesen();

  const familie = verzeichnis.linien(firma).linien.find((l) => l.familie)!;
  expect(familie.familie!.map((l) => `${l.verkehrsmittel} ${l.name}`)).toEqual(['tram 1', `bus ${bus.name}`]);
});

test('die Signets einer Gesamttabelle in den Listen: nur Linien, die der Verkehrsmittelfilter zulässt, die mit den meisten Fahrten zuerst', () => {
  const { ordner, verzeichnis, v } = bereiteVor();
  const bus = verzeichnis.linien({ unternehmen: 'Verkehrsbetriebe A', verkehrsmittel: 'bus', ...seite }).linien[0].vorlagen[0].id;
  const linien = [verzeichnis.eintrag(bus)!.linie, verzeichnis.eintrag(v)!.linie];
  const signets = () => verzeichnis.gesamt(seite).eintraege[0].linien.map((l) => l.verkehrsmittel);
  legeGesamtAn(ordner, linien);
  verzeichnis.neuEinlesen();
  // Die Vorlage nennt den Bus zuerst; die Tram hat auf dieser Strecke mehr Fahrten.
  expect(signets()).toEqual(['tram', 'bus']);
  legeGesamtAn(ordner, linien, undefined, { filterVerkehrsmittel: ['tram'] });
  verzeichnis.neuEinlesen();
  expect(signets()).toEqual(['tram']);
});
