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
  wenden: [],
};
let abrufe: string[];
/** Was der Server als Tafel liefert. */
let geliefert: Abfahrtstafel;

beforeEach(() => {
  abrufe = [];
  geliefert = tafel;
  vi.stubGlobal('fetch', async (adresse: string) => {
    abrufe.push(String(adresse));
    const kopf = { 'content-type': 'application/json' };
    if (String(adresse).startsWith('/api/tafel')) return new Response(JSON.stringify(geliefert), { headers: kopf });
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

test('Belegung: je Fahrt ein Balken in der Spur ihres Steigs, eine Wende als zwei Hälften; Auswahl und Einzelheiten wie in der Liste', async () => {
  // „endet“ kommt an Steig 2 an und fährt als „weiter“ vom selben Steig wieder ab.
  geliefert = { ...tafel, fahrten: [...tafel.fahrten, fahrt('weiter', '2', null, 4400, 1)], wenden: [[2, 4]] };
  const nutzer = userEvent.setup();
  oeffne();
  await screen.findByRole('heading', { level: 1, name: 'Knoten' });
  await nutzer.click(screen.getByRole('button', { name: 'Belegung' }));

  const bild = screen.getByRole('group', { name: 'Belegung der Steige' });
  const art = (id: string) => bild.querySelector<HTMLElement>(`[data-fahrt="${id}"]`)!.dataset.art;
  expect(fahrten(bild).sort()).toEqual(['endet', 'nord1', 'nord2', 'sued1', 'weiter']);
  expect([art('nord1'), art('sued1'), art('endet'), art('weiter')]).toEqual(['halt', 'beginnt', 'wendeAn', 'wendeAb']);
  expect([...bild.querySelectorAll<HTMLElement>('[data-steig]')].map((s) => s.dataset.steig)).toEqual(['1', '2']);

  // Senkrecht liegen die Steige nebeneinander und die Zeit läuft nach unten, waagrecht umgekehrt.
  const lage = (id: string) => bild.querySelector<HTMLElement>(`[data-fahrt="${id}"]`)!.style;
  expect(parseFloat(lage('sued1').left)).toBeGreaterThan(parseFloat(lage('nord1').left));
  expect(parseFloat(lage('nord2').top)).toBeGreaterThan(parseFloat(lage('nord1').top));
  // Die Wende reicht ohne Lücke von der Ankunft bis zur Abfahrt.
  expect(parseFloat(lage('endet').top) + parseFloat(lage('endet').height)).toBeCloseTo(parseFloat(lage('weiter').top));
  await nutzer.click(screen.getByRole('button', { name: 'Zeit nach rechts' }));
  expect(parseFloat(lage('sued1').top)).toBeGreaterThan(parseFloat(lage('nord1').top));
  expect(parseFloat(lage('nord2').left)).toBeGreaterThan(parseFloat(lage('nord1').left));

  // Größerer Maßstab: Der Halt wird länger.
  const laenge = parseFloat(lage('nord1').width);
  await nutzer.click(screen.getByRole('button', { name: 'Zeit größer' }));
  expect(parseFloat(lage('nord1').width)).toBeGreaterThan(laenge);

  // Ohne Steig 2 bleibt nur die Spur von Steig 1; ohne die Wendepartnerin wird aus der Hälfte eine Marke.
  await nutzer.click(screen.getByRole('checkbox', { name: '2' }));
  expect(fahrten(bild).sort()).toEqual(['nord1', 'nord2']);
  await nutzer.click(screen.getByRole('checkbox', { name: '2' }));
  await nutzer.click(screen.getByRole('checkbox', { name: VERKEHRSMITTEL.find((v) => v.id === 'bus')!.name }));
  expect(fahrten(bild).sort()).toEqual(['endet', 'nord1', 'nord2', 'weiter']);

  await nutzer.click(bild.querySelector<HTMLElement>('[data-fahrt="nord1"]')!);
  await screen.findByRole('dialog');
  expect(abrufe.some((a) => a.startsWith('/api/fahrt') && a.includes('nord1'))).toBe(true);
});

test('liefert der Server Unbrauchbares, steht statt einer leeren Seite ein Hinweis mit Weg zurück; die nächste Seite geht wieder', async () => {
  // Eine Tafel ohne Fahrten und Steige: Die Seite scheitert beim Zeichnen.
  geliefert = { name: 'Kaputt' } as Abfahrtstafel;
  const still = vi.spyOn(console, 'error').mockImplementation(() => {});
  const nutzer = userEvent.setup();
  oeffne();
  await screen.findByRole('button', { name: 'Seite neu laden' });
  await nutzer.click(screen.getByRole('link', { name: 'Zur Startseite' }));
  await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Seite neu laden' })).toBeNull());
  still.mockRestore();
});
