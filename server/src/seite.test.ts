import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { baueApp } from './api/app.js';
import { fuelleSeite, seitenAngaben } from './seite.js';
import type { VorlagenEintrag } from './vorlagen/verzeichnis.js';

const INDEX = '<!doctype html><html><head><meta charset="UTF-8" /><title>Digitales Kursbuch</title>\n<meta name="description" content="alt" /></head><body></body></html>';
const verzeichnis = {
  eintrag: (id: string) => (id === 's1-h' ? ({ art: 'linie', linienName: 'S1', titel: 'A <b> → "B"', unternehmen: 'AVG' } as VorlagenEintrag) : undefined),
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
  // Die Landwahl davor ändert die Seite nicht.
  expect(html('/l/de/v/sbahn')).toContain('<title>S-Bahn – Linien und Fahrpläne – Digitales Kursbuch</title>');
});

test('der Server liefert jede Seite der Oberfläche mit ihren Angaben aus, auch die Startseite; das Impressum kommt aus der Hinterlegung', async () => {
  const web = mkdtempSync(join(tmpdir(), 'kursbuch-web-'));
  writeFileSync(join(web, 'index.html'), INDEX);
  let impressum: string | null = null;
  const app = baueApp({ db: {} as never, verzeichnis: verzeichnis as never, dienst: {} as never, auskunft: {} as never, webOrdner: web, impressum: () => impressum });
  const kopf = { host: 'beispiel.test' };
  expect((await app.inject({ url: '/', headers: kopf })).body).toContain('<meta property="og:url" content="http://beispiel.test/" />');
  expect((await app.inject({ url: '/tabelle/s1-h?tage=sa', headers: kopf })).body).toContain('<link rel="canonical" href="http://beispiel.test/tabelle/s1-h" />');
  // Seiten der Oberfläche führen Listen als wiederholte Parameter (abgewählte Steige der Abfahrtstafel); nur die API weist sie ab.
  expect((await app.inject({ url: '/tafel?halte=x&ohne=2&ohne=B', headers: kopf })).statusCode).toBe(200);
  expect((await app.inject('/api/impressum?a=1&a=2')).statusCode).toBe(400);
  expect((await app.inject({ url: '/robots.txt', headers: kopf })).body).toContain('Sitemap: http://beispiel.test/sitemap.xml');
  expect((await app.inject({ url: '/sitemap.xml', headers: kopf })).body).toContain('<loc>http://beispiel.test/v/sbahn</loc>');

  expect((await app.inject('/api/impressum')).statusCode).toBe(404);
  impressum = 'Erika Mustermann\nMusterweg 1';
  expect((await app.inject('/api/impressum')).json()).toEqual({ text: impressum });
  await app.close();
});
