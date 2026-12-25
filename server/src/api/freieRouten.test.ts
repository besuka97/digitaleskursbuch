import { beforeAll, expect, test } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { EditorHalt, EditorLinie, LinienSeite, Tabelle, Tagesgruppe, Uebersicht, VorlagenAuskunft } from '@kursbuch/shared';
import { ADMIN_TEST_PASSWORT, bereiteAdminAppVor, type AdminAppOptionen } from '../testdaten/adminApp.js';

let fabrik: Awaited<ReturnType<typeof bereiteAdminAppVor>>;
beforeAll(async () => {
  fabrik = await bereiteAdminAppVor();
});

type Roh = { timetable: { routeSections: { rows: Record<string, unknown>[] }[] }; kursbuch: Record<string, unknown> };

async function umgebung(o?: AdminAppOptionen) {
  const app: FastifyInstance = fabrik(o);
  const linien = (await app.inject('/api/linien?verkehrsmittel=tram')).json() as LinienSeite;
  const id = linien.linien[0]!.vorlagen[0]!.id;
  const anmelden = async () => {
    const r = await app.inject({ method: 'POST', url: '/api/admin/anmeldung', payload: { passwort: ADMIN_TEST_PASSWORT } });
    return String(r.headers['set-cookie']).split(';')[0]!;
  };
  const vorlage = async (): Promise<Roh> => (await app.inject({ url: `/api/vorlage/${id}`, headers: { cookie: await anmelden() } })).json();
  const rechne = (koerper: object, cookie?: string) =>
    app.inject({ method: 'POST', url: '/api/tabelle', payload: koerper, headers: cookie ? { cookie } : {} });
  return { app, id, vorlage, rechne, anmelden };
}

const zeile = (ref: string) => ({ kind: 'station', rowId: `neu-${ref}`, stationId: ref, stopRef: ref, stationRowMode: 'BOTH', inSortingArea: true });

test('mitgeschickte Vorlage ergibt dieselbe Tabelle wie die gespeicherte', async () => {
  const u = await umgebung();
  const gespeichert = (await u.app.inject(`/api/tabelle/${u.id}?tage=mo-fr`)).json() as Tabelle;
  const antwort = await u.rechne({ vorlage: await u.vorlage(), tage: 'mo-fr' });
  expect(antwort.statusCode).toBe(200);
  const frei = antwort.json() as Tabelle;
  expect(frei.zeilen).toEqual(gespeichert.zeilen);
  expect(frei.spalten).toEqual(gespeichert.spalten);
  expect(frei.spalten.length).toBeGreaterThan(0);
  expect(frei.vorlage.id).toBe('');
});

test('Tagesgruppen aus mitgeschickter Vorlage lassen sich wählen', async () => {
  const u = await umgebung();
  const vorlage = await u.vorlage();
  const gruppen = (await u.app.inject({ method: 'POST', url: '/api/tagesgruppen', payload: { vorlage } })).json() as Tagesgruppe[];
  expect(gruppen.length).toBeGreaterThan(0);
  expect((await u.rechne({ vorlage, tage: `g:${gruppen[0]!.id}` })).statusCode).toBe(200);
  expect((await u.rechne({ vorlage, tage: 'g:abcdef' })).statusCode).toBe(404);
});

test('fehlerhafte Vorlagen werden mit 400 abgelehnt', async () => {
  const u = await umgebung();
  const gut = await u.vorlage();
  const ohneRef = structuredClone(gut);
  delete ohneRef.timetable.routeSections[0]!.rows[0]!.stopRef;
  const falscheGruppen = structuredClone(gut);
  falscheGruppen.timetable.routeSections[0]!.rows[0]!.requiredInGroups = ['a'];
  for (const vorlage of [5, {}, ohneRef, falscheGruppen]) {
    const antwort = await u.rechne({ vorlage });
    expect(antwort.statusCode).toBe(400);
    expect(antwort.json().meldung).toEqual(expect.any(String));
  }
  expect((await u.rechne({ vorlage: gut, tage: 'unsinn' })).statusCode).toBe(400);
});

test('unbekannter Halt fällt aus der Tabelle, der Rest wird gerechnet', async () => {
  const u = await umgebung();
  const gut = await u.vorlage();
  const mit = structuredClone(gut);
  mit.timetable.routeSections[0]!.rows.push(zeile('gibt-es-nicht'));
  const a = (await u.rechne({ vorlage: gut })).json() as Tabelle;
  const b = await u.rechne({ vorlage: mit });
  expect(b.statusCode).toBe(200);
  expect((b.json() as Tabelle).zeilen).toEqual(a.zeilen);
});

test('Grenzen: zu viele Zeilen und zu viele Fahrten werden abgelehnt, die Verwaltung rechnet ohne Fahrtengrenze', async () => {
  const u = await umgebung({ eigeneTabellen: { an: true, fahrtenGrenze: 1 } });
  const gut = await u.vorlage();
  // Eigener Inhalt: Eine schon gerechnete Vorlage käme aus dem Zwischenspeicher.
  // Eigener Inhalt an einer Stelle, die die Rechnung betrifft: kein Treffer im Zwischenspeicher.
  (gut.timetable as Record<string, unknown>).lineHardExcludeText = 'Grenztest';
  const gross = structuredClone(gut);
  for (let i = 0; i < 401; i++) gross.timetable.routeSections[0]!.rows.push(zeile(`x${i}`));
  expect((await u.rechne({ vorlage: gross })).statusCode).toBe(422);

  const zuViele = await u.rechne({ vorlage: gut });
  expect(zuViele.statusCode).toBe(422);
  expect((await u.rechne({ vorlage: gut }, await u.anmelden())).statusCode).toBe(200);
  // Ein Abbruch hinterlässt nichts: gespeicherte Tabellen und großzügigere Apps rechnen weiter.
  expect((await u.app.inject(`/api/tabelle/${u.id}`)).statusCode).toBe(200);
});

test('Schalter aus: die offenen Routen gibt es nur noch für die Verwaltung', async () => {
  const u = await umgebung({ eigeneTabellen: { an: false, fahrtenGrenze: 1000 } });
  const cookie = await u.anmelden();
  const vorlage = (await u.app.inject({ url: `/api/vorlage/${u.id}`, headers: { cookie } })).json();
  expect((await u.app.inject(`/api/vorlage/${u.id}`)).statusCode).toBe(404);
  expect((await u.rechne({ vorlage })).statusCode).toBe(404);
  expect((await u.app.inject({ method: 'POST', url: '/api/tagesgruppen', payload: { vorlage } })).statusCode).toBe(404);
  expect((await u.rechne({ vorlage }, cookie)).statusCode).toBe(200);
  expect(((await u.app.inject('/api/uebersicht')).json() as Uebersicht).eigeneTabellen).toBe(false);
  expect(((await (await umgebung()).app.inject('/api/uebersicht')).json() as Uebersicht).eigeneTabellen).toBe(true);
});

test('eine ausgeblendete Vorlage gibt die offene Route nicht heraus', async () => {
  const eigene = await bereiteAdminAppVor();
  const app = eigene();
  const id = ((await app.inject('/api/linien?verkehrsmittel=tram')).json() as LinienSeite).linien[0]!.vorlagen[0]!.id;
  const r = await app.inject({ method: 'POST', url: '/api/admin/anmeldung', payload: { passwort: ADMIN_TEST_PASSWORT } });
  const cookie = String(r.headers['set-cookie']).split(';')[0]!;
  expect((await app.inject(`/api/vorlage/${id}`)).statusCode).toBe(200);
  await app.inject({ method: 'POST', url: '/api/admin/vorlagen/ausblenden', headers: { cookie }, payload: { ids: [id] } });
  expect((await app.inject(`/api/vorlage/${id}`)).statusCode).toBe(404);
});

// ---- Auskunft und Suche für den Editor ----

const auskunftVon = async (app: FastifyInstance, vorlage: unknown) =>
  (await app.inject({ method: 'POST', url: '/api/vorlage/auskunft', payload: { vorlage } })).json() as VorlagenAuskunft;

test('Auskunft kennzeichnet einen unbekannten Halt und nennt die Linie der Vorlage am Weg', async () => {
  const u = await umgebung();
  const vorlage = await u.vorlage();
  vorlage.timetable.routeSections[0]!.rows.push(zeile('gibt-es-nicht'));
  const a = await auskunftVon(u.app, vorlage);
  expect(a.zeilen.map((z) => z.unbekannt)).toEqual([...a.zeilen.slice(1).map(() => false), true]);
  expect(a.zeilen.slice(0, -1).every((z) => z.name !== '')).toBe(true);
  const routen = vorlage.kursbuch.routeIds as string[];
  const linie = a.amWeg.find((l) => routen.every((r) => l.routeIds.includes(r)));
  expect(linie?.schluessel).toBe(vorlage.kursbuch.linie);
  expect(a.gewaehlt).toMatchObject({ fehlend: 0, linien: [{ schluessel: vorlage.kursbuch.linie }] });
});

test('Linien am Weg: zuerst die Verkehrsmittel der gewählten Linien, darin nach gemeinsamen Fahrten', async () => {
  const u = await umgebung();
  const vorlage = await u.vorlage();
  const pruefe = (a: VorlagenAuskunft) => {
    const eigene = new Set(a.gewaehlt.linien.map((l) => l.verkehrsmittel));
    // Rang: Linien mit Fahrten vor denen ohne, darin das eigene Verkehrsmittel vorn, darin nach Fahrten.
    const rang = a.amWeg.map((l) => [Number(l.fahrten! > 0), Number(eigene.has(l.verkehrsmittel)), l.fahrten!]);
    const absteigend = (x: number[], y: number[]) => y[0]! - x[0]! || y[1]! - x[1]! || y[2]! - x[2]!;
    expect(rang).toEqual([...rang].sort(absteigend));
  };
  const a = await auskunftVon(u.app, vorlage);
  pruefe(a);
  // Die Linie der Vorlage fährt über mehrere ihrer Halte; es gibt auch Linien, die nur einen Halt streifen.
  expect(a.amWeg[0]!.fahrten).toBeGreaterThan(0);
  expect(a.amWeg.some((l) => l.fahrten === 0)).toBe(true);
  // Mit einer Linie anderer Art in der Vorlage führt deren Verkehrsmittel, hier unter den Linien ohne gemeinsame Fahrten.
  const andere = a.amWeg.find((l) => l.verkehrsmittel !== a.amWeg[0]!.verkehrsmittel)!;
  vorlage.kursbuch.routeIds = andere.routeIds;
  const b = await auskunftVon(u.app, vorlage);
  expect(b.amWeg.find((l) => l.fahrten === 0)).toMatchObject({ verkehrsmittel: andere.verkehrsmittel });
  pruefe(b);
});

test('Auskunft nennt Routen, die der Fahrplan nicht kennt', async () => {
  const u = await umgebung();
  const vorlage = await u.vorlage();
  (vorlage.kursbuch.routeIds as string[]).push('x');
  expect((await auskunftVon(u.app, vorlage)).gewaehlt.fehlend).toBe(1);
});

test('Auskunft zu einer fehlerhaften Vorlage antwortet mit Fehlern statt abzubrechen', async () => {
  const u = await umgebung();
  const antwort = await u.app.inject({ method: 'POST', url: '/api/vorlage/auskunft', payload: { vorlage: {} } });
  expect(antwort.statusCode).toBe(200);
  expect((antwort.json() as VorlagenAuskunft).fehler.length).toBeGreaterThan(0);
});

test('Haltsuche findet einen Halt der Vorlage über einen Teil seines Namens', async () => {
  const u = await umgebung();
  const vorlage = await u.vorlage();
  const a = await auskunftVon(u.app, vorlage);
  const ref = vorlage.timetable.routeSections[0]!.rows[1]!.stopRef as string;
  const name = a.zeilen[1]!.name;
  const teil = name.slice(1, 5).toLowerCase();
  const treffer = (await u.app.inject(`/api/editor/halte?suche=${encodeURIComponent(teil)}`)).json() as EditorHalt[];
  expect(treffer.map((t) => t.ref)).toContain(ref);
  expect((await u.app.inject('/api/editor/halte?suche=x')).json()).toEqual([]);

  // Wortweise und ohne Rücksicht auf Trennzeichen: Die Worte des Namens in anderer Reihenfolge, mit Komma dazwischen,
  // finden ihn auch; ein Wort, das im Namen fehlt, schließt ihn aus.
  const worte = name.toLowerCase().split(/[\s,\-/().]+/).filter((w) => w !== '');
  const suche = async (text: string) => ((await u.app.inject(`/api/editor/halte?suche=${encodeURIComponent(text)}`)).json() as EditorHalt[]).map((t) => t.ref);
  expect(await suche([...worte].reverse().join(', '))).toContain(ref);
  expect(await suche(`${worte[0]} gibtsnirgends`)).toEqual([]);
  // Die übliche Abkürzung findet den ausgeschriebenen Namen.
  const hbf = (await u.app.inject('/api/editor/halte?suche=hbf')).json() as EditorHalt[];
  expect(hbf.map((t) => t.name)).toContain('Hauptbahnhof');
});

test('Liniensuche findet eine Linie über ihren Namen, mit ihren Routen', async () => {
  const u = await umgebung();
  const linien = (await u.app.inject('/api/editor/linien?suche=21')).json() as EditorLinie[];
  expect(linien.length).toBeGreaterThan(0);
  expect(linien.every((l) => l.name === '21' && l.routeIds.length > 0)).toBe(true);
});

test('die Rechenzeit ist begrenzt: darüber 422, die Verwaltung rechnet weiter', async () => {
  const u = await umgebung({ eigeneTabellen: { an: true, fahrtenGrenze: 1_000_000, zeitGrenzeMs: 0 } });
  const vorlage = await u.vorlage();
  // Eigener Inhalt an einer Stelle, die die Rechnung betrifft: kein Treffer im Zwischenspeicher.
  (vorlage.timetable as Record<string, unknown>).lineHardExcludeText = 'Zeittest';
  const abgelehnt = await u.rechne({ vorlage });
  expect(abgelehnt.statusCode).toBe(422);
  expect(abgelehnt.json().meldung).toEqual(expect.any(String));
  expect((await u.rechne({ vorlage }, await u.anmelden())).statusCode).toBe(200);
});

test('Bedienungsgruppen außerhalb von 1 bis 26 lehnen die offenen Routen ab', async () => {
  const u = await umgebung();
  const vorlage = await u.vorlage();
  vorlage.timetable.routeSections[0]!.rows[0]!.requiredInGroups = Array.from({ length: 2000 }, (_, i) => i + 100);
  expect((await u.rechne({ vorlage })).statusCode).toBe(422);
  expect((await u.app.inject({ method: 'POST', url: '/api/tagesgruppen', payload: { vorlage } })).statusCode).toBe(422);
});

test('ein unlesbares Sitzungs-Cookie gilt als nicht angemeldet', async () => {
  const u = await umgebung();
  expect((await u.rechne({ vorlage: await u.vorlage() }, 'kursbuch_admin=%')).statusCode).toBe(200);
});

test('nur der Titel geändert: die Tabelle trägt den neuen Titel und dieselben Fahrten', async () => {
  const u = await umgebung();
  const vorlage = (await u.vorlage()) as Roh & { timetable: { title: string } };
  const erste = (await u.rechne({ vorlage })).json() as Tabelle;
  vorlage.timetable.title = 'Ganz anderer Titel';
  const zweite = (await u.rechne({ vorlage })).json() as Tabelle;
  expect(zweite.vorlage.titel).toBe('Ganz anderer Titel');
  expect(erste.vorlage.titel).not.toBe('Ganz anderer Titel');
  expect(zweite.spalten).toEqual(erste.spalten);
});
