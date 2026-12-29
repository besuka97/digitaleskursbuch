import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { beforeEach, expect, test } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { linienImBaum, type AdminVorlagenBaum, type AdminVorlagenLinie } from '@kursbuch/shared';
import { ADMIN_TEST_PASSWORT, bereiteAdminAppVor, type AdminAppOptionen } from '../testdaten/adminApp.js';

let fabrik: Awaited<ReturnType<typeof bereiteAdminAppVor>>;

// Je Test ein eigener Bestand: Ausblenden und Erzeugen verändern ihn.
beforeEach(async () => {
  fabrik = await bereiteAdminAppVor();
});

/** App mit angemeldeter Verwaltung. */
async function verwaltung(o?: AdminAppOptionen) {
  const app: FastifyInstance = fabrik(o);
  const r = await app.inject({ method: 'POST', url: '/api/admin/anmeldung', payload: { passwort: ADMIN_TEST_PASSWORT } });
  const cookie = String(r.headers['set-cookie']).split(';')[0]!;
  const baum = async () => (await app.inject({ url: '/api/admin/vorlagen', headers: { cookie } })).json() as AdminVorlagenBaum;
  const sende = (aktion: 'ausblenden' | 'einblenden' | 'erzeugen' | 'einstellungen' | 'loeschen', koerper?: object) =>
    app.inject({ method: 'POST', url: `/api/admin/vorlagen/${aktion}`, headers: { cookie }, payload: koerper });
  const tabelle = async (id: string) => (await app.inject(`/api/tabelle/${id}`)).statusCode;
  return { app, baum, sende, tabelle };
}

const alleLinien = (b: AdminVorlagenBaum): AdminVorlagenLinie[] => linienImBaum(b);
const alleZeilen = (b: AdminVorlagenBaum) => alleLinien(b).flatMap((l) => l.vorlagen);
const ausgeblendeteKennungen = (b: AdminVorlagenBaum) => alleZeilen(b).filter((z) => z.ausgeblendet).flatMap((z) => z.ids);

/** Je eine Vorlage zweier verschiedener Linien, beide mit Gegenrichtung. */
function zweiLinien(b: AdminVorlagenBaum): [string, string] {
  const [a, c] = alleLinien(b).filter((l) => l.vorlagen[0]!.ids.length === 2);
  return [a!.vorlagen[0]!.ids[0]!, c!.vorlagen[0]!.ids[0]!];
}

/** Schreibt von Hand eine Gesamtvorlage in beiden Richtungen über die genannten Linienschlüssel. */
function legeGesamtAn(linien: string[], art: 'familie' | 'strecke' = 'familie') {
  for (const [id, gegenrichtungId, halte] of [
    [`${art}-h`, `${art}-r`, ['A', 'B', 'C']],
    [`${art}-r`, `${art}-h`, ['C', 'B', 'A']],
  ] as const) {
    const rows = halte.map((ref) => ({ kind: 'station', rowId: ref, stationId: ref, stopRef: ref, stationRowMode: 'BOTH', inSortingArea: true }));
    writeFileSync(
      join(fabrik.vorlagenOrdner, `${id}.json`),
      JSON.stringify({
        schemaVersion: 1,
        savedAt: '2026-12-01T00:00:00Z',
        timetable: {
          id, identifier: 'F', title: id, direction: halte[2], includedRouteTypes: ['0'],
          routeSections: [{ id: 's', name: 'Hauptstrecke', indentationLevel: 0, rows }],
        },
        kursbuch: { art, linien, verkehrsmittel: 'tram', gegenrichtungId },
      }),
    );
  }
}

test('der Baum nennt je Linie ihre Vorlagen, Gesamtvorlagen unter jeder beteiligten Linie', async () => {
  const { baum, sende } = await verwaltung();
  const vorher = await baum();
  const [a, b] = alleLinien(vorher).filter((l) => l.vorlagen[0]!.ids.length === 2);
  const schluessel = [a!, b!].map((l) => {
    const datei = readdirSync(fabrik.vorlagenOrdner, { recursive: true, encoding: 'utf8' }).find((d) => basename(d) === `${l.vorlagen[0]!.ids[0]}.json`)!;
    return (JSON.parse(readFileSync(join(fabrik.vorlagenOrdner, datei), 'utf8')) as { kursbuch: { linie: string } }).kursbuch.linie;
  });
  legeGesamtAn([...schluessel, 'ohne-eigene-vorlage']);
  await sende('erzeugen'); // liest den Ordner neu ein

  const mit = await baum();
  const unter = alleLinien(mit).filter((l) => l.vorlagen.some((z) => z.art === 'familie'));
  expect(unter.map((l) => l.name).sort()).toEqual([a!.name, b!.name, 'ohne-eigene-vorlage'].sort());
  for (const l of unter) expect(l.vorlagen.find((z) => z.art === 'familie')!.ids).toEqual(['familie-h', 'familie-r']);
  expect(mit.zahlen).toEqual({ sichtbar: vorher.zahlen.sichtbar + 2, ausgeblendet: 0 });

  const eigene = a!.vorlagen.flatMap((z) => z.ids);
  await sende('ausblenden', { ids: [...eigene, 'familie-h'] });

  const nachher = await baum();
  const linie = alleLinien(nachher).find((l) => l.schluessel === a!.schluessel)!;
  expect(linie.vorlagen.every((z) => z.ausgeblendet)).toBe(true);
  expect(linie.vorlagen.flatMap((z) => z.ids)).toEqual([...eigene, 'familie-h', 'familie-r']);
  expect(nachher.zahlen).toEqual({ sichtbar: vorher.zahlen.sichtbar - eigene.length, ausgeblendet: eigene.length + 2 });
});

test('Ausblenden über die API wirkt auf die öffentliche API', async () => {
  const gemeldet: string[] = [];
  const { baum, sende, tabelle } = await verwaltung({ melde: (t) => gemeldet.push(t) });
  const id = alleZeilen(await baum())[0]!.ids[0]!;

  const aus = await sende('ausblenden', { ids: [id] });
  expect(aus.statusCode).toBe(200);
  expect(aus.json()).toEqual({ geaendert: 2 });
  expect(await tabelle(id)).toBe(404);
  expect(ausgeblendeteKennungen(await baum())).toContain(id);

  expect((await sende('einblenden', { ids: [id] })).json()).toEqual({ geaendert: 2 });
  expect(await tabelle(id)).toBe(200);
  expect(gemeldet).toEqual(['Vorlagen ausgeblendet: 2', 'Vorlagen eingeblendet: 2']);
});

test('ungültige Anfragen ändern nichts', async () => {
  const { baum, sende } = await verwaltung();
  const id = alleZeilen(await baum())[0]!.ids[0]!;
  const koerper = [undefined, {}, { ids: [] }, { ids: 'x' }, { ids: [5] }, { ids: Array(5001).fill(id) }, { ids: [id, 'gibts-nicht'] }];
  for (const k of koerper) {
    const r = await sende('ausblenden', k);
    expect(r.statusCode).toBe(400);
    expect(r.json().meldung).toEqual(expect.any(String));
  }
  expect((await baum()).zahlen.ausgeblendet).toBe(0);
});

test('unlesbare Sperrliste wird gemeldet und nicht überschrieben', async () => {
  const { baum, sende } = await verwaltung();
  const id = alleZeilen(await baum())[0]!.ids[0]!;
  writeFileSync(fabrik.sperrlistePfad, 'kaputt');
  const r = await sende('ausblenden', { ids: [id] });
  expect(r.statusCode).toBe(409);
  expect(r.json().meldung).toContain(fabrik.sperrlistePfad);
  expect(readFileSync(fabrik.sperrlistePfad, 'utf8')).toBe('kaputt');
});

test('zwei Aktionen hintereinander verlieren nichts', async () => {
  const { baum, sende } = await verwaltung();
  const [a, b] = zweiLinien(await baum());
  await Promise.all([sende('ausblenden', { ids: [a] }), sende('ausblenden', { ids: [b] })]);
  const ausgeblendet = ausgeblendeteKennungen(await baum());
  expect(ausgeblendet).toEqual(expect.arrayContaining([a, b]));
});

test('Erzeugen ergänzt fehlende Vorlagen und lässt ausgeblendete ausgeblendet', async () => {
  const { baum, sende, tabelle } = await verwaltung();
  const [geloescht, ausgeblendet] = zweiLinien(await baum());
  const datei = readdirSync(fabrik.vorlagenOrdner, { recursive: true, encoding: 'utf8' }).find((d) => basename(d) === `${geloescht}.json`)!;
  const pfad = join(fabrik.vorlagenOrdner, datei);
  rmSync(pfad);
  // Das Ausblenden liest neu ein; danach kennt der Server die gelöschte Vorlage nicht mehr.
  await sende('ausblenden', { ids: [ausgeblendet] });
  expect(await tabelle(geloescht)).toBe(404);

  const r = await sende('erzeugen');
  expect(r.statusCode).toBe(200);
  expect(r.json().geschrieben).toBeGreaterThanOrEqual(1);
  expect(existsSync(pfad)).toBe(true);
  expect(await tabelle(geloescht)).toBe(200);
  expect(await tabelle(ausgeblendet)).toBe(404);
});

test('erst nach Freigabe: Strecken sind bis zum Einblenden weg, die Freigabe übersteht das Abschalten', async () => {
  const gemeldet: string[] = [];
  const { app, baum, sende, tabelle } = await verwaltung({ melde: (t) => gemeldet.push(t) });
  const linienVorlage = alleZeilen(await baum())[0]!.ids[0]!;
  legeGesamtAn(['ohne-eigene-vorlage'], 'strecke');
  await sende('erzeugen'); // liest den Ordner neu ein
  const strecken = async () => (await app.inject('/api/gesamt?art=strecke')).json() as { gesamt: number };
  const uebersicht = async () => (await app.inject('/api/uebersicht')).json() as { gesamt: { strecken: number } };
  const vorher = { liste: (await strecken()).gesamt, uebersicht: (await uebersicht()).gesamt.strecken };
  const schalte = (erstNachFreigabe: string[]) => sende('einstellungen', { erstNachFreigabe });

  expect((await schalte(['strecke'])).statusCode).toBe(200);
  expect(await tabelle('strecke-h')).toBe(404);
  expect((await strecken()).gesamt).toBe(vorher.liste - 1);
  expect((await uebersicht()).gesamt.strecken).toBe(vorher.uebersicht - 1);
  expect(await tabelle(linienVorlage)).toBe(200);
  expect((await baum()).erstNachFreigabe).toEqual(['strecke']);
  expect(ausgeblendeteKennungen(await baum())).toEqual(['strecke-h', 'strecke-r']);

  await sende('einblenden', { ids: ['strecke-h'] });
  expect(await tabelle('strecke-h')).toBe(200);
  expect(await tabelle('strecke-r')).toBe(200);
  await schalte([]);
  await schalte(['strecke']);
  expect(await tabelle('strecke-h')).toBe(200);

  // Ausblenden nimmt die Freigabe zurück.
  await sende('ausblenden', { ids: ['strecke-h'] });
  const datei = JSON.parse(readFileSync(fabrik.sperrlistePfad, 'utf8')) as { gesperrt: string[]; freigegeben: string[] };
  expect(datei).toMatchObject({ gesperrt: ['strecke-h', 'strecke-r'], freigegeben: [] });
  await schalte([]);
  expect(await tabelle('strecke-h')).toBe(404);
  expect(gemeldet).toContain('Erst nach Freigabe zeigen: Strecken');
});

test('ungültige Einstellungen ändern nichts, eine unlesbare Datei wird nicht überschrieben', async () => {
  const { baum, sende } = await verwaltung();
  for (const k of [undefined, {}, { erstNachFreigabe: 'strecke' }, { erstNachFreigabe: ['linie'] }]) {
    const r = await sende('einstellungen', k);
    expect(r.statusCode).toBe(400);
    expect(r.json().meldung).toEqual(expect.any(String));
  }
  expect((await baum()).erstNachFreigabe).toEqual([]);

  writeFileSync(fabrik.sperrlistePfad, 'kaputt');
  const r = await sende('einstellungen', { erstNachFreigabe: ['familie'] });
  expect(r.statusCode).toBe(409);
  expect(r.json().meldung).toContain(fabrik.sperrlistePfad);
  expect(readFileSync(fabrik.sperrlistePfad, 'utf8')).toBe('kaputt');
});

// ---- Lesen, Speichern, Anlegen ----

type RohVorlage = {
  timetable: { title: string; routeSections: { rows: { stopRef?: string }[] }[]; [feld: string]: unknown };
  kursbuch: Record<string, unknown>;
};

async function editor() {
  const v = await verwaltung();
  const r = await v.app.inject({ method: 'POST', url: '/api/admin/anmeldung', payload: { passwort: ADMIN_TEST_PASSWORT } });
  const cookie = String(r.headers['set-cookie']).split(';')[0]!;
  const lade = async (id: string) => (await v.app.inject({ url: `/api/admin/vorlagen/${id}`, headers: { cookie } })).json() as { vorlage: RohVorlage; stand: string };
  const speichere = (id: string, vorlage: unknown, stand: string) =>
    v.app.inject({ method: 'PUT', url: `/api/admin/vorlagen/${id}`, headers: { cookie }, payload: { vorlage, stand } });
  const legeAn = (vorlage: unknown) => v.app.inject({ method: 'POST', url: '/api/admin/vorlagen', headers: { cookie }, payload: { vorlage } });
  const eineLinie = alleLinien(await v.baum()).find((l) => l.vorlagen[0]!.ids.length === 2)!;
  return { ...v, lade, speichere, legeAn, id: eineLinie.vorlagen[0]!.ids[0]!, gegenId: eineLinie.vorlagen[0]!.ids[1]! };
}

const pfadVon = (id: string) =>
  join(fabrik.vorlagenOrdner, readdirSync(fabrik.vorlagenOrdner, { recursive: true, encoding: 'utf8' }).find((d) => basename(d) === `${id}.json`)!);

test('Speichern wirkt sofort für Fahrgäste und behält Felder, die der Server nicht kennt', async () => {
  const e = await editor();
  const { vorlage, stand } = await e.lade(e.id);
  const vorher = ((await e.app.inject(`/api/tabelle/${e.id}`)).json() as { zeilen: unknown[] }).zeilen.length;
  vorlage.timetable.routeSections[0]!.rows.shift();
  vorlage.timetable.fremd = { a: 1 };
  vorlage.timetable.readingDirectionArrow = 'UP';
  expect((await e.speichere(e.id, vorlage, stand)).statusCode).toBe(200);

  expect(((await e.app.inject(`/api/tabelle/${e.id}`)).json() as { zeilen: unknown[] }).zeilen.length).toBe(vorher - 1);
  const datei = JSON.parse(readFileSync(pfadVon(e.id), 'utf8')) as RohVorlage;
  expect(datei.timetable.fremd).toEqual({ a: 1 });
  expect(datei.timetable.readingDirectionArrow).toBe('UP');
  expect(datei.kursbuch.bearbeitet).toBe(true);
});

test('eine ungültige Vorlage wird nicht gespeichert', async () => {
  const e = await editor();
  const { vorlage, stand } = await e.lade(e.id);
  const inhalt = readFileSync(pfadVon(e.id), 'utf8');
  const kaputt = structuredClone(vorlage) as { timetable: Record<string, unknown> };
  delete kaputt.timetable.routeSections;
  const ohneGegen = structuredClone(vorlage);
  ohneGegen.kursbuch.gegenrichtungId = 'gibt-es-nicht';
  for (const v of [kaputt, ohneGegen]) {
    const antwort = await e.speichere(e.id, v, stand);
    expect(antwort.statusCode).toBe(400);
    expect(antwort.json().meldung).toEqual(expect.any(String));
  }
  expect(readFileSync(pfadVon(e.id), 'utf8')).toBe(inhalt);
});

test('ein veralteter Stand wird abgelehnt', async () => {
  const e = await editor();
  const { vorlage, stand } = await e.lade(e.id);
  vorlage.timetable.title = 'Erste Fassung';
  expect((await e.speichere(e.id, vorlage, stand)).statusCode).toBe(200);
  vorlage.timetable.title = 'Zweite Fassung';
  expect((await e.speichere(e.id, vorlage, stand)).statusCode).toBe(409);
  expect((JSON.parse(readFileSync(pfadVon(e.id), 'utf8')) as RohVorlage).timetable.title).toBe('Erste Fassung');
});

test('eine neue Vorlage erscheint bei ihrer Linie', async () => {
  const e = await editor();
  const { vorlage } = await e.lade(e.id);
  vorlage.timetable.title = 'Kurzläufer';
  delete vorlage.kursbuch.gegenrichtungId;
  const antwort = await e.legeAn(vorlage);
  expect(antwort.statusCode).toBe(200);
  const neu = (antwort.json() as { id: string }).id;
  expect(neu).not.toBe(e.id);
  const linie = alleLinien(await e.baum()).find((l) => l.vorlagen.some((z) => z.ids.includes(e.id)))!;
  expect(linie.vorlagen.flatMap((z) => z.ids)).toContain(neu);
  expect(dirname(pfadVon(neu))).toBe(dirname(pfadVon(e.id)));
  expect(await e.tabelle(neu)).toBe(200);
  // Derselbe Titel noch einmal bekommt eine eigene Kennung.
  expect(((await e.legeAn(vorlage)).json() as { id: string }).id).not.toBe(neu);
});

test('eine Kennung mit Pfadzeichen schreibt nichts', async () => {
  const e = await editor();
  const { vorlage, stand } = await e.lade(e.id);
  // Der Ordner darüber gehört allen Tests gemeinsam: Geprüft wird nur die Datei, die entstehen würde.
  const ziel = join(dirname(fabrik.vorlagenOrdner), 'x.json');
  const vorher = readdirSync(fabrik.vorlagenOrdner, { recursive: true }).sort();
  expect((await e.speichere('..%2Fx', vorlage, stand)).statusCode).toBe(404);
  expect(existsSync(ziel)).toBe(false);
  expect(readdirSync(fabrik.vorlagenOrdner, { recursive: true }).sort()).toEqual(vorher);
});

test('ein einseitiger Verweis lässt keine Gesamttabelle verschwinden', async () => {
  const e = await editor();
  legeGesamtAn([]);
  await e.sende('erzeugen');
  const gesamt = async () => ((await e.app.inject('/api/gesamt')).json() as { eintraege: { id: string }[] }).eintraege.map((g) => g.id);
  expect(await gesamt()).toEqual(['familie-h']);
  const { vorlage, stand } = await e.lade('familie-r');
  delete vorlage.kursbuch.gegenrichtungId;
  expect((await e.speichere('familie-r', vorlage, stand)).statusCode).toBe(200);
  expect((await gesamt()).sort()).toEqual(['familie-h', 'familie-r']);
  const zeilen = alleZeilen(await e.baum()).filter((z) => z.art === 'familie');
  expect(zeilen.map((z) => z.ids)).toEqual(expect.arrayContaining([['familie-h'], ['familie-r']]));
});

test('eine Vorlage ohne Umschlag behält ihren Zusatzblock', async () => {
  const e = await editor();
  const { vorlage } = await e.lade(e.id);
  const nackt = { ...vorlage.timetable, title: 'Nackt angelegt', kursbuch: { art: 'linie', unternehmen: 'Nackt GmbH', verkehrsmittel: 'tram' } };
  const antwort = await e.legeAn(nackt);
  expect(antwort.statusCode).toBe(200);
  const datei = JSON.parse(readFileSync(pfadVon((antwort.json() as { id: string }).id), 'utf8')) as { timetable: Record<string, unknown>; kursbuch: Record<string, unknown> };
  expect(datei.kursbuch.unternehmen).toBe('Nackt GmbH');
  expect(datei.timetable.kursbuch).toBeUndefined();
});

/** Pfad und Inhalt der Datei einer Vorlage. */
function dateiVon(id: string) {
  const datei = readdirSync(fabrik.vorlagenOrdner, { recursive: true, encoding: 'utf8' }).find((d) => basename(d) === `${id}.json`)!;
  const pfad = join(fabrik.vorlagenOrdner, datei);
  return { pfad, inhalt: () => JSON.parse(readFileSync(pfad, 'utf8')) as { timetable: { title: string }; kursbuch: Record<string, unknown> } };
}

/** Ändert den Titel in der Datei; `bearbeitet`: mit dem Merkmal der Verwaltung. */
function veraendere(id: string, bearbeitet: boolean) {
  const { pfad, inhalt } = dateiVon(id);
  const d = inhalt();
  d.timetable.title = 'von Hand';
  if (bearbeitet) d.kursbuch.bearbeitet = true;
  writeFileSync(pfad, JSON.stringify(d));
}

test('Neu erzeugen überschreibt genau die gewählten Vorlagen; bearbeitete nur auf ausdrücklichen Wunsch', async () => {
  const { baum, sende } = await verwaltung();
  const [gewaehlt, andere] = zweiLinien(await baum());
  const titel = dateiVon(gewaehlt).inhalt().timetable.title;
  veraendere(gewaehlt, true);
  veraendere(andere, false);

  // Ohne Überschreiben bleibt Vorhandenes stehen.
  expect((await sende('erzeugen', { ids: [gewaehlt] })).json()).toMatchObject({ geschrieben: 0, uebersprungen: 1 });
  // Überschreiben verschont die bearbeitete und meldet das.
  expect((await sende('erzeugen', { ids: [gewaehlt], ueberschreiben: true })).json()).toMatchObject({ geschrieben: 0, bearbeitet: 1 });
  expect(dateiVon(gewaehlt).inhalt().timetable.title).toBe('von Hand');
  expect(alleZeilen(await baum()).find((z) => z.ids.includes(gewaehlt))!.bearbeitet).toBe(true);

  expect((await sende('erzeugen', { ids: [gewaehlt], ueberschreiben: true, auchBearbeitete: true })).json()).toMatchObject({ geschrieben: 1, fehlend: [] });
  expect(dateiVon(gewaehlt).inhalt().timetable.title).toBe(titel);
  expect(alleZeilen(await baum()).find((z) => z.ids.includes(gewaehlt))!.bearbeitet).toBe(false);
  // Die nicht gewählte Vorlage blieb, wie sie war.
  expect(dateiVon(andere).inhalt().timetable.title).toBe('von Hand');
});

test('Löschen entfernt genau die gewählten Vorlagen, für Fahrgäste sofort; Erzeugen legt sie wieder an', async () => {
  const { baum, sende, tabelle } = await verwaltung();
  const vorher = await baum();
  const [weg, bleibt] = zweiLinien(vorher);
  const { pfad } = dateiVon(weg);

  expect((await sende('loeschen', { ids: [weg, 'gibt-es-nicht'] })).statusCode).toBe(400);
  expect(existsSync(pfad)).toBe(true);

  expect((await sende('loeschen', { ids: [weg] })).json()).toEqual({ geloescht: 1 });
  expect(existsSync(pfad)).toBe(false);
  expect(await tabelle(weg)).toBe(404);
  expect(await tabelle(bleibt)).toBe(200);
  expect((await baum()).zahlen.sichtbar).toBe(vorher.zahlen.sichtbar - 1);

  expect((await sende('erzeugen', { ids: [weg] })).json()).toMatchObject({ geschrieben: 1 });
  expect(await tabelle(weg)).toBe(200);
  // Die Gegenrichtung wurde nicht neu gelesen und bildet trotzdem wieder ein Paar mit ihr.
  expect(alleZeilen(await baum()).find((z) => z.ids.includes(weg))!.ids).toEqual(alleZeilen(vorher).find((z) => z.ids.includes(weg))!.ids);
});

test('eine erzeugte Vorlage, deren Linie es in den Fahrplandaten nicht mehr gibt, gilt als verwaist und lässt sich nicht neu erzeugen', async () => {
  const { baum, sende } = await verwaltung();
  const [vorhanden] = zweiLinien(await baum());
  // Dieselbe Vorlage unter der Kennung einer Linie, die der Feed nicht kennt.
  const { pfad, inhalt } = dateiVon(vorhanden);
  const d = inhalt() as ReturnType<ReturnType<typeof dateiVon>['inhalt']> & { timetable: { id: string } };
  d.timetable.id = 'alt.abc123-h';
  d.kursbuch.linie = 'alt.abc123';
  delete d.kursbuch.gegenrichtungId;
  writeFileSync(join(dirname(pfad), 'alt.abc123-h.json'), JSON.stringify(d));
  await sende('erzeugen'); // liest den Ordner neu ein

  const zeilen = alleZeilen(await baum());
  expect(zeilen.filter((z) => z.verwaist).map((z) => z.ids)).toEqual([['alt.abc123-h']]);
  expect((await sende('erzeugen', { ids: ['alt.abc123-h'], ueberschreiben: true })).json()).toMatchObject({ geschrieben: 0, fehlend: ['alt.abc123-h'] });
});

test('der Baum kommt auf Wunsch gepackt und ist nach einer Änderung auch gepackt der neue', async () => {
  const { app, baum, sende } = await verwaltung();
  const cookie = String((await app.inject({ method: 'POST', url: '/api/admin/anmeldung', payload: { passwort: ADMIN_TEST_PASSWORT } })).headers['set-cookie']).split(';')[0]!;
  const gepackt = async () => {
    const r = await app.inject({ url: '/api/admin/vorlagen', headers: { cookie, 'accept-encoding': 'gzip, br' } });
    expect(r.headers['content-encoding']).toBe('gzip');
    return JSON.parse(gunzipSync(r.rawPayload).toString('utf8')) as AdminVorlagenBaum;
  };
  expect(await gepackt()).toEqual(await baum());

  await sende('ausblenden', { ids: [alleZeilen(await baum())[0]!.ids[0]!] });
  expect((await gepackt()).zahlen.ausgeblendet).toBeGreaterThan(0);
  expect(await gepackt()).toEqual(await baum());
});

test('eine neue Adresse: Die Tabelle ist darunter erreichbar, die alte leitet weiter, die Gegenrichtung verweist auf die neue', async () => {
  const { app, baum, tabelle } = await verwaltung();
  const cookie = String((await app.inject({ method: 'POST', url: '/api/admin/anmeldung', payload: { passwort: ADMIN_TEST_PASSWORT } })).headers['set-cookie']).split(';')[0]!;
  const zeile = alleLinien(await baum()).find((l) => l.vorlagen[0]!.ids.length === 2)!.vorlagen[0]!;
  const [alt, gegen] = zeile.ids as [string, string];
  const benenne = (id: string, adresse?: string) => app.inject({ method: 'POST', url: `/api/admin/vorlagen/${id}/adresse`, headers: { cookie }, payload: { adresse } });

  // Unzulässige und vergebene Adressen ändern nichts.
  expect((await benenne(alt, 'Mit Leerzeichen')).statusCode).toBe(400);
  expect((await benenne(alt, gegen)).statusCode).toBe(400);
  expect(await tabelle(alt)).toBe(200);

  expect((await benenne(alt, 'meine-strecke')).json()).toEqual({ id: 'meine-strecke' });
  expect(await tabelle('meine-strecke')).toBe(200);
  expect(await tabelle(alt)).toBe(404);
  expect(fabrik.verzeichnis.umgezogen(alt)).toBe('meine-strecke');
  const gegenDatei = (await app.inject({ url: `/api/admin/vorlagen/${gegen}`, headers: { cookie } })).json() as { vorlage: { kursbuch: { gegenrichtungId: string } } };
  expect(gegenDatei.vorlage.kursbuch.gegenrichtungId).toBe('meine-strecke');

  // Ohne Wunsch entsteht die Adresse neu aus dem Titel; auch die erste frühere Adresse leitet dorthin.
  const neu = ((await benenne('meine-strecke')).json() as { id: string }).id;
  expect(neu).not.toBe('meine-strecke');
  expect(await tabelle(neu)).toBe(200);
  expect(fabrik.verzeichnis.umgezogen(alt)).toBe(neu);
});
