import { expect, test } from 'vitest';
import { zuordnungAus } from './systeme.js';
import { systemName, systemVorschlaege, type VorschlagLinie } from './systemVorschlaege.js';

let nr = 0;
/** Eine Linie von „DB Regio Mitte“, S-Bahn, an den genannten Bahnhöfen. */
const linie = (name: string, bahnhoefe: string[], teil: Partial<VorschlagLinie> = {}): VorschlagLinie => ({
  schluessel: `l${nr++}`,
  name,
  unternehmen: 'DB Regio Mitte',
  verkehrsmittel: 'sbahn',
  land: 'de',
  feeds: [],
  systeme: [],
  kuerzel: null,
  bahnhoefe: bahnhoefe.map((b) => ({ id: b, name: b })),
  halte: new Set(bahnhoefe.map((b) => b.toLowerCase())),
  ...teil,
});

test('ein Kürzel, das ein Unternehmen teilt, ergibt eine Gruppe', () => {
  const linien = [
    linie('S1', ['Mannheim Hbf'], { kuerzel: 'vrn-sbahn-rn' }),
    linie('S2', ['Mannheim Hbf'], { kuerzel: 'vrn-sbahn-rn' }),
    linie('S10', ['Mannheim Hbf'], { kuerzel: 'anders' }),
  ];
  const [vorschlag, ...weitere] = systemVorschlaege(linien).filter((v) => v.quelle === 'kuerzel');
  expect(weitere).toEqual([]);
  expect(vorschlag).toMatchObject({ linien: ['S1', 'S2'], name: null, hinweis: 'vrn-sbahn-rn', unternehmen: ['DB Regio Mitte'], verkehrsmittel: 'sbahn' });
  expect(vorschlag!.auswahl).toEqual([{ unternehmen: 'DB Regio Mitte', verkehrsmittel: 'sbahn', linien: ['S1', 'S2'] }]);

  // Tragen alle Linien des Unternehmens dasselbe Kürzel, sagt es nichts Neues.
  const gleich = linien.map((l) => ({ ...l, kuerzel: 'vrn-sbahn-rn' }));
  expect(systemVorschlaege(gleich).filter((v) => v.quelle === 'kuerzel')).toEqual([]);
});

test('getrennte Netze eines Unternehmens werden einzeln vorgeschlagen', () => {
  const netze = [linie('A', ['x', 'x1']), linie('B', ['x', 'x2']), linie('C', ['y', 'y1']), linie('D', ['y'])];
  const vorschlaege = systemVorschlaege(netze).filter((v) => v.quelle === 'zusammenhang');
  expect(vorschlaege.map((v) => [v.linien, v.hinweis])).toEqual([[['A', 'B'], 'x'], [['C', 'D'], 'y']]);

  const verbunden = [...netze, linie('E', ['x', 'y'])];
  expect(systemVorschlaege(verbunden).filter((v) => v.quelle === 'zusammenhang')).toEqual([]);
});

test('gleichnamige Linien in zwei Netzen bekommen einen trennenden Halt', () => {
  const halle = linie('S1', ['Halle Hbf', 'Leuna']);
  const dresden = linie('S1', ['Dresden Hbf', 'Pirna']);
  const linien = [halle, linie('S2', ['Halle Hbf']), dresden, linie('S3', ['Dresden Hbf'])];
  const netzHalle = systemVorschlaege(linien).find((v) => v.quelle === 'zusammenhang' && v.hinweis === 'Halle Hbf')!;
  expect(netzHalle.linien).toEqual(['S1', 'S2']);
  expect(netzHalle.auswahl).toContainEqual({ unternehmen: 'DB Regio Mitte', verkehrsmittel: 'sbahn', linien: ['S1'], halt: 'Halle Hbf' });
  const zuordnung = zuordnungAus([{ name: 'Netz Halle', auswahl: netzHalle.auswahl }]);
  expect(linien.filter((l) => zuordnung(l).length > 0).map((l) => l.schluessel)).toEqual([halle.schluessel, linien[1]!.schluessel]);
});

test('schon zugeordnete Linien fehlen in den Vorschlägen', () => {
  const linien = [
    linie('S1', ['Mannheim Hbf'], { kuerzel: 'rn', systeme: ['S-Bahn RheinNeckar'] }),
    linie('S2', ['Mannheim Hbf'], { kuerzel: 'rn' }),
    linie('S3', ['Mannheim Hbf'], { kuerzel: 'rn' }),
    linie('S10', ['Mannheim Hbf'], { kuerzel: 'anders' }),
  ];
  expect(systemVorschlaege(linien).flatMap((v) => v.linien)).not.toContain('S1');
});

test('der Unternehmensname liefert den Systemnamen und den Vorschlag', () => {
  expect(systemName('DB Regio AG S-Bahn Stuttgart')).toBe('S-Bahn Stuttgart');
  expect(systemName('S-Bahn Berlin GmbH')).toBe('S-Bahn Berlin');
  expect(systemName('S-Bahn Hannover (Transdev)')).toBe('S-Bahn Hannover');
  expect(systemName('DB Regio AG Mitte Region Südwest')).toBeNull();

  const linien = [linie('S1', ['a']), linie('S2', ['a'])].map((l) => ({ ...l, unternehmen: 'S-Bahn Berlin GmbH' }));
  expect(systemVorschlaege(linien)).toEqual([
    {
      quelle: 'name', hinweis: 'S-Bahn Berlin GmbH', name: 'S-Bahn Berlin', verkehrsmittel: 'sbahn', unternehmen: ['S-Bahn Berlin GmbH'], linien: ['S1', 'S2'],
      auswahl: [{ unternehmen: 'S-Bahn Berlin GmbH', verkehrsmittel: 'sbahn' }],
    },
  ]);
});
