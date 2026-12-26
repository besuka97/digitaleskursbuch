// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import type { FahrtDetail, FahrtHalt } from '@kursbuch/shared';
import { Fahrtfenster } from './Fahrtfenster';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const halt = (name: string, an: number | null, ab: number | null): FahrtHalt => ({ name, an, ab, steig: null, verbot: 0 });
const uhr = (h: number, m: number) => h * 3600 + m * 60;

function oeffne(fahrten: FahrtDetail[]) {
  vi.stubGlobal('fetch', async (adresse: string) => {
    const id = new URL(adresse, 'http://x').searchParams.get('id');
    return new Response(JSON.stringify(fahrten.find((f) => f.id === id)), { headers: { 'content-type': 'application/json' } });
  });
  render(
    <MemoryRouter>
      <Fahrtfenster spalte={{ linie: 'RE 1', zugnummer: null, fahrten: fahrten.map((f) => ({ id: f.id, tage: f.id })), durchVon: null, durchNach: null }} inTabelle={new Set()} onZu={() => {}} />
    </MemoryRouter>,
  );
}

const fahrt = (id: string, mehr: Partial<FahrtDetail> = {}): FahrtDetail => ({
  id, linie: 'RE 1', zugnummer: null, unternehmen: 'Bahn', ketten: [],
  halte: [halt('Anfang', null, uhr(8, 0)), halt('Mitte', uhr(8, 20), uhr(8, 25)), halt('Durch', uhr(8, 40), uhr(8, 40)), halt('Ende', uhr(9, 12), null)],
  ...mehr,
});

test('jede Fahrt nennt ihre eigene Gültigkeit: Muster mit erstem und letztem Tag, bei einem einzigen Verkehrstag nur diesen', async () => {
  oeffne([
    fahrt('oft', { gueltigkeit: { text: 'Mo-Fr; nicht 24.12.', von: '2026-12-14', bis: '2027-06-11', anzahl: 98 } }),
    fahrt('einmal', { gueltigkeit: { text: 'täglich', von: '2026-10-04', bis: '2026-10-04', anzahl: 1 } }),
  ]);
  const [oft, einmal] = await screen.findAllByRole('group');
  const verkehrt = (g: HTMLElement) => within(g).getByRole('rowheader', { name: 'Verkehrt' }).nextElementSibling!.textContent;
  expect(verkehrt(oft!)).toBe('Mo-Fr; nicht 24.12. · 14.12.2026 bis 11.6.2027 · 98 Tage');
  expect(verkehrt(einmal!)).toBe('nur am So, 4.10.2026');
});

test('der Laufweg ist eine Tabelle mit Ankunft und Abfahrt in eigenen Spalten; die Ankunft steht nur bei Aufenthalt und am Ziel', async () => {
  oeffne([fahrt('a')]);
  const tabelle = await screen.findByRole('table', { name: 'Laufweg' });
  const spalten = within(tabelle).getAllByRole('columnheader').map((k) => k.textContent);
  const an = spalten.indexOf('an');
  const ab = spalten.indexOf('ab');
  const zeile = (name: string) => within(tabelle).getByRole('rowheader', { name }).closest('tr')!.children;
  expect([zeile('Anfang')[an]!.textContent, zeile('Anfang')[ab]!.textContent]).toEqual(['', '8:00']);
  expect([zeile('Mitte')[an]!.textContent, zeile('Mitte')[ab]!.textContent]).toEqual(['8:20', '8:25']);
  expect([zeile('Durch')[an]!.textContent, zeile('Durch')[ab]!.textContent]).toEqual(['', '8:40']);
  expect([zeile('Ende')[an]!.textContent, zeile('Ende')[ab]!.textContent]).toEqual(['9:12', '']);
});

test('aus der Tabelle eines Tages geöffnet fragt das Fenster nach den Durchbindungen dieses Tages', async () => {
  const adressen: string[] = [];
  vi.stubGlobal('fetch', async (adresse: string) => {
    adressen.push(adresse);
    return new Response(JSON.stringify(fahrt('a')), { headers: { 'content-type': 'application/json' } });
  });
  render(
    <MemoryRouter>
      <Fahrtfenster spalte={{ linie: 'RE 1', zugnummer: null, fahrten: [{ id: 'a', tage: '' }], durchVon: null, durchNach: null }} inTabelle={new Set()} datum="2026-12-28" onZu={() => {}} />
    </MemoryRouter>,
  );
  await screen.findByRole('table', { name: 'Laufweg' });
  expect(new URL(adressen[0]!, 'http://x').searchParams.get('tag')).toBe('2026-12-28');
});
