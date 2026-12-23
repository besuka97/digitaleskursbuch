// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { heuteIso } from '../zeit';
import { Tagesauswahl } from './Tagesauswahl';

afterEach(cleanup);

const plus = (iso: string, tage: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + tage * 86_400_000).toISOString().slice(0, 10);

function zeige(feed: { von: string; bis: string }, auswahl = 'mo-fr') {
  const onChange = vi.fn();
  render(
    <Tagesauswahl
      schluessel="x" ladeGruppen={async () => []} auswahl={auswahl} tagesarten={['mo-fr', 'sa']} abweichend={[]} feed={feed}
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
