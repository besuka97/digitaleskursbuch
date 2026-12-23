// @vitest-environment jsdom
import { afterEach, expect, test } from 'vitest';
import { cleanup, screen, within } from '@testing-library/react';
import type { LinienSeite } from '@kursbuch/shared';
import { ADMIN_TEST_PASSWORT } from '../../../server/src/testdaten/adminApp';
import { minifeedBetrieb } from '../../../server/src/testdaten/betriebApp';
import { meldeAn, oeffne } from './testhilfe';

let betrieb: Awaited<ReturnType<typeof minifeedBetrieb>> | undefined;
afterEach(() => {
  cleanup();
  betrieb?.schliesse();
});

const lang = { timeout: 8000 };

async function oeffneDaten(adresse = '/admin/daten') {
  betrieb = await minifeedBetrieb();
  const nutzer = oeffne(betrieb.app, adresse);
  await meldeAn(nutzer, ADMIN_TEST_PASSWORT);
  const app = betrieb.app;
  const linie = async (name: string) =>
    ((await app.inject('/api/linien')).json() as LinienSeite).linien.find((l) => l.unternehmen === 'Verkehrsbetriebe A' && l.name === name)!;
  return { nutzer, linie };
}

test('aus dem Vorlagenbaum kommend steht die Linie bereit; die gespeicherte Farbe gilt danach für Fahrgäste', async () => {
  const { nutzer, linie } = await oeffneDaten(`/admin/daten?${new URLSearchParams({ unternehmen: 'Verkehrsbetriebe A', linie: '1' })}`);
  const farben = await screen.findByRole('region', { name: 'Linienfarben' }, lang);
  expect((within(farben).getByLabelText('Unternehmen, Zeile 1') as HTMLInputElement).value).toBe('Verkehrsbetriebe A');
  expect((within(farben).getByLabelText('Linie, Zeile 1') as HTMLInputElement).value).toBe('1');

  await nutzer.type(within(farben).getByLabelText('Farbe, Zeile 1'), '00aa55');
  await nutzer.click(within(farben).getByRole('button', { name: 'Speichern' }));
  await within(farben).findByRole('status', {}, lang);
  expect((await linie('1')).farbe).toBe('00aa55');
});

test('eine neue Vorgabe stellt die Linie um; eine unvollständige Zeile meldet den Fehler und ändert nichts', async () => {
  const { nutzer, linie } = await oeffneDaten();
  const bereich = await screen.findByRole('region', { name: 'Verkehrsmittel' }, lang);
  await nutzer.click(within(bereich).getByRole('button', { name: 'Vorgabe hinzufügen' }));
  await nutzer.selectOptions(within(bereich).getByLabelText('Richtig ist, Zeile 1'), 'ubahn');
  await nutzer.click(within(bereich).getByRole('button', { name: 'Speichern' }));
  // Ohne Unternehmen lehnt der Server ab.
  await within(bereich).findByRole('alert', {}, lang);
  expect((await linie('1')).verkehrsmittel).toBe('tram');

  await nutzer.type(within(bereich).getByLabelText('Unternehmen, Zeile 1'), 'Verkehrsbetriebe A');
  await nutzer.type(within(bereich).getByLabelText('Linie, Zeile 1'), '1');
  await nutzer.click(within(bereich).getByRole('button', { name: 'Speichern' }));
  await within(bereich).findByRole('status', {}, lang);
  expect((await linie('1')).verkehrsmittel).toBe('ubahn');
  expect((await linie('21')).verkehrsmittel).toBe('bus');
});
