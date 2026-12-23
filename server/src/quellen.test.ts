import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { leseQuellen } from './quellen.js';
import { tmpOrdner } from './testdaten/minifeed.js';

test('quellen.json: unvollständige Einträge fallen weg, Links nur mit http(s); eine kaputte Datei ergibt eine leere Liste', () => {
  const ordner = tmpOrdner();
  expect(leseQuellen(ordner)).toEqual({ quellen: [], hinweise: [] });
  writeFileSync(join(ordner, 'quellen.json'), JSON.stringify({
    quellen: [
      { herausgeber: 'Verbund A', datensatz: 'Fahrplan', seite: 'https://example.org/a', lizenz: 'CC-BY-4.0' },
      { herausgeber: 'Verbund B', seite: 'javascript:alert(1)', lizenz: 'CC0-1.0', lizenzSeite: 'ftp://example.org' },
      { herausgeber: 'ohne Lizenz' },
      { lizenz: 'CC0-1.0' },
    ],
    hinweise: ['Bezogen über X.', '', 7],
  }));
  expect(leseQuellen(ordner)).toEqual({
    quellen: [
      { herausgeber: 'Verbund A', datensatz: 'Fahrplan', seite: 'https://example.org/a', lizenz: 'CC-BY-4.0', lizenzSeite: '' },
      { herausgeber: 'Verbund B', datensatz: '', seite: '', lizenz: 'CC0-1.0', lizenzSeite: '' },
    ],
    hinweise: ['Bezogen über X.'],
  });
  writeFileSync(join(ordner, 'quellen.json'), '{ kaputt');
  expect(leseQuellen(ordner)).toEqual({ quellen: [], hinweise: [] });
});
