// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { App } from '../App';
import { KAPITEL, handbuchPfad } from './kapitel';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('Handbuch: Jedes Kapitel, auf das der Editor verweisen kann, steht auf der Seite; die Adresse mit Kapitel springt dorthin', async () => {
  vi.stubGlobal('fetch', async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }));
  const gesprungen: string[] = [];
  Element.prototype.scrollIntoView = function (this: Element) {
    gesprungen.push(this.id);
  };
  render(
    <MemoryRouter initialEntries={[handbuchPfad('linien')]}>
      <App />
    </MemoryRouter>,
  );
  await screen.findByRole('heading', { level: 1 }, { timeout: 5000 });

  const fehlend = Object.keys(KAPITEL).filter((k) => !/^H[23]$/.test(document.getElementById(k)?.tagName ?? ''));
  expect(fehlend).toEqual([]);
  expect(gesprungen).toEqual(['linien']);
});
