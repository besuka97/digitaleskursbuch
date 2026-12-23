// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { VERKEHRSMITTEL, type Abfahrtstafel, type TafelFahrt } from '@kursbuch/shared';
import { App } from '../App';

const fahrt = (id: string, steig: string, an: number | null, ab: number | null, richtung: number | null, linieNr = 0): TafelFahrt => ({
  id, linieNr, zugnummer: null, steig, an, ab, von: an === null ? null : 'Anfang', nach: ab === null ? null : 'Ende', richtung,
});
const tafel: Abfahrtstafel = {
  name: 'Knoten',
  datum: '2026-12-21',
  steige: ['1', '2'],
  linien: [
    { name: 'RE1', verkehrsmittel: 'regionalverkehr', farbe: null, textfarbe: null },
    { name: '7', verkehrsmittel: 'bus', farbe: null, textfarbe: null },
  ],
  richtungen: ['Nordstadt', 'Südstadt'],
  fahrten: [fahrt('nord1', '1', 3500, 3600, 0), fahrt('sued1', '2', null, 3700, 1, 1), fahrt('endet', '2', 3800, null, null), fahrt('nord2', '1', 3850, 3900, 0)],
};
let abrufe: string[];

beforeEach(() => {
  abrufe = [];
  vi.stubGlobal('fetch', async (adresse: string) => {
    abrufe.push(String(adresse));
    const kopf = { 'content-type': 'application/json' };
    if (String(adresse).startsWith('/api/tafel')) return new Response(JSON.stringify(tafel), { headers: kopf });
    if (String(adresse).startsWith('/api/fahrt')) {
      const halt = (name: string, bahnhof: string, zeit: number) => ({ name, bahnhof, an: zeit, ab: zeit, steig: null, verbot: 0 });
      return new Response(JSON.stringify({ id: 'nord1', linie: 'RE1', zugnummer: null, unternehmen: 'Bahn', halte: [halt('Knoten', 'K', 3600), halt('Nordstadt', 'N', 4200)], ketten: [] }), { headers: kopf });
    }
    return new Response(JSON.stringify({ meldung: 'gibt es im Test nicht' }), { status: 404, headers: kopf });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const oeffne = () =>
  render(
    <MemoryRouter initialEntries={['/tafel?halte=K&datum=2026-12-21']}>
      <App />
    </MemoryRouter>,
  );
const fahrten = (in_: HTMLElement = document.body) => [...in_.querySelectorAll<HTMLElement>('[data-fahrt]')].map((z) => z.dataset.fahrt);

test('Abfahrtstafel: Steige lassen sich abwählen; nach Richtung stehen gemeinsam angefahrene Ziele beisammen', async () => {
  const nutzer = userEvent.setup();
  oeffne();
  await screen.findByRole('heading', { level: 1, name: 'Knoten' });
  expect(abrufe.some((a) => a.includes('halte=K') && a.includes('datum=2026-12-21'))).toBe(true);
  expect(fahrten()).toEqual(['nord1', 'sued1', 'endet', 'nord2']);

  // Die endende Fahrt hat nur eine Ankunft, die beginnende nur eine Abfahrt.
  const zeile = (id: string) => document.querySelector<HTMLElement>(`[data-fahrt="${id}"]`)!;
  expect([zeile('endet').querySelector('[data-an]')!.textContent, zeile('endet').querySelector('[data-ab]')!.textContent]).toEqual(['1:03', '']);
  expect([zeile('sued1').querySelector('[data-an]')!.textContent, zeile('sued1').querySelector('[data-ab]')!.textContent]).toEqual(['', '1:01']);

  await nutzer.click(screen.getByRole('checkbox', { name: '2' }));
  expect(fahrten()).toEqual(['nord1', 'nord2']);
  await nutzer.click(screen.getByRole('checkbox', { name: '2' }));

  // Kategorien: ohne Bus fehlt dessen Fahrt.
  const bus = screen.getByRole('checkbox', { name: VERKEHRSMITTEL.find((v) => v.id === 'bus')!.name });
  await nutzer.click(bus);
  expect(fahrten()).toEqual(['nord1', 'endet', 'nord2']);
  await nutzer.click(bus);

  await nutzer.click(screen.getByRole('button', { name: 'Nach Richtung' }));
  const abschnitte = screen.getAllByRole('region').map((a) => fahrten(a));
  expect(abschnitte).toEqual([['nord1', 'nord2'], ['sued1'], ['endet']]);
  expect(within(screen.getAllByRole('region')[0]!).getByRole('heading', { level: 2 }).textContent).toContain('Nordstadt');
});

test('Abfahrtstafel: Der nächste Tag lädt dessen Fahrten', async () => {
  const nutzer = userEvent.setup();
  oeffne();
  await screen.findByRole('heading', { level: 1, name: 'Knoten' });
  await nutzer.click(screen.getByRole('button', { name: 'Tag danach' }));
  await vi.waitFor(() => expect(abrufe.some((a) => a.includes('datum=2026-12-22'))).toBe(true));
});

test('Abfahrtstafel: Eine Fahrt öffnet ihre Einzelheiten; ein Halt darin führt zu dessen Abfahrtstafel am selben Tag', async () => {
  const nutzer = userEvent.setup();
  oeffne();
  await screen.findByRole('heading', { level: 1, name: 'Knoten' });
  await nutzer.click(within(document.querySelector<HTMLElement>('[data-fahrt="nord1"]')!).getAllByRole('button')[0]!);
  const fenster = await screen.findByRole('dialog');
  expect(abrufe.some((a) => a.startsWith('/api/fahrt') && a.includes('nord1'))).toBe(true);
  await nutzer.click(await within(fenster).findByRole('link', { name: 'Nordstadt' }));
  await vi.waitFor(() => expect(abrufe.some((a) => a.startsWith('/api/tafel') && a.includes('halte=N') && a.includes('datum=2026-12-21'))).toBe(true));
  expect(screen.queryByRole('dialog')).toBeNull();
});
