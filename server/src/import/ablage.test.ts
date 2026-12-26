import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { tmpOrdner } from '../testdaten/minifeed.js';
import { bereiteFeeds, heruntergeladenAm } from './ablage.js';

/** Ein Netz, das mitzählt und auf Wunsch ausfällt. */
function netz() {
  const geholt: string[] = [];
  let ausfall = false;
  const hole = (async (adresse: string | URL | Request) => {
    geholt.push(String(adresse));
    return ausfall ? new Response('nicht da', { status: 503 }) : new Response(`Inhalt ${geholt.length}`);
  }) as typeof fetch;
  return { geholt, hole, faelltAus: () => (ausfall = true) };
}

test('ein Import holt einen Feed nur, solange die Datei fehlt; neu geholt wird nur auf Wunsch oder nach geänderter Adresse', async () => {
  const daten = tmpOrdner();
  const { geholt, hole } = netz();
  const feed = { kennung: 'de-x', quelle: 'https://example.org/x.zip' };
  const o = { melde: () => {}, hole };
  expect(heruntergeladenAm(feed, daten)).toBeNull();

  const [erster] = await bereiteFeeds([feed], daten, { ...o, holen: 'fehlende' });
  await bereiteFeeds([feed], daten, { ...o, holen: 'fehlende' });
  expect(geholt).toHaveLength(1);
  expect(readFileSync(erster!.datei!, 'utf8')).toBe('Inhalt 1');
  expect(heruntergeladenAm(feed, daten)).toEqual(expect.any(String));

  await bereiteFeeds([feed], daten, { ...o, holen: 'alle' });
  expect(readFileSync(erster!.datei!, 'utf8')).toBe('Inhalt 2');

  // Dieselbe Kennung zeigt jetzt woandershin: Die alte Datei gilt nicht mehr.
  const umgezogen = { ...feed, quelle: 'https://example.org/neu.zip' };
  expect(heruntergeladenAm(umgezogen, daten)).toBeNull();
  await bereiteFeeds([umgezogen], daten, { ...o, holen: 'fehlende' });
  expect(geholt).toEqual(['https://example.org/x.zip', 'https://example.org/x.zip', 'https://example.org/neu.zip']);
});

test('ein fehlgeschlagener Download lässt die bisherige Datei stehen; ein einzelner Feed lässt sich allein holen', async () => {
  const daten = tmpOrdner();
  const { geholt, hole, faelltAus } = netz();
  const feeds = [{ kennung: 'a', quelle: 'https://example.org/a.zip' }, { kennung: 'b', quelle: 'https://example.org/b.zip' }];
  const o = { melde: () => {}, hole };
  const [a] = await bereiteFeeds(feeds, daten, { ...o, holen: 'fehlende' });
  await bereiteFeeds(feeds, daten, { ...o, holen: 'alle', nurFeed: 'b' });
  expect(geholt.filter((g) => g.endsWith('b.zip'))).toHaveLength(2);
  expect(geholt.filter((g) => g.endsWith('a.zip'))).toHaveLength(1);

  faelltAus();
  await expect(bereiteFeeds(feeds, daten, { ...o, holen: 'alle' })).rejects.toThrow(/503/);
  expect(readFileSync(a!.datei!, 'utf8')).toBe('Inhalt 1');
  expect(heruntergeladenAm(feeds[0]!, daten)).toEqual(expect.any(String));
});
