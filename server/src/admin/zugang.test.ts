import { expect, test } from 'vitest';
import { erstelleZugang, lesePasswort, type Zugang } from './zugang.js';

const PASSWORT = 'ein-langes-passwort';
const MINUTE = 60_000;
const STUNDE = 60 * MINUTE;
const TAG = 24 * STUNDE;

/** Zugang mit gestellter Uhr. */
function mitUhr() {
  const uhr = { t: 0 };
  /** Die verlangten Wartezeiten; die Uhr rückt dabei entsprechend vor. */
  const gewartet: number[] = [];
  const warte = async (ms: number) => {
    gewartet.push(ms);
    uhr.t += ms;
  };
  return { uhr, gewartet, zugang: erstelleZugang({ passwort: PASSWORT, jetzt: () => uhr.t, warte }) };
}

async function meldeAn(zugang: Zugang): Promise<string> {
  const ergebnis = await zugang.anmelden(PASSWORT);
  if (!ergebnis.ok) throw new Error(`Anmeldung abgelehnt: ${ergebnis.grund}`);
  return ergebnis.token;
}

test('richtiges Passwort ergibt eine Sitzung, falsches nicht', async () => {
  const { zugang } = mitUhr();
  const token = await meldeAn(zugang);
  expect(zugang.angemeldet(token)).toBe(true);
  expect(await zugang.anmelden('falsch')).toEqual({ ok: false, grund: 'falsch' });
  expect(zugang.angemeldet(undefined)).toBe(false);
  expect(zugang.angemeldet('unsinn')).toBe(false);
});

test('Sitzung endet 12 Stunden nach der letzten Anfrage, spätestens nach 7 Tagen', async () => {
  const { uhr, zugang } = mitUhr();
  const ruhend = await meldeAn(zugang);
  uhr.t += 11 * STUNDE;
  expect(zugang.angemeldet(ruhend)).toBe(true);
  uhr.t += 11 * STUNDE;
  expect(zugang.angemeldet(ruhend)).toBe(true);
  uhr.t += 12 * STUNDE + 1;
  expect(zugang.angemeldet(ruhend)).toBe(false);

  const genutzt = await meldeAn(zugang);
  const beginn = uhr.t;
  for (let i = 0; i < 16; i++) {
    uhr.t += 11 * STUNDE;
    expect(zugang.angemeldet(genutzt)).toBe(uhr.t - beginn < 7 * TAG);
  }
});

test('Abmelden macht das Token wertlos', async () => {
  const { zugang } = mitUhr();
  const token = await meldeAn(zugang);
  const anderes = await meldeAn(zugang);
  zugang.abmelden(token);
  expect(zugang.angemeldet(token)).toBe(false);
  expect(zugang.angemeldet(anderes)).toBe(true);
});

test('zwischen zwei Prüfungen liegt mindestens eine Sekunde', async () => {
  const { uhr, gewartet, zugang } = mitUhr();
  const [erste, zweite, dritte] = await Promise.all([
    zugang.anmelden('falsch'),
    zugang.anmelden('falsch'),
    zugang.anmelden(PASSWORT),
  ]);
  expect(erste).toEqual({ ok: false, grund: 'falsch' });
  expect(zweite).toEqual({ ok: false, grund: 'falsch' });
  expect(dritte.ok).toBe(true);
  expect(gewartet).toEqual([1000, 1000]);

  uhr.t += 5000;
  await meldeAn(zugang);
  expect(gewartet).toEqual([1000, 1000]);

  uhr.t += 400;
  await meldeAn(zugang);
  expect(gewartet).toEqual([1000, 1000, 600]);
});

test('mehr als 20 wartende Anmeldungen werden abgewiesen', async () => {
  const offen: (() => void)[] = [];
  let blockiert = true;
  const warte = () => (blockiert ? new Promise<void>((fertig) => offen.push(fertig)) : Promise.resolve());
  const zugang = erstelleZugang({ passwort: PASSWORT, jetzt: () => 0, warte });

  let beantwortet = 0;
  const wartende = Array.from({ length: 21 }, () => zugang.anmelden(PASSWORT).finally(() => beantwortet++));
  expect(await zugang.anmelden(PASSWORT)).toEqual({ ok: false, grund: 'ueberlastet' });
  // Die erste ist sofort geprüft, die übrigen stehen an.
  expect((await wartende[0]!).ok).toBe(true);
  expect(beantwortet).toBe(1);

  blockiert = false;
  offen.forEach((fertig) => fertig());
  expect((await Promise.all(wartende)).every((e) => e.ok)).toBe(true);
  // Ist die Schlange abgearbeitet, wird wieder angenommen.
  expect((await zugang.anmelden(PASSWORT)).ok).toBe(true);
});

test('lesePasswort', () => {
  expect(lesePasswort(undefined)).toBeUndefined();
  expect(lesePasswort('')).toBeUndefined();
  expect(() => lesePasswort('kurz')).toThrow(/12/);
  expect(() => lesePasswort('x'.repeat(11))).toThrow(/12/);
  expect(lesePasswort('x'.repeat(12))).toBe('x'.repeat(12));
});
