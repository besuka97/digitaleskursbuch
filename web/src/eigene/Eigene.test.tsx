// @vitest-environment jsdom
import { readdirSync } from 'node:fs';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import type { Tabelle } from '../../../shared/src/index';
import { bereiteAdminAppVor, type AdminAppFabrik } from '../../../server/src/testdaten/adminApp';
import { verbinde } from '../admin/testhilfe';
import { ladeKartenweg, ladeLinien, ladeTabelle } from '../api';
import { entwurfAus, liesEntwurf, merkeEntwurf } from '../karte/entwurf';
import { App } from '../App';
import { browserAblage, eigeneKennungen } from '../editor/browserAblage';
import { ladeVorlage, sucheHalte } from '../editor/editorApi';
import { kopieVon, setzeKopf, setzeOrdner } from '../editor/modell';
import { packeSicherung } from './sicherung';

let fabrik: AdminAppFabrik;
/** Eine öffentliche Linientabelle als Ausgangspunkt. */
let id: string;
let ort = '';

function Ort() {
  const l = useLocation();
  ort = l.pathname + l.search;
  return null;
}

async function starte(adresse: string) {
  verbinde(fabrik());
  render(
    <MemoryRouter initialEntries={[adresse]}>
      <App />
      <Ort />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

beforeEach(async () => {
  Element.prototype.scrollTo = () => {};
  localStorage.clear();
  sessionStorage.clear();
  fabrik = await bereiteAdminAppVor();
  verbinde(fabrik());
  id = (await ladeLinien({})).linien[0]!.vorlagen[0]!.id;
});

afterEach(cleanup);

const lang = { timeout: 5000 };
const verweisNach = (anfang: string) => screen.queryAllByRole('link').filter((a) => (a.getAttribute('href') ?? '').startsWith(anfang));
const haltnamen = async () => {
  const tabelle = await screen.findByRole('table', {}, lang);
  return within(tabelle).getAllByRole('rowheader').map((z) => z.textContent ?? '');
};
/** Legt eine eigene Tabelle als Kopie der öffentlichen an, ohne die Oberfläche. */
const legeEigeneAn = async () => (await browserAblage().legeAn(kopieVon(await ladeVorlage(id)))).id;

test('Tabelle als Kopie anlegen, ändern und wiederfinden', async () => {
  const oeffentlich: Tabelle = await ladeTabelle(id, 'mo-fr', false, false);
  const dateien = readdirSync(fabrik.vorlagenOrdner).length;

  // Einstieg: von der öffentlichen Tabelle aus
  const nutzer = await starte(`/tabelle/${id}`);
  await screen.findByRole('table', {}, lang);
  await nutzer.click((await waitFor(() => verweisNach('/eigene/neu')[0] ?? Promise.reject(new Error('kein Einstieg')), lang))!);

  await waitFor(() => expect(screen.queryAllByRole('button', { name: /^Verschieben: ./ }).length).toBeGreaterThan(2), lang);
  const griff = screen.getAllByRole('button', { name: /^Verschieben: ./ })[0]!;
  const geloescht = griff.getAttribute('aria-label')!.replace('Verschieben: ', '');
  await nutzer.click(within(griff.closest('li')!).getByRole('button', { name: /löschen/i }));
  const speichern = () => screen.getByRole('button', { name: /^speichern$/i }) as HTMLButtonElement;
  await waitFor(() => expect(speichern().disabled).toBe(false), lang);
  await nutzer.click(speichern());
  await waitFor(() => expect(eigeneKennungen()).toHaveLength(1), lang);
  await waitFor(() => expect(speichern().disabled).toBe(true), lang);

  // Nichts davon liegt auf dem Server.
  expect(readdirSync(fabrik.vorlagenOrdner).length).toBe(dateien);
  // Die Liste kennt die Linie der Tabelle samt Farbe, ohne den Server zu fragen.
  const eintrag = (await browserAblage().liste())[0]!;
  expect(eintrag.linien).toEqual([expect.objectContaining({ name: oeffentlich.linie.name, verkehrsmittel: oeffentlich.linie.verkehrsmittel, farbe: oeffentlich.linie.farbe })]);

  // Neuer Besuch: Die Tabelle steht in der Liste und lässt sich öffnen.
  cleanup();
  const eigene = `/eigene/${eigeneKennungen()[0]!}`;
  const spaeter = await starte('/eigene');
  await waitFor(() => expect(verweisNach(eigene).length).toBeGreaterThan(0), lang);
  await spaeter.click(verweisNach(eigene).find((a) => a.getAttribute('href') === eigene)!);
  const namen = await haltnamen();
  expect(oeffentlich.zeilen.map((z) => z.name)).toContain(geloescht);
  expect(namen.some((n) => n.includes(geloescht))).toBe(false);
  expect(namen.length).toBeGreaterThan(1);
});

test('Tagesart wechseln auf der eigenen Tabelle rechnet neu', async () => {
  const eigene = await legeEigeneAn();
  const nutzer = await starte(`/eigene/${eigene}`);
  await screen.findByRole('table', {}, lang);

  const samstag = screen.getByRole('button', { name: 'Sa' });
  expect(samstag.getAttribute('aria-pressed')).toBe('false');
  await nutzer.click(samstag);

  await waitFor(() => expect(ort).toBe(`/eigene/${eigene}?tage=sa`));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Sa' }).getAttribute('aria-pressed')).toBe('true'), lang);
  expect((await haltnamen()).length).toBeGreaterThan(1);
});

test('Löschen entfernt die Tabelle erst nach Rückfrage', async () => {
  const eigene = await legeEigeneAn();
  const nutzer = await starte('/eigene');
  await waitFor(() => expect(verweisNach(`/eigene/${eigene}`).length).toBeGreaterThan(0), lang);

  window.confirm = () => false;
  await nutzer.click(screen.getByRole('button', { name: /löschen/i }));
  expect(eigeneKennungen()).toEqual([eigene]);

  window.confirm = () => true;
  await nutzer.click(screen.getByRole('button', { name: /löschen/i }));
  await waitFor(() => expect(verweisNach(`/eigene/${eigene}`)).toHaveLength(0));
  expect(eigeneKennungen()).toEqual([]);
});

test('lässt sich eine eigene Tabelle nicht rechnen, führt die Fehlerseite zum Bearbeiten', async () => {
  const vorlage = kopieVon(await ladeVorlage(id)) as { timetable: { routeSections: { rows: Record<string, unknown>[] }[] } };
  // Vom Server abgelehnt: Gruppennummer außerhalb des Erlaubten.
  vorlage.timetable.routeSections[0]!.rows[0]!.requiredInGroups = [99];
  const eigene = (await browserAblage().legeAn(vorlage as never)).id;
  await starte(`/eigene/${eigene}`);
  await waitFor(() => expect(verweisNach(`/eigene/${eigene}/bearbeiten`).length).toBeGreaterThan(0), lang);
  expect(screen.queryByRole('table')).toBeNull();
});

test('ein unlesbarer Eintrag im Speicher lässt sich aus der Liste löschen', async () => {
  localStorage.setItem('kursbuch.eigene.kaputt', '{kein json');
  const eigene = await legeEigeneAn();
  const nutzer = await starte('/eigene');
  await waitFor(() => expect(verweisNach(`/eigene/${eigene}`).length).toBeGreaterThan(0), lang);

  window.confirm = () => true;
  await nutzer.click(screen.getByRole('button', { name: /unlesbar.*löschen/i }));
  await waitFor(() => expect(eigeneKennungen()).toEqual([eigene]));
});

test('eine eigene Tabelle gilt für beide Richtungen: Die Liste führt zur Gegenrichtung, die die Halte umgekehrt zeigt; Ordner fassen Tabellen zusammen', async () => {
  const ablage = browserAblage();
  const eigene = await legeEigeneAn();
  const g = await ablage.lade(eigene);
  await ablage.speichere(eigene, setzeOrdner(g.vorlage, 'Pfalz'), g.stand);
  const andere = (await ablage.legeAn(setzeKopf(kopieVon(await ladeVorlage(id)), { title: 'Ohne Ordner' }))).id;

  const nutzer = await starte('/eigene');
  // Die Tabelle steht in ihrem Ordner, die andere außerhalb.
  const ordner = (await screen.findByText('Pfalz', {}, lang)).closest('details')!;
  expect(within(ordner).queryAllByRole('link').some((a) => a.getAttribute('href') === `/eigene/${eigene}`)).toBe(true);
  expect(within(ordner).queryAllByRole('link').some((a) => a.getAttribute('href') === `/eigene/${andere}`)).toBe(false);
  expect(verweisNach(`/eigene/${andere}`).length).toBeGreaterThan(0);

  const hin = (await ladeTabelle(id, 'mo-fr', false, false)).zeilen.map((z) => z.name);
  await nutzer.click(within(ordner).getAllByRole('link').find((a) => a.getAttribute('href') === `/eigene/${eigene}/gegen`)!);
  // Die Zeilen über den Halten (Tage, Linie) zählen nicht mit.
  // Am ersten und letzten Halt steht hinter dem Namen „ab“ bzw. „an“.
  const zurueck = (await haltnamen()).map((n) => (hin.includes(n) ? n : n.replace(/(an|ab)$/, ''))).filter((n) => hin.includes(n));
  expect(zurueck).toEqual([...hin].reverse());
});

test('Dateien lassen sich auf die Liste ziehen: Eine Sicherung und eine einzelne Vorlage kommen als Tabellen dazu', async () => {
  const vorlage = kopieVon(await ladeVorlage(id));
  const ablage = browserAblage();
  await ablage.legeAn(setzeKopf(vorlage, { title: 'Aus der Sicherung' }));
  const archiv = new File([packeSicherung(ablage.alle()) as BlobPart], 'sicherung.zip');
  const einzeln = new File([JSON.stringify(setzeKopf(vorlage, { title: 'Einzelne Vorlage' }))], 'einzeln.json');
  localStorage.clear();

  await starte('/eigene');
  const seite = await screen.findByRole('main', {}, lang);
  fireEvent.drop(seite, { dataTransfer: { types: ['Files'], files: [archiv, einzeln] } });
  // Beide stehen danach in der Liste, je mit ihrem Verweis zur Tabelle.
  // Je Tabelle der Verweis mit ihrem Titel; die Verweise der einzelnen Richtungen tragen eine eigene Beschriftung.
  const titel = () =>
    verweisNach('/eigene/')
      .filter((a) => /^\/eigene\/(?!neu$)[^/]+$/.test(a.getAttribute('href')!) && !a.hasAttribute('aria-label'))
      .map((a) => a.textContent!.trim().replace(/^⇄ /, ''))
      .sort();
  await waitFor(() => expect(titel()).toEqual(['Aus der Sicherung', 'Einzelne Vorlage']), lang);
  expect(eigeneKennungen()).toHaveLength(2);
});

test('eine auf der Karte zusammengestellte Tabelle öffnet als Entwurf mit Gegenrichtung und liegt erst nach „Speichern“ bei den eigenen Tabellen', async () => {
  // Der Weg über zwei Stationen, wie ihn das Anklicken auf der Karte ergibt.
  const enden = await Promise.all(['Hauptbahnhof', 'Durlacher Tor'].map(async (name) => (await sucheHalte(name))[0]!.ref));
  const weg = await ladeKartenweg(enden);
  expect(weg.linien.length).toBeGreaterThan(0);
  merkeEntwurf(entwurfAus(weg, weg.linien));

  const nutzer = await starte('/eigene/entwurf');
  await screen.findByRole('table', {}, lang);
  // Die Zeilen der Stationen, ohne Kopfzeilen und ohne „an“ und „ab“.
  const stationen = async () => (await haltnamen()).flatMap((z) => weg.stationen.filter((s) => z.startsWith(s.name)).map((s) => s.name));
  const hin = await stationen();
  expect(hin).toEqual(weg.stationen.map((s) => s.name));
  expect(hin.length).toBeGreaterThan(2);
  expect(eigeneKennungen()).toHaveLength(0);

  // Die Gegenrichtung entsteht aus dem Entwurf und zeigt die Halte umgekehrt.
  cleanup();
  const zurueck = await starte('/eigene/entwurf/gegen');
  await screen.findByRole('table', {}, lang);
  expect(await stationen()).toEqual([...hin].reverse());
  expect(eigeneKennungen()).toHaveLength(0);

  await zurueck.click(screen.getByRole('button', { name: 'Speichern' }));
  await waitFor(() => expect(eigeneKennungen()).toHaveLength(1), lang);
  await waitFor(() => expect(ort).toBe(`/eigene/${eigeneKennungen()[0]!}/gegen`), lang);
  expect(liesEntwurf()).toBeNull();
  void nutzer;
});
