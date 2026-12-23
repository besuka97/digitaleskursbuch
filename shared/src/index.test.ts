import { expect, test } from 'vitest';
import { parseTagesauswahl } from './index.js';

test('parseTagesauswahl', () => {
  expect(parseTagesauswahl(undefined)).toEqual({ art: 'mo-fr' });
  expect(parseTagesauswahl('2026-12-24')).toEqual({ art: 'tag', datum: '2026-12-24' });
  expect(parseTagesauswahl('2026-12-24..2027-01-06')).toEqual({ art: 'bereich', von: '2026-12-24', bis: '2027-01-06' });
  expect(parseTagesauswahl('2026-12-24,2026-12-31')).toEqual({ art: 'tage', daten: ['2026-12-24', '2026-12-31'] });
  expect(parseTagesauswahl('g:ab12,cd34')).toEqual({ art: 'gruppen', ids: ['ab12', 'cd34'] });
  for (const kaputt of ['montag', '2026-13-40', '2027-01-06..2026-12-24', 'g:']) expect(parseTagesauswahl(kaputt)).toBeNull();
});
