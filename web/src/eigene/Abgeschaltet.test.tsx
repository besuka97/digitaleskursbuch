// @vitest-environment jsdom
// Eigene Datei: Die Oberfläche merkt sich die Übersicht des Servers, der Schalter muss von Anfang an aus sein.
import { afterEach, expect, test } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { bereiteAdminAppVor } from '../../../server/src/testdaten/adminApp';
import { verbinde } from '../admin/testhilfe';
import { ladeLinien } from '../api';
import { App } from '../App';
import { browserAblage } from '../editor/browserAblage';
import { leereVorlage } from '../editor/modell';

afterEach(cleanup);

const lang = { timeout: 5000 };
const verweisNach = (anfang: string) => screen.queryAllByRole('link').filter((a) => (a.getAttribute('href') ?? '').startsWith(anfang));
const zeige = (adresse: string) =>
  render(
    <MemoryRouter initialEntries={[adresse]}>
      <App />
    </MemoryRouter>,
  );

test('abgeschaltet: keine Liste, kein Einstieg von der Tabellenseite', async () => {
  Element.prototype.scrollTo = () => {};
  localStorage.clear();
  verbinde((await bereiteAdminAppVor())({ eigeneTabellen: { an: false, fahrtenGrenze: 1000 } }));
  // Eine Tabelle aus der Zeit, als der Schalter an war.
  const eigene = (await browserAblage().legeAn(leereVorlage())).id;
  const id = (await ladeLinien({})).linien[0]!.vorlagen[0]!.id;

  zeige('/eigene');
  await screen.findByRole('status', {}, lang);
  expect(verweisNach(`/eigene/${eigene}`)).toHaveLength(0);
  expect(verweisNach('/eigene/neu')).toHaveLength(0);

  cleanup();
  zeige(`/tabelle/${id}`);
  await screen.findByRole('table', {}, lang);
  await userEvent.setup().click(screen.getByRole('button', { name: 'Erweitert' }));
  // Der Rest der erweiterten Einstellungen ist da, der Verweis nicht.
  expect(screen.getAllByRole('checkbox').length).toBeGreaterThan(0);
  expect(verweisNach('/eigene')).toHaveLength(0);
});
