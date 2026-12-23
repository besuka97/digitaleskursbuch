/** Gemeinsames Gerüst der Oberflächentests der Verwaltung: die echte App hinter `fetch`. */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FastifyInstance } from 'fastify';
import { MemoryRouter, Route, Routes } from 'react-router';
import AdminBereich from './AdminBereich';

/**
 * Leitet `fetch` der Oberfläche an den echten Server weiter und behält dessen Cookies wie ein Browser.
 * So laufen die Tests ohne Attrappen gegen Anmeldung, Sitzung und Zustand.
 */
export function verbinde(app: FastifyInstance): void {
  const cookies = new Map<string, string>();
  globalThis.fetch = async (ziel, optionen = {}) => {
    const antwort = await app.inject({
      method: (optionen.method ?? 'GET') as 'GET' | 'POST',
      url: String(ziel),
      headers: {
        ...(optionen.headers as Record<string, string> | undefined),
        ...(cookies.size ? { cookie: [...cookies].map(([n, w]) => `${n}=${w}`).join('; ') } : {}),
      },
      payload: optionen.body as string | undefined,
    });
    for (const zeile of [antwort.headers['set-cookie'] ?? []].flat()) {
      const [name, wert] = zeile.split(';')[0]!.split('=');
      if (wert) cookies.set(name!, wert);
      else cookies.delete(name!);
    }
    return new Response(antwort.statusCode === 204 ? null : antwort.body, { status: antwort.statusCode });
  };
}

export function oeffne(app: FastifyInstance, adresse = '/admin') {
  verbinde(app);
  render(
    <MemoryRouter initialEntries={[adresse]}>
      <Routes>
        <Route path="/admin/*" element={<AdminBereich />} />
      </Routes>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

export const passwortfeld = () => screen.findByLabelText(/passwort/i);

export async function meldeAn(nutzer: ReturnType<typeof userEvent.setup>, passwort: string): Promise<void> {
  await nutzer.type(await passwortfeld(), passwort);
  await nutzer.keyboard('{Enter}');
}
