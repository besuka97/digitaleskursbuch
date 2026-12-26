import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import type { AdminDaten, GattungsProbe, LinienSeite, Quellenangaben, SystemStand, SystemVorschau, Tabelle, VerkehrsmittelErgebnis } from '@kursbuch/shared';
import { ADMIN_TEST_PASSWORT } from '../testdaten/adminApp.js';
import { minifeedBetrieb } from '../testdaten/betriebApp.js';

let betrieb: Awaited<ReturnType<typeof minifeedBetrieb>> | undefined;
afterEach(() => betrieb?.schliesse());

/** Server mit Minifeed, angemeldet. */
async function server() {
  betrieb = await minifeedBetrieb();
  const { app, daten } = betrieb;
  const r = await app.inject({ method: 'POST', url: '/api/admin/anmeldung', payload: { passwort: ADMIN_TEST_PASSWORT } });
  const cookie = String(r.headers['set-cookie']).split(';')[0]!;
  const setze = (was: 'quellen' | 'linienfarben' | 'verkehrsmittel' | 'gattungen' | 'systeme', koerper: object) =>
    app.inject({ method: 'PUT', url: `/api/admin/daten/${was}`, headers: { cookie }, payload: koerper });
  const lies = async () => (await app.inject({ url: '/api/admin/daten', headers: { cookie } })).json() as AdminDaten;
  const linie = async (unternehmen: string, name: string) =>
    ((await app.inject('/api/linien')).json() as LinienSeite).linien.find((l) => l.unternehmen === unternehmen && l.name === name);
  const anfrage = (url: string, koerper?: object) => app.inject({ method: koerper ? 'POST' : 'GET', url, headers: { cookie }, payload: koerper });
  return { app, daten, setze, lies, linie, anfrage };
}

test('eigene Linienfarbe schlägt die Farbe des Feeds, in der Linienliste und in der Tabelle; ohne Eintrag gilt wieder der Feed', async () => {
  const { app, setze, lies, linie } = await server();
  const vorher = (await linie('Verkehrsbetriebe A', '1'))!;
  expect(vorher.farbe?.toLowerCase()).toBe('e30613');

  const eintrag = { unternehmen: 'Verkehrsbetriebe A', linie: '1', farbe: '#00AA55', rand: '000000', form: 'pille' };
  expect((await setze('linienfarben', { linien: [eintrag] })).statusCode).toBe(200);
  const danach = (await linie('Verkehrsbetriebe A', '1'))!;
  expect([danach.farbe, danach.rand, danach.form]).toEqual(['00aa55', '000000', 'pille']);
  // Die Linie daneben behält ihre Farbe.
  expect((await linie('Verkehrsbetriebe A', '21'))!.farbe?.toLowerCase()).toBe('0069b9');
  const tabelle = (await app.inject(`/api/tabelle/${danach.vorlagen[0]!.id}`)).json() as { linien: { name: string; farbe: string | null }[] };
  expect(tabelle.linien.find((l) => l.name === '1')!.farbe).toBe('00aa55');
  expect((await lies()).linienfarben).toHaveLength(1);

  expect((await setze('linienfarben', { linien: [] })).statusCode).toBe(200);
  expect((await linie('Verkehrsbetriebe A', '1'))!.farbe?.toLowerCase()).toBe('e30613');
});

test('eine unbrauchbare Farbe wird abgelehnt und nichts gespeichert', async () => {
  const { daten, setze } = await server();
  const gut = { unternehmen: 'Verkehrsbetriebe A', linie: '21', farbe: '00aa55' };
  const antwort = await setze('linienfarben', { linien: [gut, { unternehmen: 'Verkehrsbetriebe A', linie: '1', farbe: 'grün' }] });
  expect(antwort.statusCode).toBe(400);
  // Die Stelle der abgelehnten Zeile, damit die Verwaltung sie markieren kann.
  expect((antwort.json() as { zeile?: number }).zeile).toBe(1);
  expect(existsSync(join(daten, 'linienfarben.json'))).toBe(false);
});

test('Verkehrsmittel speichern stellt die Linie im Bestand um; die Vorgabe zu entfernen stellt sie zurück', async () => {
  const { daten, setze, linie } = await server();
  expect((await linie('Verkehrsbetriebe A', '1'))!.verkehrsmittel).toBe('tram');

  const antwort = await setze('verkehrsmittel', { korrekturen: [{ unternehmen: 'Verkehrsbetriebe A', linie: '1', statt: 'tram', verkehrsmittel: 'ubahn' }] });
  expect(antwort.statusCode).toBe(200);
  expect((antwort.json() as VerkehrsmittelErgebnis).linien).toBe(1);
  expect((await linie('Verkehrsbetriebe A', '1'))!.verkehrsmittel).toBe('ubahn');
  expect((await linie('Verkehrsbetriebe A', '21'))!.verkehrsmittel).toBe('bus');
  // Die Datei bleibt so, wie sie auch ein Import liest.
  expect(JSON.parse(readFileSync(join(daten, 'verkehrsmittel.json'), 'utf8')).korrekturen).toHaveLength(1);

  expect(((await setze('verkehrsmittel', { korrekturen: [] })).json() as VerkehrsmittelErgebnis).linien).toBe(1);
  expect((await linie('Verkehrsbetriebe A', '1'))!.verkehrsmittel).toBe('tram');

  expect((await setze('verkehrsmittel', { korrekturen: [{ unternehmen: 'Verkehrsbetriebe A', verkehrsmittel: 'zeppelin' }] })).statusCode).toBe(400);
});

test('Quellen erscheinen nach dem Speichern auf der öffentlichen Seite; eine Quelle ohne Lizenz wird abgelehnt', async () => {
  const { app, setze } = await server();
  const quelle = { herausgeber: 'Verbund X', datensatz: 'Fahrplan', seite: 'https://example.org/daten', lizenz: 'CC-BY-4.0', lizenzSeite: '' };
  expect((await setze('quellen', { quellen: [quelle], hinweise: ['Über Transitous bezogen.'] })).statusCode).toBe(200);
  expect((await app.inject('/api/quellen')).json() as Quellenangaben).toEqual({ quellen: [quelle], hinweise: ['Über Transitous bezogen.'] });

  expect((await setze('quellen', { quellen: [quelle, { herausgeber: 'Verbund Y', lizenz: '' }], hinweise: [] })).statusCode).toBe(400);
  expect(((await app.inject('/api/quellen')).json() as Quellenangaben).quellen).toHaveLength(1);
});

test('ohne Anmeldung lässt sich nichts ändern', async () => {
  const { app } = await server();
  expect((await app.inject({ method: 'PUT', url: '/api/admin/daten/quellen', payload: { quellen: [], hinweise: [] } })).statusCode).toBe(401);
});

test('Gattungsregeln wirken nach dem Speichern sofort je Fahrt; ein unbrauchbares Muster wird abgelehnt', async () => {
  const { app, daten, setze, lies, linie } = await server();
  const id = (await linie('Verkehrsbetriebe A', '1'))!.vorlagen[0]!.id;
  const gattungen = async () => {
    const t = (await app.inject(`/api/tabelle/${id}?tage=mo-fr`)).json() as Tabelle;
    return { zeile: t.gattungen, jeSpalte: t.spalten.map((s) => s.gattung ?? null) };
  };
  // Die Vorgaben kennen für eine Straßenbahn keine Gattung.
  expect(await gattungen()).toEqual({ zeile: false, jeSpalte: [null, null, null, null, null] });
  expect((await lies()).gattungen.length).toBeGreaterThan(0);

  // Die Gattung hängt an der Fahrt: Nur der Kurzläufer zum Kronenplatz passt auf die erste Regel.
  const regeln = [
    { unternehmen: 'Verkehrsbetriebe A', feld: 'ziel', muster: '^(Kr)onen', gattung: '$1' },
    { verkehrsmittel: 'tram', gattung: 'Tram', farbe: 'ec0016', form: 'pille' },
  ];
  expect((await setze('gattungen', { regeln: [regeln[0], { ...regeln[1], farbe: '#EC0016' }] })).statusCode).toBe(200);
  expect((await gattungen()).jeSpalte).toEqual(['Tram', 'Tram', 'Tram', 'Kr', 'Tram']);
  // Das Signet gehört zur Regel: Nur die Spalten der zweiten tragen es.
  const spalten = ((await app.inject(`/api/tabelle/${id}?tage=mo-fr`)).json() as Tabelle).spalten;
  expect(spalten.map((s) => s.gattungSignet ?? null)).toEqual(spalten.map((s) => (s.gattung === 'Kr' ? null : { farbe: 'ec0016', form: 'pille' })));
  expect((await lies()).gattungen).toEqual(regeln);

  expect((await setze('gattungen', { regeln: [{ muster: '([a-z', gattung: 'X' }] })).statusCode).toBe(400);
  expect(JSON.parse(readFileSync(join(daten, 'gattungen.json'), 'utf8')).regeln).toHaveLength(2);
});

test('ein gespeichertes System gliedert die Liste ohne Neustart und nennt seine Linienzahl', async () => {
  const { app, setze, lies } = await server();
  const unter = async () => ((await app.inject('/api/linien?gruppe=system')).json() as LinienSeite).linien.find((l) => l.unternehmen === 'Verkehrsbetriebe A' && l.name === '1')!.system;
  expect(await unter()).toBeUndefined();

  const antwort = await setze('systeme', { systeme: [{ name: 'Stadtbahn A', auswahl: [{ unternehmen: 'Verkehrsbetriebe A', linien: ['1'] }] }] });
  expect(antwort.statusCode).toBe(200);
  expect((antwort.json() as SystemStand[]).map((s) => [s.name, s.linien])).toEqual([['Stadtbahn A', 1]]);
  expect(await unter()).toBe('Stadtbahn A');
  expect((await lies()).systeme.map((s) => [s.name, s.linien])).toEqual([['Stadtbahn A', 1]]);

  expect((await setze('systeme', { systeme: [] })).statusCode).toBe(200);
  expect(await unter()).toBeUndefined();
});

test('ein fehlerhaftes Muster in einem System wird abgelehnt und nichts gespeichert', async () => {
  const { daten, setze } = await server();
  const antwort = await setze('systeme', { systeme: [{ name: 'Netz', auswahl: [{ muster: '(' }] }] });
  expect(antwort.statusCode).toBe(400);
  expect(existsSync(join(daten, 'systeme.json'))).toBe(false);
});

test('die Vorschau nennt die getroffenen Linien, ohne zu speichern', async () => {
  const { daten, anfrage } = await server();
  const antwort = await anfrage('/api/admin/daten/systeme/vorschau', { auswahl: [{ unternehmen: 'Verkehrsbetriebe A' }] });
  expect(antwort.statusCode).toBe(200);
  const vorschau = antwort.json() as SystemVorschau;
  expect(vorschau.linien.map((l) => l.name).sort()).toEqual(['1', '21']);
  expect(vorschau.gesamt).toBe(2);
  expect(existsSync(join(daten, 'systeme.json'))).toBe(false);
});

test('eine von Hand verdorbene systeme.json wird gemeldet und nicht überschrieben', async () => {
  const { daten, setze, lies } = await server();
  const pfad = join(daten, 'systeme.json');
  const verdorben = '{ "systeme": [ { "name": "Netz", "auswahl": [ { "unternehmen": "Verkehrsbetriebe A" } ] }, ] }';
  writeFileSync(pfad, verdorben);
  const stand = await lies();
  expect(stand.systeme).toEqual([]);
  expect(stand.systemeFehler).toMatch(/systeme\.json/);

  const antwort = await setze('systeme', { systeme: [{ name: 'Neu', auswahl: [{ unternehmen: 'Taxi B' }] }] });
  expect(antwort.statusCode).toBe(400);
  expect(readFileSync(pfad, 'utf8')).toBe(verdorben);
});

test('die Probe nennt je Fahrt die entscheidende Regel, auch für ungespeicherte Regeln', async () => {
  const { daten, anfrage } = await server();
  const regeln = [
    { unternehmen: 'Verkehrsbetriebe A', feld: 'ziel', muster: '^(Kr)onen', gattung: '$1' },
    { verkehrsmittel: 'bus', gattung: 'Bus' },
  ];
  const probe = (await anfrage('/api/admin/daten/gattungen/probe', { regeln, suche: '1' })).json() as GattungsProbe;
  // Die Straßenbahn 1: der Kurzläufer zum Kronenplatz trifft die erste Regel, die übrigen Fahrten keine.
  expect(probe.zeilen.map((z) => [z.linie, z.regel, z.gattung]).sort()).toEqual([['1', 0, 'Kr'], ['1', null, null]].sort());
  expect(probe.zeilen.find((z) => z.regel === null)!.fahrten).toBeGreaterThan(probe.zeilen.find((z) => z.regel === 0)!.fahrten);
  expect(existsSync(join(daten, 'gattungen.json'))).toBe(false);

  expect((await anfrage('/api/admin/daten/gattungen/probe', { regeln: [{ muster: '([a-z', gattung: 'X' }], suche: '1' })).statusCode).toBe(400);
});

test('Linien von Hand: Die Suche nennt sie mit ihren Enden; Umstufen ändert das Verkehrsmittel, Zusammenführen lässt eine Linie in der anderen aufgehen und nimmt deren Vorlagen weg', async () => {
  const { app, daten, anfrage, linie } = await server();
  const suche = async (text: string) => (await anfrage(`/api/admin/daten/linien?suche=${encodeURIComponent(text)}`)).json() as AdminLinie[];
  const [eins] = await suche('1 Verkehrsbetriebe');
  const [bus] = await suche('21 Verkehrsbetriebe');
  expect(eins).toMatchObject({ name: '1', verkehrsmittel: 'tram', unternehmen: 'Verkehrsbetriebe A' });
  expect(eins!.von).not.toBe('');
  expect(await suche('gibtsnicht')).toEqual([]);

  // Umstufen: nur die gewählte Linie.
  const umgestuft = (await anfrage('/api/admin/daten/linien/umstufen', { linien: [bus!.id], verkehrsmittel: 'tram' })).json() as LinienErgebnis;
  expect(umgestuft.linien).toBe(1);
  expect((await linie('Verkehrsbetriebe A', '21'))!.verkehrsmittel).toBe('tram');
  expect((await linie('Verkehrsbetriebe A', '1'))!.verkehrsmittel).toBe('tram');
  expect((await anfrage('/api/admin/daten/linien/umstufen', { linien: [bus!.id], verkehrsmittel: 'zeppelin' })).statusCode).toBe(400);

  // Zusammenführen: Die 21 geht in der 1 auf, samt ihren Fahrten; ihre Vorlagen gibt es nicht mehr.
  const alteVorlage = (await linie('Verkehrsbetriebe A', '21'))!.vorlagen[0]!.id;
  const vorher = (await suche('1 Verkehrsbetriebe'))[0]!;
  const antwort = await anfrage('/api/admin/daten/linien/zusammenfuehren', { bleibt: eins!.id, linien: [eins!.id, bus!.id] });
  expect(antwort.statusCode).toBe(200);
  expect(antwort.json()).toMatchObject({ linien: 1 });
  expect(await linie('Verkehrsbetriebe A', '21')).toBeUndefined();
  expect(await suche('21 Verkehrsbetriebe')).toEqual([]);
  const danach = (await suche('1 Verkehrsbetriebe'))[0]!;
  expect(danach.fahrten).toBe(vorher.fahrten + bus!.fahrten);
  expect(danach.routen).toBe(vorher.routen + bus!.routen);
  expect((await app.inject(`/api/tabelle/${alteVorlage}`)).statusCode).toBe(404);
  // Die bleibende Linie hat weiter ihre Tabelle.
  expect((await app.inject(`/api/tabelle/${(await linie('Verkehrsbetriebe A', '1'))!.vorlagen[0]!.id}`)).statusCode).toBe(200);
  expect(existsSync(join(daten, 'verkehrsmittel.json'))).toBe(false);

  // Eine Linie allein oder eine, die es nicht mehr gibt, lehnt der Server ab.
  expect((await anfrage('/api/admin/daten/linien/zusammenfuehren', { bleibt: eins!.id, linien: [eins!.id] })).statusCode).toBe(400);
  expect((await anfrage('/api/admin/daten/linien/zusammenfuehren', { bleibt: eins!.id, linien: [eins!.id, bus!.id] })).statusCode).toBe(400);
});
