import { appendFileSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { leseVerkehrsmittelKorrekturen } from './korrekturen.js';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { importiereMinifeed, minifeedOrdner, mitDoppelhalt, tmpOrdner } from '../testdaten/minifeed.js';
import { oeffneDb } from './db.js';
import { importiereGtfs } from './importieren.js';
import { verkehrsmittelVon } from './verkehrsmittel.js';

test('Bus 21: zwei Unternehmen mit gemeinsamem Bahnhof sind eine Linie, das fremde Netz ist eine zweite', async () => {
  const db = await importiereMinifeed();
  const linien = db.prepare("SELECT linie_id, unternehmen FROM linien WHERE name='21' AND verkehrsmittel='bus'").all();
  expect(linien).toHaveLength(2);
  const id = (r: string) => db.prepare('SELECT linie_id FROM routes WHERE route_id=?').pluck().get(r);
  expect(id('r21a')).toBe(id('r21b'));
  expect(id('r21x')).not.toBe(id('r21a'));
});

test('Laufwege der Tram 1 Richtung 0 mit Fahrtenzahl', async () => {
  const db = await importiereMinifeed();
  const wege = db
    .prepare("SELECT bahnhoefe, l.fahrten FROM laufwege l JOIN linien n USING(linie_id) WHERE n.name='1' AND direction_id=0 ORDER BY l.fahrten DESC")
    .all() as { bahnhoefe: string; fahrten: number }[];
  expect(wege.map((w) => JSON.parse(w.bahnhoefe).length).sort()).toEqual([3, 3, 5]); // voll, Eilfahrt, Kurzläufer
  expect(wege[0].fahrten).toBe(7);
  expect(db.prepare("SELECT count(*) FROM trips WHERE laufweg_id IS NULL").pluck().get()).toBe(0);
});

test('Verkehrsmittel', () => {
  expect(verkehrsmittelVon(2, 'S4')).toBe('sbahn');
  expect(verkehrsmittelVon(2, 'RE 45')).toBe('regionalverkehr');
  // Der Untertyp entscheidet: Bedarfsverkehr steht für sich, Stadt- und Regionalbus bleiben Bus.
  expect(verkehrsmittelVon(715, '407')).toBe('rufbus');
  expect(verkehrsmittelVon(704, '407')).toBe('bus');
  expect(verkehrsmittelVon(11, '1')).toBe('bus');
  expect(verkehrsmittelVon(12, 'MO')).toBe('ubahn');
  expect(verkehrsmittelVon(109, 'S1')).toBe('sbahn');
  expect(verkehrsmittelVon(0, 'S2')).toBe('tram');
  expect(verkehrsmittelVon(700, '21')).toBe('bus');
  expect(verkehrsmittelVon(2, 'ICE 12')).toBe('fernverkehr');
  expect(verkehrsmittelVon(2, 'IRE 1')).toBe('regionalverkehr');
});

test('Feed ohne direction_id: Rückfahrten werden als Gegenrichtung erkannt', async () => {
  const db = await importiereMinifeed({
    anpassen: (ordner) => {
      const pfad = join(ordner, 'trips.txt');
      const zeilen = readFileSync(pfad, 'utf8').trim().split('\n').map((z) => z.slice(0, z.lastIndexOf(',')));
      writeFileSync(pfad, zeilen.join('\n') + '\n');
    },
  });
  const wege = db
    .prepare("SELECT direction_id, bahnhoefe FROM laufwege l JOIN linien n USING(linie_id) WHERE n.name='1' AND n.verkehrsmittel='tram'")
    .all() as { direction_id: number; bahnhoefe: string }[];
  const rueck = wege.filter((w) => w.direction_id === 1).map((w) => JSON.parse(w.bahnhoefe) as string[]);
  expect(rueck).toHaveLength(1);
  expect(rueck[0][0]).not.toBe('A');
  expect(wege.filter((w) => w.direction_id === 0)).toHaveLength(3);
});

test('Laufwege zählen Fahrten mit längerem Aufenthalt je Bahnhof', async () => {
  const db = await importiereMinifeed({
    anpassen: (ordner) => {
      const pfad = join(ordner, 'stop_times.txt');
      // t0800 steht drei Minuten am Kronenplatz
      writeFileSync(pfad, readFileSync(pfad, 'utf8').replace('t0800,08:10:00,08:10:00,C,3', 't0800,08:07:00,08:10:00,C,3'));
    },
  });
  const weg = db
    .prepare("SELECT lange_halte FROM laufwege l JOIN linien n USING(linie_id) WHERE n.name='1' AND direction_id=0 ORDER BY l.fahrten DESC")
    .pluck()
    .get() as string;
  expect(JSON.parse(weg)).toEqual([0, 0, 1, 0, 0]);
});

test('Doppelhalt mitten in der Fahrt bleibt im Laufweg, die Wendeschleife am Anfang wird ein Halt', async () => {
  const db = await importiereMinifeed({ anpassen: mitDoppelhalt });
  const wege = db
    .prepare("SELECT bahnhoefe FROM laufwege l JOIN linien n USING(linie_id) WHERE n.name='7' AND direction_id=0 ORDER BY length(bahnhoefe) DESC")
    .pluck()
    .all() as string[];
  expect(wege.map((w) => JSON.parse(w))).toEqual([['W', 'V', 'E', 'E', 'N'], ['V', 'E', 'N']]);
  // Der Laufweg merkt sich je Stelle den bedienten Halt; an der Wendeschleife den Abfahrtssteig.
  const steige = db
    .prepare("SELECT steige FROM laufwege l JOIN linien n USING(linie_id) WHERE n.name='7' AND direction_id=0 ORDER BY length(bahnhoefe) DESC")
    .pluck()
    .all() as (string | null)[];
  expect(steige.map((s) => s && JSON.parse(s))).toEqual([['W:2', 'V', 'E:3', 'E:5', 'N'], ['V', 'E:3', 'N']]);
  const steig = (id: string) => db.prepare('SELECT steig FROM stops WHERE stop_id = ?').pluck().get(id);
  expect(steig('E:5')).toBe('5');
  expect(steig('V')).toBeNull();
});

test('verkehrsmittel.json gibt das Verkehrsmittel von Hand vor; eine fehlerhafte Datei bricht den Import ab', async () => {
  const ordner = tmpOrdner();
  const ziel = join(ordner, 'gtfs.sqlite');
  writeFileSync(
    join(ordner, 'verkehrsmittel.json'),
    JSON.stringify({ korrekturen: [{ unternehmen: 'busbetrieb c', verkehrsmittel: 'tram' }, { unternehmen: 'Verkehrsbetriebe A', linie: '1', verkehrsmittel: 'ubahn' }] }),
  );
  const db = await importiereMinifeed({ ziel });
  const arten = (unternehmen: string) =>
    db.prepare('SELECT DISTINCT name, verkehrsmittel FROM linien WHERE unternehmen = ? ORDER BY name').all(unternehmen) as { name: string; verkehrsmittel: string }[];
  expect(arten('Busbetrieb C').map((l) => l.verkehrsmittel)).toEqual(['tram']);
  // Nur die genannte Linie; die übrigen des Unternehmens richten sich weiter nach dem Feed.
  const a = arten('Verkehrsbetriebe A');
  expect(a.find((l) => l.name === '1')!.verkehrsmittel).toBe('ubahn');
  expect(a.filter((l) => l.name !== '1').every((l) => l.verkehrsmittel !== 'ubahn')).toBe(true);

  // Mit „statt“ nur, was der Feed unter diesem Verkehrsmittel führt: Die Rufbusse desselben Unternehmens bleiben.
  writeFileSync(join(ordner, 'verkehrsmittel.json'), JSON.stringify({ korrekturen: [{ unternehmen: 'Stadtbus', statt: 'tram', verkehrsmittel: 'bus' }] }));
  const nurStatt = leseVerkehrsmittelKorrekturen(join(ordner, 'verkehrsmittel.json'))!;
  expect([nurStatt('stadtbus', '5', 'tram'), nurStatt('Stadtbus', '5', 'rufbus')]).toEqual(['bus', null]);

  writeFileSync(join(ordner, 'verkehrsmittel.json'), JSON.stringify({ korrekturen: [{ unternehmen: 'Busbetrieb C', verkehrsmittel: 'zeppelin' }] }));
  await expect(importiereMinifeed({ ziel })).rejects.toThrow(/verkehrsmittel/);
});

test('gleicher Linienname, nur ein gemeinsamer Bahnhof: getrennte Linien; im Fernverkehr (Schnitt an der Grenze) eine Linie', async () => {
  const db = await importiereMinifeed({
    anpassen: (ordner) => {
      const haenge = (datei: string, zeilen: string[]) => {
        const pfad = join(ordner, datei);
        writeFileSync(pfad, readFileSync(pfad, 'utf8').trimEnd() + '\n' + zeilen.join('\n') + '\n');
      };
      // Bus 21 eines dritten Unternehmens: berührt die Linie von A und B nur am Kronenplatz.
      // Zwei Zugläufe „ICE 5“: der eine endet am Kronenplatz, der andere beginnt dort.
      haenge('routes.txt', ['r21k,C,21,,3,,', 'rf1,A,ICE 5,,2,,', 'rf2,B,ICE 5,,2,,']);
      haenge('trips.txt', ['r21k,wt,k1,Ypsilonplatz,0', 'rf1,wt,f1,Kronenplatz,0', 'rf2,wt,f2,Gartenstadt,0']);
      haenge('stop_times.txt', [
        'k1,09:00:00,09:00:00,C,1', 'k1,09:10:00,09:10:00,X,2', 'k1,09:20:00,09:20:00,Y,3',
        'f1,09:00:00,09:00:00,A:1,1', 'f1,09:10:00,09:10:00,B,2', 'f1,09:20:00,09:20:00,C,3',
        'f2,09:20:00,09:20:00,C,1', 'f2,09:30:00,09:30:00,D,2', 'f2,09:40:00,09:40:00,G,3',
      ]);
    },
  });
  const id = (r: string) => db.prepare('SELECT linie_id FROM routes WHERE route_id=?').pluck().get(r);
  expect(id('r21a')).toBe(id('r21b'));
  expect(id('r21k')).not.toBe(id('r21a'));
  // Mit dem fremden Netz teilt die neue Route dagegen alle seine Bahnhöfe.
  expect(id('r21k')).toBe(id('r21x'));
  expect(id('rf1')).toBe(id('rf2'));
});

test('zweite Route derselben Linie mit vertauschter Richtung im Feed: ihre Laufwege folgen der Hauptroute', async () => {
  const db = await importiereMinifeed({
    anpassen: (ordner) => {
      const haenge = (datei: string, zeilen: string[]) => {
        const pfad = join(ordner, datei);
        writeFileSync(pfad, readFileSync(pfad, 'utf8').trimEnd() + '\n' + zeilen.join('\n') + '\n');
      };
      // Tram 1 eines zweiten Unternehmens: fährt Endstation → Hauptbahnhof, nennt das aber Richtung 0, und umgekehrt.
      haenge('routes.txt', ['r1v,B,1,,0,,']);
      haenge('trips.txt', ['r1v,wt,v1,Hauptbahnhof,0', 'r1v,wt,v2,Endstation,1']);
      haenge('stop_times.txt', [
        'v1,12:00:00,12:00:00,de:1:5:0:2,1', 'v1,12:05:00,12:05:00,D,2', 'v1,12:10:00,12:10:00,C,3', 'v1,12:20:00,12:20:00,A:2,4',
        'v2,13:00:00,13:00:00,A:1,1', 'v2,13:10:00,13:10:00,C,2', 'v2,13:15:00,13:15:00,D,3',
      ]);
    },
  });
  const richtung = (fahrt: string) => db.prepare('SELECT l.direction_id FROM trips t JOIN laufwege l USING(laufweg_id) WHERE t.trip_id=?').pluck().get(fahrt);
  expect(richtung('t0800')).toBe(0);
  expect(richtung('r0900')).toBe(1);
  expect(richtung('v1')).toBe(1);
  expect(richtung('v2')).toBe(0);
});

test('Feed nennt für Hin- und Rückfahrt dieselbe Richtung: Die Fahrtrichtung zählt, nicht die Angabe', async () => {
  const db = await importiereMinifeed({
    anpassen: (ordner) => {
      const haenge = (datei: string, zeilen: string[]) => {
        const pfad = join(ordner, datei);
        writeFileSync(pfad, readFileSync(pfad, 'utf8').trimEnd() + '\n' + zeilen.join('\n') + '\n');
      };
      // Wie bei der RE45: Die Richtungsangabe trennt zwei Fahrplanabschnitte, in jedem stehen Hin- und Rückfahrt.
      haenge('routes.txt', ['rq,A,RE9,,2,,']);
      haenge('trips.txt', ['rq,wt,hin1,Durlacher Tor,0', 'rq,sa,hin1b,Durlacher Tor,0', 'rq,wt,rueck1,Hauptbahnhof,0', 'rq,so,hin2,Durlacher Tor,1', 'rq,so,rueck2,Hauptbahnhof,1']);
      const hin = (f: string) => [`${f},09:00:00,09:00:00,A:1,1`, `${f},09:10:00,09:10:00,C,2`, `${f},09:20:00,09:20:00,D,3`];
      const rueck = (f: string) => [`${f},10:00:00,10:00:00,D,1`, `${f},10:10:00,10:10:00,C,2`, `${f},10:20:00,10:20:00,A:2,3`];
      haenge('stop_times.txt', [...hin('hin1'), ...hin('hin1b'), ...rueck('rueck1'), ...hin('hin2'), ...rueck('rueck2')]);
    },
  });
  const richtung = (fahrt: string) => db.prepare('SELECT l.direction_id FROM trips t JOIN laufwege l USING(laufweg_id) WHERE t.trip_id=?').pluck().get(fahrt);
  expect([richtung('hin1'), richtung('hin2')]).toEqual([0, 0]);
  expect([richtung('rueck1'), richtung('rueck2')]).toEqual([1, 1]);
});

test('dieselbe Fahrt in zwei Feeds entfällt im größeren nur an den Tagen, an denen der kleinere sie führt; die Linie wird eine', async () => {
  // Beide Feeds nennen ihre Halte mit IFOPT, sonst wären es über Feedgrenzen verschiedene Bahnhöfe.
  const mitIfopt = (ordner: string): string => {
    cpSync(minifeedOrdner, ordner, { recursive: true });
    const nr = (buchstabe: string) => `de:9:${buchstabe.charCodeAt(0)}`;
    const stops = join(ordner, 'stops.txt');
    writeFileSync(stops, readFileSync(stops, 'utf8').replace(/"([A-Z])((?::\d)?)"/g, (_, b: string, steig: string) => `"${nr(b)}${steig}"`));
    const zeiten = join(ordner, 'stop_times.txt');
    writeFileSync(zeiten, readFileSync(zeiten, 'utf8').replace(/,([A-Z])((?::\d)?),(\d+)$/gm, (_, b: string, steig: string, folge: string) => `,${nr(b)}${steig},${folge}`));
    return ordner;
  };
  // Der Sammelfeed enthält alles und eine Route mehr. Dem Verbundfeed fehlt die Samstagsfahrt, und seine 8:10-Fahrt fährt nur freitags.
  const sammel = mitIfopt(join(tmpOrdner(), 'sammel'));
  appendFileSync(join(sammel, 'routes.txt'), 'r99,A,99,,3,,\n');
  const verbund = mitIfopt(join(tmpOrdner(), 'verbund'));
  const aendere = (datei: string, f: (text: string) => string) => writeFileSync(join(verbund, datei), f(readFileSync(join(verbund, datei), 'utf8')));
  aendere('trips.txt', (t) => t.replace('r1,wt,t0810,', 'r1,fr,t0810,').replace(/^r1,sa,sa1000,.*\n/m, ''));
  aendere('stop_times.txt', (t) => t.replace(/^sa1000,.*\n/gm, ''));
  const ziel = join(tmpOrdner(), 'gtfs.sqlite');
  await importiereGtfs({ quelle: [`alles=${sammel}`, `verbund=${verbund}`], zielDb: ziel });
  const db = oeffneDb(ziel);
  const tage = (fahrt: string) => [...(db.prepare('SELECT d.bitmaske FROM trips t JOIN dienste d USING(service_id) WHERE t.trip_id = ?').pluck().get(fahrt) as Buffer)].map(Boolean);
  const anzahl = (fahrt: string) => tage(fahrt).filter(Boolean).length;

  // In beiden Feeds gleich: Die Fassung des Sammelfeeds fährt an keinem Tag mehr.
  expect(anzahl('verbund:t0800')).toBeGreaterThan(0);
  expect(anzahl('alles:t0800')).toBe(0);
  // Nur im Sammelfeed: bleibt unverändert.
  expect(anzahl('alles:sa1000')).toBeGreaterThan(0);
  // Im Verbundfeed nur freitags: Der Sammelfeed behält die übrigen Werktage, zusammen ergibt sich der alte Fahrplan.
  const rest = tage('alles:t0810');
  const freitags = tage('verbund:t0810');
  expect(rest.some((t, i) => t && freitags[i])).toBe(false);
  expect(rest.map((t, i) => t || freitags[i])).toEqual(tage('verbund:t0800'));
  expect(anzahl('alles:t0810')).toBeGreaterThan(0);

  // Eine Tram 1 aus beiden Feeds, und Bus 21 weiterhin zweimal (zwei Netze), nicht viermal.
  const linie = (route: string) => db.prepare('SELECT linie_id FROM routes WHERE route_id = ?').pluck().get(route);
  expect(linie('alles:r1')).toBe(linie('verbund:r1'));
  expect(db.prepare('SELECT count(*) FROM linien').pluck().get()).toBe(3);
  expect(db.prepare('SELECT count(*) FROM laufwege WHERE linie_id NOT IN (SELECT linie_id FROM linien)').pluck().get()).toBe(0);
});

test('dieselbe Fahrt unter zwei Routen desselben Feeds fährt nur einmal; gleiche Fahrten derselben Route bleiben', async () => {
  const db = await importiereMinifeed({
    anpassen: (ordner) => {
      // Eine zweite Route der Tram 1 wiederholt die 8:00-Fahrt an allen Werktagen und die 8:10-Fahrt nur montags.
      // In der ersten Route fährt montags zur 8:30-Fahrt eine zweite mit denselben Zeiten.
      appendFileSync(join(ordner, 'calendar.txt'), 'mo,1,0,0,0,0,0,0,20261221,20270103\n');
      appendFileSync(join(ordner, 'routes.txt'), 'r1b,A,1,,0,,\n');
      appendFileSync(join(ordner, 'trips.txt'), 'r1b,wt,z0800,Endstation,0\nr1b,mo,z0810,Endstation,0\nr1,mo,t0830mo,Endstation,0\n');
      const zeiten = readFileSync(join(ordner, 'stop_times.txt'), 'utf8');
      const kopie = (von: string, nach: string) => zeiten.split('\n').filter((z) => z.startsWith(`${von},`)).map((z) => z.replace(von, nach)).join('\n');
      appendFileSync(join(ordner, 'stop_times.txt'), `${kopie('t0800', 'z0800')}\n${kopie('t0810', 'z0810')}\n${kopie('t0830', 't0830mo')}\n`);
    },
  });
  const tage = (fahrt: string) => [...(db.prepare('SELECT d.bitmaske FROM trips t JOIN dienste d USING(service_id) WHERE t.trip_id = ?').pluck().get(fahrt) as Buffer)].map(Boolean);
  const zusammen = (a: string, b: string) => tage(a).map((t, i) => Number(t) + Number(tage(b)[i]));
  const werktags = tage('t0820');
  const montags = tage('t0830mo');
  expect(montags.filter(Boolean).length).toBe(2);

  // Die 8:00-Fahrt gibt es an jedem Werktag genau einmal.
  expect(zusammen('t0800', 'z0800')).toEqual(werktags.map(Number));
  // Die 8:10-Fahrt: montags nur eine der beiden, an den übrigen Werktagen weiter die alte.
  expect(zusammen('t0810', 'z0810')).toEqual(werktags.map(Number));
  expect(tage('t0810').filter(Boolean).length + tage('z0810').filter(Boolean).length).toBeGreaterThan(2);
  // In derselben Route bleiben beide 8:30-Fahrten: montags fahren zwei.
  expect(zusammen('t0830', 't0830mo')).toEqual(werktags.map((t, i) => Number(t) + Number(montags[i])));
});
