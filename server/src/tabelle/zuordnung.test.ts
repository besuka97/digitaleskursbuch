import { expect, test } from 'vitest';
import { ordneZu, type HaltDerFahrt, type Platz } from './zuordnung.js';

const halt = (bahnhofId: string): HaltDerFahrt => ({ stopId: bahnhofId, bahnhofId, an: 0, ab: 0 });
const platz = (bahnhofId: string): Platz => ({ treffer: (h) => h.bahnhofId === bahnhofId });

test('kommt eine Fahrt zweimal am selben Bahnhof vorbei, steht der erste Halt in der Zeile – auch wenn sie Zeilen davor auslässt', () => {
  // Eilzug Karlsruhe–Bruchsal ohne die Zwischenhalte, der über eine Durchbindung später wieder in Bruchsal ankommt.
  const plaetze = ['Karlsruhe', 'Durlach', 'Weingarten', 'Untergrombach', 'Bruchsal'].map(platz);
  const halte = ['Karlsruhe', 'Durlach', 'Bruchsal', 'Heidelberg', 'Germersheim', 'Graben', 'Bruchsal'].map(halt);
  expect(ordneZu(plaetze, halte)).toEqual([0, 1, -1, -1, 2]);
});
