import { expect, test } from 'vitest';
import { tmpOrdner } from '../testdaten/minifeed.js';
import { leseFeedliste, pruefeFeedliste, schreibeFeedliste } from './feedliste.js';

test('die Herkunftsadresse einer lokal abgelegten Datei übersteht Speichern, Lesen und eine Änderung der Liste in der Verwaltung', () => {
  const ordner = tmpOrdner();
  const lokal = { kennung: 'de-vbb', quelle: 'daten/de_VBB.gtfs.zip', land: 'de', url: 'https://example.org/de_VBB.gtfs.zip' };
  schreibeFeedliste(ordner, [lokal, { kennung: 'de-kvv', quelle: 'daten/de_KVV.gtfs.zip', land: 'de' }]);
  const gelesen = leseFeedliste(ordner)!;
  expect(gelesen[0]).toEqual(lokal);
  expect(gelesen[1]).not.toHaveProperty('url');

  // Die Oberfläche schickt nur Kennung, Quelle und Land zurück, hier mit einem weiteren Feed.
  const neu = pruefeFeedliste(
    [{ kennung: 'de-vbb', quelle: lokal.quelle, land: 'de' }, { kennung: 'de-neu', quelle: 'https://example.org/neu.zip', land: 'de' }],
    gelesen,
    ordner,
  );
  expect(neu[0]).toEqual(lokal);
});

test('was ein Feed auslässt, übersteht das Speichern aus der Verwaltung; ein unbekanntes Verkehrsmittel wird beim Lesen gemeldet', () => {
  const ordner = tmpOrdner();
  const vbn = { kennung: 'de-vbn', quelle: 'https://example.org/vbn.zip', land: 'de', ohneVerkehrsmittel: ['regionalverkehr', 'sbahn'] as const };
  schreibeFeedliste(ordner, [{ ...vbn, ohneVerkehrsmittel: [...vbn.ohneVerkehrsmittel] }]);
  const gelesen = leseFeedliste(ordner)!;
  // Die Oberfläche kennt das Feld nicht und schickt eine neue Adresse.
  const neu = pruefeFeedliste([{ kennung: 'de-vbn', quelle: 'https://example.org/vbn-neu.zip', land: 'de' }], gelesen, ordner);
  expect(neu[0]).toEqual({ ...vbn, quelle: 'https://example.org/vbn-neu.zip' });

  schreibeFeedliste(ordner, [{ kennung: 'de-vbn', quelle: 'https://example.org/vbn.zip', ohneVerkehrsmittel: ['eisenbahn' as never] }]);
  expect(() => leseFeedliste(ordner)).toThrow(/eisenbahn/);
});

test('der Stichtag eines Feeds übersteht das Speichern aus der Verwaltung; ein falsches Datum wird beim Lesen gemeldet', () => {
  const ordner = tmpOrdner();
  const feed = { kennung: 'de-kvv', quelle: 'https://example.org/kvv.zip', land: 'de', tabellenAb: '2026-12-13' };
  schreibeFeedliste(ordner, [feed]);
  const neu = pruefeFeedliste([{ kennung: 'de-kvv', quelle: 'https://example.org/kvv-neu.zip', land: 'de' }], leseFeedliste(ordner)!, ordner);
  expect(neu[0]).toEqual({ ...feed, quelle: 'https://example.org/kvv-neu.zip' });

  // Die Verwaltung setzt ihn neu oder nimmt ihn weg.
  const von = (tabellenAb: string) => pruefeFeedliste([{ kennung: 'de-kvv', quelle: feed.quelle, land: 'de', tabellenAb }], leseFeedliste(ordner)!, ordner)[0]!.tabellenAb;
  expect(von('2027-06-13')).toBe('2027-06-13');
  expect(von('')).toBeUndefined();
  expect(() => von('bald')).toThrow(/tabellenAb/);

  schreibeFeedliste(ordner, [{ ...feed, tabellenAb: '13.12.2026' }]);
  expect(() => leseFeedliste(ordner)).toThrow(/tabellenAb/);
});

test('die Verwaltung setzt, was ein Feed auslässt; ohne Angabe bleibt der Wert der Datei', () => {
  const ordner = tmpOrdner();
  const feed = { kennung: 'de-vbn', quelle: 'https://example.org/vbn.zip', land: 'de', ohneVerkehrsmittel: ['sbahn' as const] };
  schreibeFeedliste(ordner, [feed]);
  const von = (mehr: object) => pruefeFeedliste([{ kennung: 'de-vbn', quelle: feed.quelle, land: 'de', ...mehr }], leseFeedliste(ordner)!, ordner)[0]!.ohneVerkehrsmittel;
  expect(von({})).toEqual(['sbahn']);
  expect(von({ ohneVerkehrsmittel: ['bus', 'tram'] })).toEqual(['bus', 'tram']);
  expect(von({ ohneVerkehrsmittel: [] })).toBeUndefined();
  expect(() => von({ ohneVerkehrsmittel: ['eisenbahn'] })).toThrow(/eisenbahn/);
});
