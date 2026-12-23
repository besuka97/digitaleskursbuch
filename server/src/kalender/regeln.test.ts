import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { tmpOrdner } from '../testdaten/minifeed.js';
import { leseGebiet } from './geometrie.js';
import { ausnahmeFuer, feiertageDerRegel, leseFeiertagsRegel, leseZuordnung, nachLage, oeffneRegeln, type Merkmale } from './regeln.js';

test('Feiertagsregel: Grundlage, zusätzliche und gestrichene Tage in allen Schreibweisen', () => {
  const regel = leseFeiertagsRegel(
    JSON.stringify({ name: 'Augsburg', grundlage: 'BY', zusaetzlich: ['2027-06-24', '08-08', 'ostern-48'], ohne: ['11-01', 'ostern+60'] }),
    'augsburg',
  );
  const tage = feiertageDerRegel(regel, '2027-01-01', '2027-12-31');
  expect(tage.has('2027-01-06')).toBe(true); // aus der Grundlage Bayern
  expect(tage.has('2027-06-24')).toBe(true); // einmalig
  expect(tage.has('2027-08-08')).toBe(true); // jedes Jahr
  expect(tage.has('2027-02-08')).toBe(true); // Rosenmontag: 48 Tage vor Ostersonntag (28.3.2027)
  expect(tage.has('2027-11-01')).toBe(false); // gestrichen
  expect(tage.has('2027-05-27')).toBe(false); // Fronleichnam gestrichen
  expect(() => leseFeiertagsRegel('{"zusaetzlich":["24.6.2027"]}', 'x')).toThrow(/kein Tag/);
});

test('Ausnahmen: Linie vor Unternehmen vor Verkehrsmittel, Feiertage und Schulferien getrennt', () => {
  const z = leseZuordnung(
    JSON.stringify({
      vorgabe: { feiertage: 'bw', schulferien: 'bw' },
      ausnahmen: [
        { linie: 'S5', feiertage: 'rp' },
        { unternehmen: 'AVG', feiertage: 'avg', schulferien: 'avg' },
        { verkehrsmittel: 'sbahn', feiertage: 'de', schulferien: 'de' },
        { verkehrsmittel: 'sbahn', schulferien: 'spaeter' },
      ],
    }),
  );
  const s5: Merkmale = { verkehrsmittel: 'sbahn', unternehmen: 'AVG', linienName: 'S5', linie: 'avg.s5' };
  expect(ausnahmeFuer(z, s5, 'feiertage')).toBe('rp');
  // Die Linien-Ausnahme nennt keine Schulferien: dafür gilt die nächste, die des Unternehmens.
  expect(ausnahmeFuer(z, s5, 'schulferien')).toBe('avg');
  const fremd: Merkmale = { verkehrsmittel: 'sbahn', unternehmen: 'DB', linienName: 'S3', linie: 'db.s3' };
  expect(ausnahmeFuer(z, fremd, 'feiertage')).toBe('de');
  expect(ausnahmeFuer(z, fremd, 'schulferien')).toBe('spaeter'); // gleicher Rang: die spätere gewinnt
  expect(ausnahmeFuer(z, { ...fremd, verkehrsmittel: 'bus' }, 'feiertage')).toBeUndefined();
});

test('Lage: Mehrheit der Halte entscheidet, ein Loch zählt nicht, bei Gleichstand das kleinere Gebiet', () => {
  const rechteck = (w: number, s: number, o: number, n: number) => [[w, s], [o, s], [o, n], [w, n], [w, s]];
  const land = leseGebiet({ type: 'Polygon', coordinates: [rechteck(0, 0, 10, 10), rechteck(4, 4, 6, 6)] });
  const kreis = leseGebiet({ type: 'Polygon', coordinates: [rechteck(1, 1, 3, 3)] });
  const nachbar = leseGebiet({ type: 'MultiPolygon', coordinates: [[rechteck(10, 0, 20, 10)]] });
  const regeln = [{ kennung: 'land', gebiet: land }, { kennung: 'kreis', gebiet: kreis }, { kennung: 'nachbar', gebiet: nachbar }, { kennung: 'ohne', gebiet: null }];
  const p = (lon: number, lat: number) => ({ lon, lat });
  expect(nachLage(regeln, [p(8, 8), p(9, 9), p(12, 5)])).toBe('land');
  expect(nachLage(regeln, [p(5, 5), p(12, 5)])).toBe('nachbar'); // (5,5) liegt im Loch des Landes
  expect(nachLage(regeln, [p(2, 2), p(2.5, 2)])).toBe('kreis'); // beide Halte liegen in Land und Kreis
  expect(nachLage(regeln, [p(50, 50)])).toBeUndefined();
});

test('Regelordner: unbekannte Kennung fällt auf den nächsten Schritt und wird gemeldet; ohne Ordner gilt das feste Regime', () => {
  const ordner = join(tmpOrdner(), 'regeln');
  mkdirSync(join(ordner, 'feiertage'), { recursive: true });
  mkdirSync(join(ordner, 'schulferien'), { recursive: true });
  writeFileSync(join(ordner, 'feiertage', 'ort.json'), JSON.stringify({ name: 'Ortsregel', grundlage: 'keine', zusaetzlich: ['2027-02-08'] }));
  writeFileSync(join(ordner, 'schulferien', 'ort.json'), JSON.stringify({ name: 'Ortsferien', zeitraeume: [{ von: '2027-02-08', bis: '2027-02-12' }] }));
  writeFileSync(
    join(ordner, 'zuordnung.json'),
    JSON.stringify({ vorgabe: { feiertage: 'ort', schulferien: 'ort' }, ausnahmen: [{ linie: '1', feiertage: 'tippfehler' }] }),
  );
  const meldungen: string[] = [];
  const grund = { feiertagsGebiet: 'BW' as const, feedVon: '2027-01-01', feedBis: '2027-12-31', protokoll: (t: string) => meldungen.push(t) };
  const m: Merkmale = { verkehrsmittel: 'tram', unternehmen: 'A', linienName: '1', linie: 'a.1' };

  const mitOrdner = oeffneRegeln({ ...grund, ordner }).fuer(m, () => []);
  expect(mitOrdner).toMatchObject({ feiertageName: 'Ortsregel', schulferienName: 'Ortsferien', schritte: { feiertage: 'vorgabe', schulferien: 'vorgabe' } });
  expect([...mitOrdner.feiertage]).toEqual(['2027-02-08']);
  expect(meldungen.join('\n')).toContain('tippfehler');

  const fest = oeffneRegeln({ ...grund, ordner: null }).fuer(m, () => []);
  expect(fest).toMatchObject({ feiertageName: 'Baden-Württemberg', schulferienName: null, schritte: { feiertage: 'fest', schulferien: 'fest' } });
  expect(fest.feiertage.has('2027-01-06')).toBe(true);
});

test('Fernverkehr bekommt die bundeseinheitlichen Feiertage, außer eine Ausnahme oder das abgeschaltete Regelwerk bestimmt anderes', () => {
  const ordner = join(tmpOrdner(), 'regeln');
  mkdirSync(join(ordner, 'feiertage'), { recursive: true });
  writeFileSync(join(ordner, 'feiertage', 'ort.json'), JSON.stringify({ name: 'Ortsregel', grundlage: 'keine', zusaetzlich: ['2027-02-08'] }));
  writeFileSync(join(ordner, 'zuordnung.json'), JSON.stringify({ vorgabe: { feiertage: 'ort' }, ausnahmen: [{ linie: 'ICE 1', feiertage: 'ort' }] }));
  const grund = { feiertagsGebiet: 'BW' as const, feedVon: '2027-01-01', feedBis: '2027-12-31', protokoll: () => {} };
  const fern = (linienName: string): Merkmale => ({ verkehrsmittel: 'fernverkehr', unternehmen: 'DB', linienName, linie: linienName });

  // Vorgabe und festes Regime treten zurück: Dreikönig (nur BW) ist kein Feiertag, Neujahr schon.
  for (const o of [{ ...grund, ordner }, { ...grund, ordner: join(ordner, 'gibtsnicht') }]) {
    const r = oeffneRegeln(o).fuer(fern('ICE 2'), () => []);
    expect(r.schritte.feiertage).toBe('fernverkehr');
    expect([r.feiertage.has('2027-01-06'), r.feiertage.has('2027-01-01'), r.feiertage.has('2027-02-08')]).toEqual([false, true, false]);
  }
  expect([...oeffneRegeln({ ...grund, ordner }).fuer(fern('ICE 1'), () => []).feiertage]).toEqual(['2027-02-08']);
  expect(oeffneRegeln({ ...grund, ordner: null }).fuer(fern('ICE 2'), () => []).feiertage.has('2027-01-06')).toBe(true);
  // Andere Verkehrsmittel bleiben beim festen Regime.
  const regional = oeffneRegeln({ ...grund, ordner: join(ordner, 'gibtsnicht') }).fuer({ ...fern('RE 1'), verkehrsmittel: 'regionalverkehr' }, () => []);
  expect(regional.feiertage.has('2027-01-06')).toBe(true);
});
