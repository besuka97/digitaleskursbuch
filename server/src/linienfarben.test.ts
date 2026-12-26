import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { leseLinienfarben, leseLinienKuerzel, LINIENFARBEN_ORDNER, mitSignet } from './linienfarben.js';
import { ladeLinienfarben } from './linienfarbenLaden.js';
import { erstelleTabellenDienst } from './tabelle/tabelleBauen.js';
import { importiereMinifeed, tmpOrdner } from './testdaten/minifeed.js';
import { erzeugeVorlagen } from './vorlagen/generator.js';
import { oeffneVerzeichnis } from './vorlagen/verzeichnis.js';

const KOPF = 'shortOperatorName,lineName,hafasOperatorCode,hafasLineId,backgroundColor,textColor,borderColor,shape,wikidataQid,delfiAgencyID,delfiAgencyName';

function tabelle(dateien: Record<string, string>) {
  const daten = mkdtempSync(join(tmpdir(), 'farben-'));
  mkdirSync(join(daten, LINIENFARBEN_ORDNER));
  for (const [name, inhalt] of Object.entries(dateien)) writeFileSync(join(daten, LINIENFARBEN_ORDNER, name), inhalt);
  const meldungen: string[] = [];
  return { farben: leseLinienfarben(daten, (t) => meldungen.push(t)), meldungen };
}

test('eine Linie bekommt Farbe, Rand und Form über Unternehmen und Linienname, ungeachtet von Schreibweise und Leerzeichen', () => {
  const { farben } = tabelle({
    'line-colors.csv': `${KOPF}\nbrb,S4,x,,#a765a2,#ffffff,#000000,pill,,10969,Bayerische Regiobahn\nkvv,"S 1",x,,#00a76d,#ffffff,,hexagon,,01,"Albtal-Verkehrs-Gesellschaft mbH"\n`,
  });
  expect(farben('bayerische  regiobahn', 'S 4')).toEqual({ farbe: 'a765a2', textfarbe: 'ffffff', rand: '000000', form: 'pille' });
  expect(farben('Albtal-Verkehrs-Gesellschaft mbH', 'S1')?.form).toBe('sechseck');
  // Dieselbe Linie eines anderen Unternehmens bleibt ohne Angabe.
  expect(farben('DB Regio AG', 'S4')).toBeNull();
});

test('Länderdateien mit anderer Spaltenbezeichnung zählen mit; eine unlesbare Datei und fehlerhafte Zeilen halten die übrigen nicht auf', () => {
  const { farben, meldungen } = tabelle({
    'line-colors-AT.csv': 'shortOperatorName,lineName,backgroundColor,textColor,borderColor,shape,GTFSAgencyID,GTFSAgencyName\nwl,U1,#e20613,#ffffff,,rectangle,04,Wiener Linien\nwl,U2,keine-farbe,#ffffff,,rectangle,04,Wiener Linien\nwl,U3,#ef7c00,#ffffff,,stern,04,Wiener Linien\n',
    'kaputt.csv': 'das,ist,keine\nfarbtabelle\n',
  });
  expect(farben('Wiener Linien', 'U1')).toEqual({ farbe: 'e20613', textfarbe: 'ffffff', rand: null, form: 'rechteck' });
  expect(farben('Wiener Linien', 'U2')).toBeNull();
  // Unbekannte Form: Farbe gilt, Form bleibt die übliche.
  expect(farben('Wiener Linien', 'U3')).toEqual({ farbe: 'ef7c00', textfarbe: 'ffffff', rand: null, form: null });
  expect(meldungen.some((m) => m.includes('kaputt.csv'))).toBe(true);
});

test('das Kürzel der Sammlung steht je Unternehmen und Linie bereit, ohne Ordner keines', () => {
  const daten = mkdtempSync(join(tmpdir(), 'farben-'));
  expect(leseLinienKuerzel(daten)('DB Regio AG Mitte Region Südwest', 'S1')).toBeNull();
  mkdirSync(join(daten, LINIENFARBEN_ORDNER));
  writeFileSync(join(daten, LINIENFARBEN_ORDNER, 'line-colors.csv'), `${KOPF}\nvrn-sbahn-rn,S1,,,#ed1c24,#ffffff,,rectangle-rounded-corner,,10449,DB Regio AG Mitte Region Südwest\n`);
  const kuerzel = leseLinienKuerzel(daten);
  expect(kuerzel('db regio ag mitte region südwest', 'S 1')).toBe('vrn-sbahn-rn');
  expect(kuerzel('DB Regio AG Mitte Region Südwest', 'S2')).toBeNull();
});

test('ohne Ordner gibt es keine Angaben', () => {
  expect(leseLinienfarben(mkdtempSync(join(tmpdir(), 'farben-')), () => {})('A', '1')).toBeNull();
});

test('die Farbe des Feeds geht vor: Die Tabelle steuert dann nur die Form bei', () => {
  const { farben } = tabelle({ 'line-colors.csv': `${KOPF}\nkvv,S4,x,,#ae4a63,#ffffff,#111111,pill,,01,AVG\n` });
  expect(mitSignet(farben, 'AVG', 'S4', 'A31546', 'FFFFFF')).toEqual({ farbe: 'A31546', textfarbe: 'FFFFFF', rand: null, form: 'pille' });
  expect(mitSignet(farben, 'AVG', 'S4', null, null)).toEqual({ farbe: 'ae4a63', textfarbe: 'ffffff', rand: '111111', form: 'pille' });
  expect(mitSignet(farben, 'AVG', 'S5', null, null)).toEqual({ farbe: null, textfarbe: null, rand: null, form: null });
});

test('Listen und Tabellen zeigen die Angaben der Sammlung; eine Farbe aus dem Feed bleibt', async () => {
  const db = await importiereMinifeed();
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  // Im Minifeed hat Linie 1 (Verkehrsbetriebe A) eine Farbe, Linie 21 von Busbetrieb C keine.
  const { farben } = tabelle({
    'line-colors.csv': `${KOPF}\nc,21,x,,#123456,#ffffff,#abcdef,circle,,C,Busbetrieb C\na,1,x,,#000000,#ffffff,#abcdef,pill,,A,Verkehrsbetriebe A\n`,
  });
  const verzeichnis = oeffneVerzeichnis(ordner, db, () => {}, () => '2026-12-21', undefined, farben);
  const linien = verzeichnis.linien({ seite: 1, seitenGroesse: 60 }).linien;

  const ohneFeedfarbe = linien.find((l) => l.unternehmen === 'Busbetrieb C')!;
  expect(ohneFeedfarbe).toMatchObject({ farbe: '123456', rand: 'abcdef', form: 'kreis' });
  const mitFeedfarbe = linien.find((l) => l.name === '1')!;
  expect(mitFeedfarbe).toMatchObject({ farbe: 'e30613', rand: null, form: 'pille' });
  // Dieselbe Liniennummer eines anderen Unternehmens bleibt, wie sie ist.
  expect(linien.find((l) => l.name === '21' && l.unternehmen === 'Verkehrsbetriebe A')).toMatchObject({ farbe: '0069b9', form: null });

  const dienst = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });
  const t = dienst.tabelle(ohneFeedfarbe.vorlagen[0]!.id, { art: 'mo-fr' });
  if ('fehler' in t) throw new Error(t.fehler);
  expect(t.linie).toMatchObject({ farbe: '123456', form: 'kreis' });
  expect(t.linien.find((l) => l.name === '21')).toMatchObject({ farbe: '123456', rand: 'abcdef', form: 'kreis' });
});

test('Abruf: ohne Netz entsteht kein Ordner (der nächste Start versucht es wieder); geladene Dateien sind danach lesbar', async () => {
  const daten = mkdtempSync(join(tmpdir(), 'farben-'));
  const ohneNetz = (async () => { throw new Error('kein Netz'); }) as unknown as typeof fetch;
  expect(await ladeLinienfarben(daten, () => {}, ohneNetz)).toBe(0);
  expect(existsSync(join(daten, LINIENFARBEN_ORDNER))).toBe(false);

  // Eine Datei kommt an, die übrigen fehlen auf dem Server.
  const teils = (async (adresse: string) => adresse.endsWith('/line-colors.csv')
    ? new Response(`${KOPF}\nbrb,S4,x,,#a765a2,#ffffff,,pill,,10969,Bayerische Regiobahn\n`)
    : new Response('', { status: 404 })) as unknown as typeof fetch;
  expect(await ladeLinienfarben(daten, () => {}, teils)).toBe(1);
  expect(leseLinienfarben(daten, () => {})('Bayerische Regiobahn', 'S4')?.farbe).toBe('a765a2');
});
