// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Tagesgruppe } from '@kursbuch/shared';
import { heuteIso } from '../zeit';
import { Tagesauswahl } from './Tagesauswahl';

afterEach(cleanup);

const plus = (iso: string, tage: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + tage * 86_400_000).toISOString().slice(0, 10);

function zeige(feed: { von: string; bis: string }, auswahl = 'mo-fr', gruppen: Tagesgruppe[] = []) {
  const onChange = vi.fn();
  render(
    <Tagesauswahl
      schluessel="x" ladeGruppen={async () => gruppen} auswahl={auswahl} tagesarten={['mo-fr', 'sa']} abweichend={[]} feed={feed}
      onChange={onChange} betrieb={false} onBetrieb={() => {}} vergangen={false} onVergangen={() => {}}
    />,
  );
  return { onChange, knoepfe: () => within(screen.getByRole('group', { name: 'Verkehrstage' })).getAllByRole('button') };
}

test('zuerst stehen heute, morgen und die drei Tage danach, dann die Tagesarten; ein Tag wählt sein Datum', async () => {
  const heute = heuteIso();
  const { onChange, knoepfe } = zeige({ von: plus(heute, -30), bis: plus(heute, 30) }, plus(heute, 1));
  // Fortlaufend, fünf Tage, zwei Tagesarten, Datum, Erweitert
  expect(knoepfe()).toHaveLength(10);
  // Der gewählte Tag ist als gewählt erkennbar, und nur er: „Datum“ gilt nicht zusätzlich als gewählt.
  expect(knoepfe().map((k) => k.getAttribute('aria-pressed') === 'true')).toEqual([false, false, true, false, false, false, false, false, false, false]);
  const nutzer = userEvent.setup();
  for (const i of [1, 5]) await nutzer.click(knoepfe()[i]!);
  expect(onChange.mock.calls.map((a) => a[0])).toEqual([heute, plus(heute, 4)]);
});

test('Tage außerhalb des Fahrplanzeitraums werden nicht angeboten', () => {
  const heute = heuteIso();
  // Der Fahrplan endet morgen: nur heute und morgen.
  expect(zeige({ von: plus(heute, -30), bis: plus(heute, 1) }).knoepfe()).toHaveLength(7);
  cleanup();
  // Der Fahrplan beginnt erst in drei Tagen: nur die letzten beiden der fünf Tage.
  expect(zeige({ von: plus(heute, 3), bis: plus(heute, 60) }).knoepfe()).toHaveLength(7);
});

test('Fortlaufend: der Knopf wählt die Ansicht, das Feld springt zu einem Tag oder zurück zu jetzt', async () => {
  const heute = heuteIso();
  const { onChange, knoepfe } = zeige({ von: plus(heute, -30), bis: plus(heute, 30) }, 'laufend');
  const nutzer = userEvent.setup();
  // Kein anderer Knopf gilt daneben als gewählt.
  expect(knoepfe().map((k) => k.getAttribute('aria-pressed') === 'true')).toEqual([true, ...Array.from({ length: 9 }, () => false)]);
  await nutzer.click(knoepfe()[0]!);
  // Schon gewählt: Nur das Feld geht auf.
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.change(document.querySelector<HTMLInputElement>('input[type="date"]')!, { target: { value: plus(heute, 3) } });
  await nutzer.click(screen.getByRole('button', { name: 'Springen' }));
  await nutzer.click(screen.getByRole('button', { name: 'Jetzt' }));
  expect(onChange.mock.calls.map((a) => a[0])).toEqual([`laufend:${plus(heute, 3)}`, 'laufend']);
});

test('Fortlaufend: von einer anderen Auswahl aus schaltet der Knopf um', async () => {
  const heute = heuteIso();
  const { onChange, knoepfe } = zeige({ von: plus(heute, -30), bis: plus(heute, 30) });
  await userEvent.setup().click(knoepfe()[0]!);
  expect(onChange.mock.calls.map((a) => a[0])).toEqual(['laufend']);
});

test('Erweitert: ein Tag im Raster wählt seine ganze Gruppe; gezeigt werden die gewählten Gruppen', async () => {
  const heute = heuteIso();
  const gruppe = (id: string, ...versatz: number[]): Tagesgruppe => ({ id, text: id, anzahl: versatz.length, beispielTag: plus(heute, versatz[0]!), tage: versatz.map((v) => plus(heute, v)) });
  const { onChange } = zeige({ von: plus(heute, -30), bis: plus(heute, 30) }, 'mo-fr', [gruppe('aaa', 0, 1, 3), gruppe('bbb', 2), gruppe('ccc', 5)]);
  const nutzer = userEvent.setup();
  await nutzer.click(screen.getByRole('button', { name: 'Erweitert' }));
  const tage = (id: string) => [...document.querySelectorAll<HTMLElement>(`button[data-gruppe="${id}"]`)];
  await waitFor(() => expect(tage('aaa')).toHaveLength(3));
  const gedrueckt = (id: string) => tage(id).map((t) => t.getAttribute('aria-pressed') === 'true');

  // Ein Tag der Gruppe drückt alle ihre Tage; eine zweite Gruppe kommt dazu, ein weiterer Klick nimmt sie wieder weg.
  await nutzer.click(tage('aaa')[1]!);
  expect(gedrueckt('aaa')).toEqual([true, true, true]);
  await nutzer.click(tage('bbb')[0]!);
  await nutzer.click(tage('ccc')[0]!);
  await nutzer.click(tage('bbb')[0]!);
  expect(gedrueckt('bbb')).toEqual([false]);
  await nutzer.click(screen.getByRole('button', { name: 'Fahrplan anzeigen' }));
  expect(onChange.mock.calls.map((a) => a[0])).toEqual(['g:aaa,ccc']);
});
