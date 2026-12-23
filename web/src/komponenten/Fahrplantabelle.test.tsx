// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { Tabelle } from '../../../shared/src/index';
import { Fahrplantabelle, type Rand } from './Fahrplantabelle';

afterEach(cleanup);

test('Die Erklärung einer Marke erscheint beim Überfahren und verschwindet beim Verlassen', () => {
  Element.prototype.scrollTo = () => {};
  const tabelle = {
    linien: [{ name: 'S1', farbe: null, textfarbe: null, verkehrsmittel: 'sbahn', vorlageId: null, unternehmen: null }],
    zeilen: [{ name: 'Durlach', art: 'beide', einrueckung: 0, trennlinie: false }],
    spalten: [
      { linie: 'S1', linieNr: 0, zugnummer: null, von: 'Bruchsal', nach: null, durchVon: null, durchNach: null, fussnote: null, hinweis: null, zellen: [28800] },
    ],
    fussnoten: [],
    hinweise: [],
  } as unknown as Tabelle;
  const { container } = render(<Fahrplantabelle tabelle={tabelle} startZeit={null} schrift={1} />);
  expect(screen.queryByRole('tooltip')).toBeNull();

  const marke = container.querySelector('[data-tipp]')!;
  fireEvent.mouseOver(marke);
  expect(screen.getByRole('tooltip').textContent).toBe('kommt von Bruchsal');

  fireEvent.mouseOver(screen.getByRole('columnheader', { name: 'Haltestelle' }));
  expect(screen.queryByRole('tooltip')).toBeNull();
});

test('Der Spaltenkopf öffnet die Einzelheiten der Fahrt: abweichende Fahrten stehen nebeneinander, Escape schließt', async () => {
  Element.prototype.scrollTo = () => {};
  const fahrt = (id: string, unternehmen: string, halte: string[]) => ({
    id, linie: 'RE4', zugnummer: '4754', unternehmen,
    halte: halte.map((name, i) => ({ name, an: 28800 + i * 600, ab: 28800 + i * 600, steig: null, verbot: 0 })),
  });
  const antworten: Record<string, unknown> = {
    a: fahrt('a', 'SÜWEX', ['Mannheim', 'Mainz', 'Frankfurt']),
    b: fahrt('b', 'vlexx', ['Mainz', 'Frankfurt']),
  };
  vi.stubGlobal('fetch', async (adresse: string) => {
    const id = new URL(adresse, 'http://x').searchParams.get('id')!;
    return new Response(JSON.stringify(antworten[id]), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  const tabelle = {
    linien: [{ name: 'RE4', farbe: null, textfarbe: null, verkehrsmittel: 'regionalverkehr', vorlageId: null, unternehmen: 'SÜWEX' }],
    zeilen: [{ name: 'Mainz', art: 'beide', einrueckung: 0, trennlinie: false }],
    spalten: [
      {
        linie: 'RE4', linieNr: 0, zugnummer: '4754', von: null, nach: 'Frankfurt', durchVon: null, durchNach: null, fussnote: null, hinweis: null, zellen: [29400],
        fahrten: [{ id: 'a', tage: '' }, { id: 'b', tage: 'Sa' }],
      },
    ],
    fussnoten: [],
    hinweise: [],
  } as unknown as Tabelle;
  render(<Fahrplantabelle tabelle={tabelle} startZeit={null} schrift={1} />);
  expect(screen.queryByRole('dialog')).toBeNull();

  const kopf = screen.getByRole('button', { name: /Fahrt um 8:10/ });
  fireEvent.click(kopf);
  const fenster = await screen.findByRole('dialog');
  const gruppen = await within(fenster).findAllByRole('group');
  expect(gruppen).toHaveLength(2);
  expect(gruppen[0].textContent).toContain('SÜWEX');
  expect(within(gruppen[0]).getAllByRole('row').map((r) => r.querySelector('th')!.textContent)).toEqual(['Mannheim', 'Mainz', 'Frankfurt']);
  expect(gruppen[1].textContent).toContain('vlexx');
  expect(within(gruppen[1]).getAllByRole('row')).toHaveLength(2);

  fireEvent.keyDown(fenster, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(kopf);
  vi.unstubAllGlobals();
});

test('Fortlaufend: Solange der Rollbalken gehalten wird, bleibt die Tabelle, wie sie ist; nachgeladene Tage erscheinen beim Loslassen', () => {
  Element.prototype.scrollTo = () => {};
  const mitTagen = (...daten: string[]) =>
    ({
      linien: [{ name: 'S1', farbe: null, textfarbe: null, verkehrsmittel: 'sbahn', vorlageId: null, unternehmen: null }],
      zeilen: [{ name: 'Durlach', art: 'beide', einrueckung: 0, trennlinie: false }],
      spalten: daten.map((datum) => ({
        linie: 'S1', linieNr: 0, zugnummer: null, von: null, nach: null, durchVon: null, durchNach: null, fussnote: null, hinweis: null, zellen: [28800], fahrten: [], datum,
      })),
      fussnoten: [],
      hinweise: [],
    }) as unknown as Tabelle;
  const laufend = (rechts: Rand) => ({ sprung: '1', start: { datum: '2026-12-22', zeit: null }, links: null, rechts, onLage: () => {} });
  const tage = (c: HTMLElement) => [...c.querySelectorAll('th[data-tag]')].map((e) => e.getAttribute('data-tag'));
  const { container, rerender } = render(<Fahrplantabelle tabelle={mitTagen('2026-12-22')} laufend={laufend({ art: 'laedt' })} startZeit={null} schrift={1} />);
  const rahmen = screen.getByRole('region');

  // Im Test hat der Rahmen keine Größe: Jeder Klick auf ihn selbst liegt außerhalb des Inhalts, also auf dem Balken.
  fireEvent.mouseDown(rahmen, { clientX: 5, clientY: 5 });
  fireEvent.scroll(rahmen);
  rerender(<Fahrplantabelle tabelle={mitTagen('2026-12-22', '2026-12-23')} laufend={laufend(null)} startZeit={null} schrift={1} />);
  expect(tage(container)).toEqual(['2026-12-22']);

  fireEvent.mouseUp(window);
  expect(tage(container)).toEqual(['2026-12-22', '2026-12-23']);

  // Ohne gehaltenen Balken (Mausrad) erscheint Nachgeladenes sofort.
  fireEvent.scroll(rahmen);
  rerender(<Fahrplantabelle tabelle={mitTagen('2026-12-22', '2026-12-23', '2026-12-24')} laufend={laufend(null)} startZeit={null} schrift={1} />);
  expect(tage(container)).toEqual(['2026-12-22', '2026-12-23', '2026-12-24']);

  // Ein Sprung wartet nicht auf das Loslassen.
  fireEvent.mouseDown(rahmen, { clientX: 5, clientY: 5 });
  rerender(<Fahrplantabelle tabelle={mitTagen('2027-01-05')} laufend={{ ...laufend(null), sprung: '2', start: { datum: '2027-01-05', zeit: null } }} startZeit={null} schrift={1} />);
  expect(tage(container)).toEqual(['2027-01-05']);
});
