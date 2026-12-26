// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { VERKEHRSMITTEL, type LinieKurz } from '@kursbuch/shared';
import { bereiteAdminAppVor, type AdminAppFabrik } from '../../../server/src/testdaten/adminApp';
import { verbinde } from '../admin/testhilfe';
import { ladeLinien } from '../api';
import { App } from '../App';
import { vergissGesamtlisten } from './Gesamt';
import { vergissLinienlisten } from './Linien';
import { vergissAbschnitte } from './VerkehrsmittelAbschnitt';

let linien: LinieKurz[];
let fabrik: AdminAppFabrik;

beforeAll(async () => {
  Element.prototype.scrollTo = () => {};
  // jsdom kennt den Beobachter für das Nachladen am Listenende nicht.
  globalThis.IntersectionObserver ??= class { observe() {} disconnect() {} unobserve() {} takeRecords() { return []; } } as unknown as typeof IntersectionObserver;
  fabrik = await bereiteAdminAppVor();
  verbinde(fabrik());
  linien = (await ladeLinien({})).linien;
});

beforeEach(() => {
  localStorage.clear();
  vergissAbschnitte();
  vergissLinienlisten();
  vergissGesamtlisten();
});
afterEach(cleanup);

const lang = { timeout: 5000 };

const tabellenLinks = (in_: HTMLElement) => within(in_).queryAllByRole('link').filter((a) => a.getAttribute('href')?.startsWith('/tabelle/'));
const start = () =>
  render(
    <MemoryRouter initialEntries={['/']}>
      <App />
    </MemoryRouter>,
  );
const abschnitt = (vm: string) => screen.findByRole('region', { name: VERKEHRSMITTEL.find((v) => v.id === vm)!.name }, lang);
/** Das Verkehrsmittel mit den meisten Linien. */
const groesstes = () => {
  const je = new Map<string, number>();
  for (const l of linien) je.set(l.verkehrsmittel, (je.get(l.verkehrsmittel) ?? 0) + 1);
  return [...je].sort((a, b) => b[1] - a[1])[0]![0];
};

test('Startseite: je Verkehrsmittel ein Abschnitt; „Weitere laden“ hängt an, bis alle Linien da sind', async () => {
  const vm = groesstes();
  const derArt = linien.filter((l) => l.verkehrsmittel === vm);
  expect(derArt.length).toBeGreaterThan(1); // sonst prüfte der Test nichts
  const urspruenglich = globalThis.fetch;
  verbinde(fabrik({ seitenGroesse: 1 }));
  try {
    start();
    const nutzer = userEvent.setup();
    const a = await abschnitt(vm);
    await waitFor(() => expect(tabellenLinks(a)).toHaveLength(1), lang);
    const erste = tabellenLinks(a).map((l) => l.getAttribute('href'));
    while (tabellenLinks(a).length < derArt.length) {
      const bisher = tabellenLinks(a).length;
      await nutzer.click(within(a).getAllByRole('button').find((b) => !b.hasAttribute('aria-expanded'))!);
      await waitFor(() => expect(tabellenLinks(a).length).toBeGreaterThan(bisher), lang);
    }
    expect(tabellenLinks(a).map((l) => l.getAttribute('href')).slice(0, 1)).toEqual(erste);
    expect(new Set(tabellenLinks(a).map((l) => l.getAttribute('href'))).size).toBe(derArt.length);
    // Sind alle da, gibt es nichts mehr nachzuladen.
    expect(within(a).getAllByRole('button').filter((b) => !b.hasAttribute('aria-expanded'))).toHaveLength(0);
    // Jedes Unternehmen des Verkehrsmittels ist als Link zu seiner Seite genannt.
    const firmen = [...new Set(derArt.map((l) => l.unternehmen))];
    expect(within(a).getAllByRole('link').filter((l) => l.getAttribute('href')?.startsWith('/u/'))).toHaveLength(firmen.length);
    // Wer die Seite verlässt und zurückkommt, findet die nachgeladenen Linien wieder vor.
    cleanup();
    start();
    await waitFor(async () => expect(tabellenLinks(await abschnitt(vm))).toHaveLength(derArt.length), lang);
  } finally {
    globalThis.fetch = urspruenglich;
  }
});

test('eingeklappter Abschnitt zeigt keine Linien und bleibt nach erneutem Öffnen der Seite eingeklappt', async () => {
  const vm = linien[0]!.verkehrsmittel;
  const erste = start();
  const nutzer = userEvent.setup();
  const a = await abschnitt(vm);
  await waitFor(() => expect(tabellenLinks(a).length).toBeGreaterThan(0), lang);
  await nutzer.click(within(a).getByRole('button', { expanded: true }));
  expect(tabellenLinks(a)).toHaveLength(0);
  erste.unmount();
  start();
  const wieder = await abschnitt(vm);
  expect(within(wieder).getByRole('button', { expanded: false })).toBeTruthy();
  expect(tabellenLinks(wieder)).toHaveLength(0);
});

test('kann ein Abschnitt nicht laden, bleiben die anderen benutzbar und er lässt sich erneut laden', async () => {
  const kaputt = groesstes();
  const heil = linien.find((l) => l.verkehrsmittel !== kaputt)!.verkehrsmittel;
  const urspruenglich = globalThis.fetch;
  let gestoert = false;
  globalThis.fetch = async (ziel, optionen) => {
    if (!gestoert && String(ziel).includes(`verkehrsmittel=${kaputt}`)) {
      gestoert = true;
      return new Response('{}', { status: 500 });
    }
    return urspruenglich(ziel, optionen);
  };
  try {
    start();
    const nutzer = userEvent.setup();
    const a = await abschnitt(kaputt);
    await waitFor(() => expect(tabellenLinks(screen.getByRole('region', { name: VERKEHRSMITTEL.find((v) => v.id === heil)!.name })).length).toBeGreaterThan(0), lang);
    expect(tabellenLinks(a)).toHaveLength(0);
    await nutzer.click(await waitFor(() => within(a).getAllByRole('button').find((b) => !b.hasAttribute('aria-expanded'))!, lang));
    await waitFor(() => expect(tabellenLinks(a).length).toBeGreaterThan(0), lang);
  } finally {
    globalThis.fetch = urspruenglich;
  }
});

test('Linienliste eines Verkehrsmittels: je Unternehmen ein Abschnitt; abgewählt steht alles in einer Liste', async () => {
  const vm = groesstes();
  const derArt = linien.filter((l) => l.verkehrsmittel === vm);
  const firmen = [...new Set(derArt.map((l) => l.unternehmen))];
  expect(firmen.length).toBeGreaterThan(1); // sonst prüfte der Test nichts
  render(
    <MemoryRouter initialEntries={[`/v/${vm}`]}>
      <App />
    </MemoryRouter>,
  );
  const nutzer = userEvent.setup();
  await waitFor(() => expect(screen.getAllByRole('region')).toHaveLength(firmen.length), lang);
  for (const firma of firmen) {
    const abschnitt = screen.getByRole('region', { name: firma });
    expect(tabellenLinks(abschnitt)).toHaveLength(derArt.filter((l) => l.unternehmen === firma).length);
    // Die Überschrift führt zur Seite des Unternehmens.
    expect(within(abschnitt).getByRole('heading').querySelector('a')?.getAttribute('href')).toBe(`/u/${encodeURIComponent(firma)}`);
  }
  await nutzer.selectOptions(screen.getByRole('combobox', { name: 'Gliederung' }), 'keine');
  await waitFor(() => expect(screen.queryAllByRole('region')).toHaveLength(0), lang);
  await waitFor(() => expect(tabellenLinks(document.body)).toHaveLength(derArt.length), lang);
});

test('Linienliste eines Verkehrsmittels: Wer von einer Tabelle zurückkommt, findet auch die nachgeladenen Linien wieder vor', async () => {
  const vm = groesstes();
  const derArt = linien.filter((l) => l.verkehrsmittel === vm);
  expect(derArt.length).toBeGreaterThan(1); // sonst prüfte der Test nichts
  const urspruenglich = globalThis.fetch;
  verbinde(fabrik({ seitenGroesse: 1 }));
  const seite = () =>
    render(
      <MemoryRouter initialEntries={[`/v/${vm}?gruppe=keine`]}>
        <App />
      </MemoryRouter>,
    );
  try {
    seite();
    const nutzer = userEvent.setup();
    const mehr = () => screen.queryByRole('button', { name: /Weitere/ });
    await waitFor(() => expect(tabellenLinks(document.body)).toHaveLength(1), lang);
    while (tabellenLinks(document.body).length < derArt.length) {
      const bisher = tabellenLinks(document.body).length;
      await nutzer.click(await screen.findByRole('button', { name: /Weitere/ }, lang));
      await waitFor(() => expect(tabellenLinks(document.body).length).toBeGreaterThan(bisher), lang);
    }
    const alle = tabellenLinks(document.body).map((l) => l.getAttribute('href'));

    // Die Seite verlassen und wieder öffnen, wie beim Zurückgehen von einer Tabelle.
    cleanup();
    seite();
    // Sofort wieder alle, in derselben Reihenfolge, und nichts mehr nachzuladen.
    await waitFor(() => expect(tabellenLinks(document.body).map((l) => l.getAttribute('href'))).toEqual(alle), lang);
    expect(mehr()).toBeNull();
  } finally {
    globalThis.fetch = urspruenglich;
  }
});

const suchfeld = () => screen.getByRole('searchbox', { name: /suchen/ }) as HTMLInputElement;

test('Suche von einer anderen Seite: führt zu den Treffern, das Feld behält Fokus und Text', async () => {
  render(
    <MemoryRouter initialEntries={['/gesamt']}>
      <App />
    </MemoryRouter>,
  );
  const nutzer = userEvent.setup();
  const linie = linien[0]!;
  await nutzer.type(await screen.findByRole('searchbox', { name: /suchen/ }, lang), linie.name);
  const ziel = `/tabelle/${encodeURIComponent(linie.vorlagen[0]!.id)}`;
  await waitFor(() => expect(screen.getAllByRole('link').some((a) => a.getAttribute('href') === ziel)).toBe(true), lang);
  expect(suchfeld().value).toBe(linie.name);
  expect(document.activeElement).toBe(suchfeld());
});

test('Suchtext mit Sonderzeichen steht nach dem Wechsel unverändert im Feld', async () => {
  render(
    <MemoryRouter initialEntries={['/gesamt']}>
      <App />
    </MemoryRouter>,
  );
  const nutzer = userEvent.setup();
  await nutzer.type(await screen.findByRole('searchbox', { name: /suchen/ }, lang), 'A&B #1/2 x');
  await waitFor(() => expect(suchfeld().value).toBe('A&B #1/2 x'), lang);
  // Erst die Startseite kennt Treffer; dort steht der Text nach dem Wechsel.
  expect(screen.queryByRole('group')).toBeNull();
});

test('eine geöffnete Adresse mit Suchtext zeigt die Treffer, ohne den Fokus ins Suchfeld zu ziehen', async () => {
  const linie = linien[0]!;
  render(
    <MemoryRouter initialEntries={[`/?suche=${encodeURIComponent(linie.name)}`]}>
      <App />
    </MemoryRouter>,
  );
  const ziel = `/tabelle/${encodeURIComponent(linie.vorlagen[0]!.id)}`;
  await waitFor(() => expect(screen.getAllByRole('link').some((a) => a.getAttribute('href') === ziel)).toBe(true), lang);
  expect(suchfeld().value).toBe(linie.name);
  expect(document.activeElement).not.toBe(suchfeld());
});
