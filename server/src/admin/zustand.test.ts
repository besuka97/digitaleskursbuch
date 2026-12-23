import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { ohneZugangsdaten } from '../gtfs/quelle.js';
import { importiereMinifeed, tmpOrdner } from '../testdaten/minifeed.js';
import { erzeugeVorlagen } from '../vorlagen/generator.js';
import { oeffneVerzeichnis } from '../vorlagen/verzeichnis.js';
import { erstelleMeldungen } from './meldungen.js';

test('ohneZugangsdaten', () => {
  expect(ohneZugangsdaten('https://nutzer:geheim@host.example/feed.zip')).toBe('https://host.example/feed.zip');
  expect(ohneZugangsdaten('https://host.example/feed.zip')).toBe('https://host.example/feed.zip');
  expect(ohneZugangsdaten('/data/delfi.zip')).toBe('/data/delfi.zip');
  expect(ohneZugangsdaten(undefined)).toBeNull();
  expect(ohneZugangsdaten('')).toBeNull();
});

test('Meldungen: neueste zuerst, höchstens so viele wie erlaubt', () => {
  const meldungen = erstelleMeldungen({ hoechstens: 3, ausgabe: () => {} });
  for (const text of ['eins', 'zwei', 'drei', 'vier']) meldungen.melde(text);
  expect(meldungen.liste().map((m) => m.text)).toEqual(['vier', 'drei', 'zwei']);
});

test('Zählung nennt übersprungene Vorlagen', async () => {
  const db = await importiereMinifeed();
  const ordner = tmpOrdner();
  erzeugeVorlagen(db, ordner, { force: false });
  writeFileSync(join(ordner, 'kaputt.json'), '{');
  const verzeichnis = oeffneVerzeichnis(ordner, db, () => {});
  expect(verzeichnis.zaehlung().uebersprungen).toBe(1);
  expect(verzeichnis.zaehlung().linien).toBeGreaterThan(0);
  verzeichnis.schliessen();
});
