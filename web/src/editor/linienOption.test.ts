import { expect, test } from 'vitest';
import type { EditorLinie } from '@kursbuch/shared';
import { linienOptionen } from './Kopfdaten';

test('Liniensuche: gleichnamige Linien eines Unternehmens nennen ihr Verkehrsmittel, alle anderen nicht', () => {
  const linie = (name: string, unternehmen: string, verkehrsmittel: string, route: string) =>
    ({ schluessel: '', name, unternehmen, verkehrsmittel, routeIds: [route] }) as unknown as EditorLinie;
  const optionen = linienOptionen([
    linie('RE11', 'National Express', 'regionalverkehr', 'a'),
    linie('RE11', 'National Express', 'bus', 'b'),
    linie('RE11', 'SÜWEX', 'regionalverkehr', 'c'),
  ]);
  expect(optionen.map((o) => o.name)).toEqual(['RE11 National Express · Regionalverkehr', 'RE11 National Express · Bus', 'RE11 SÜWEX']);
  // Jede Option bleibt für sich wählbar.
  expect(new Set(optionen.map((o) => o.schluessel)).size).toBe(3);
});
