// @vitest-environment jsdom
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import type { LinienSeite, Tabelle } from '@kursbuch/shared';
import { ADMIN_TEST_PASSWORT } from '../../../server/src/testdaten/adminApp';
import { minifeedBetrieb } from '../../../server/src/testdaten/betriebApp';
import { meldeAn, oeffne } from './testhilfe';

let betrieb: Awaited<ReturnType<typeof minifeedBetrieb>> | undefined;
afterEach(() => {
  cleanup();
  betrieb?.schliesse();
});

const lang = { timeout: 8000 };

async function oeffneDaten(adresse: string, vorStart?: (daten: string) => void) {
  betrieb = await minifeedBetrieb(vorStart);
  const nutzer = oeffne(betrieb.app, adresse);
  await meldeAn(nutzer, ADMIN_TEST_PASSWORT);
  const app = betrieb.app;
  const linie = async (name: string) =>
    ((await app.inject('/api/linien')).json() as LinienSeite).linien.find((l) => l.unternehmen === 'Verkehrsbetriebe A' && l.name === name)!;
  return { nutzer, linie };
}

test('aus dem Vorlagenbaum kommend steht die Linie bereit; die gespeicherte Farbe gilt danach für Fahrgäste', async () => {
  const { nutzer, linie } = await oeffneDaten(`/admin/daten/linienfarben?${new URLSearchParams({ unternehmen: 'Verkehrsbetriebe A', linie: '1' })}`);
  const farben = await screen.findByRole('region', { name: 'Linienfarben' }, lang);
  expect((within(farben).getByLabelText('Unternehmen, Zeile 1') as HTMLInputElement).value).toBe('Verkehrsbetriebe A');
  expect((within(farben).getByLabelText('Linie, Zeile 1') as HTMLInputElement).value).toBe('1');

  await nutzer.type(within(farben).getByLabelText('Farbe, Zeile 1'), '00aa55');
  await nutzer.click(within(farben).getByRole('button', { name: 'Speichern' }));
  await within(farben).findByRole('status', {}, lang);
  expect((await linie('1')).farbe).toBe('00aa55');
});

test('eine neue Vorgabe stellt die Linie um; eine unvollständige Zeile meldet den Fehler und ändert nichts', async () => {
  const { nutzer, linie } = await oeffneDaten('/admin/daten/verkehrsmittel');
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

test('eine neue Gattungsregel, nach oben geschoben, gilt nach dem Speichern für Fahrgäste', async () => {
  const { nutzer, linie } = await oeffneDaten('/admin/daten/gattungen');
  const bereich = await screen.findByRole('region', { name: 'Zuggattungen' }, lang);
  const vorher = within(bereich).getAllByRole('listitem').length;
  await nutzer.click(within(bereich).getByRole('button', { name: 'Regel hinzufügen' }));
  const neu = vorher + 1;
  await nutzer.selectOptions(within(bereich).getByLabelText(`Verkehrsmittel, Regel ${neu}`), 'tram');
  await nutzer.type(within(bereich).getByLabelText(`Typ im Feed, Regel ${neu}`), '0, 900');
  await nutzer.type(within(bereich).getByLabelText(`Gattung, Regel ${neu}`), 'Tram');
  // Ganz nach oben: Die erste passende Regel entscheidet.
  for (let i = neu; i > 1; i--) await nutzer.click(within(bereich).getByRole('button', { name: `Regel ${i} nach oben` }));
  expect((within(bereich).getByLabelText('Gattung, Regel 1') as HTMLInputElement).value).toBe('Tram');
  await nutzer.click(within(bereich).getByRole('button', { name: 'Speichern' }));
  await within(bereich).findByRole('status', {}, lang);

  const id = (await linie('1')).vorlagen[0]!.id;
  const tabelle = (await betrieb!.app.inject(`/api/tabelle/${id}?tage=mo-fr`)).json() as Tabelle;
  expect(new Set(tabelle.spalten.map((s) => s.gattung))).toEqual(new Set(['Tram']));
});

/** Die Linienfarben-Sammlung führt die drei Linien „21“ unter einem Kürzel: Daraus entsteht ein Vorschlag. */
const mitKuerzel = (systeme?: object) => (daten: string) => {
  mkdirSync(join(daten, 'linienfarben'));
  const zeile = (firma: string) => `stadtbus-x,21,,,#0069b9,#ffffff,,pill,,1,${firma}`;
  writeFileSync(
    join(daten, 'linienfarben', 'line-colors.csv'),
    ['shortOperatorName,lineName,hafasOperatorCode,hafasLineId,backgroundColor,textColor,borderColor,shape,wikidataQid,delfiAgencyID,delfiAgencyName', zeile('Verkehrsbetriebe A'), zeile('Taxi B'), zeile('Busbetrieb C')].join('\n'),
  );
  if (systeme) writeFileSync(join(daten, 'systeme.json'), JSON.stringify(systeme));
};
/** Unter welchem System stehen die Linien „21“ für Fahrgäste? */
const systemeDer21 = async () =>
  ((await betrieb!.app.inject('/api/linien?gruppe=system')).json() as LinienSeite).linien.filter((l) => l.name === '21').map((l) => l.system ?? null);

test('ein Vorschlag wird als neues System übernommen: ohne Namen lehnt das Speichern ab, mit Namen gilt es für Fahrgäste', async () => {
  const { nutzer } = await oeffneDaten('/admin/daten/systeme', mitKuerzel());
  const bereich = await screen.findByRole('region', { name: 'Systeme' }, lang);
  await nutzer.click(await within(bereich).findByRole('button', { name: /Vorschlag 1 als neues System/ }, lang));
  await nutzer.click(within(bereich).getByRole('button', { name: 'Speichern' }));
  await within(bereich).findByRole('alert', {}, lang);
  // Zwei der drei Linien „21“ sind befahren und stehen in den Listen.
  expect(await systemeDer21()).toEqual([null, null]);

  await nutzer.type(within(bereich).getByLabelText('Name, System 1'), 'Stadtbus X');
  await nutzer.click(within(bereich).getByRole('button', { name: 'Speichern' }));
  await within(bereich).findByRole('status', {}, lang);
  expect(await systemeDer21()).toEqual(['Stadtbus X', 'Stadtbus X']);
});

test('ein Vorschlag lässt sich einem bestehenden System anhängen', async () => {
  const bestehend = { systeme: [{ name: 'Stadtnetz A', auswahl: [{ unternehmen: 'Verkehrsbetriebe A', linien: ['1'] }] }] };
  const { nutzer } = await oeffneDaten('/admin/daten/systeme', mitKuerzel(bestehend));
  const bereich = await screen.findByRole('region', { name: 'Systeme' }, lang);
  await nutzer.selectOptions(await within(bereich).findByLabelText('Vorschlag 1 zu System', {}, lang), 'Stadtnetz A');
  await nutzer.click(within(bereich).getByRole('button', { name: 'Speichern' }));
  await within(bereich).findByRole('status', {}, lang);
  expect(await systemeDer21()).toEqual(['Stadtnetz A', 'Stadtnetz A']);
  // Die bisherige Auswahl bleibt: die Linie 1 und die beiden 21.
  expect(((await betrieb!.app.inject(`/api/linien?system=${encodeURIComponent('Stadtnetz A')}`)).json() as LinienSeite).verschieden).toBe(3);
});

test('ungespeicherte Eingaben überstehen den Wechsel der Unterseite; die abgelehnte Zeile ist markiert, bis sie stimmt', async () => {
  const { nutzer, linie } = await oeffneDaten('/admin/daten/verkehrsmittel');
  const reiter = await screen.findByRole('navigation', { name: 'Daten' }, lang);
  const bereich = await screen.findByRole('region', { name: 'Verkehrsmittel' }, lang);
  const offen = () => within(reiter).queryByLabelText('ungespeichert');
  expect(offen()).toBeNull();

  // Zeile 1 stimmt, Zeile 2 hat kein Unternehmen.
  for (const _ of [1, 2]) await nutzer.click(within(bereich).getByRole('button', { name: 'Vorgabe hinzufügen' }));
  await nutzer.type(within(bereich).getByLabelText('Unternehmen, Zeile 1'), 'Verkehrsbetriebe A');
  await nutzer.type(within(bereich).getByLabelText('Linie, Zeile 1'), '1');
  await nutzer.selectOptions(within(bereich).getByLabelText('Richtig ist, Zeile 1'), 'ubahn');
  expect(offen()).not.toBeNull();

  await nutzer.click(within(reiter).getByRole('link', { name: /Zuggattungen/ }));
  await screen.findByRole('region', { name: 'Zuggattungen' });
  await nutzer.click(within(reiter).getByRole('link', { name: /Verkehrsmittel/ }));
  expect((within(await screen.findByRole('region', { name: 'Verkehrsmittel' })).getByLabelText('Linie, Zeile 1') as HTMLInputElement).value).toBe('1');

  const markiert = () => within(bereich).getAllByLabelText(/^Unternehmen, Zeile/).map((feld) => feld.closest('tr')!.hasAttribute('data-fehler'));
  await nutzer.click(within(bereich).getByRole('button', { name: 'Speichern' }));
  await within(bereich).findByRole('alert', {}, lang);
  expect(markiert()).toEqual([false, true]);
  expect(offen()).not.toBeNull();

  await nutzer.click(within(bereich).getByRole('button', { name: 'Zeile 2 entfernen' }));
  expect(markiert()).toEqual([false]);
  await nutzer.click(within(bereich).getByRole('button', { name: 'Speichern' }));
  await within(bereich).findByRole('status', {}, lang);
  await waitFor(() => expect(offen()).toBeNull());
  expect((await linie('1')).verkehrsmittel).toBe('ubahn');
});

test('Linien von Hand: gesuchte Linien lassen sich ankreuzen und nach Rückfrage zusammenführen; danach gibt es für Fahrgäste nur noch die bleibende', async () => {
  const { nutzer, linie } = await oeffneDaten('/admin/daten/verkehrsmittel');
  const bereich = await screen.findByRole('region', { name: 'Linien von Hand' }, lang);
  expect(await linie('21')).toBeDefined();

  await nutzer.type(within(bereich).getByLabelText('Linie suchen'), 'Verkehrsbetriebe');
  await nutzer.click(within(bereich).getByRole('button', { name: 'Suchen' }));
  const haken = async (name: string) => (await within(bereich).findByRole('checkbox', { name: new RegExp(`^${name}, Verkehrsbetriebe A`) }, lang)) as HTMLInputElement;
  await nutzer.click(await haken('1'));
  // Mit einer Linie gibt es nur das Umstufen.
  expect(within(bereich).queryByRole('button', { name: /zusammenführen/ })).toBeNull();
  await nutzer.click(await haken('21'));

  // Die Linie mit den meisten Fahrten bleibt, solange niemand anders wählt.
  expect((within(bereich).getByLabelText('Diese Linie bleibt') as HTMLSelectElement).selectedOptions[0]!.textContent).toMatch(/^1, /);
  const fragen: string[] = [];
  window.confirm = (text?: string) => (fragen.push(text ?? ''), fragen.length > 1);
  // Abgelehnte Rückfrage: nichts geschieht.
  await nutzer.click(within(bereich).getByRole('button', { name: '2 Linien zusammenführen' }));
  expect(await linie('21')).toBeDefined();

  await nutzer.click(within(bereich).getByRole('button', { name: '2 Linien zusammenführen' }));
  await within(bereich).findByRole('status', {}, lang);
  expect(await linie('21')).toBeUndefined();
  expect(await linie('1')).toBeDefined();
  // Die Liste zeigt den neuen Stand: Die aufgegangene Linie steht nicht mehr da.
  expect(within(bereich).queryByRole('checkbox', { name: /^21, Verkehrsbetriebe A/ })).toBeNull();
});
