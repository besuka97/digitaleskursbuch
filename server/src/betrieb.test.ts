import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { AdminImport, LinienSeite, Uebersicht } from '@kursbuch/shared';
import { FEEDLISTE_DATEI, uploadPfad } from './import/feedliste.js';
import { ADMIN_TEST_PASSWORT } from './testdaten/adminApp.js';
import { leererBetrieb, zweiterFeed } from './testdaten/betriebApp.js';
import { minifeedOrdner } from './testdaten/minifeed.js';

let betrieb: ReturnType<typeof leererBetrieb> | undefined;
afterEach(() => betrieb?.schliesse());

/** Ein Server ohne Fahrplandaten, wie nach dem ersten Start mit Verwaltung; angemeldet. */
async function leererServer() {
  betrieb = leererBetrieb();
  const { daten } = betrieb;
  const { app } = betrieb;
  const r = await app.inject({ method: 'POST', url: '/api/admin/anmeldung', payload: { passwort: ADMIN_TEST_PASSWORT } });
  const cookie = String(r.headers['set-cookie']).split(';')[0]!;
  const zustand = async () => (await app.inject({ url: '/api/admin/import', headers: { cookie } })).json() as AdminImport;
  const setzeFeeds = (feeds: object[]) => app.inject({ method: 'PUT', url: '/api/admin/import/feeds', headers: { cookie }, payload: { feeds } });
  const starte = (payload: object = {}) => app.inject({ method: 'POST', url: '/api/admin/import/start', headers: { cookie }, payload });
  const warte = async () => {
    for (let i = 0; i < 500; i++) {
      const z = await zustand();
      if (z.auftrag && !z.auftrag.laeuft) return z;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error('Der Import endet nicht.');
  };
  const uebersicht = async () => (await app.inject('/api/uebersicht')).json() as Uebersicht;
  return { app, daten, cookie, zustand, setzeFeeds, starte, warte, uebersicht };
}

test('Import aus der Verwaltung: Der laufende Server zeigt danach die neuen Linien, die Unternehmen tragen das Land ihres Feeds', async () => {
  const s = await leererServer();
  expect((await s.uebersicht()).unternehmen).toEqual([]);
  // Feeds, wie sie ein Import von der Kommandozeile hinterlassen hat: Ordner auf dem Server.
  writeFileSync(
    join(s.daten, FEEDLISTE_DATEI),
    JSON.stringify([{ kennung: 'de-mini', quelle: minifeedOrdner }, { kennung: 'x-mini', quelle: zweiterFeed(), land: 'fr' }]),
  );

  expect((await s.starte()).statusCode).toBe(202);
  // Ein zweiter Import zugleich wird abgelehnt.
  expect((await s.starte()).statusCode).toBe(409);
  const z = await s.warte();
  expect(z.auftrag!.fehler).toBeNull();
  // Das Land kommt aus der Angabe, sonst aus der Kennung.
  expect(z.geladen.map((f) => [f.kennung, f.land])).toEqual([['de-mini', 'de'], ['x-mini', 'fr']]);

  const u = await s.uebersicht();
  expect(u.unternehmen.find((x) => x.name === 'Verkehrsbetriebe A')?.land).toBe('de');
  expect(u.unternehmen.find((x) => x.name === 'Régie A')?.land).toBe('fr');
  // Das Land ist die oberste Stufe: Zahlen und Linienliste lassen sich auf eines beschränken.
  expect(u.laender.map((l) => l.land)).toEqual(['de', 'fr']);
  const fr = (await s.app.inject('/api/uebersicht?land=fr')).json() as Uebersicht;
  expect(fr.unternehmen.map((x) => x.land)).toEqual(fr.unternehmen.map(() => 'fr'));
  expect(fr.laender).toEqual(u.laender);
  const anzahl = (x: Uebersicht) => x.verkehrsmittel.reduce((n, v) => n + v.linien, 0);
  expect(anzahl(fr)).toBe(u.laender[1]!.linien);
  expect(anzahl(fr)).toBeLessThan(anzahl(u));
  const linienFr = (await s.app.inject('/api/linien?land=fr')).json() as LinienSeite;
  expect(linienFr.gesamt).toBe(anzahl(fr));
  expect(linienFr.linien.every((l) => fr.unternehmen.some((x) => x.name === l.unternehmen))).toBe(true);
  expect((await s.app.inject('/api/linien?land=Frankreich')).statusCode).toBe(400);
  // Tabellen der neuen Daten lassen sich rechnen: Der Tabellendienst arbeitet mit der neuen Datenbank.
  const linien = (await s.app.inject('/api/linien')).json() as LinienSeite;
  expect(linien.linien.length).toBeGreaterThan(0);
  expect((await s.app.inject(`/api/tabelle/${encodeURIComponent(linien.linien[0]!.vorlagen[0]!.id)}`)).statusCode).toBe(200);
});

test('ein fehlgeschlagener Import lässt die bisherigen Daten in Betrieb und nennt den Grund', async () => {
  const s = await leererServer();
  writeFileSync(join(s.daten, FEEDLISTE_DATEI), JSON.stringify([{ kennung: 'de-mini', quelle: minifeedOrdner }]));
  await s.starte();
  await s.warte();
  const vorher = await s.uebersicht();

  writeFileSync(join(s.daten, FEEDLISTE_DATEI), JSON.stringify([{ kennung: 'de-mini', quelle: join(s.daten, 'gibt-es-nicht') }]));
  await s.starte();
  const z = await s.warte();
  expect(z.auftrag!.fehler).toMatch(/nicht gefunden/i);
  expect(await s.uebersicht()).toEqual(vorher);
});

test('Neuberechnung ohne Einlesen: braucht geladene Daten, kommt ohne die Feeds aus und lässt die Linien in Betrieb', async () => {
  const s = await leererServer();
  expect((await s.starte({ ohneEinlesen: true })).statusCode).toBe(400);

  writeFileSync(join(s.daten, FEEDLISTE_DATEI), JSON.stringify([{ kennung: 'de-mini', quelle: minifeedOrdner }]));
  await s.starte();
  const importiert = await s.warte();
  const vorher = await s.uebersicht();

  // Die Quelle ist inzwischen nicht mehr erreichbar: Die Neuberechnung liest sie nicht.
  writeFileSync(join(s.daten, FEEDLISTE_DATEI), JSON.stringify([{ kennung: 'de-mini', quelle: join(s.daten, 'gibt-es-nicht') }]));
  expect((await s.starte({ ohneEinlesen: true })).statusCode).toBe(202);
  const z = await s.warte();
  expect(z.auftrag!.fehler).toBeNull();
  expect(z.auftrag!.gestartetAm >= importiert.auftrag!.beendetAm!).toBe(true);
  expect(z.geladen).toEqual(importiert.geladen);
  expect(await s.uebersicht()).toEqual(vorher);
  const linien = (await s.app.inject('/api/linien')).json() as LinienSeite;
  expect((await s.app.inject(`/api/tabelle/${encodeURIComponent(linien.linien[0]!.vorlagen[0]!.id)}`)).statusCode).toBe(200);
});

test('Feed-Liste: neue Quellen nur als Adresse oder hochgeladene Datei, nicht als Pfad auf dem Server', async () => {
  const s = await leererServer();
  expect((await s.setzeFeeds([{ kennung: 'boese', quelle: '/etc', land: '' }])).statusCode).toBe(400);
  expect((await s.setzeFeeds([{ kennung: 'de-a', quelle: 'https://example.org/a.zip', land: 'de' }, { kennung: 'de-a', quelle: 'https://example.org/b.zip', land: 'de' }])).statusCode).toBe(400);
  expect((await s.zustand()).feeds).toEqual([]);

  // Hochladen legt die Datei unter der Kennung ab; erst dann gilt sie als Quelle.
  const ziel = uploadPfad(s.daten, 'de-hoch');
  expect((await s.setzeFeeds([{ kennung: 'de-hoch', quelle: ziel, land: 'de' }])).statusCode).toBe(400);
  const keinZip = await s.app.inject({ method: 'POST', url: '/api/admin/import/upload/de-hoch', headers: { cookie: s.cookie, 'content-type': 'application/zip' }, payload: Buffer.from('kein Archiv') });
  expect(keinZip.statusCode).toBe(400);
  expect(existsSync(ziel)).toBe(false);
  const hoch = await s.app.inject({ method: 'POST', url: '/api/admin/import/upload/de-hoch', headers: { cookie: s.cookie, 'content-type': 'application/zip' }, payload: Buffer.from('PK\u0003\u0004rest') });
  expect(hoch.json()).toMatchObject({ quelle: ziel });

  const ok = await s.setzeFeeds([{ kennung: 'de-hoch', quelle: ziel, land: 'de' }, { kennung: 'at-wien', quelle: 'https://benutzer:geheim@example.org/wien.zip', land: '' }]);
  expect(ok.statusCode).toBe(200);
  // Zugangsdaten bleiben auf dem Server; das Land kommt ohne Angabe aus der Kennung.
  expect((await s.zustand()).feeds).toEqual([
    { kennung: 'de-hoch', quelle: ziel, land: 'de' },
    // Der Feed mit Adresse ist noch nicht heruntergeladen; beim hochgeladenen gibt es nichts zu holen.
    { kennung: 'at-wien', quelle: 'https://example.org/wien.zip', land: 'at', heruntergeladenAm: null },
  ]);
  // Unverändert zurückgeschickt, behält der Eintrag seine Zugangsdaten.
  await s.setzeFeeds([{ kennung: 'at-wien', quelle: 'https://example.org/wien.zip', land: 'at' }]);
  expect(readFileSync(join(s.daten, FEEDLISTE_DATEI), 'utf8')).toContain('benutzer:geheim@');
});
