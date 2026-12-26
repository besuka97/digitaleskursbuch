import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { LinienSeite, Uebersicht } from '@kursbuch/shared';
import { minifeedBetrieb } from '../testdaten/betriebApp.js';

let betrieb: Awaited<ReturnType<typeof minifeedBetrieb>> | undefined;
afterEach(() => betrieb?.schliesse());

const ZWEI_NETZE = {
  systeme: [
    { name: 'Netz West', auswahl: [{ unternehmen: 'Verkehrsbetriebe A', linien: ['1'] }] },
    { name: 'Netz Nord / Ost', auswahl: [{ unternehmen: 'Verkehrsbetriebe A', verkehrsmittel: 'tram' }] },
  ],
};

async function server(systeme: string | object | null) {
  betrieb = await minifeedBetrieb((daten) => {
    if (systeme !== null) writeFileSync(join(daten, 'systeme.json'), typeof systeme === 'string' ? systeme : JSON.stringify(systeme));
  });
  const { app } = betrieb;
  const linien = async (anfrage: string) => (await app.inject(`/api/linien${anfrage}`)).json() as LinienSeite;
  return { app, linien };
}

const kurz = (s: LinienSeite) => s.linien.map((l) => `${l.system ?? '–'}|${l.unternehmen}|${l.name}`);

test('nach System gruppiert steht eine Linie unter jedem ihrer Systeme, eine ohne System unter ihrem Unternehmen', async () => {
  const { linien } = await server(ZWEI_NETZE);
  const ohne = await linien('');
  const seite = await linien('?gruppe=system');
  expect(kurz(seite).filter((k) => k.endsWith('|Verkehrsbetriebe A|1'))).toEqual(['Netz Nord / Ost|Verkehrsbetriebe A|1', 'Netz West|Verkehrsbetriebe A|1']);
  expect(kurz(seite)).toContain('–|Verkehrsbetriebe A|21');
  expect(seite.verschieden).toBe(ohne.verschieden);
  expect(ohne.verschieden).toBe(ohne.gesamt - ohne.familien);
  expect(seite.gesamt).toBe(seite.verschieden + 1 + seite.familien);
  // Die Gruppen stehen nach Namen: Busbetrieb C, Netz Nord / Ost, Netz West, Taxi B, Verkehrsbetriebe A.
  const gruppen = [...new Set(seite.linien.map((l) => l.system ?? l.unternehmen))];
  expect(gruppen).toEqual([...gruppen].sort((a, b) => a.localeCompare(b, 'de')));
});

test('der Filter system liefert nur dessen Linien, auch bei Schrägstrich im Namen', async () => {
  const { linien } = await server(ZWEI_NETZE);
  const seite = await linien(`?system=${encodeURIComponent('Netz Nord / Ost')}`);
  expect(kurz(seite)).toEqual(['Netz Nord / Ost|Verkehrsbetriebe A|1']);
  expect(seite.verschieden).toBe(1);
});

test('die Kategorie eines Systems gilt in der Gliederung nach System für seine Linien, nach Unternehmen nicht', async () => {
  const { app, linien } = await server({ systeme: [{ name: 'Netz West', verkehrsmittel: 'sbahn', auswahl: [{ unternehmen: 'Verkehrsbetriebe A', linien: ['1'] }] }] });
  const eigene = (await linien('')).linien.find((l) => l.unternehmen === 'Verkehrsbetriebe A' && l.name === '1')!.verkehrsmittel;
  expect(eigene).not.toBe('sbahn');
  expect(kurz(await linien('?gruppe=system&verkehrsmittel=sbahn'))).toEqual(['Netz West|Verkehrsbetriebe A|1']);
  expect(kurz(await linien(`?gruppe=system&verkehrsmittel=${eigene}`))).not.toContain('Netz West|Verkehrsbetriebe A|1');
  expect((await linien('?system=Netz%20West')).linien.map((l) => l.verkehrsmittel)).toEqual(['sbahn']);
  expect((await linien('?gruppe=unternehmen&verkehrsmittel=sbahn')).linien).toEqual([]);
  const uebersicht = (await app.inject('/api/uebersicht')).json() as Uebersicht;
  expect(uebersicht.verkehrsmittel.find((v) => v.id === 'sbahn')?.linien).toBe(1);
});

test('die Übersicht nennt die Systeme, die Suche findet Linien über den Systemnamen', async () => {
  const { app, linien } = await server(ZWEI_NETZE);
  const uebersicht = (await app.inject('/api/uebersicht')).json() as Uebersicht;
  expect(uebersicht.systeme.map((s) => [s.name, s.linien])).toEqual([['Netz Nord / Ost', 1], ['Netz West', 1]]);
  expect((await linien('?suche=west')).linien.map((l) => l.name)).toEqual(['1']);
});

test('ohne oder mit verdorbener systeme.json gliedert gruppe=system nach Unternehmen', async () => {
  for (const inhalt of [null, '{']) {
    const { app, linien } = await server(inhalt);
    const nachSystem = await linien('?gruppe=system');
    expect(nachSystem.linien.length).toBeGreaterThan(2);
    expect(nachSystem.linien).toEqual((await linien('?gruppe=unternehmen')).linien);
    expect(((await app.inject('/api/uebersicht')).json() as Uebersicht).systeme).toEqual([]);
    betrieb?.schliesse();
    betrieb = undefined;
  }
});
