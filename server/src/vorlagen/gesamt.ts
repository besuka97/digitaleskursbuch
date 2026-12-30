import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { taktUeblich, type VerkehrsmittelId, type VorlagenDatei } from '@kursbuch/shared';
import type { Db } from '../gtfs/db.js';
import { lageInFolge, titelAus, vereinigeLaufwege, zeilenAus, type LaufwegDaten } from './generator.js';
import { istBearbeitet } from './datei.js';

/** Laufweg mit der Richtung (direction_id) aus dem Feed. */
export interface Weg extends LaufwegDaten {
  richtung: number;
}

export interface LinieDaten {
  id: number;
  verkehrsmittel: string;
  wege: Weg[];
}

/** Familie: gemeinsame Bahnhöfe ab diesem Anteil der Bahnhöfe der größeren Linie. */
const ANTEIL_FAMILIE = 0.5;
/** Strecke: Partnerlinie ab so vielen gemeinsamen Bahnhöfen … */
const PARTNER_AB = 4;
/** … oder ab diesem Anteil ihrer eigenen Bahnhöfe, bei mindestens zwei gemeinsamen. */
const PARTNER_ANTEIL = 0.5;
/** So viele Linien stehen höchstens in einer Streckentabelle. */
const LINIEN_JE_STRECKE = 12;

function bahnhoefeVon(wege: LaufwegDaten[]): Set<string> {
  const s = new Set<string>();
  for (const w of wege) for (const b of w.bahnhoefe) s.add(b);
  return s;
}

/** Bahnhof → Linien, die dort halten. */
function linienJeBahnhof(bahnhoefe: Map<number, Set<string>>): Map<string, number[]> {
  const index = new Map<string, number[]>();
  for (const [id, menge] of bahnhoefe) {
    for (const b of menge) {
      const l = index.get(b);
      if (l) l.push(id);
      else index.set(b, [id]);
    }
  }
  return index;
}

/** Zahl gemeinsamer Bahnhöfe je anderer Linie. Zählt über den Bahnhofsindex, nicht über alle Linienpaare. */
function gemeinsame(eigene: Iterable<string>, selbst: number, index: Map<string, number[]>): Map<number, number> {
  const zahl = new Map<number, number>();
  for (const b of eigene) for (const l of index.get(b) ?? []) if (l !== selbst) zahl.set(l, (zahl.get(l) ?? 0) + 1);
  return zahl;
}

/**
 * Linienfamilien: Linien desselben Verkehrsmittels mit weitgehend gleichem Laufweg (z. B. S1 und S11).
 * Zwei Linien sind verwandt, wenn sie mindestens die Hälfte der Bahnhöfe der größeren teilen;
 * Familien sind die Zusammenhangskomponenten. Je Familie steht die Trägerlinie (meiste Bahnhöfe) vorn.
 */
/**
 * Laufweg, in dem jeder Bahnhof höchstens einmal hintereinander steht. Linientabellen führen zwei Steige
 * nacheinander als zwei Zeilen; in Gesamttabellen nutzen die Linien dort verschiedene Steige, eine Zeile genügt.
 */
export function einmalJeBahnhof<W extends LaufwegDaten>(weg: W): W {
  const b = weg.bahnhoefe;
  if (!b.some((x, i) => i > 0 && b[i - 1] === x)) return weg;
  // neu[i] = Stelle des Halts i im gekürzten Laufweg
  const neu: number[] = [];
  const bahnhoefe: string[] = [];
  b.forEach((x, i) => {
    if (i === 0 || b[i - 1] !== x) bahnhoefe.push(x);
    neu.push(bahnhoefe.length - 1);
  });
  let langeHalte: number[] | undefined;
  if (weg.langeHalte) {
    langeHalte = bahnhoefe.map(() => 0);
    weg.langeHalte.forEach((n, i) => (langeHalte![neu[i]] = Math.max(langeHalte![neu[i]], n)));
  }
  return { ...weg, bahnhoefe, langeHalte, steige: undefined, fahrgast: weg.fahrgast ? [neu[weg.fahrgast[0]], neu[weg.fahrgast[1]]] : undefined };
}

export function bildeFamilien(linien: LinieDaten[]): number[][] {
  const bahnhoefe = new Map(linien.map((l) => [l.id, bahnhoefeVon(l.wege)]));
  const index = linienJeBahnhof(bahnhoefe);
  const vm = new Map(linien.map((l) => [l.id, l.verkehrsmittel]));
  const eltern = new Map(linien.map((l) => [l.id, l.id]));
  const wurzel = (x: number): number => {
    while (eltern.get(x) !== x) x = eltern.get(x)!;
    return x;
  };
  for (const l of linien) {
    const eigene = bahnhoefe.get(l.id)!;
    for (const [andere, zahl] of gemeinsame(eigene, l.id, index)) {
      if (vm.get(andere) !== l.verkehrsmittel) continue;
      if (zahl / Math.max(eigene.size, bahnhoefe.get(andere)!.size) >= ANTEIL_FAMILIE) eltern.set(wurzel(l.id), wurzel(andere));
    }
  }
  const gruppen = new Map<number, number[]>();
  for (const l of linien) {
    const w = wurzel(l.id);
    const g = gruppen.get(w);
    if (g) g.push(l.id);
    else gruppen.set(w, [l.id]);
  }
  const groesse = (id: number) => bahnhoefe.get(id)!.size;
  return [...gruppen.values()]
    .filter((g) => g.length > 1)
    .map((g) => g.sort((a, b) => groesse(b) - groesse(a) || a - b));
}

/**
 * Verteilt die Laufwege anderer Linien auf die Richtungen der Trägerlinie. Die direction_id ist
 * zwischen Linien nicht verlässlich gleich; maßgeblich ist die Reihenfolge der Bahnhöfe. Für eine
 * Richtung spricht, dass der Laufweg ihrer Haltfolge folgt oder dass er, rückwärts gelesen, der
 * Haltfolge der Gegenrichtung folgt. Das Zweite entscheidet dort, wo der Träger einen Abschnitt nur
 * in einer Richtung befährt. Hat der Träger nur eine Richtung, entsteht die Gegenrichtung aus den
 * Laufwegen, die ihr rückwärts folgen.
 */
export function ordneRichtungen(traeger: Weg[], andere: Weg[]): Map<number, Weg[]> {
  const eigene = [...new Set(traeger.map((w) => w.richtung))].sort();
  const richtungen = eigene.length === 1 ? [eigene[0], eigene[0] === 0 ? 1 : 0] : eigene;
  const jeRichtung = new Map<number, Weg[]>(eigene.map((r) => [r, traeger.filter((w) => w.richtung === r)]));
  const folgen = new Map(eigene.map((r) => [r, vereinigeLaufwege(jeRichtung.get(r)!)]));
  const treffer = (bahnhoefe: string[], richtung: number): number => {
    const folge = folgen.get(richtung);
    return folge ? lageInFolge(bahnhoefe, folge).filter((l) => l >= 0).length : 0;
  };
  for (const w of andere) {
    const rueckwaerts = [...w.bahnhoefe].reverse();
    const wertung = richtungen.map((r) => {
      const gegen = richtungen.find((x) => x !== r);
      return Math.max(treffer(w.bahnhoefe, r), gegen === undefined ? 0 : treffer(rueckwaerts, gegen));
    });
    const beste = Math.max(...wertung);
    // Bei Gleichstand gilt die Richtung aus dem Feed.
    const richtung = wertung[richtungen.indexOf(w.richtung)] === beste ? w.richtung : richtungen[wertung.indexOf(beste)];
    const liste = jeRichtung.get(richtung);
    if (liste) liste.push({ ...w, richtung });
    else jeRichtung.set(richtung, [{ ...w, richtung }]);
  }
  return jeRichtung;
}

function istTeilfolge(kurz: string[], lang: string[]): boolean {
  let i = 0;
  for (const b of lang) if (b === kurz[i]) i++;
  return i === kurz.length;
}

export interface StreckenPlan {
  traeger: number;
  richtung: number;
  /** Weitere Linien der Tabelle, die mit den meisten gemeinsamen Bahnhöfen zuerst. */
  partner: number[];
}

/**
 * Strecken: je Linie und Richtung eine Tabelle mit den Zeilen dieser Linie (Träger) und allen Linien
 * aller Verkehrsmittel, die dort ein Stück mitfahren. Keine Strecke entsteht ohne Partner, für
 * Kurzläufer einer schon verarbeiteten Linie und wenn die Linien genau die der Familie wären.
 */
export function planeStrecken(linien: LinieDaten[], familien: number[][]): StreckenPlan[] {
  const bahnhoefe = new Map(linien.map((l) => [l.id, bahnhoefeVon(l.wege)]));
  const index = linienJeBahnhof(bahnhoefe);
  const familieVon = new Map<number, number[]>();
  for (const f of familien) for (const id of f) familieVon.set(id, f);
  const plaene: StreckenPlan[] = [];
  const traegerWege: string[][] = [];
  const sortiert = [...linien].sort((a, b) => bahnhoefe.get(b.id)!.size - bahnhoefe.get(a.id)!.size || a.id - b.id);
  for (const l of sortiert) {
    for (const richtung of [...new Set(l.wege.map((w) => w.richtung))].sort()) {
      const wege = l.wege.filter((w) => w.richtung === richtung);
      const laengster = wege.reduce((a, b) => (b.bahnhoefe.length > a.bahnhoefe.length ? b : a)).bahnhoefe;
      if (traegerWege.some((t) => istTeilfolge(laengster, t))) continue;
      const partner = [...gemeinsame(bahnhoefeVon(wege), l.id, index)]
        .filter(([andere, zahl]) => zahl >= PARTNER_AB || (zahl >= 2 && zahl / bahnhoefe.get(andere)!.size >= PARTNER_ANTEIL))
        .sort((a, b) => b[1] - a[1] || a[0] - b[0])
        .map(([andere]) => andere);
      if (partner.length === 0) continue;
      const familie = familieVon.get(l.id);
      if (familie && familie.length === partner.length + 1 && partner.every((p) => familie.includes(p))) continue;
      plaene.push({ traeger: l.id, richtung, partner: partner.slice(0, LINIEN_JE_STRECKE - 1) });
      for (const w of wege) traegerWege.push(w.bahnhoefe);
    }
  }
  return plaene;
}

const sortierung = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

/**
 * Schreibt die Gesamtvorlagen in den Unterordner `gesamt`. `stammVon` nennt je Linie der Datenbank
 * den Linienschlüssel ihrer Linienvorlagen; darüber findet das Verzeichnis die beteiligten Linien.
 */
export function erzeugeGesamtvorlagen(
  db: Db,
  ordner: string,
  o: { force: boolean; fortschritt?: (t: string) => void; kennungen?: ReadonlySet<string>; auchBearbeitete?: boolean; gesehen?: Set<string> },
  stammVon: Map<number, string>,
): { geschrieben: number; uebersprungen: number; bearbeitet: number } {
  const zeilen = db.prepare('SELECT linie_id, verkehrsmittel, name, unternehmen FROM linien ORDER BY linie_id').all() as {
    linie_id: number; verkehrsmittel: VerkehrsmittelId; name: string; unternehmen: string;
  }[];
  const linieVon = new Map(zeilen.map((z) => [z.linie_id, z]));
  const mitFahrgast = (db.prepare("SELECT 1 FROM pragma_table_info('laufwege') WHERE name = 'fahrgast'").get() as unknown) !== undefined;
  const mitAufenthalt = (db.prepare("SELECT 1 FROM pragma_table_info('laufwege') WHERE name = 'lange_halte'").get() as unknown) !== undefined;
  const sqlWege = db.prepare(
    `SELECT linie_id, direction_id, bahnhoefe, fahrten, ${mitAufenthalt ? 'lange_halte' : 'NULL AS lange_halte'}, ${mitFahrgast ? 'fahrgast' : 'NULL AS fahrgast'} FROM laufwege ORDER BY laufweg_id`,
  );
  const sqlRouten = db.prepare('SELECT route_id, route_type FROM routes WHERE linie_id = ? ORDER BY route_id');
  const bahnhofName = db.prepare('SELECT name FROM bahnhoefe WHERE bahnhof_id = ?').pluck();
  const name = (b: string) => (bahnhofName.get(b) as string | undefined) || 'Halt ohne Namen';

  // Bahnhofskennungen kommen in vielen Laufwegen vor: jede nur einmal im Speicher halten.
  const bekannt = new Map<string, string>();
  const einmal = (b: string): string => {
    const v = bekannt.get(b);
    if (v !== undefined) return v;
    bekannt.set(b, b);
    return b;
  };
  const wegeVon = new Map<number, Weg[]>();
  for (const w of sqlWege.iterate() as Iterable<{ linie_id: number; direction_id: number; bahnhoefe: string; fahrten: number; lange_halte: string | null; fahrgast: string | null }>) {
    if (!stammVon.has(w.linie_id)) continue;
    const weg: Weg = einmalJeBahnhof({
      richtung: w.direction_id,
      bahnhoefe: (JSON.parse(w.bahnhoefe) as string[]).map(einmal),
      fahrten: w.fahrten,
      langeHalte: w.lange_halte ? (JSON.parse(w.lange_halte) as number[]) : undefined,
      fahrgast: w.fahrgast ? (JSON.parse(w.fahrgast) as [number, number]) : undefined,
    });
    const liste = wegeVon.get(w.linie_id);
    if (liste) liste.push(weg);
    else wegeVon.set(w.linie_id, [weg]);
  }
  const linien: LinieDaten[] = [...wegeVon].map(([id, wege]) => ({ id, verkehrsmittel: linieVon.get(id)?.verkehrsmittel ?? 'sonstige', wege }));

  const unterordner = join(ordner, 'gesamt');
  let geschrieben = 0;
  let uebersprungen = 0;
  /** Davon mit force verschont, weil in der Verwaltung bearbeitet. */
  let bearbeitet = 0;
  const endung = (richtung: number) => (richtung === 0 ? 'h' : 'r');

  function schreibe(v: {
    art: 'familie' | 'strecke'; traeger: number; mitglieder: number[]; richtung: number; gegen: number | undefined; wege: Weg[]; identifier: string;
  }): void {
    const folge = vereinigeLaufwege(v.wege);
    if (folge.length < 2) return;
    const stamm = stammVon.get(v.traeger)!;
    const id = `${v.art}.${stamm}-${endung(v.richtung)}`;
    if (o.kennungen && !o.kennungen.has(id)) return;
    o.gesehen?.add(id);
    const pfad = join(unterordner, `${id}.json`);
    // Bearbeitete Vorlagen bleiben auch mit force stehen, wenn nicht ausdrücklich anders verlangt.
    if (existsSync(pfad) && (!o.force || (!o.auchBearbeitete && istBearbeitet(pfad)))) {
      uebersprungen++;
      if (o.force) bearbeitet++;
      return;
    }
    const routen = v.mitglieder.flatMap((m) => sqlRouten.all(m) as { route_id: string; route_type: number }[]);
    const traeger = linieVon.get(v.traeger)!;
    const titel = titelAus(folge, v.wege, name);
    const datei: VorlagenDatei = {
      schemaVersion: 1,
      savedAt: new Date().toISOString(),
      timetable: {
        id,
        identifier: v.identifier,
        title: titel.titel,
        direction: titel.ziel,
        lineFilterMode: 'positive',
        linePrimaryText: [...new Set(v.mitglieder.map((m) => linieVon.get(m)!.name))].join(', '),
        lineHardExcludeText: '',
        includedRouteTypes: [...new Set(routen.map((r) => String(r.route_type)))],
        includeFullRoute: true,
        includeTripHeadsignAsTrainName: false,
        routeSections: [{ id: 'hauptstrecke', name: 'Hauptstrecke', indentationLevel: 0, rows: zeilenAus(folge, v.wege) }],
      },
      kursbuch: {
        art: v.art,
        verkehrsmittel: traeger.verkehrsmittel,
        unternehmen: traeger.unternehmen,
        routeIds: routen.map((r) => r.route_id),
        gegenrichtungId: v.gegen !== undefined ? `${v.art}.${stamm}-${endung(v.gegen)}` : undefined,
        linien: v.mitglieder.map((m) => stammVon.get(m)!),
        // Trägerlinie: nach ihr richten sich Feiertags- und Schulferienregeln der Tabelle.
        linie: stamm,
        ...(taktUeblich(traeger.verkehrsmittel) ? { takt: true } : {}),
      },
    };
    mkdirSync(unterordner, { recursive: true });
    writeFileSync(pfad, JSON.stringify(datei, null, 1));
    geschrieben++;
    if (geschrieben % 5000 === 0) o.fortschritt?.(`  ${geschrieben} Gesamtvorlagen geschrieben`);
  }

  const nachName = (ids: number[]) => [...ids].sort((a, b) => sortierung.compare(linieVon.get(a)!.name, linieVon.get(b)!.name) || a - b);

  const familien = bildeFamilien(linien);
  for (const familie of familien) {
    const [traeger, ...rest] = familie;
    const jeRichtung = ordneRichtungen(wegeVon.get(traeger)!, rest.flatMap((m) => wegeVon.get(m)!));
    const richtungen = [...jeRichtung.keys()].sort();
    const mitglieder = nachName(familie);
    for (const richtung of richtungen) {
      schreibe({
        art: 'familie', traeger, mitglieder, richtung, gegen: richtungen.find((r) => r !== richtung), wege: jeRichtung.get(richtung)!,
        identifier: mitglieder.map((m) => linieVon.get(m)!.name).join(' · '),
      });
    }
  }

  const plaene = planeStrecken(linien, familien);
  const richtungenJeTraeger = new Map<number, number[]>();
  for (const p of plaene) richtungenJeTraeger.set(p.traeger, [...(richtungenJeTraeger.get(p.traeger) ?? []), p.richtung]);
  for (const p of plaene) {
    schreibe({
      art: 'strecke', traeger: p.traeger, mitglieder: [p.traeger, ...nachName(p.partner)], richtung: p.richtung,
      gegen: richtungenJeTraeger.get(p.traeger)!.find((r) => r !== p.richtung),
      wege: wegeVon.get(p.traeger)!.filter((w) => w.richtung === p.richtung), identifier: 'Strecke',
    });
  }
  return { geschrieben, uebersprungen, bearbeitet };
}
