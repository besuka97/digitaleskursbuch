// @vitest-environment jsdom
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { FEEDLISTE_DATEI } from '../../../server/src/import/feedliste';
import { leseKatalog } from '../../../server/src/import/katalog';
import { ADMIN_TEST_PASSWORT } from '../../../server/src/testdaten/adminApp';
import { leererBetrieb } from '../../../server/src/testdaten/betriebApp';
import { minifeedOrdner } from '../../../server/src/testdaten/minifeed';
import { meldeAn, oeffne } from './testhilfe';

let betrieb: ReturnType<typeof leererBetrieb> | undefined;
afterEach(() => {
  cleanup();
  betrieb?.schliesse();
});

const lang = { timeout: 8000 };
const bereich = (name: RegExp) => screen.findByRole('region', { name }, lang);

/** Das Verzeichnis von Transitous, wie es der Server abruft (Ausschnitt). */
const VERZEICHNIS = `<a href="scripts/">scripts/</a>      21-Dec-2026 23:00      -
<a href="de_KVV.gtfs.zip">de_KVV.gtfs.zip</a>      20-Dec-2026 07:51      26812896
<a href="fr_Lyon-TCL.gtfs.zip">fr_Lyon-TCL.gtfs.zip</a>      19-Dec-2026 10:00      9000000`;

async function oeffneImport() {
  betrieb = leererBetrieb({ katalog: async () => leseKatalog(VERZEICHNIS) });
  const nutzer = oeffne(betrieb.app, '/admin/import');
  await meldeAn(nutzer, ADMIN_TEST_PASSWORT);
  return nutzer;
}

test('ein Feed aus dem Katalog kommt mit Kennung und Land in die Liste und lässt sich wieder entfernen', async () => {
  const nutzer = await oeffneImport();
  await nutzer.click(await screen.findByRole('button', { name: /katalog laden/i }, lang));
  await nutzer.click(await screen.findByRole('button', { name: 'fr_Lyon-TCL hinzufügen' }, lang));

  const liste = await bereich(/feeds für den nächsten import/i);
  const eintrag = await within(liste).findByText('fr-lyon-tcl', {}, lang);
  // Der Feed steht unter seinem Land.
  expect(within(eintrag.closest('div')!).getByRole('heading').textContent).toBe('Frankreich');
  // Im Katalog lässt er sich kein zweites Mal wählen.
  expect((screen.getByRole('button', { name: 'fr_Lyon-TCL hinzufügen' }) as HTMLButtonElement).disabled).toBe(true);

  await nutzer.click(within(liste).getByRole('button', { name: 'fr-lyon-tcl entfernen' }));
  await waitFor(() => expect(within(liste).queryByText('fr-lyon-tcl')).toBeNull(), lang);
});

test('ein gestarteter Import zeigt seinen Fortschritt, danach sind die Feeds in Betrieb', async () => {
  // Ein Feed, wie ihn ein Import von der Kommandozeile hinterlassen hat.
  betrieb = leererBetrieb();
  writeFileSync(join(betrieb.daten, FEEDLISTE_DATEI), JSON.stringify([{ kennung: 'de-mini', quelle: minifeedOrdner }]));
  const nutzer = oeffne(betrieb.app, '/admin/import');
  await meldeAn(nutzer, ADMIN_TEST_PASSWORT);

  const inBetrieb = await bereich(/in betrieb/i);
  expect(within(inBetrieb).queryByText('de-mini')).toBeNull();
  const start = (await screen.findByRole('button', { name: /^import starten/i }, lang)) as HTMLButtonElement;
  await nutzer.click(start);

  await within(inBetrieb).findByText('de-mini', {}, lang);
  expect(within(inBetrieb).getByRole('heading', { level: 3 }).textContent).toBe('Deutschland');
  // Der Fortschritt des Imports bleibt nachlesbar, ein weiterer Import ist möglich.
  expect(screen.getByRole('log').textContent).toMatch(/stop_times\.txt/);
  await waitFor(() => expect((screen.getByRole('button', { name: /^import starten/i }) as HTMLButtonElement).disabled).toBe(false), lang);
});

test('der Stichtag eines Feeds wird in der Feed-Liste gespeichert und lässt sich wieder wegnehmen', async () => {
  betrieb = leererBetrieb();
  const datei = join(betrieb.daten, FEEDLISTE_DATEI);
  writeFileSync(datei, JSON.stringify([{ kennung: 'de-mini', quelle: minifeedOrdner }]));
  const nutzer = oeffne(betrieb.app, '/admin/import');
  await meldeAn(nutzer, ADMIN_TEST_PASSWORT);
  const gespeichert = () => (JSON.parse(readFileSync(datei, 'utf8')) as { tabellenAb?: string }[])[0]!.tabellenAb;

  const feld = (await screen.findByLabelText('de-mini: Tabellen ab Stichtag', {}, lang)) as HTMLInputElement;
  fireEvent.change(feld, { target: { value: '2026-12-13' } });
  await waitFor(() => expect(gespeichert()).toBe('2026-12-13'), lang);
  // Die Quelle auf dem Server bleibt dabei stehen.
  expect((JSON.parse(readFileSync(datei, 'utf8')) as { quelle: string }[])[0]!.quelle).toBe(minifeedOrdner);

  fireEvent.change(screen.getByLabelText('de-mini: Tabellen ab Stichtag'), { target: { value: '' } });
  await waitFor(() => expect(gespeichert()).toBeUndefined(), lang);
});

test('welche Verkehrsmittel ein Feed auslässt, lässt sich ankreuzen und steht danach in der Feed-Liste', async () => {
  betrieb = leererBetrieb();
  const datei = join(betrieb.daten, FEEDLISTE_DATEI);
  writeFileSync(datei, JSON.stringify([{ kennung: 'de-mini', quelle: minifeedOrdner, ohneVerkehrsmittel: ['sbahn'] }]));
  const nutzer = oeffne(betrieb.app, '/admin/import');
  await meldeAn(nutzer, ADMIN_TEST_PASSWORT);
  const gespeichert = () => (JSON.parse(readFileSync(datei, 'utf8')) as { ohneVerkehrsmittel?: string[] }[])[0]!.ohneVerkehrsmittel;
  const haken = (name: string) => screen.getByRole('checkbox', { name: `de-mini: ${name} auslassen`, hidden: true }) as HTMLInputElement;

  // Was in der Datei steht, ist angekreuzt.
  await waitFor(() => expect(haken('S-Bahn').checked).toBe(true), lang);
  fireEvent.click(haken('Regionalverkehr'));
  await waitFor(() => expect(gespeichert()).toEqual(['regionalverkehr', 'sbahn']), lang);
  await waitFor(() => expect(haken('Regionalverkehr').checked).toBe(true), lang);

  fireEvent.click(haken('Regionalverkehr'));
  await waitFor(() => expect(gespeichert()).toEqual(['sbahn']), lang);
  fireEvent.click(haken('S-Bahn'));
  await waitFor(() => expect(gespeichert()).toBeUndefined(), lang);
});
