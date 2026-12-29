import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { baueApp } from './api/app.js';
import { fuelleSeite, seitenAngaben } from './seite.js';
import type { VorlagenEintrag } from './vorlagen/verzeichnis.js';

const INDEX = '<!doctype html><html><head><meta charset="UTF-8" /><title>Digitales Kursbuch</title>\n<meta name="description" content="alt" /></head><body></body></html>';
const verzeichnis = {
  // „s2-h“ gilt für beide Richtungen: Die Rückrichtung entsteht aus ihr.
  eintrag: (id: string) => (id === 's1-h' || id === 's2-h' || id === 's2-h-gegen' ? ({ art: 'linie', linienName: 'S1', titel: 'A <b> → "B"', unternehmen: 'AVG' } as VorlagenEintrag) : undefined),
  // „alt“ hieß eine Tabelle, die heute „s1-h“ heißt.
  umgezogen: (id: string) => (id === 'alt' ? 's1-h' : null),
  uebersicht: () => ({ verkehrsmittel: [{ id: 'sbahn', name: 'S-Bahn', linien: 1 }], unternehmen: [], laender: [], gesamt: { familien: 0, strecken: 0 } }),
};

test('eine Tabelle nennt Linie und Strecke in Titel und Vorschau; Verwaltung, eigene und unbekannte Tabellen bleiben aus Suchmaschinen', () => {
  const html = (pfad: string) => fuelleSeite(INDEX, seitenAngaben(pfad, verzeichnis), new URL(pfad, 'https://beispiel.test'));
  const tabelle = html('/tabelle/s1-h');
  // Angaben aus den Daten stehen maskiert im HTML, und die Vorgaben der index.html sind ersetzt, nicht verdoppelt.
  expect(tabelle).toContain('<title>S1 A &lt;b&gt; → &quot;B&quot; – Fahrplan – Digitales Kursbuch</title>');
  expect(tabelle.match(/<title>/g)).toHaveLength(1);
  expect(tabelle.match(/name="description"/g)).toHaveLength(1);
  expect(tabelle).toContain('<meta property="og:url" content="https://beispiel.test/tabelle/s1-h" />');
  expect(tabelle).toContain('<meta property="og:image" content="https://beispiel.test/vorschau.png" />');
  expect(tabelle).toContain('content="index, follow"');
  for (const pfad of ['/admin/vorlagen', '/eigene/abc', '/tabelle/gibt-es-nicht']) expect(html(pfad)).toContain('content="noindex, nofollow"');
  // Die Seite eines Systems gibt es, auch mit Schrägstrich im Namen.
  expect(seitenAngaben('/s/S-Bahn%20Rheinland%20%2F%20Rhein-Ruhr', verzeichnis)).toMatchObject({ vorhanden: true, index: true, titel: 'S-Bahn Rheinland / Rhein-Ruhr – Linien und Fahrpläne – Digitales Kursbuch' });
  // Die Landwahl davor ändert die Seite nicht.
  expect(html('/l/de/v/sbahn')).toContain('<title>S-Bahn – Linien und Fahrpläne – Digitales Kursbuch</title>');
});

test('Abfahrtstafel: Die Vorschau nennt Station, Datum und Linien; die Adresse für Suchmaschinen trägt nur die Station', () => {
  const station = (ids: string[]) => (ids.join() === 'K,K2' ? { name: 'Knoten', linien: Array.from({ length: 14 }, (_, i) => `S${i + 1}`) } : null);
  const fuer = (abfrage: string) => seitenAngaben('/tafel', verzeichnis, { abfrage: new URLSearchParams(abfrage), station });
  const a = fuer('halte=K,K2&datum=2026-12-22&ansicht=belegung&ohne=2&ohne=B');
  expect(a.titel).toBe('Abfahrten Knoten am 22.12.2026 – Digitales Kursbuch');
  expect(a.beschreibung).toContain('Linien S1, S2, S3, S4, S5, S6, S7, S8, S9, S10, S11, S12 und weitere.');
  expect([a.vorhanden, a.index, a.abfrage]).toEqual([true, true, 'halte=K%2CK2']);
  expect(fuer('halte=gibt-es-nicht').vorhanden).toBe(false);
  expect(fuer('').vorhanden).toBe(false);
});

test('der Server liefert jede Seite der Oberfläche mit ihren Angaben aus, auch die Startseite; das Impressum kommt aus der Hinterlegung', async () => {
  const web = mkdtempSync(join(tmpdir(), 'kursbuch-web-'));
  writeFileSync(join(web, 'index.html'), INDEX);
  let impressum: string | null = null;
  const app = baueApp({ db: {} as never, verzeichnis: verzeichnis as never, dienst: {} as never, auskunft: {} as never, webOrdner: web, impressum: () => impressum });
  const kopf = { host: 'beispiel.test' };
  expect((await app.inject({ url: '/', headers: kopf })).body).toContain('<meta property="og:url" content="http://beispiel.test/" />');
  expect((await app.inject({ url: '/tabelle/s1-h?tage=sa', headers: kopf })).body).toContain('<link rel="canonical" href="http://beispiel.test/tabelle/s1-h" />');
  // Die frühere Adresse einer Rückrichtung führt zur Tabelle, die jetzt aus der Hinrichtung entsteht; die Tage bleiben.
  const alt = await app.inject({ url: '/tabelle/s2-r?tage=sa', headers: kopf });
  expect([alt.statusCode, alt.headers.location]).toEqual([301, '/tabelle/s2-h-gegen?tage=sa']);
  expect((await app.inject({ url: '/tabelle/s1-r', headers: kopf })).statusCode).toBe(404);
  // Ebenso die frühere Adresse einer umbenannten Tabelle.
  expect((await app.inject({ url: '/tabelle/alt?tage=sa', headers: kopf })).headers.location).toBe('/tabelle/s1-h?tage=sa');
  // Was es nicht gibt, zeigt die Oberfläche selbst – mit Status 404; HEAD antwortet wie GET.
  expect((await app.inject({ url: '/gibt-es-nicht', headers: kopf })).statusCode).toBe(404);
  expect((await app.inject({ url: '/favicon.ico', headers: kopf })).statusCode).toBe(404);
  expect((await app.inject({ url: '/tabelle/gibt-es-nicht', headers: kopf })).statusCode).toBe(404);
  expect((await app.inject({ url: '/admin/vorlagen', headers: kopf })).statusCode).toBe(200);
  expect((await app.inject({ method: 'HEAD', url: '/tabelle/s1-h', headers: kopf })).statusCode).toBe(200);
  // Seiten der Oberfläche führen Listen als wiederholte Parameter (abgewählte Steige der Abfahrtstafel); nur die API weist sie ab.
  expect((await app.inject({ url: '/tabelle/s1-h?ohne=2&ohne=B', headers: kopf })).statusCode).toBe(200);
  expect((await app.inject('/api/impressum?a=1&a=2')).statusCode).toBe(400);
  expect((await app.inject({ url: '/robots.txt', headers: kopf })).body).toContain('Sitemap: http://beispiel.test/sitemap.xml');
  expect((await app.inject({ url: '/sitemap.xml', headers: kopf })).body).toContain('<loc>http://beispiel.test/v/sbahn</loc>');

  expect((await app.inject('/api/impressum')).statusCode).toBe(404);
  impressum = 'Erika Mustermann\nMusterweg 1\nE-Mail: post@beispiel.test.';
  expect((await app.inject('/api/impressum')).json()).toEqual({ text: impressum });
  await app.close();
});
