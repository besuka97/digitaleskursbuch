// @vitest-environment jsdom
import { beforeEach, expect, test } from 'vitest';
import { browserAblage } from './browserAblage';
import { leereVorlage, setzeKopf } from './modell';

beforeEach(() => localStorage.clear());

const mitTitel = (titel: string) => setzeKopf(leereVorlage(), { title: titel });

test('eine angelegte Tabelle ist nach neuem Öffnen der Ablage da und lässt sich ändern und löschen', async () => {
  const { id, stand } = await browserAblage().legeAn(mitTitel('Meine Strecke'));
  const spaeter = browserAblage();
  expect(await spaeter.liste()).toEqual([{ id, titel: 'Meine Strecke', beideRichtungen: true }]);
  const geladen = await spaeter.lade(id);
  expect(geladen.stand).toBe(stand);
  await spaeter.speichere(id, setzeKopf(geladen.vorlage, { title: 'Umbenannt' }), geladen.stand);
  expect((await browserAblage().liste())[0]!.titel).toBe('Umbenannt');
  await spaeter.loesche!(id);
  expect(await browserAblage().liste()).toEqual([]);
});

test('Signets der Linien bleiben stehen, wenn ohne neue Angabe gespeichert wird', async () => {
  const signet = { name: 'S5', verkehrsmittel: 'sbahn' as const, farbe: '00a550', textfarbe: 'ffffff', form: null, rand: null };
  const ablage = browserAblage();
  const { id, stand } = await ablage.legeAn(mitTitel('Familie'), [signet]);
  const zweiter = await ablage.speichere(id, mitTitel('Familie 2'), stand);
  expect((await browserAblage().liste())[0]).toEqual({ id, titel: 'Familie 2', linien: [signet], beideRichtungen: true });
  await ablage.speichere(id, mitTitel('Familie 3'), zweiter.stand, []);
  expect((await browserAblage().liste())[0]!.linien).toEqual([]);
});

test('ein unlesbarer Eintrag stört die übrigen nicht', async () => {
  const ablage = browserAblage();
  const { id } = await ablage.legeAn(mitTitel('Heil'));
  localStorage.setItem('kursbuch.eigene.kaputt', '{');
  localStorage.setItem('kursbuch.eigene.leer', '{"vorlage":5}');
  localStorage.setItem('kursbuch.schrift', '3');
  expect((await ablage.liste()).map((e) => e.id)).toEqual([id]);
  expect(ablage.unlesbar()).toBe(2);
});

test('ein voller Speicher meldet sich als Fehler', async () => {
  // jsdom kennt keinen vollen Speicher: Der Speicher ist hier nachgestellt.
  const voll = {
    length: 0, key: () => null, getItem: () => null, removeItem: () => {}, clear: () => {},
    setItem: () => {
      throw new DOMException('voll', 'QuotaExceededError');
    },
  } satisfies Storage;
  const ablage = browserAblage(voll);
  await expect(ablage.legeAn(mitTitel('Zu viel'))).rejects.toThrow(/Speichern/);
});
