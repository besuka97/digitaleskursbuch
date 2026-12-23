// @vitest-environment jsdom
import { afterEach, expect, test } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { Tabelle } from '../../../shared/src/index';
import { leereReiseplan } from '../reiseplan';
import { Fahrplantabelle } from './Fahrplantabelle';
import { Reiseplan } from './Reiseplan';

afterEach(() => {
  cleanup();
  leereReiseplan();
});

const STUNDE = 3600;

/** Tabelle mit je einer Zeile je Halt; jede Fahrt nennt ihre Zeiten in Stunden. */
function tabelle(linie: string, halte: string[], fahrten: { id: string; zeiten: (number | null)[] }[]): Tabelle {
  return {
    linien: [{ name: linie, farbe: null, textfarbe: null, verkehrsmittel: 'regionalverkehr', vorlageId: null, unternehmen: null }],
    zeilen: halte.map((name) => ({ name, art: 'beide', einrueckung: 0, trennlinie: false })),
    spalten: fahrten.map((f) => ({
      linie, linieNr: 0, zugnummer: null, von: null, nach: null, durchVon: null, durchNach: null, fussnote: null, hinweis: null,
      zellen: f.zeiten.map((z) => (z === null ? null : z * STUNDE)),
      fahrten: [{ id: f.id, tage: '' }],
    })),
    fussnoten: [],
    hinweise: [],
  } as unknown as Tabelle;
}

function zeige(t: Tabelle, ueberholungen = false) {
  Element.prototype.scrollTo = () => {};
  return render(
    <MemoryRouter>
      <Reiseplan />
      <Fahrplantabelle tabelle={t} startZeit={null} schrift={1} onWahl={() => {}} tafelDatum="2026-12-23" ueberholungen={ueberholungen} />
    </MemoryRouter>,
  );
}

const zelle = (zeit: string) => screen.getByRole('cell', { name: zeit });
const eintrag = (name: string) => screen.queryByRole('menuitem', { name });
const waehle = (zeit: string, name: string) => {
  fireEvent.contextMenu(zelle(zeit));
  fireEvent.click(eintrag(name)!);
};
const griff = () => screen.queryByRole('button', { name: /^Reiseplan/ });

test('Einstieg und Ausstieg per Rechtsklick: Der Ausstieg geht nur später in derselben Fahrt; erst dann gibt es den Reiseplan', () => {
  zeige(tabelle('RE1', ['A', 'B', 'C'], [{ id: 'f1', zeiten: [8, 9, 10] }, { id: 'f2', zeiten: [11, 12, 13] }]));
  expect(griff()).toBeNull();

  fireEvent.contextMenu(zelle('9:00'));
  expect(eintrag('Ausstieg hier')).toBeNull();
  fireEvent.click(eintrag('Einstieg hier')!);
  expect(zelle('9:00').hasAttribute('data-einstieg')).toBe(true);
  expect(griff()).toBeNull();

  // Vor dem Einstieg und in einer anderen Fahrt kann man nicht aussteigen.
  fireEvent.contextMenu(zelle('8:00'));
  expect(eintrag('Ausstieg hier')).toBeNull();
  fireEvent.contextMenu(zelle('13:00'));
  expect(eintrag('Ausstieg hier')).toBeNull();

  waehle('10:00', 'Ausstieg hier');
  expect(zelle('9:00').hasAttribute('data-einstieg')).toBe(false);
  fireEvent.click(griff()!);
  const plan = within(screen.getByRole('complementary'));
  const abschnitte = plan.getAllByRole('listitem');
  expect(abschnitte).toHaveLength(1);
  expect(abschnitte[0]!.textContent).toMatch(/9:00\s*B.*10:00\s*C/);
});

test('Der Plan sammelt über mehrere Tabellen, ordnet nach Zeit und nennt die Umsteigezeit; entfernt man alles, verschwindet er', () => {
  // Erst die spätere Fahrt wählen, dann in einer anderen Tabelle die frühere.
  const erste = zeige(tabelle('RE2', ['C', 'D'], [{ id: 'g1', zeiten: [10.25, 11] }]));
  waehle('10:15', 'Einstieg hier');
  waehle('11:00', 'Ausstieg hier');
  erste.unmount();

  zeige(tabelle('RE1', ['A', 'C'], [{ id: 'f1', zeiten: [8, 10] }]));
  waehle('8:00', 'Einstieg hier');
  waehle('10:00', 'Ausstieg hier');

  fireEvent.click(griff()!);
  const plan = within(screen.getByRole('complementary'));
  const abschnitte = plan.getAllByRole('listitem');
  expect(abschnitte.map((a) => a.querySelector('button')!.textContent)).toEqual(['RE1', 'RE2']);
  expect(abschnitte[1]!.querySelector('[data-umstieg]')!.textContent).toContain('15 min');

  fireEvent.click(plan.getByRole('button', { name: /^RE1 .*entfernen/ }));
  expect(plan.getAllByRole('listitem')).toHaveLength(1);
  fireEvent.click(plan.getByRole('button', { name: /^RE2 .*entfernen/ }));
  expect(griff()).toBeNull();
  expect(screen.queryByRole('complementary')).toBeNull();
});

test('Mit Überholungen folgt die Auswahl der Fahrt über den Spaltentausch, nicht der Spalte', () => {
  // Die langsame Fahrt wird in B überholt: Ab dort steht sie rechts, die schnelle links.
  zeige(tabelle('RE1', ['A', 'B', 'C'], [{ id: 'langsam', zeiten: [8, 8.5, 9.5] }, { id: 'schnell', zeiten: [8.25, 8.4, 9] }]), true);
  expect(document.querySelector('[data-ueberholung]')).not.toBeNull();
  const zeiten = (zeile: string) => within(screen.getByRole('row', { name: new RegExp(`^${zeile}`) })).getAllByRole('cell').map((z) => z.textContent);
  expect(zeiten('A')).toEqual(['8:00', '8:15']);
  expect(zeiten('C')).toEqual(['9:00', '9:30']);

  waehle('8:00', 'Einstieg hier');
  // Unter dem Einstieg steht nach dem Tausch die andere Fahrt.
  fireEvent.contextMenu(zelle('9:00'));
  expect(eintrag('Ausstieg hier')).toBeNull();
  waehle('9:30', 'Ausstieg hier');

  fireEvent.click(griff()!);
  const abschnitte = within(screen.getByRole('complementary')).getAllByRole('listitem');
  expect(abschnitte).toHaveLength(1);
  expect(abschnitte[0]!.textContent).toMatch(/8:00\s*A.*9:30\s*C/);
});
