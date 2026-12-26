// @vitest-environment jsdom
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { minifeedBetrieb } from '../../../server/src/testdaten/betriebApp';
import { verbinde } from '../admin/testhilfe';
import { vergissUebersichten } from '../api';
import { App } from '../App';
import { vergissLinienlisten } from './Linien';
import { vergissAbschnitte } from './VerkehrsmittelAbschnitt';

const SYSTEME = {
  systeme: [
    { name: 'Netz West', auswahl: [{ unternehmen: 'Verkehrsbetriebe A', linien: ['1'] }] },
    { name: 'Netz Nord / Ost', auswahl: [{ unternehmen: 'Verkehrsbetriebe A', verkehrsmittel: 'tram' }] },
  ],
};

let betrieb: Awaited<ReturnType<typeof minifeedBetrieb>> | undefined;

beforeAll(() => {
  Element.prototype.scrollTo = () => {};
  globalThis.IntersectionObserver ??= class { observe() {} disconnect() {} unobserve() {} takeRecords() { return []; } } as unknown as typeof IntersectionObserver;
});
beforeEach(() => {
  localStorage.clear();
  vergissUebersichten();
  vergissAbschnitte();
  vergissLinienlisten();
});
afterEach(() => {
  cleanup();
  betrieb?.schliesse();
  betrieb = undefined;
});

const lang = { timeout: 5000 };
const tabellenLinks = (in_: HTMLElement) => within(in_).queryAllByRole('link').filter((a) => a.getAttribute('href')?.startsWith('/tabelle/'));

async function oeffne(adresse: string, systeme: object | null = SYSTEME) {
  betrieb ??= await minifeedBetrieb((daten) => {
    if (systeme) writeFileSync(join(daten, 'systeme.json'), JSON.stringify(systeme));
  });
  verbinde(betrieb.app);
  return render(
    <MemoryRouter initialEntries={[adresse]}>
      <App />
    </MemoryRouter>,
  );
}
const tram = () => screen.findByRole('region', { name: 'Straßenbahn' }, lang);
/** Die beiden Knöpfe des Umschalters: der gedrückte und der andere. */
const umschalter = () => {
  const knoepfe = screen.queryAllByRole('button').filter((k) => k.hasAttribute('aria-pressed'));
  return { gedrueckt: knoepfe.find((k) => k.getAttribute('aria-pressed') === 'true'), anderer: knoepfe.find((k) => k.getAttribute('aria-pressed') === 'false') };
};

test('der Umschalter wechselt die Gliederung und bleibt gemerkt', async () => {
  const seite = await oeffne('/');
  const nutzer = userEvent.setup();
  // Vorgabe: nach System.
  await within(await tram()).findByRole('region', { name: 'Netz West' }, lang);
  expect(within(await tram()).queryByRole('region', { name: 'Verkehrsbetriebe A' })).toBeNull();

  await nutzer.click(umschalter().anderer!);
  await within(await tram()).findByRole('region', { name: 'Verkehrsbetriebe A' }, lang);
  expect(within(await tram()).queryByRole('region', { name: 'Netz West' })).toBeNull();

  // Beim nächsten Besuch gilt die Wahl weiter.
  seite.unmount();
  vergissAbschnitte();
  await oeffne('/');
  await within(await tram()).findByRole('region', { name: 'Verkehrsbetriebe A' }, lang);
  expect(within(await tram()).queryByRole('region', { name: 'Netz West' })).toBeNull();
});

test('ohne Systeme gibt es keinen Umschalter', async () => {
  await oeffne('/', null);
  await within(await tram()).findByRole('region', { name: 'Verkehrsbetriebe A' }, lang);
  expect(umschalter()).toEqual({ gedrueckt: undefined, anderer: undefined });
});

test('eine Linie unter zwei Systemen steht in beiden Gruppen, die Überschrift führt zur Seite des Systems', async () => {
  const fehler = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    await oeffne('/v/tram');
    const nordOst = await screen.findByRole('region', { name: 'Netz Nord / Ost' }, lang);
    const west = await screen.findByRole('region', { name: 'Netz West' }, lang);
    expect(tabellenLinks(nordOst)).toHaveLength(1);
    expect(tabellenLinks(west)).toHaveLength(1);
    // Gezählt wird die Linie einmal.
    expect(screen.getByRole('status').textContent).toMatch(/^1\b/);
    expect(fehler).not.toHaveBeenCalled();

    const verweis = within(nordOst).getByRole('heading').querySelector('a')!;
    expect(verweis.getAttribute('href')).toBe('/s/Netz%20Nord%20%2F%20Ost');
    await userEvent.setup().click(verweis);
    await screen.findByRole('heading', { level: 1, name: 'Netz Nord / Ost' }, lang);
    await waitFor(() => expect(tabellenLinks(document.body)).toHaveLength(1), lang);
  } finally {
    fehler.mockRestore();
  }
});

test('auf der Seite eines Verkehrsmittels lässt sich nach Unternehmen oder gar nicht gliedern', async () => {
  await oeffne('/v/bus');
  const nutzer = userEvent.setup();
  const wahl = await screen.findByRole('combobox', { name: 'Gliederung' }, lang);
  await waitFor(() => expect(screen.getAllByRole('region').length).toBeGreaterThan(1), lang);
  const eintraege = tabellenLinks(document.body).length;
  await nutzer.selectOptions(wahl, 'keine');
  await waitFor(() => expect(screen.queryAllByRole('region')).toHaveLength(0), lang);
  await waitFor(() => expect(tabellenLinks(document.body)).toHaveLength(eintraege), lang);
});
