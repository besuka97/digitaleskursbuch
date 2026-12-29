import { beforeAll, expect, test } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { LinieKurz } from '@kursbuch/shared';
import { importiereMinifeed, tmpOrdner } from '../testdaten/minifeed.js';
import { erstelleTabellenDienst } from '../tabelle/tabelleBauen.js';
import { erzeugeVorlagen } from '../vorlagen/generator.js';
import { oeffneVerzeichnis } from '../vorlagen/verzeichnis.js';
import { baueApp } from './app.js';

let app: FastifyInstance;
let id1h: string;

beforeAll(async () => {
  const db = await importiereMinifeed();
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  const verzeichnis = oeffneVerzeichnis(ordner, db, () => {});
  const dienst = erstelleTabellenDienst({ db, verzeichnis, feiertagsGebiet: 'DE', heute: () => '2026-12-21', protokoll: () => {} });
  app = baueApp({ db, verzeichnis, dienst });
  id1h = verzeichnis.linien({ verkehrsmittel: 'tram', seite: 1, seitenGroesse: 9 }).linien[0].vorlagen[0].id;
});

test('Tabelle über die API, Standard ist Mo–Fr', async () => {
  const r = await app.inject(`/api/tabelle/${id1h}`);
  expect(r.statusCode).toBe(200);
  expect(r.json().tage.auswahl).toBe('mo-fr');
  expect(r.json().spalten).toHaveLength(5);
});

test('Tabellendefinition zu einer Seitenadresse: die abgelegte Vorlage, gleich mit welchen Tagen die Adresse kommt', async () => {
  const r = await app.inject(`/json/tabelle/${id1h}?tage=laufend:2026-12-23T07:30`);
  expect(r.statusCode).toBe(200);
  expect(r.json().vorlage.timetable).toMatchObject({ id: id1h, routeSections: expect.any(Array) });
  expect((await app.inject('/json/tabelle/nix')).statusCode).toBe(404);
});

test('Fehlerfälle', async () => {
  expect((await app.inject(`/api/tabelle/${id1h}?tage=montag`)).statusCode).toBe(400);
  expect((await app.inject('/api/tabelle/nix')).statusCode).toBe(404);
  expect((await app.inject(`/api/tabelle/${id1h}?tage=g:00000000`)).statusCode).toBe(404);
  expect((await app.inject('/api/tagesgruppen/nix')).statusCode).toBe(404);
  expect((await app.inject('/api/gibtsnicht')).statusCode).toBe(404);
  // doppelt angegebene Parameter kommen als Liste an
  expect((await app.inject(`/api/tabelle/${id1h}?tage=sa&tage=so`)).statusCode).toBe(400);
  expect((await app.inject('/api/linien?suche=a&suche=b')).statusCode).toBe(400);
});

test('Linien nach Verkehrsmittel und Suche', async () => {
  expect((await app.inject('/api/linien?verkehrsmittel=bus')).json().linien.map((l: LinieKurz) => l.name)).toEqual(['21', '21']);
  expect((await app.inject('/api/linien?suche=1')).json().linien[0].name).toBe('1');
  expect((await app.inject('/api/linien?verkehrsmittel=quatsch')).statusCode).toBe(400);
});

test('Übersicht nennt Feed und Verkehrsmittel', async () => {
  const u = (await app.inject('/api/uebersicht')).json();
  expect(u.feed).toMatchObject({ von: '2026-12-21', bis: '2027-01-03', herausgeber: 'Testverbund' });
  expect(u.verkehrsmittel.map((v: { id: string }) => v.id)).toEqual(['tram', 'bus']);
});
