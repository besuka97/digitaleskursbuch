// @vitest-environment jsdom
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { AdminImport, LinienSeite } from '@kursbuch/shared';
import { FEEDLISTE_DATEI } from '../../../server/src/import/feedliste';
import { ADMIN_TEST_PASSWORT } from '../../../server/src/testdaten/adminApp';
import { leererBetrieb, zweiterFeed } from '../../../server/src/testdaten/betriebApp';
import { minifeedOrdner } from '../../../server/src/testdaten/minifeed';
import { verbinde } from '../admin/testhilfe';
import { App } from '../App';
import { gemerktesLand, merkeLand, startLand } from '../land';

let betrieb: ReturnType<typeof leererBetrieb> | undefined;
afterEach(() => {
  cleanup();
  betrieb?.schliesse();
});

const lang = { timeout: 8000 };

/** Ein Server mit demselben kleinen Feed für zwei Länder. */
async function zweiLaender() {
  betrieb = leererBetrieb();
  const { app, daten } = betrieb;
  globalThis.IntersectionObserver ??= class { observe() {} disconnect() {} unobserve() {} takeRecords() { return []; } } as unknown as typeof IntersectionObserver;
  writeFileSync(join(daten, FEEDLISTE_DATEI), JSON.stringify([{ kennung: 'de-mini', quelle: minifeedOrdner }, { kennung: 'fr-mini', quelle: zweiterFeed() }]));
  const r = await app.inject({ method: 'POST', url: '/api/admin/anmeldung', payload: { passwort: ADMIN_TEST_PASSWORT } });
  const cookie = String(r.headers['set-cookie']).split(';')[0]!;
  await app.inject({ method: 'POST', url: '/api/admin/import/start', headers: { cookie }, payload: {} });
  await waitFor(async () => {
    const z = (await app.inject({ url: '/api/admin/import', headers: { cookie } })).json() as AdminImport;
    expect(z.auftrag?.laeuft).toBe(false);
  }, lang);
  return app;
}

const hrefs = () => screen.getAllByRole('link').map((a) => a.getAttribute('href') ?? '');

const landwahl = () => screen.findByRole('combobox', { name: 'Land' }, lang);
/** Links der Startseite, die in ein Land führen. */
const landLinks = () => hrefs().filter((h) => h.includes('/u/'));
const app = () => (
  <MemoryRouter initialEntries={['/']}>
    <App />
  </MemoryRouter>
);

test('gewähltes Land bleibt für die Startseite gemerkt; ein Link mit Land ändert die Wahl nicht', async () => {
  localStorage.clear();
  const server = await zweiLaender();
  verbinde(server);
  const nutzer = userEvent.setup();
  const erste = render(app());
  await nutzer.selectOptions(await landwahl(), 'fr');
  await waitFor(() => {
    expect(landLinks().length).toBeGreaterThan(0);
    expect(landLinks().every((h) => h.startsWith('/l/fr/'))).toBe(true);
  }, lang);
  erste.unmount();

  const zweite = render(app());
  await waitFor(() => expect(landLinks().some((h) => h.startsWith('/l/fr/'))).toBe(true), lang);
  expect(landLinks().some((h) => h.startsWith('/l/de/'))).toBe(false);
  zweite.unmount();

  render(
    <MemoryRouter initialEntries={['/l/de']}>
      <App />
    </MemoryRouter>,
  );
  await waitFor(() => expect(landLinks().some((h) => h.startsWith('/l/de/'))).toBe(true), lang);
  expect(((await landwahl()) as HTMLSelectElement).value).toBe('de');
  expect(localStorage.getItem('kursbuch.land')).toBe('fr');
  cleanup();

  // Auch Listen ohne Land in der Adresse (so verlinkt jede Fahrplantabelle) zeigen das gemerkte Land.
  const inFrankreich = (await server.inject('/api/linien?land=fr')).json() as LinienSeite;
  const vm = inFrankreich.linien[0]!.verkehrsmittel;
  const erwartet = ((await server.inject(`/api/linien?land=fr&verkehrsmittel=${vm}`)).json() as LinienSeite).gesamt;
  expect(erwartet).toBeLessThan(((await server.inject(`/api/linien?verkehrsmittel=${vm}`)).json() as LinienSeite).gesamt); // sonst prüfte der Test nichts
  render(
    <MemoryRouter initialEntries={[`/v/${vm}`]}>
      <App />
    </MemoryRouter>,
  );
  await waitFor(() => expect(hrefs().filter((h) => h.startsWith('/tabelle/'))).toHaveLength(erwartet), lang);
  expect(((await landwahl()) as HTMLSelectElement).value).toBe('fr');
});

test('ein gemerktes Land, das es nicht mehr gibt, und ein gesperrter Speicher führen zur Vorgabe', () => {
  const laender = [
    { land: 'de', linien: 4 },
    { land: 'fr', linien: 9 },
  ];
  expect(startLand(laender, 'jp', ['fr-FR'])).toBe('fr');
  expect(startLand(laender, null, ['en-US'])).toBe('fr'); // meiste Linien
  expect(startLand(laender, null, ['de'])).toBe('de');
  expect(startLand([{ land: 'de', linien: 4 }], 'fr', [])).toBeUndefined();
  // Ohne Speicher gilt die Wahl für diesen Besuch.
  const original = { ...Object.getOwnPropertyDescriptors(Storage.prototype) };
  const gesperrt = () => {
    throw new Error('gesperrt');
  };
  Storage.prototype.setItem = gesperrt;
  try {
    // Nur das Schreiben scheitert (Speicher voll): Lesen liefert nichts, die Wahl gilt trotzdem.
    localStorage.clear();
    merkeLand('fr');
    expect(gemerktesLand()).toBe('fr');
    Storage.prototype.getItem = gesperrt;
    merkeLand('de');
    expect(gemerktesLand()).toBe('de');
  } finally {
    Object.defineProperties(Storage.prototype, original);
  }
});
