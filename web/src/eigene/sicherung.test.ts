// @vitest-environment jsdom
import { beforeEach, expect, test } from 'vitest';
import { browserAblage } from '../editor/browserAblage';
import { leereVorlage, setzeKopf } from '../editor/modell';
import { liesSicherung, packeSicherung } from './sicherung';

beforeEach(() => localStorage.clear());

const mitTitel = (titel: string) => setzeKopf(leereVorlage(), { title: titel });
const titel = async () => (await browserAblage().liste()).map((e) => e.titel).sort();

test('eine Sicherung bringt alle Tabellen mit Kennung und Signets auf ein anderes Gerät; gleichnamige bleiben getrennt', async () => {
  const signet = { name: 'S5', verkehrsmittel: 'sbahn' as const, farbe: '00a550', textfarbe: 'ffffff', form: null, rand: null };
  const ablage = browserAblage();
  const a = await ablage.legeAn(mitTitel('Strecke'), [signet]);
  const b = await ablage.legeAn(mitTitel('Strecke'));
  const archiv = packeSicherung(ablage.alle());

  localStorage.clear();
  expect(await liesSicherung(browserAblage(), archiv)).toEqual({ neu: 2, ersetzt: 0, behalten: 0, unlesbar: [] });
  const drueben = browserAblage().alle();
  expect(drueben.map((t) => t.id).sort()).toEqual([a.id, b.id].sort());
  expect(drueben.find((t) => t.id === a.id)!.linien).toEqual([signet]);
});

test('beim Einlesen gewinnt der neuere Stand: Älteres aus der Sicherung überschreibt nichts, Neueres ersetzt', async () => {
  const ablage = browserAblage();
  const { id, stand } = await ablage.legeAn(mitTitel('Alt'));
  const alt = packeSicherung(ablage.alle());
  await new Promise((r) => setTimeout(r, 5));
  await ablage.speichere(id, mitTitel('Neu'), stand);
  const neu = packeSicherung(ablage.alle());

  expect(await liesSicherung(ablage, alt)).toMatchObject({ neu: 0, ersetzt: 0, behalten: 1 });
  expect(await titel()).toEqual(['Neu']);

  ablage.uebernimm({ ...browserAblage().alle()[0]!, vorlage: mitTitel('Alt'), geaendertAm: '2000-01-01T00:00:00.000Z' });
  expect(await liesSicherung(ablage, neu)).toMatchObject({ neu: 0, ersetzt: 1, behalten: 0 });
  expect(await titel()).toEqual(['Neu']);
});

test('was keine ZIP-Datei ist, wird abgelehnt, ohne etwas zu ändern', async () => {
  const ablage = browserAblage();
  await ablage.legeAn(mitTitel('Bleibt'));
  await expect(liesSicherung(ablage, new TextEncoder().encode('{"kein": "zip"}'))).rejects.toThrow(/keine ZIP-Datei/);
  expect(await titel()).toEqual(['Bleibt']);
});
