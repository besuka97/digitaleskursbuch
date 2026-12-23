import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { expect, test } from 'vitest';
import { importiereMinifeed, tmpOrdner } from '../testdaten/minifeed.js';
import { erzeugeVorlagen } from '../vorlagen/generator.js';
import { leseVerkehrsmittelKorrekturen } from './korrekturen.js';
import { trageKorrekturenNach } from './korrekturNachtragen.js';

test('Korrekturen nachtragen: nur die genannte Linie wechselt das Verkehrsmittel, in der Datenbank und in ihren neu erzeugten Vorlagen; ein zweiter Lauf ändert nichts, ohne die Vorgabe gilt wieder der Feed', async () => {
  const ordner = tmpOrdner();
  (await importiereMinifeed({ ziel: join(ordner, 'gtfs.sqlite') })).close();
  // Schreibbar geöffnet, wie es der Befehl tut.
  const db = new Database(join(ordner, 'gtfs.sqlite'));
  const vorlagen = join(ordner, 'vorlagen');
  erzeugeVorlagen(db, vorlagen, { force: false, nurLinien: true });

  const inVorlagen = () => {
    const arten = new Map<string, Set<string>>();
    for (const pfad of readdirSync(vorlagen, { recursive: true, encoding: 'utf8' }).filter((p) => p.endsWith('.json'))) {
      const d = JSON.parse(readFileSync(join(vorlagen, pfad), 'utf8')) as { timetable: { identifier: string }; kursbuch: { unternehmen: string; verkehrsmittel: string } };
      const k = `${d.kursbuch.unternehmen}/${d.timetable.identifier}`;
      arten.set(k, (arten.get(k) ?? new Set()).add(d.kursbuch.verkehrsmittel));
    }
    return Object.fromEntries([...arten].map(([k, v]) => [k, [...v].sort().join(',')]));
  };
  const inDb = () => Object.fromEntries(
    (db.prepare('SELECT unternehmen, name, verkehrsmittel FROM linien').all() as { unternehmen: string; name: string; verkehrsmittel: string }[])
      .map((l) => [`${l.unternehmen}/${l.name}`, l.verkehrsmittel]),
  );
  const vorherDb = inDb();
  const vorherVorlagen = inVorlagen();
  expect(vorherDb['Verkehrsbetriebe A/1']).toBe('tram');

  writeFileSync(join(ordner, 'verkehrsmittel.json'), JSON.stringify({ korrekturen: [{ unternehmen: 'Verkehrsbetriebe A', linie: '1', statt: 'tram', verkehrsmittel: 'ubahn' }] }));
  const korrektur = leseVerkehrsmittelKorrekturen(join(ordner, 'verkehrsmittel.json'))!;
  const erster = trageKorrekturenNach(db, vorlagen, korrektur);
  expect(erster.linien).toBe(1);
  expect(erster.erzeugt).toBeGreaterThan(0);
  expect(inDb()).toEqual({ ...vorherDb, 'Verkehrsbetriebe A/1': 'ubahn' });
  expect(inVorlagen()).toEqual({ ...vorherVorlagen, 'Verkehrsbetriebe A/1': 'ubahn' });

  expect(trageKorrekturenNach(db, vorlagen, korrektur)).toEqual({ linien: 0, erzeugt: 0, angepasst: 0 });

  // Die Vorgabe entfällt: Die Linie ist wieder, was der Feed sagt.
  expect(trageKorrekturenNach(db, vorlagen, null).linien).toBe(1);
  expect(inDb()).toEqual(vorherDb);
  expect(inVorlagen()).toEqual(vorherVorlagen);
});
