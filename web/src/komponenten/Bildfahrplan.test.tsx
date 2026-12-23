// @vitest-environment jsdom
import { afterEach, beforeAll, expect, test } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { Tabelle } from '@kursbuch/shared';
import { bereiteAdminAppVor } from '../../../server/src/testdaten/adminApp';
import { verbinde } from '../admin/testhilfe';
import { ladeLinien, ladeTabelle } from '../api';
import { fahrtlinien, gegenJeFahrt, halteAus, zeilenZuHalt } from '../bild';
import { Bildfahrplan } from './Bildfahrplan';

let hin: Tabelle;
let gegen: Tabelle;
let erwartet: { hin: number; gegen: number };

beforeAll(async () => {
  Element.prototype.scrollTo = () => {};
  verbinde((await bereiteAdminAppVor())());
  // Eine Tabelle mit Gegenrichtung, bei der beide Richtungen im Bild Fahrten haben.
  for (const v of (await ladeLinien({})).linien.flatMap((l) => l.vorlagen)) {
    if (!v.gegenrichtungId) continue;
    const a = await ladeTabelle(v.id, 'mo-fr', false, false);
    const b = await ladeTabelle(v.gegenrichtungId, 'mo-fr', false, false);
    const halte = halteAus(a.zeilen);
    const zahl = { hin: fahrtlinien(a, zeilenZuHalt(halte, a.zeilen.length), 'hin', null).length, gegen: fahrtlinien(b, gegenJeFahrt(halte, b.zeilen), 'gegen', null).length };
    if (zahl.hin > 0 && zahl.gegen > 0) {
      hin = a;
      gegen = b;
      erwartet = zahl;
      return;
    }
  }
  throw new Error('keine Tabelle mit Fahrten in beiden Richtungen');
});

afterEach(cleanup);

// Das Fahrtfenster verlinkt die Abfahrtstafeln der Halte und braucht dafür den Router.
const zeige = () =>
  render(
    <MemoryRouter>
      <Bildfahrplan hin={hin} gegen={gegen} startZeit={null} zeitachse="senkrecht" massstab={1} />
    </MemoryRouter>,
  );

test('jede Fahrt beider Richtungen ist eine Linie; ein Klick öffnet ihr Fahrtfenster', async () => {
  const { container } = zeige();
  expect(container.querySelectorAll('[data-fahrt][data-richtung="hin"]')).toHaveLength(erwartet.hin);
  expect(container.querySelectorAll('[data-fahrt][data-richtung="gegen"]')).toHaveLength(erwartet.gegen);
  await userEvent.setup().click(container.querySelector('[data-fahrt]')!);
  await screen.findByRole('dialog');
});

test('mit dem Finger hebt das erste Antippen hervor, erst das zweite öffnet das Fahrtfenster', async () => {
  const { container } = zeige();
  const linie = container.querySelector('[data-fahrt]')!;
  fireEvent.touchStart(linie);
  fireEvent.click(linie);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(container.querySelector('[data-gewaehlt]')).not.toBeNull();
  fireEvent.click(linie);
  await screen.findByRole('dialog');
});
