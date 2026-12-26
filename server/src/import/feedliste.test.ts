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
