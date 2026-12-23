// @vitest-environment jsdom
import { expect, test } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { Tabelle } from '@kursbuch/shared';
import { ApiFehler } from './api';
import { useLaufend } from './laufendLaden';
import type { Messung } from './laufend';
import type { Tabellenquelle } from './tabellenquelle';

const FEED = { von: '2026-12-21', bis: '2027-01-03' };
/** Beide Ränder nah, der linke näher. */
const NAH: Messung = { links: 0, rechts: 1, breite: 1, ersterTag: 0, letzterTag: 0 };

function tabelle(): Tabelle {
  const spalte = { linie: '1', linieNr: 0, zugnummer: null, von: null, nach: null, durchVon: null, durchNach: null, fussnote: null, hinweis: null, zellen: [100] };
  return { zeilen: [{ name: 'A', art: 'beide', einrueckung: 0, trennlinie: false }], spalten: [spalte], linien: [{ name: '1' }], hinweise: [], fussnoten: [], sondertage: [] } as unknown as Tabelle;
}

/** Quelle, deren Antworten der Test je Tag von Hand gibt. */
function handQuelle() {
  const offen = new Map<string, { gib: (t: Tabelle) => void; wirf: (f: unknown) => void }[]>();
  const quelle: Tabellenquelle = {
    schluessel: 'test',
    pfad: '/test',
    tabelle: (tage) =>
      new Promise<Tabelle>((gib, wirf) => {
        offen.set(tage, [...(offen.get(tage) ?? []), { gib, wirf }]);
      }),
    tagesgruppen: async () => [],
  };
  const naechste = async (tag: string) => {
    await waitFor(() => expect(offen.get(tag)?.length ?? 0).toBeGreaterThan(0));
    return offen.get(tag)!.shift()!;
  };
  return {
    quelle,
    gib: async (tag: string) => act(async () => (await naechste(tag)).gib(tabelle())),
    wirf: async (tag: string, f: unknown) => act(async () => (await naechste(tag)).wirf(f)),
  };
}

const daten = (t: { spalten: { datum: string }[] } | null) => [...new Set(t?.spalten.map((s) => s.datum))];

test('eine Antwort des alten Ausgangspunkts kommt nach einem Sprung nicht mehr in die Tabelle', async () => {
  const q = handQuelle();
  const { result, rerender } = renderHook(({ start }) => useLaufend(q.quelle, start, 0, false, FEED, () => {}), { initialProps: { start: '2026-12-22' } });
  const alte = q.gib; // die Anfrage für den 22. bleibt zunächst offen
  rerender({ start: '2026-12-30' });
  await q.gib('2026-12-30');
  await alte('2026-12-22');
  expect(daten(result.current.tabelle)).toEqual(['2026-12-30']);
});

test('schlägt das Nachladen fehl, bleiben die Tage stehen und es lässt sich wiederholen', async () => {
  const q = handQuelle();
  const { result } = renderHook(() => useLaufend(q.quelle, '2026-12-22', 0, false, FEED, () => {}));
  await q.gib('2026-12-22');
  // Beide Ränder sind nah: erst links (der 21. ist der erste Tag des Fahrplans), dann rechts.
  act(() => result.current.onLage(NAH, '2026-12-22'));
  await q.gib('2026-12-21');
  act(() => result.current.onLage(NAH, '2026-12-21'));
  await q.wirf('2026-12-23', new ApiFehler('zu viele Anfragen', 429));
  expect(result.current.rechts?.art).toBe('fehler');
  expect(result.current.links).toBeNull();
  expect(daten(result.current.tabelle)).toEqual(['2026-12-21', '2026-12-22']);
  // Solange der Fehler steht, wird dort nicht von selbst weitergeladen.
  act(() => result.current.onLage(NAH, '2026-12-21'));
  act(() => (result.current.rechts as { nochmal: () => void }).nochmal());
  await q.gib('2026-12-23');
  expect(daten(result.current.tabelle)).toEqual(['2026-12-21', '2026-12-22', '2026-12-23']);
  expect(result.current.rechts).toBeNull();
});

test('ein erneuter Sprung zum selben Tag lädt ihn neu und gilt als Sprung', async () => {
  const q = handQuelle();
  const { result, rerender } = renderHook(({ neu }) => useLaufend(q.quelle, '2026-12-22', neu, false, FEED, () => {}), { initialProps: { neu: 0 } });
  await q.gib('2026-12-22');
  act(() => result.current.onLage(NAH, '2026-12-22'));
  await q.gib('2026-12-21');
  const vorher = result.current.sprung;
  // „Jetzt“ bei unveränderter Adresse: Die Tabelle bleibt stehen, bis der Tag neu da ist.
  rerender({ neu: 1 });
  expect(result.current.sprung).toBe(vorher);
  expect(daten(result.current.tabelle)).toEqual(['2026-12-21', '2026-12-22']);
  await q.gib('2026-12-22');
  expect(result.current.sprung).not.toBe(vorher);
  expect(daten(result.current.tabelle)).toEqual(['2026-12-22']);
});

test('Betriebsfahrten umschalten lädt vom Tag am linken Rand neu, ohne Sprung', async () => {
  const q = handQuelle();
  const { result, rerender } = renderHook(({ betrieb }) => useLaufend(q.quelle, '2026-12-22', 0, betrieb, FEED, () => {}), { initialProps: { betrieb: false } });
  await q.gib('2026-12-22');
  act(() => result.current.onLage(NAH, '2026-12-22'));
  await q.gib('2026-12-21');
  act(() => result.current.onLage(NAH, '2026-12-21'));
  const vorher = result.current.sprung;
  rerender({ betrieb: true });
  await q.gib('2026-12-21');
  expect(daten(result.current.tabelle)).toEqual(['2026-12-21']);
  expect(result.current.sprung).toBe(vorher);
});
