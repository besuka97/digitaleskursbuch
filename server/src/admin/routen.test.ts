import { beforeAll, expect, test } from 'vitest';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { ADMIN_TEST_PASSWORT as PASSWORT, bereiteAdminAppVor, type AdminAppOptionen } from '../testdaten/adminApp.js';

let neueApp: (o?: AdminAppOptionen) => FastifyInstance;

beforeAll(async () => {
  neueApp = await bereiteAdminAppVor();
});

const anmeldung = (app: FastifyInstance, passwort: unknown, mehr: Partial<InjectOptions> = {}) =>
  app.inject({ method: 'POST', url: '/api/admin/anmeldung', payload: { passwort } as object, ...mehr });

const abmeldung = (app: FastifyInstance, cookie?: string) =>
  app.inject({ method: 'POST', url: '/api/admin/abmeldung', headers: cookie ? { cookie } : {} });

/** Meldet an und liefert den Cookie-Kopf für folgende Anfragen. */
async function anmelden(app: FastifyInstance): Promise<string> {
  const r = await anmeldung(app, PASSWORT);
  expect(r.statusCode).toBe(204);
  return String(r.headers['set-cookie']).split(';')[0]!;
}

test('ohne ADMIN_PASSWORT gibt es die Verwaltung nicht', async () => {
  const app = neueApp({ ohnePasswort: true });
  expect((await app.inject('/api/admin/sitzung')).json()).toEqual({ eingerichtet: false, angemeldet: false });
  expect((await app.inject({ method: 'HEAD', url: '/api/admin/sitzung' })).statusCode).toBe(200);
  expect((await anmeldung(app, PASSWORT)).statusCode).toBe(404);
  expect((await abmeldung(app)).statusCode).toBe(404);
  expect((await app.inject('/api/admin/zustand')).statusCode).toBe(404);
});

test('Anmeldung, geschützte Route, Abmeldung', async () => {
  const app = neueApp();
  const falsch = await anmeldung(app, 'falsch');
  expect(falsch.statusCode).toBe(401);
  expect(falsch.headers['set-cookie']).toBeUndefined();
  expect((await abmeldung(app)).statusCode).toBe(401);

  const richtig = await anmeldung(app, PASSWORT);
  expect(richtig.statusCode).toBe(204);
  const gesetzt = String(richtig.headers['set-cookie']);
  expect(gesetzt).toContain('HttpOnly');
  expect(gesetzt).toContain('SameSite=Strict');
  expect(gesetzt).toContain('Path=/');
  expect(gesetzt).not.toContain('Secure');

  const cookie = gesetzt.split(';')[0]!;
  const sitzung = await app.inject({ url: '/api/admin/sitzung', headers: { cookie } });
  expect(sitzung.json()).toEqual({ eingerichtet: true, angemeldet: true });
  const ab = await abmeldung(app, cookie);
  expect(ab.statusCode).toBe(204);
  expect(String(ab.headers['set-cookie'])).toMatch(/^kursbuch_admin=;/);
  expect((await abmeldung(app, cookie)).statusCode).toBe(401);
});

test('ungültige Anmeldungen werden abgewiesen', async () => {
  const app = neueApp();
  const ohneKoerper = await app.inject({ method: 'POST', url: '/api/admin/anmeldung' });
  expect(ohneKoerper.statusCode).toBe(400);
  expect(ohneKoerper.json().meldung).toEqual(expect.any(String));
  for (const passwort of [5, '', undefined, 5, '']) expect((await anmeldung(app, passwort)).statusCode).toBe(400);
  await anmelden(app);
  expect((await abmeldung(app, 'kursbuch_admin=unsinn')).statusCode).toBe(401);
});

test('abgelaufene Sitzung', async () => {
  let zeit = 1_000_000;
  const app = neueApp({ jetzt: () => zeit });
  const cookie = await anmelden(app);
  zeit += 12 * 60 * 60_000 + 1;
  expect((await abmeldung(app, cookie)).statusCode).toBe(401);
});

test('schreibende Anfrage von fremder Seite', async () => {
  const app = neueApp();
  const host = 'kursbuch.test:8080';
  for (const origin of ['https://boese.example', 'http://kursbuch.test:9999', 'null']) {
    expect((await anmeldung(app, PASSWORT, { headers: { host, origin } })).statusCode).toBe(403);
  }
  expect((await anmeldung(app, PASSWORT, { headers: { host, origin: `http://${host}` } })).statusCode).toBe(204);
});

test('Secure nur bei HTTPS', async () => {
  const app = neueApp({ proxyVertrauen: true });
  const r = await anmeldung(app, PASSWORT, { headers: { 'x-forwarded-proto': 'https' } });
  expect(String(r.headers['set-cookie'])).toContain('Secure');
});

test('Admin-Antworten werden nicht zwischengespeichert', async () => {
  const app = neueApp();
  expect((await app.inject('/api/admin/sitzung')).headers['cache-control']).toBe('no-store');
  expect((await anmeldung(app, 'falsch')).headers['cache-control']).toBe('no-store');
  expect((await app.inject('/api/uebersicht')).headers['cache-control']).toBe('no-cache');
});

test('Zustand nur für Angemeldete', async () => {
  const app = neueApp();
  expect((await app.inject('/api/admin/zustand')).statusCode).toBe(401);
  const r = await app.inject({ url: '/api/admin/zustand', headers: { cookie: await anmelden(app) } });
  expect(r.statusCode).toBe(200);
  expect(r.json().vorlagen.linien).toBeGreaterThan(0);
  expect(r.json().https).toBe(false);
});

test('übergroße Anmeldung wird abgewiesen, bevor das Passwort geprüft wird', async () => {
  const app = neueApp();
  expect((await anmeldung(app, 'x'.repeat(5000))).statusCode).toBe(413);
});

test('ohne Sitzung ist außer Sitzung und Anmeldung nichts erreichbar', async () => {
  const app = neueApp();
  const geschuetzt = [
    { method: 'GET', url: '/api/admin/zustand' },
    { method: 'HEAD', url: '/api/admin/zustand' },
    { method: 'POST', url: '/api/admin/abmeldung' },
    { method: 'GET', url: '/api/admin/vorlagen' },
    { method: 'HEAD', url: '/api/admin/vorlagen' },
    { method: 'POST', url: '/api/admin/vorlagen/ausblenden' },
    { method: 'POST', url: '/api/admin/vorlagen/einblenden' },
    { method: 'POST', url: '/api/admin/vorlagen/erzeugen' },
    { method: 'POST', url: '/api/admin/vorlagen/einstellungen' },
    { method: 'GET', url: '/api/admin/vorlagen/irgendeine' },
    { method: 'PUT', url: '/api/admin/vorlagen/irgendeine' },
    { method: 'POST', url: '/api/admin/vorlagen' },
  ] as const;
  for (const anfrage of geschuetzt) expect((await app.inject(anfrage)).statusCode).toBe(401);
  expect((await app.inject('/api/admin/sitzung')).statusCode).toBe(200);
  expect((await app.inject({ method: 'HEAD', url: '/api/admin/sitzung' })).statusCode).toBe(200);
  await anmelden(app);
});

test('überlastete Anmeldung', async () => {
  const offen: (() => void)[] = [];
  let blockiert = true;
  const warte = () => (blockiert ? new Promise<void>((fertig) => offen.push(fertig)) : Promise.resolve());
  const app = neueApp({ jetzt: () => 0, warte });
  // Die erste Prüfung wartet nicht; alle folgenden stehen an, solange `warte` blockiert.
  await anmelden(app);

  const anfragen = Array.from({ length: 22 }, () => anmeldung(app, PASSWORT).then((r) => r));
  const abgewiesen = await Promise.race(anfragen);
  expect(abgewiesen.statusCode).toBe(429);
  expect(abgewiesen.json()).toEqual({ meldung: expect.any(String) });

  blockiert = false;
  offen.forEach((fertig) => fertig());
  const stati = (await Promise.all(anfragen)).map((r) => r.statusCode);
  expect(stati.filter((s) => s === 204)).toHaveLength(21);
});

test('ADMIN_OFFEN: vom eigenen Rechner ohne Anmeldung in der Verwaltung, von anderswo nur mit Sitzung', async () => {
  const app = neueApp({ offenFuerLokal: true });
  const fremd = '192.168.1.20';
  // Vom eigenen Rechner: ohne Cookie angemeldet, auch geschützte Routen antworten.
  expect((await app.inject({ url: '/api/admin/sitzung', remoteAddress: '127.0.0.1' })).json()).toEqual({ eingerichtet: true, angemeldet: true });
  expect((await app.inject({ url: '/api/admin/zustand', remoteAddress: '::1' })).statusCode).toBe(200);
  // Von einem anderen Rechner bleibt alles wie ohne die Einstellung.
  expect((await app.inject({ url: '/api/admin/sitzung', remoteAddress: fremd })).json()).toEqual({ eingerichtet: true, angemeldet: false });
  expect((await app.inject({ url: '/api/admin/zustand', remoteAddress: fremd })).statusCode).toBe(401);
  // Ein Kopf, der eine lokale Herkunft behauptet, zählt nicht.
  expect((await app.inject({ url: '/api/admin/zustand', remoteAddress: fremd, headers: { 'x-forwarded-for': '127.0.0.1' } })).statusCode).toBe(401);
  const cookie = await anmelden(app);
  expect((await app.inject({ url: '/api/admin/zustand', remoteAddress: fremd, headers: { cookie } })).statusCode).toBe(200);

  // Ohne die Einstellung braucht auch der eigene Rechner eine Sitzung.
  expect((await neueApp().inject({ url: '/api/admin/zustand', remoteAddress: '127.0.0.1' })).statusCode).toBe(401);
});
