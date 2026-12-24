// @vitest-environment jsdom
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { linienImBaum, type AdminVorlagenBaum, type AdminVorlagenLinie, type VerkehrsmittelId } from '../../../shared/src/index';
import { landName } from '../land';
import { ADMIN_TEST_PASSWORT, bereiteAdminAppVor, type AdminAppFabrik } from '../../../server/src/testdaten/adminApp';
import { erzeugeVorlagen, ladeBaum, meldeAn as meldeAnApi } from './adminApi';
import { meldeAn, oeffne, verbinde } from './testhilfe';

/** Je Test eine eigene Ablage: Die Tests ändern Vorlagen und Sperrliste. */
let fabrik: AdminAppFabrik;

beforeEach(async () => {
  fabrik = await bereiteAdminAppVor();
});

afterEach(cleanup);

/** Richtet vor dem Öffnen Daten her: an der API angemeldet, ohne Oberfläche. */
async function richteHer<T>(tun: () => Promise<T>): Promise<T> {
  verbinde(fabrik());
  await meldeAnApi(ADMIN_TEST_PASSWORT);
  return tun();
}

/** Alle Knoten des Baums, in Dokumentreihenfolge. */
const knoten = () => screen.queryAllByRole('button').filter((k) => k.hasAttribute('aria-expanded'));
const offen = (k: HTMLElement) => k.getAttribute('aria-expanded') === 'true';
const ausgeblendet = (zeile: HTMLElement) => zeile.getAttribute('data-ausgeblendet') === 'true';

async function oeffneVorlagen() {
  const nutzer = oeffne(fabrik(), '/admin/vorlagen');
  await meldeAn(nutzer, ADMIN_TEST_PASSWORT);
  await waitFor(() => expect(knoten().length).toBeGreaterThan(0));
  return nutzer;
}

/** Eine Linie, deren erste Zeile Hin- und Rückrichtung hat, samt ihrem Verkehrsmittel. */
function eineLinie(baum: AdminVorlagenBaum): { land: string; verkehrsmittel: { id: VerkehrsmittelId; name: string }; linie: AdminVorlagenLinie } {
  for (const land of baum.laender) {
    for (const verkehrsmittel of land.verkehrsmittel) {
      const linie = verkehrsmittel.unternehmen.flatMap((u) => u.linien).find((l) => l.vorlagen[0]!.ids.length === 2);
      if (linie) return { land: land.land, verkehrsmittel, linie };
    }
  }
  throw new Error('Keine Linie mit zwei Richtungen');
}

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Der Knoten der Linie steht unter dem ihres Unternehmens. */
const unternehmensknoten = (l: AdminVorlagenLinie) => screen.getByRole('button', { name: new RegExp(`^${literal(l.unternehmen)} \\(`) });
const linienknoten = (l: AdminVorlagenLinie) =>
  within(unternehmensknoten(l).closest('li')!).getByRole('button', { name: new RegExp(`^${literal(l.name)}( |$)`) });
const zeilenVon = (k: HTMLElement) => within(k.closest('li')!).queryAllByRole('listitem');

/** Öffnet Land, Verkehrsmittel, Unternehmen und Linie und liefert den Linienknoten. */
async function klappeAuf(nutzer: Awaited<ReturnType<typeof oeffneVorlagen>>, ziel: ReturnType<typeof eineLinie>) {
  await nutzer.click(screen.getByRole('button', { name: new RegExp(`^${literal(landName(ziel.land))}`) }));
  await nutzer.click(screen.getByRole('button', { name: new RegExp(`^${literal(ziel.verkehrsmittel.name)}`) }));
  await nutzer.click(unternehmensknoten(ziel.linie));
  await nutzer.click(linienknoten(ziel.linie));
  return linienknoten(ziel.linie);
}

test('Ausblenden einer Zeile wirkt für beide Richtungen, der Knoten bleibt offen', async () => {
  const ziel = eineLinie(await richteHer(ladeBaum));
  const nutzer = await oeffneVorlagen();
  const zeile = zeilenVon(await klappeAuf(nutzer, ziel))[0]!;
  const api = ['Hinrichtung öffnen', 'Rückrichtung öffnen'].map((name) =>
    within(zeile).getByRole('link', { name }).getAttribute('href')!.replace('/tabelle/', '/api/tabelle/'),
  );
  for (const adresse of api) expect((await fetch(adresse)).status).toBe(200);

  await nutzer.click(within(zeile).getByRole('button', { name: 'Ausblenden' }));

  await waitFor(() => expect(ausgeblendet(zeilenVon(linienknoten(ziel.linie))[0]!)).toBe(true));
  const danach = zeilenVon(linienknoten(ziel.linie))[0]!;
  expect(within(danach).getByRole('button', { name: 'Einblenden' })).toBeTruthy();
  expect(within(danach).queryByRole('link', { name: /öffnen/ })).toBeNull();
  for (const adresse of api) expect((await fetch(adresse)).status).toBe(404);
  expect(offen(linienknoten(ziel.linie))).toBe(true);
});

test('eine ganze Linie aus- und einblenden', async () => {
  const ziel = eineLinie(await richteHer(ladeBaum));
  const nutzer = await oeffneVorlagen();
  const li = () => linienknoten(ziel.linie).closest('li')!;
  await klappeAuf(nutzer, ziel);
  const nurAusgeblendete = screen.getByRole('checkbox', { name: /ausgeblendet/i });

  await nutzer.click(within(li()).getByRole('button', { name: 'alle ausblenden' }));
  await waitFor(() => expect(zeilenVon(linienknoten(ziel.linie)).every(ausgeblendet)).toBe(true));
  await nutzer.click(nurAusgeblendete);
  expect(knoten()).toHaveLength(4); // Land, Verkehrsmittel, Unternehmen und diese Linie

  await nutzer.click(within(li()).getByRole('button', { name: 'alle einblenden' }));
  await waitFor(() => expect(knoten()).toHaveLength(0));
  await nutzer.click(nurAusgeblendete);
  expect(zeilenVon(linienknoten(ziel.linie)).some(ausgeblendet)).toBe(false);
});

test('die Suche zeigt nur passende Linien und klappt sie auf', async () => {
  const baum = await richteHer(ladeBaum);
  const linie = linienImBaum(baum).find((l) => l.unternehmen === 'Busbetrieb C')!;
  const nutzer = await oeffneVorlagen();
  expect(knoten().some(offen)).toBe(false);

  await nutzer.type(screen.getByRole('searchbox'), 'busbetrieb c');

  expect(knoten()).toHaveLength(4);
  expect(knoten().every(offen)).toBe(true);
  expect(zeilenVon(linienknoten(linie))).toHaveLength(linie.vorlagen.length);
  // Zuklappen geht auch während der Suche; ohne Suche gilt wieder der Zustand davor.
  await nutzer.click(linienknoten(linie));
  expect(offen(linienknoten(linie))).toBe(false);
  await nutzer.clear(screen.getByRole('searchbox'));
  expect(knoten().length).toBeGreaterThan(0);
  expect(knoten().some(offen)).toBe(false);
});

test('ein abgelehntes Ausblenden wird gemeldet und bleibt nach dem Neuladen stehen', async () => {
  const ziel = eineLinie(await richteHer(ladeBaum));
  const nutzer = await oeffneVorlagen();
  const zeile = () => zeilenVon(linienknoten(ziel.linie))[0]!;
  await klappeAuf(nutzer, ziel);
  writeFileSync(fabrik.sperrlistePfad, 'kein JSON');

  await nutzer.click(within(zeile()).getByRole('button', { name: 'Ausblenden' }));

  expect((await screen.findByRole('alert')).textContent).toContain(fabrik.sperrlistePfad);
  await waitFor(() => expect((within(zeile()).getByRole('button') as HTMLButtonElement).disabled).toBe(false));
  expect(screen.getByRole('alert')).toBeTruthy();
  expect(ausgeblendet(zeile())).toBe(false);
});

test('Fehlende erzeugen holt eine gelöschte Vorlage zurück', async () => {
  const ordner = fabrik.vorlagenOrdner;
  const datei = (readdirSync(ordner, { recursive: true }) as string[]).find((d) => d.endsWith('.json'))!;
  const id = basename(datei, '.json');
  const vorher = await richteHer(async () => (await ladeBaum()).zahlen.sichtbar);
  rmSync(join(ordner, datei));
  // Der Ordner wird beobachtet; erst danach kennt der Server die Vorlage nicht mehr.
  await waitFor(async () => expect((await ladeBaum()).zahlen.sichtbar).toBe(vorher - 1), { timeout: 5000 });
  const nutzer = await oeffneVorlagen();

  await nutzer.click(screen.getByRole('button', { name: /fehlende/i }));

  expect((await screen.findByRole('status')).textContent).toMatch(/\b1\b/);
  await waitFor(async () => expect((await ladeBaum()).zahlen.sichtbar).toBe(vorher));
  expect((await fetch(`/api/tabelle/${id}`)).status).toBe(200);
  expect(existsSync(join(ordner, datei))).toBe(true);
  await nutzer.type(screen.getByRole('searchbox'), 'a');
  expect(screen.queryByRole('status')).toBeNull();
});

test('Strecken erst nach Freigabe: die Zeile ist weg, bis sie eingeblendet wird', async () => {
  const ziel = eineLinie(await richteHer(ladeBaum));
  // Der Minifeed hat keine Strecke: eine von Hand an dieselbe Linie hängen.
  const datei = (readdirSync(fabrik.vorlagenOrdner, { recursive: true }) as string[]).find((d) => basename(d) === `${ziel.linie.vorlagen[0]!.ids[0]}.json`)!;
  const vorlage = JSON.parse(readFileSync(join(fabrik.vorlagenOrdner, datei), 'utf8')) as { kursbuch: Record<string, unknown> };
  vorlage.kursbuch = { ...vorlage.kursbuch, art: 'strecke', linien: [vorlage.kursbuch.linie], gegenrichtungId: undefined };
  writeFileSync(join(fabrik.vorlagenOrdner, 'strecke-test.json'), JSON.stringify(vorlage));
  // Der Ordner wird beobachtet; erst danach kennt der Server die neue Vorlage.
  await waitFor(async () => expect((await fetch('/api/tabelle/strecke-test')).status).toBe(200), { timeout: 5000 });
  const nutzer = await oeffneVorlagen();
  await klappeAuf(nutzer, ziel);
  const zeile = () =>
    zeilenVon(linienknoten(ziel.linie)).find((z) => z.getAttribute('data-ausgeblendet') === 'true' || z.querySelector('a[href="/tabelle/strecke-test"]'))!;
  const kaestchen = () => screen.getByRole('checkbox', { name: 'Strecken' }) as HTMLInputElement;

  await nutzer.click(kaestchen());

  await waitFor(() => expect(ausgeblendet(zeile())).toBe(true));
  expect(kaestchen().checked).toBe(true);
  expect((await fetch('/api/tabelle/strecke-test')).status).toBe(404);
  expect(offen(linienknoten(ziel.linie))).toBe(true);

  await nutzer.click(within(zeile()).getByRole('button', { name: 'Einblenden' }));

  await waitFor(() => expect(ausgeblendet(zeile())).toBe(false));
  expect((await fetch('/api/tabelle/strecke-test')).status).toBe(200);
  expect(kaestchen().checked).toBe(true);
});

const dateiPfad = (id: string) =>
  join(fabrik.vorlagenOrdner, readdirSync(fabrik.vorlagenOrdner, { recursive: true, encoding: 'utf8' }).find((d) => basename(d) === `${id}.json`) ?? `fehlt/${id}.json`);
const titelInDatei = (id: string) => (JSON.parse(readFileSync(dateiPfad(id), 'utf8')) as { timetable: { title: string } }).timetable.title;
const leiste = () => within(screen.getByRole('region', { name: 'Auswahl' }));
const rueckfrage = () => within(screen.getByRole('alertdialog'));

test('gewählte Vorlagen löschen: erst nach der Rückfrage, dann sind Zeile, Datei und Tabelle weg', async () => {
  const ziel = eineLinie(await richteHer(ladeBaum));
  const ids = ziel.linie.vorlagen[0]!.ids;
  const nutzer = await oeffneVorlagen();
  const zeile = zeilenVon(await klappeAuf(nutzer, ziel))[0]!;
  expect(screen.queryByRole('region', { name: 'Auswahl' })).toBeNull();

  await nutzer.click(within(zeile).getByRole('checkbox'));
  await nutzer.click(leiste().getByRole('button', { name: /^Löschen/ }));
  // Abbrechen lässt alles stehen.
  await nutzer.click(rueckfrage().getByRole('button', { name: 'Abbrechen' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  for (const id of ids) expect(existsSync(dateiPfad(id))).toBe(true);

  await nutzer.click(leiste().getByRole('button', { name: /^Löschen/ }));
  await nutzer.click(rueckfrage().getByRole('button', { name: /^Ja/ }));

  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  await waitFor(() => expect(screen.queryByRole('region', { name: 'Auswahl' })).toBeNull());
  for (const id of ids) {
    expect(existsSync(dateiPfad(id))).toBe(false);
    expect((await fetch(`/api/tabelle/${id}`)).status).toBe(404);
  }
  expect(linienImBaum(await ladeBaum()).flatMap((l) => l.vorlagen).some((z) => z.ids.includes(ids[0]!))).toBe(false);
});

test('neu erzeugen aus der Auswahl: bearbeitete bleiben stehen, bis man ihr Überschreiben verlangt', async () => {
  const ziel = eineLinie(await richteHer(ladeBaum));
  const [id] = ziel.linie.vorlagen[0]!.ids as [string];
  const urspruenglich = titelInDatei(id);
  // In der Verwaltung bearbeitet: anderer Titel und das Merkmal dazu.
  const datei = JSON.parse(readFileSync(dateiPfad(id), 'utf8')) as { timetable: { title: string }; kursbuch: Record<string, unknown> };
  datei.timetable.title = 'von Hand';
  datei.kursbuch.bearbeitet = true;
  writeFileSync(dateiPfad(id), JSON.stringify(datei));
  await erzeugeVorlagen(); // liest neu ein

  const nutzer = await oeffneVorlagen();
  // Der Filter zeigt nur die bearbeitete; das Kästchen des Landes wählt damit genau sie.
  await nutzer.click(screen.getByRole('checkbox', { name: 'nur bearbeitete' }));
  expect(knoten()).toHaveLength(1);
  await nutzer.click(screen.getByRole('checkbox', { name: new RegExp(`^${literal(landName(ziel.land))}: alle`) }));

  await nutzer.click(leiste().getByRole('button', { name: /^Neu erzeugen/ }));
  await nutzer.click(rueckfrage().getByRole('button', { name: /^Ja/ }));
  await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/bearbeitete belassen/));
  expect(titelInDatei(id)).toBe('von Hand');

  await nutzer.click(leiste().getByRole('button', { name: /^Neu erzeugen/ }));
  await nutzer.click(rueckfrage().getByRole('checkbox', { name: /bearbeitete/ }));
  await nutzer.click(rueckfrage().getByRole('button', { name: /^Ja/ }));
  await waitFor(() => expect(titelInDatei(id)).toBe(urspruenglich));
  // Nichts ist mehr bearbeitet: Der Filter zeigt keine Linie mehr.
  await waitFor(() => expect(knoten()).toHaveLength(0));
});
