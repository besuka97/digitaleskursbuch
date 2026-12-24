import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { Uebersicht } from '@kursbuch/shared';
import { ADMIN_TEST_PASSWORT } from '../testdaten/adminApp.js';
import { leererBetrieb } from '../testdaten/betriebApp.js';
import { minifeedOrdner } from '../testdaten/minifeed.js';
import { AnstossFehler, stosseImportAn } from './anstossen.js';
import { FEEDLISTE_DATEI } from './feedliste.js';

let betrieb: ReturnType<typeof leererBetrieb> | undefined;
afterEach(() => betrieb?.schliesse());

/** Der Befehl spricht mit dem Server wie über das Netz; hier nimmt die Anwendung die Anfragen direkt an. */
function server() {
  betrieb = leererBetrieb();
  const { app, daten } = betrieb;
  /** Läuft vor dem Start des Imports: Hier kommt im Test jemand anderes dem Befehl zuvor. */
  let vorStart: ((cookie: string) => Promise<unknown>) | undefined;
  const hole = (async (ziel: string | URL | Request, init: RequestInit = {}) => {
    if (String(ziel).endsWith('/import/start') && vorStart) {
      const zuvor = vorStart;
      vorStart = undefined;
      await zuvor((init.headers as Record<string, string>).cookie!);
    }
    const antwort = await app.inject({ method: (init.method ?? 'GET') as 'GET' | 'POST', url: new URL(String(ziel)).pathname, headers: init.headers as Record<string, string>, payload: init.body as string | undefined });
    const kopf = new Headers();
    for (const zeile of [antwort.headers['set-cookie'] ?? []].flat()) kopf.append('set-cookie', zeile);
    return new Response(antwort.statusCode === 204 ? null : antwort.body, { status: antwort.statusCode, headers: kopf });
  }) as typeof fetch;
  const zeilen: string[] = [];
  const stosse = (o: { passwort?: string; warten?: boolean } = {}) =>
    stosseImportAn({ adresse: 'http://kursbuch.test', passwort: o.passwort ?? ADMIN_TEST_PASSWORT, import: { vorlagen: 'fehlende', nurLinien: true }, warten: o.warten ?? true, melde: (t) => zeilen.push(t), abstandMs: 10, hole });
  return { app, daten, stosse, zeilen, zuvor: (f: NonNullable<typeof vorStart>) => (vorStart = f) };
}
const code = (fehler: unknown) => (fehler instanceof AnstossFehler ? fehler.code : fehler);

test('der Befehl lädt die Feeds der Liste am laufenden Server neu und kehrt erst zurück, wenn die neuen Daten in Betrieb sind', async () => {
  const s = server();
  writeFileSync(join(s.daten, FEEDLISTE_DATEI), JSON.stringify([{ kennung: 'de-mini', quelle: minifeedOrdner }]));
  await s.stosse();
  const u = (await s.app.inject('/api/uebersicht')).json() as Uebersicht;
  expect(u.unternehmen.length).toBeGreaterThan(0);
  // Der Fortschritt des Imports kommt beim Aufrufer an, und die Sitzung ist danach beendet.
  expect(s.zeilen.length).toBeGreaterThan(2);
});

test('falsches Passwort, ein schon laufender Import und ein fehlgeschlagener Import enden je mit eigenem Rückgabewert', async () => {
  const s = server();
  await expect(s.stosse({ passwort: 'falsch-falsch-falsch' }).catch(code)).resolves.toBe(2);

  writeFileSync(join(s.daten, FEEDLISTE_DATEI), JSON.stringify([{ kennung: 'de-mini', quelle: minifeedOrdner }]));
  // Jemand startet den Import in der Verwaltung, unmittelbar bevor es der Befehl tut.
  s.zuvor((cookie) => s.app.inject({ method: 'POST', url: '/api/admin/import/start', headers: { cookie }, payload: {} }));
  await expect(s.stosse().catch(code)).resolves.toBe(3);
  await expect.poll(async () => ((await s.app.inject('/api/uebersicht')).json() as Uebersicht).unternehmen.length).toBeGreaterThan(0);

  // Ein Feed, den es nicht gibt: Der Import scheitert, die bisherigen Daten bleiben.
  writeFileSync(join(s.daten, FEEDLISTE_DATEI), JSON.stringify([{ kennung: 'de-mini', quelle: join(s.daten, 'gibt-es-nicht.zip') }]));
  await expect(s.stosse().catch(code)).resolves.toBe(1);
  expect(((await s.app.inject('/api/uebersicht')).json() as Uebersicht).unternehmen.length).toBeGreaterThan(0);
});
