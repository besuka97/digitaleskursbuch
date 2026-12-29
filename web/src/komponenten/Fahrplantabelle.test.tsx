// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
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
  const halte = (g: HTMLElement) => within(within(g).getByRole('table', { name: 'Laufweg' })).getAllByRole('rowheader').map((k) => k.textContent);
  expect(halte(gruppen[0])).toEqual(['Mannheim', 'Mainz', 'Frankfurt']);
  expect(gruppen[1].textContent).toContain('vlexx');
  expect(halte(gruppen[1])).toHaveLength(2);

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

test('Taktverkehr: Die Tabelle fasst zusammen, wenn die Vorlage es wünscht; ein Klick auf den Takt oder die Wahl „alle Fahrten“ zeigt jede Fahrt', () => {
  Element.prototype.scrollTo = () => {};
  const tabelle = (takt: boolean) =>
    ({
      takt,
      linien: [{ name: '1', farbe: null, textfarbe: null, verkehrsmittel: 'bus', vorlageId: null, unternehmen: '' }],
      zeilen: ['A', 'B'].map((name) => ({ name, art: 'beide', einrueckung: 0, trennlinie: false })),
      spalten: [0, 10, 20, 30, 40, 50].map((m) => ({
        linie: '1', linieNr: 0, zugnummer: null, von: null, nach: null, durchVon: null, durchNach: null, fussnote: null, hinweis: null, fahrten: [],
        zellen: [28800 + m * 60, 29100 + m * 60],
      })),
      fussnoten: [],
      hinweise: [],
    }) as unknown as Tabelle;
  // Spalten mit Fahrt tragen im Kopf die Abfahrt.
  const fahrten = () => screen.getAllByRole('columnheader', { name: /^Fahrt um/ }).length;
  const takt = () => screen.queryByRole('button', { name: /alle 10 Min\./ });

  const { rerender } = render(<Fahrplantabelle tabelle={tabelle(false)} startZeit={null} schrift={1} />);
  expect(fahrten()).toBe(6);
  expect(takt()).toBeNull();

  // Auch mit eingeschalteten Überholungen.
  rerender(<Fahrplantabelle tabelle={tabelle(true)} startZeit={null} schrift={1} ueberholungen />);
  expect(fahrten()).toBe(2);
  fireEvent.click(takt()!);
  expect(fahrten()).toBe(6);

  // Die Wahl des Lesers geht vor.
  cleanup();
  render(<Fahrplantabelle tabelle={tabelle(true)} startZeit={null} schrift={1} alleFahrten />);
  expect(fahrten()).toBe(6);
  expect(takt()).toBeNull();
});

function tabelleMitLeiste(): Tabelle {
  return {
    linien: [
      { name: 'RE4', farbe: null, textfarbe: null, verkehrsmittel: 'regionalverkehr', vorlageId: null, unternehmen: '' },
      { name: 'S8', farbe: null, textfarbe: null, verkehrsmittel: 'sbahn', vorlageId: null, unternehmen: '', nurAnschluss: true },
    ],
    zeilen: [
      { name: 'Mainz', art: 'beide', einrueckung: 0, trennlinie: false },
      { name: 'Bingen', art: 'beide', einrueckung: 0, trennlinie: false },
    ],
    leisten: [{ zeile: 0, richtung: 'nach', zeilen: [{ name: 'Wiesbaden' }] }],
    spalten: [
      {
        linie: 'RE4', linieNr: 0, zugnummer: null, von: null, nach: null, durchVon: null, durchNach: null, fussnote: null, hinweis: null, zellen: [28800, 30000],
        fahrten: [{ id: 'hauptfahrt', tage: '' }],
        leisten: [{ linieNr: 1, fahrt: 'anschlussfahrt', zellen: [29700] }],
      },
    ],
    fussnoten: [],
    hinweise: [],
  } as unknown as Tabelle;
}
const haltKoepfe = () =>
  within(document.querySelector('tbody')!).getAllByRole('rowheader').flatMap((k) => ['Mainz', 'Bingen', 'Wiesbaden'].filter((n) => (k.textContent ?? '').startsWith(n)));

test('Die Anschlussleiste steht unmittelbar unter ihrer Bezugsstation und verschwindet, wenn Anschlüsse abgeschaltet sind', () => {
  const { rerender } = render(<Fahrplantabelle tabelle={tabelleMitLeiste()} startZeit={null} schrift={1} />);
  expect(haltKoepfe()).toEqual(['Mainz', 'Wiesbaden', 'Bingen']);
  rerender(<Fahrplantabelle tabelle={tabelleMitLeiste()} startZeit={null} schrift={1} anschluesse={false} />);
  expect(haltKoepfe()).toEqual(['Mainz', 'Bingen']);
});

test('Ein Klick auf eine Zeit der Anschlussleiste öffnet die Anschlussfahrt, nicht die Fahrt der Spalte', async () => {
  Element.prototype.scrollTo = () => {};
  const gefragt: string[] = [];
  vi.stubGlobal('fetch', async (adresse: string) => {
    const id = new URL(adresse, 'http://x').searchParams.get('id')!;
    gefragt.push(id);
    return new Response(JSON.stringify({ id, linie: 'S8', zugnummer: null, unternehmen: '', halte: [{ name: 'Mainz', an: 29000, ab: 29000, steig: null, verbot: 0 }, { name: 'Wiesbaden', an: 29700, ab: 29700, steig: null, verbot: 0 }] }), {
      status: 200, headers: { 'content-type': 'application/json' },
    });
  });
  render(<Fahrplantabelle tabelle={tabelleMitLeiste()} startZeit={null} schrift={1} />);
  const zeile = within(document.querySelector('tbody')!).getAllByRole('row').find((r) => r.querySelector('th')?.textContent?.startsWith('Wiesbaden'))!;
  fireEvent.click(within(zeile).getByRole('button'));
  await screen.findByRole('dialog');
  expect(gefragt).toEqual(['anschlussfahrt']);
  vi.unstubAllGlobals();
});

test('Die Linie eines Anschlusses macht aus der Tabelle einer Linie keine mit Linienzeile im Kopf', () => {
  render(<Fahrplantabelle tabelle={tabelleMitLeiste()} startZeit={null} schrift={1} />);
  expect(within(document.querySelector('thead')!).getAllByRole('row')).toHaveLength(1);
});

test('Genau eine Hauptlinie: Die Linienzeile nennt nur die abweichende Linie; die Einzelheiten jeder Fahrt bleiben erreichbar', () => {
  const linie = (name: string, haupt?: true) => ({ name, farbe: null, textfarbe: null, verkehrsmittel: 'sbahn', vorlageId: null, unternehmen: 'AVG', ...(haupt ? { haupt } : {}) });
  const spalte = (linieNr: number, id: string, zeit: number) => ({
    linie: linieNr ? 'S2' : 'S1', linieNr, zugnummer: null, von: null, nach: null, durchVon: null, durchNach: null, fussnote: null, hinweis: null, zellen: [zeit], fahrten: [{ id, tage: '' }],
  });
  const tabelle = (linien: unknown[]) =>
    ({ linien, zeilen: [{ name: 'Mainz', art: 'beide', einrueckung: 0, trennlinie: false }], spalten: [spalte(0, 'b', 28800), spalte(1, 'a', 29400)], fussnoten: [], hinweise: [] }) as unknown as Tabelle;
  const knopf = (zeit: string) => screen.getByRole('button', { name: new RegExp(`Fahrt um ${zeit}`) });

  const { rerender } = render(<Fahrplantabelle tabelle={tabelle([linie('S1', true), linie('S2')])} startZeit={null} schrift={1} />);
  expect(knopf('8:00').textContent).not.toContain('S1');
  expect(knopf('8:10').textContent).toContain('S2');
  // Mit zwei Hauptlinien gibt es keine Regel mehr, von der nur abgewichen würde: Jede Fahrt nennt ihre Linie.
  rerender(<Fahrplantabelle tabelle={tabelle([linie('S1', true), linie('S2', true)])} startZeit={null} schrift={1} />);
  expect(knopf('8:00').textContent).toContain('S1');
});

test('Mit mehreren Linien öffnet das Liniensignet im Spaltenkopf die Einzelheiten der Fahrt', async () => {
  Element.prototype.scrollTo = () => {};
  vi.stubGlobal('fetch', async () =>
    new Response(JSON.stringify({ id: 'a', linie: 'S2', zugnummer: null, unternehmen: 'AVG', halte: [{ name: 'Mainz', an: 29400, ab: 29400, steig: null, verbot: 0 }] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
  );
  const linie = (name: string) => ({ name, farbe: null, textfarbe: null, verkehrsmittel: 'sbahn', vorlageId: null, unternehmen: 'AVG' });
  const spalte = (linieNr: number, id: string, zeit: number) => ({
    linie: linieNr ? 'S2' : 'S1', linieNr, zugnummer: null, von: null, nach: null, durchVon: null, durchNach: null, fussnote: null, hinweis: null, zellen: [zeit], fahrten: [{ id, tage: '' }],
  });
  const tabelle = {
    linien: [linie('S1'), linie('S2')],
    zeilen: [{ name: 'Mainz', art: 'beide', einrueckung: 0, trennlinie: false }],
    spalten: [spalte(0, 'b', 28800), spalte(1, 'a', 29400)],
    fussnoten: [],
    hinweise: [],
  } as unknown as Tabelle;
  render(<Fahrplantabelle tabelle={tabelle} startZeit={null} schrift={1} />);

  const knopf = screen.getByRole('button', { name: /Fahrt um 8:10/ });
  expect(knopf.textContent).toContain('S2');
  fireEvent.click(knopf);
  // Der Dialog steht sofort da, sein Inhalt erst nach dem Laden.
  await waitFor(() => expect(screen.getByRole('dialog').textContent).toContain('AVG'));
  vi.unstubAllGlobals();
});
