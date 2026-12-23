// @vitest-environment jsdom
import { afterEach, beforeAll, expect, test } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { ADMIN_TEST_PASSWORT, bereiteAdminAppVor } from '../../../server/src/testdaten/adminApp';
import { meldeAn } from '../admin/adminApi';
import { verbinde } from '../admin/testhilfe';
import { ladeLinien, ladeTabelle } from '../api';
import { App } from '../App';
import { filtereStartZiel } from '../startZiel';

let folge: string[];
let titel: Map<string, string>;
let gegenVon: Map<string, string | null>;

beforeAll(async () => {
  Element.prototype.scrollTo = () => {};
  verbinde((await bereiteAdminAppVor())());
  const linien = (await ladeLinien({})).linien;
  folge = linien.flatMap((l) => l.vorlagen.map((v) => v.id));
  titel = new Map(linien.flatMap((l) => l.vorlagen.map((v) => [v.id, v.titel] as [string, string])));
  gegenVon = new Map(linien.flatMap((l) => l.vorlagen.map((v) => [v.id, v.gegenrichtungId] as [string, string | null])));
});

afterEach(cleanup);

const lang = { timeout: 5000 };
let adresse = '';
function Ort() {
  const ort = useLocation();
  adresse = ort.pathname + ort.search;
  return null;
}

test('Blättern: „nächste“ führt zur folgenden Tabelle und behält die Verkehrstage; am Anfang gibt es keine vorige', async () => {
  render(
    <MemoryRouter initialEntries={[`/tabelle/${folge[0]}?tage=sa`]}>
      <App />
      <Ort />
    </MemoryRouter>,
  );
  const nutzer = userEvent.setup();
  const naechste = await screen.findByRole('link', { name: /^Nächste Tabelle/ }, lang);
  expect(screen.queryByRole('link', { name: /^Vorige Tabelle/ })).toBeNull();
  await nutzer.click(naechste);
  await waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(titel.get(folge[1]!)), lang);
  expect(adresse).toBe(`/tabelle/${encodeURIComponent(folge[1]!)}?tage=sa`);

  // Von dort geht es zurück zur ersten.
  await nutzer.click(await screen.findByRole('link', { name: /^Vorige Tabelle/ }, lang));
  await waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(titel.get(folge[0]!)), lang);
});

test('der Einstieg in die Vorlage des Servers erscheint erst mit Anmeldung und führt in deren Editor', async () => {
  sessionStorage.clear();
  const zumEditor = () => screen.queryAllByRole('link').filter((a) => (a.getAttribute('href') ?? '').startsWith('/admin/vorlagen/'));
  const zeige = () =>
    render(
      <MemoryRouter initialEntries={[`/tabelle/${folge[0]}`]}>
        <App />
        <Ort />
      </MemoryRouter>,
    );

  zeige();
  // Der Einstieg für alle steht da; bis dahin ist auch die Sitzung abgefragt.
  await waitFor(() => expect(screen.queryAllByRole('link').some((a) => a.getAttribute('href')?.startsWith('/eigene/neu'))).toBe(true), lang);
  await screen.findByRole('table', {}, lang);
  expect(zumEditor()).toHaveLength(0);

  cleanup();
  await meldeAn(ADMIN_TEST_PASSWORT);
  zeige();
  const nutzer = userEvent.setup();
  const serverweg = await waitFor(() => zumEditor()[0] ?? Promise.reject(new Error('kein Einstieg')), lang);
  // Die eigene Kopie bleibt daneben wählbar.
  expect(screen.queryAllByRole('link').some((l) => l.getAttribute('href')?.startsWith('/eigene/neu'))).toBe(true);
  await nutzer.click(serverweg);
  expect(adresse).toBe(`/admin/vorlagen/${encodeURIComponent(folge[0]!)}/bearbeiten`);
  // Angemeldet öffnet sich der Editor, nicht die Anmeldung.
  await screen.findByRole('button', { name: /^speichern$/i }, lang);
});

test('Start und Ziel per Kontextmenü: nur Fahrten über beide Halte; die Wahl steht in der Adresse und übersteht den Wechsel der Tage', async () => {
  sessionStorage.clear();
  // Eine Tabelle und ein Haltepaar suchen, bei dem der Filter Fahrten wegnimmt, aber nicht alle.
  let fall: { id: string; von: string; nach: string; alle: number; bleiben: number } | undefined;
  for (const id of folge) {
    const t = await ladeTabelle(id, 'mo-fr', false, false);
    const namen = [...new Set(t.zeilen.map((z) => z.name))];
    for (const von of namen) {
      for (const nach of namen) {
        const bleiben = von === nach ? 0 : filtereStartZiel(t, { von, nach }).spalten.length;
        if (!fall && bleiben > 0 && bleiben < t.spalten.length) fall = { id, von, nach, alle: t.spalten.length, bleiben };
      }
    }
    if (fall) break;
  }
  expect(fall).toBeDefined();
  const { id, von, nach, alle, bleiben } = fall!;

  render(
    <MemoryRouter initialEntries={[`/tabelle/${id}?tage=mo-fr`]}>
      <App />
      <Ort />
    </MemoryRouter>,
  );
  const nutzer = userEvent.setup();
  await screen.findByRole('table', {}, lang);
  const fahrten = () => screen.getAllByRole('columnheader').length - 1;
  const gewaehlt = () => {
    const p = new URLSearchParams(adresse.split('?')[1] ?? '');
    return { von: p.get('von'), nach: p.get('nach') };
  };
  const waehle = async (halt: string, eintrag: number) => {
    const kopf = screen.getAllByRole('rowheader').find((h) => h.firstElementChild?.textContent === halt)!;
    fireEvent.contextMenu(kopf);
    await nutzer.click(within(screen.getByRole('menu')).getAllByRole('menuitem')[eintrag]!);
    expect(screen.queryByRole('menu')).toBeNull();
  };
  expect(fahrten()).toBe(alle);

  // Mit dem Start allein bleibt alles stehen.
  await waehle(von, 0);
  expect(fahrten()).toBe(alle);
  await waehle(nach, 1);
  expect(fahrten()).toBe(bleiben);
  expect(gewaehlt()).toEqual({ von, nach });

  // Der dritte Eintrag hebt die Wahl auf.
  await waehle(von, 2);
  expect(fahrten()).toBe(alle);
  expect(gewaehlt()).toEqual({ von: null, nach: null });

  // Andere Verkehrstage behalten die Wahl.
  await waehle(von, 0);
  const andere = within(screen.getByRole('group', { name: 'Verkehrstage' }))
    .getAllByRole('button')
    .find((k) => k.getAttribute('aria-pressed') === 'false')!;
  await nutzer.click(andere);
  await waitFor(() => expect(adresse).not.toContain('tage=mo-fr'));
  expect(gewaehlt()).toEqual({ von, nach: null });
});

const tagKoepfe = () => [...document.querySelectorAll<HTMLElement>('th[data-tag]')].map((th) => th.dataset.tag);

test('Fortlaufend: die Nachbartage werden nachgeladen, am Ende des Fahrplanzeitraums ist Schluss', async () => {
  // Der Testfahrplan endet am 3.1.2027. Ohne Layout (jsdom) gilt jeder Rand als nah: Es wird geladen, so weit es geht.
  render(
    <MemoryRouter initialEntries={[`/tabelle/${folge[0]}?tage=laufend:2027-01-02`]}>
      <App />
    </MemoryRouter>,
  );
  await waitFor(() => {
    expect(tagKoepfe()).toContain('2027-01-01');
    expect(tagKoepfe()).toContain('2027-01-03');
  }, lang);
  // Bis zum Beginn des Fahrplans zurück, lückenlos und in der Reihenfolge der Tage; darüber hinaus nichts.
  await waitFor(() => expect(tagKoepfe()[0]).toBe('2026-12-21'), lang);
  expect(tagKoepfe()).toHaveLength(14);
  expect(tagKoepfe()).toEqual([...tagKoepfe()].sort());
  expect(tagKoepfe().at(-1)).toBe('2027-01-03');
});

test('Fortlaufend: ein Sprung steht in der Adresse und die Ansicht bleibt fortlaufend', async () => {
  sessionStorage.setItem('kursbuch.steuerung', '1');
  render(
    <MemoryRouter initialEntries={[`/tabelle/${folge[0]}?tage=laufend:2026-12-22`]}>
      <App />
      <Ort />
    </MemoryRouter>,
  );
  const nutzer = userEvent.setup();
  await waitFor(() => expect(tagKoepfe()).toContain('2026-12-22'), lang);
  const gruppe = await screen.findByRole('group', { name: 'Verkehrstage' }, lang);
  await nutzer.click(within(gruppe).getAllByRole('button')[0]!);
  fireEvent.change(document.querySelector<HTMLInputElement>('input[type="date"]')!, { target: { value: '2026-12-30' } });
  await nutzer.click(screen.getByRole('button', { name: 'Springen' }));
  await waitFor(() => expect(new URLSearchParams(adresse.split('?')[1]).get('tage')).toBe('laufend:2026-12-30'), lang);
  await waitFor(() => expect(tagKoepfe()).toContain('2026-12-30'), lang);
  sessionStorage.clear();
});

test('Fortlaufend: die Gegenrichtung öffnet sich an dem Tag, der gerade zu sehen ist', async () => {
  const mitGegen = folge.find((id) => titel.has(id) && gegenVon.get(id));
  expect(mitGegen).toBeDefined();
  render(
    <MemoryRouter initialEntries={[`/tabelle/${mitGegen}?tage=laufend:2026-12-22`]}>
      <App />
      <Ort />
    </MemoryRouter>,
  );
  await waitFor(() => expect(tagKoepfe().at(-1)).toBe('2027-01-03'), lang);
  // Verschieben: Ohne Layout (jsdom) gilt danach der letzte geladene Tag als der sichtbare, das Ende des Testfahrplans.
  const rahmen = document.querySelector('[data-tag]')!.closest('[role="region"]')!;
  rahmen.scrollLeft = 500;
  fireEvent.scroll(rahmen);
  const gegen = await screen.findByRole('link', { name: 'Gegenrichtung' }, lang);
  await waitFor(() => expect(new URLSearchParams(gegen.getAttribute('href')!.split('?')[1]).get('tage')).toBe('laufend:2027-01-03'), lang);
  await userEvent.setup().click(gegen);
  await waitFor(() => expect(adresse.startsWith(`/tabelle/${encodeURIComponent(gegenVon.get(mitGegen!)!)}`)).toBe(true), lang);
  await waitFor(() => expect(tagKoepfe()).toContain('2027-01-03'), lang);
});
