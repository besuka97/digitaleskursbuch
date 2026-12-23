import { expect, test } from 'vitest';
import { nameMitOrt } from './ortsnamen.js';

test('Stuttgarter Halte bekommen den Ort vorangestellt, wenn er im Namen fehlt', () => {
  expect(nameMitOrt('de:08111:6115:1:1', 'Hauptbahnhof')).toBe('Stuttgart Hauptbahnhof');
  // auch hinter einer Feed-Kennung und beim Elternhalt
  expect(nameMitOrt('de-delfi:de:08111:6115_G', 'Hauptbahnhof (tief)')).toBe('Stuttgart Hauptbahnhof (tief)');
  expect(nameMitOrt('de-kvv:Pde:08111:35', 'Österfeld')).toBe('Stuttgart Österfeld');
  // Steht der Ort schon da, bleibt der Name; zweimal angewandt ändert sich nichts.
  expect(nameMitOrt('de:08111:99', 'Stuttgart-Vaihingen')).toBe('Stuttgart-Vaihingen');
  expect(nameMitOrt('de:08111:6115', nameMitOrt('de:08111:6115', 'Hauptbahnhof'))).toBe('Stuttgart Hauptbahnhof');
  // Andere Gemeinden bleiben, wie der Feed sie nennt (08111x ist nicht 08111).
  expect(nameMitOrt('de:08212:90', 'Hauptbahnhof')).toBe('Hauptbahnhof');
  expect(nameMitOrt('de:081110:5', 'Hauptbahnhof')).toBe('Hauptbahnhof');
});
