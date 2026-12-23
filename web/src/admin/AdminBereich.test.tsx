// @vitest-environment jsdom
import { afterEach, beforeAll, expect, test } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { FastifyInstance } from 'fastify';
import { ADMIN_TEST_PASSWORT, bereiteAdminAppVor, type AdminAppOptionen } from '../../../server/src/testdaten/adminApp';
import { meldeAn, oeffne, passwortfeld } from './testhilfe';

const STUNDE = 3_600_000;

let neueApp: (o?: AdminAppOptionen) => FastifyInstance;

beforeAll(async () => {
  neueApp = await bereiteAdminAppVor();
});

afterEach(cleanup);

const abmeldeKnopf = () => screen.findByRole('button', { name: /abmelden/i });

test('falsches Passwort wird gemeldet, das richtige öffnet die Verwaltung', async () => {
  const nutzer = oeffne(neueApp());
  await meldeAn(nutzer, 'falsch');
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /abmelden/i })).toBeNull();

  await nutzer.clear(await passwortfeld());
  await meldeAn(nutzer, ADMIN_TEST_PASSWORT);
  expect(await abmeldeKnopf()).toBeTruthy();
  // Die Zustandsseite hat ihre Daten vom Server bekommen.
  expect((await screen.findAllByRole('heading', { level: 2 })).length).toBeGreaterThan(0);
  expect(screen.queryByLabelText(/passwort/i)).toBeNull();
});

test('Abmelden beendet die Sitzung auch auf dem Server', async () => {
  const app = neueApp();
  const nutzer = oeffne(app);
  await meldeAn(nutzer, ADMIN_TEST_PASSWORT);
  await nutzer.click(await abmeldeKnopf());
  expect(await passwortfeld()).toBeTruthy();
  expect((await fetch('/api/admin/zustand')).status).toBe(401);
});

test('abgelaufene Sitzung führt zur Anmeldung und danach zurück auf die Seite', async () => {
  let zeit = 0;
  const nutzer = oeffne(neueApp({ jetzt: () => zeit }));
  await meldeAn(nutzer, ADMIN_TEST_PASSWORT);
  await abmeldeKnopf();

  zeit += 13 * STUNDE;
  await nutzer.click(await screen.findByRole('button', { name: /aktualisieren/i }));
  await meldeAn(nutzer, ADMIN_TEST_PASSWORT);
  expect(await abmeldeKnopf()).toBeTruthy();
  expect((await screen.findAllByRole('heading', { level: 2 })).length).toBeGreaterThan(0);
});

test('ohne ADMIN_PASSWORT gibt es keine Anmeldung', async () => {
  const app = neueApp({ ohnePasswort: true });
  oeffne(app);
  // Erst wenn die Seite ihren Hinweis zeigt, ist die Abfrage der Sitzung durch.
  expect(await screen.findByText('ADMIN_PASSWORT')).toBeTruthy();
  expect(screen.queryByLabelText(/passwort/i)).toBeNull();
  expect(screen.queryByRole('button', { name: /abmelden/i })).toBeNull();
});
