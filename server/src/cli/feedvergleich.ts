// Abgleich zweier Feeds des Bestands auf Fahrtebene: gleiche Minute an beiden Enden, Endbahnhöfe nach Lage.
//   npm run feedvergleich -- <Feed A> <Feed B> [--von=2026-12-07] [--bis=2027-03-31] [--radius=400] [--toleranz=0]
//     [--verkehrsmittel=sbahn,regionalverkehr] [--unternehmen=hannover] [--linie=S1] [--fahrten] [--alle]
// Verglichen wird der Bestand, wie er ist: Was der Import zwischen Feeds mit gemeinsamen Bahnhöfen schon als
// doppelt gestrichen hat, fehlt hier beim größeren Feed.
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { VERKEHRSMITTEL } from '@kursbuch/shared';
import { gleicheFahrtenAb, ortsRaster, type Ort, type VergleichsFahrt } from '../gtfs/feedvergleich.js';

interface Fahrt extends VergleichsFahrt {
  id: string;
  dienst: string;
  linie: number;
  nummer: string | null;
  vonName: string;
  nachName: string;
  /** Tage im Zeitraum. */
  tage: number;
}
interface Linie {
  verkehrsmittel: string;
  name: string;
  unternehmen: string;
}

const args = process.argv.slice(2);
const feeds = args.filter((a) => !a.startsWith('--'));
const wahl = new Map(args.filter((a) => a.startsWith('--')).map((a) => { const [k, ...w] = a.slice(2).split('='); return [k!, w.join('=')] as const; }));
if (feeds.length !== 2) {
  console.error('Aufruf: npm run feedvergleich -- <Feed A> <Feed B> [--von= --bis= --radius=400 --toleranz=0 --verkehrsmittel= --unternehmen= --linie= --fahrten --alle]');
  process.exit(1);
}
const radius = Number(wahl.get('radius') ?? 400);
const toleranz = Number(wahl.get('toleranz') ?? 0);
const nurVm = wahl.get('verkehrsmittel')?.split(',').map((v) => v.trim()).filter(Boolean);
const nurUnternehmen = wahl.get('unternehmen')?.toLowerCase();
const nurLinie = wahl.get('linie')?.toLowerCase();

const daten = process.env.DATA_DIR ?? './data';
const db = new Database(join(daten, 'gtfs.sqlite'), { fileMustExist: true, readonly: true });
const tag0 = Date.parse(String(db.prepare("SELECT wert FROM meta WHERE schluessel = 'feed_von'").pluck().get()));
const tagVon = (datum: string) => Math.round((Date.parse(datum) - tag0) / 86_400_000);
const datumVon = (tag: number) => new Date(tag0 + tag * 86_400_000).toISOString().slice(0, 10);

const linien = new Map<number, Linie>();
for (const l of db.prepare('SELECT linie_id AS id, verkehrsmittel, name, unternehmen FROM linien').all() as { id: number; verkehrsmittel: string; name: string; unternehmen: string | null }[]) {
  linien.set(l.id, { verkehrsmittel: l.verkehrsmittel, name: l.name, unternehmen: l.unternehmen ?? '' });
}
const gewaehlt = (l: Linie) =>
  (!nurVm || nurVm.includes(l.verkehrsmittel)) && (!nurUnternehmen || l.unternehmen.toLowerCase().includes(nurUnternehmen)) && (!nurLinie || l.name.toLowerCase() === nurLinie);

const bahnhoefe = new Map<string, Ort & { name: string }>();
for (const b of db.prepare('SELECT bahnhof_id AS id, name, lat, lon FROM bahnhoefe').all() as { id: string; name: string; lat: number; lon: number }[]) bahnhoefe.set(b.id, b);
const enden = new Map<number, [string, string]>();
for (const w of db.prepare('SELECT laufweg_id AS id, bahnhoefe FROM laufwege').iterate() as Iterable<{ id: number; bahnhoefe: string }>) {
  const folge = JSON.parse(w.bahnhoefe) as string[];
  if (folge.length >= 2) enden.set(w.id, [folge[0]!, folge[folge.length - 1]!]);
}
const masken = new Map((db.prepare('SELECT service_id, bitmaske FROM dienste').all() as { service_id: string; bitmaske: Buffer }[]).map((d) => [d.service_id, d.bitmaske]));

/** Die Fahrten eines Feeds mit bekannten Endbahnhöfen; `wo` beschränkt auf eine Gegend. */
function lade(feed: string, wo?: (o: Ort) => boolean): Fahrt[] {
  const fahrten: Fahrt[] = [];
  const sql = db.prepare(
    `SELECT t.trip_id AS id, t.service_id AS dienst, t.erste_ab AS ab, t.letzte_an AS an, t.laufweg_id AS laufweg, t.short_name AS nummer, r.linie_id AS linie
       FROM trips t JOIN routes r USING(route_id) WHERE t.trip_id >= ? AND t.trip_id < ? AND t.laufweg_id IS NOT NULL AND r.linie_id IS NOT NULL`,
  );
  for (const t of sql.iterate(`${feed}:`, `${feed};`) as Iterable<{ id: string; dienst: string; ab: number; an: number; laufweg: number; nummer: string | null; linie: number }>) {
    const linie = linien.get(t.linie);
    const ende = enden.get(t.laufweg);
    if (!linie || !ende || !gewaehlt(linie)) continue;
    const von = bahnhoefe.get(ende[0]);
    const nach = bahnhoefe.get(ende[1]);
    if (!von || !nach || (wo && !(wo(von) && wo(nach)))) continue;
    fahrten.push({
      id: t.id, dienst: t.dienst, linie: t.linie, nummer: t.nummer, ab: Math.floor(t.ab / 60), an: Math.floor(t.an / 60),
      von, nach, vonName: von.name, nachName: nach.name, rest: new Uint8Array(0), gemeinsam: 0, tage: 0,
    });
  }
  return fahrten;
}

const [feedA, feedB] = feeds as [string, string];
const a = lade(feedA);
if (a.length === 0) {
  console.error(`Keine Fahrten für „${feedA}“ mit dieser Auswahl.`);
  process.exit(1);
}
// Vom anderen Feed nur, was in derselben Gegend fährt: beide Enden nahe einem Endbahnhof des ersten.
const b = lade(feedB, ortsRaster(a.flatMap((f) => [f.von, f.nach]), radius));

const spanne = (fahrten: Fahrt[]): [number, number] => {
  let von = Infinity;
  let bis = -1;
  for (const dienst of new Set(fahrten.map((f) => f.dienst))) {
    const m = masken.get(dienst);
    if (!m) continue;
    const erster = m.indexOf(1);
    if (erster >= 0) von = Math.min(von, erster);
    bis = Math.max(bis, m.lastIndexOf(1));
  }
  return [von, bis];
};
const [aVon, aBis] = spanne(a);
const [bVon, bBis] = spanne(b);
const von = wahl.has('von') ? tagVon(wahl.get('von')!) : Math.max(aVon, bVon);
const bis = wahl.has('bis') ? tagVon(wahl.get('bis')!) : Math.min(aBis, bBis);
if (!(bis >= von)) {
  console.error(`Kein gemeinsamer Zeitraum: ${feedA} ${datumVon(aVon)} bis ${datumVon(aBis)}, ${feedB} ${b.length === 0 ? 'ohne Fahrten in der Gegend' : `${datumVon(bVon)} bis ${datumVon(bBis)}`}.`);
  process.exit(1);
}
const imZeitraum = (fahrten: Fahrt[]): Fahrt[] =>
  fahrten.filter((f) => {
    const m = masken.get(f.dienst);
    if (!m) return false;
    f.rest = Uint8Array.from({ length: bis - von + 1 }, (_, i) => m[von + i] ?? 0);
    f.tage = f.rest.reduce((n, x) => n + x, 0);
    return f.tage > 0;
  });
const fa = imZeitraum(a);
const fb = imZeitraum(b);
gleicheFahrtenAb(fa, fb, { radius, toleranz });
db.close();

const zahl = (n: number) => n.toLocaleString('de-DE');
const anteil = (teil: number, ganz: number) => (ganz === 0 ? '–' : `${((100 * teil) / ganz).toFixed(1).replace('.', ',')} %`);
const tabelle = (kopf: string[], zeilen: string[][]) => {
  const breite = kopf.map((k, i) => Math.max(k.length, ...zeilen.map((z) => z[i]!.length)));
  // Zahlen stehen rechts, Namen links.
  const zeile = (z: string[]) => z.map((t, i) => (/^[\d.,– %]+$/.test(t) ? t.padStart(breite[i]!) : t.padEnd(breite[i]!))).join('  ').trimEnd();
  console.log(zeile(kopf));
  for (const z of zeilen) console.log(zeile(z));
};
interface Summe { tage: number; gemeinsam: number; fahrten: number; ganz: number; garNicht: number }
const summiere = <K>(fahrten: Fahrt[], schluessel: (f: Fahrt) => K): Map<K, Summe> => {
  const je = new Map<K, Summe>();
  for (const f of fahrten) {
    const k = schluessel(f);
    let s = je.get(k);
    if (!s) je.set(k, (s = { tage: 0, gemeinsam: 0, fahrten: 0, ganz: 0, garNicht: 0 }));
    s.tage += f.tage;
    s.gemeinsam += f.gemeinsam;
    s.fahrten++;
    if (f.gemeinsam === f.tage) s.ganz++;
    else if (f.gemeinsam === 0) s.garNicht++;
  }
  return je;
};

console.log(`${feedA} gegen ${feedB}, ${datumVon(von)} bis ${datumVon(bis)} (${bis - von + 1} Tage)`);
console.log(`Gleiche Fahrt: Abfahrt und Ankunft an den Endbahnhöfen ${toleranz === 0 ? 'zur selben Minute' : `höchstens ${toleranz} min verschieden`}, Endbahnhöfe höchstens ${radius} m auseinander.`);
console.log(`Von ${feedB} zählt nur, was an beiden Enden nahe einem Endbahnhof von ${feedA} liegt. Fahrttage = Fahrten mal Verkehrstage.\n`);

for (const [feed, fahrten] of [[feedA, fa], [feedB, fb]] as const) {
  const gesamt = summiere(fahrten, () => '').get('') ?? { tage: 0, gemeinsam: 0, fahrten: 0, ganz: 0, garNicht: 0 };
  console.log(`== ${feed}: ${zahl(gesamt.fahrten)} Fahrten, davon ${zahl(gesamt.ganz)} an allen Tagen im anderen Feed, ${zahl(gesamt.garNicht)} an keinem`);
  const jeVm = summiere(fahrten, (f) => linien.get(f.linie)!.verkehrsmittel);
  tabelle(
    ['Verkehrsmittel', 'Fahrttage', 'gemeinsam', 'nur hier', 'nur hier %'],
    VERKEHRSMITTEL.filter((v) => jeVm.has(v.id)).map((v) => {
      const s = jeVm.get(v.id)!;
      return [v.name, zahl(s.tage), zahl(s.gemeinsam), zahl(s.tage - s.gemeinsam), anteil(s.tage - s.gemeinsam, s.tage)];
    }),
  );
  const jeLinie = [...summiere(fahrten, (f) => f.linie)].map(([id, s]) => ({ l: linien.get(id)!, s })).sort((x, y) => y.s.tage - y.s.gemeinsam - (x.s.tage - x.s.gemeinsam));
  const mitRest = jeLinie.filter((x) => x.s.tage > x.s.gemeinsam);
  const gezeigt = wahl.has('alle') ? jeLinie : mitRest.slice(0, 30);
  console.log(`\n${zahl(mitRest.length)} von ${zahl(jeLinie.length)} Linien mit Fahrttagen nur in ${feed}${gezeigt.length < mitRest.length ? ` (die ${gezeigt.length} größten, alle mit --alle)` : ''}:`);
  tabelle(
    ['Verkehrsmittel', 'Unternehmen', 'Linie', 'Fahrttage', 'gemeinsam', 'nur hier', 'nur hier %', 'Fahrten', 'ganz', 'gar nicht'],
    gezeigt.map(({ l, s }) => [l.verkehrsmittel, l.unternehmen, l.name, zahl(s.tage), zahl(s.gemeinsam), zahl(s.tage - s.gemeinsam), anteil(s.tage - s.gemeinsam, s.tage), zahl(s.fahrten), zahl(s.ganz), zahl(s.garNicht)]),
  );
  console.log('');
}

if (wahl.has('fahrten')) {
  const uhr = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
  const grenze = wahl.has('alle') ? Infinity : 200;
  for (const [feed, fahrten] of [[feedA, fa], [feedB, fb]] as const) {
    const offen = fahrten
      .filter((f) => f.gemeinsam < f.tage)
      .sort((x, y) => {
        const lx = linien.get(x.linie)!;
        const ly = linien.get(y.linie)!;
        return lx.name.localeCompare(ly.name, 'de', { numeric: true }) || lx.unternehmen.localeCompare(ly.unternehmen, 'de') || x.vonName.localeCompare(y.vonName, 'de') || x.ab - y.ab;
      });
    console.log(`== Fahrten mit Tagen nur in ${feed}: ${zahl(offen.length)}${offen.length > grenze ? ` (die ersten ${grenze}, alle mit --alle)` : ''}`);
    tabelle(
      ['Linie', 'Unternehmen', 'ab', 'an', 'von', 'nach', 'Zug', 'Tage', 'nur hier', 'erster', 'letzter'],
      offen.slice(0, grenze).map((f) => {
        const l = linien.get(f.linie)!;
        return [l.name, l.unternehmen, uhr(f.ab), uhr(f.an), f.vonName, f.nachName, f.nummer ?? '', zahl(f.tage), zahl(f.tage - f.gemeinsam), datumVon(von + f.rest.indexOf(1)), datumVon(von + f.rest.lastIndexOf(1))];
      }),
    );
    console.log('');
  }
}
