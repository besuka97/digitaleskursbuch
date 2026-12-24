import { VERKEHRSMITTEL, type Abfahrtstafel, type LinienSignet, type TafelFahrt, type VerkehrsmittelId } from '@kursbuch/shared';
import type { Db } from '../gtfs/db.js';
import { tagIndex } from '../kalender/datum.js';

const TAG = 86400;
/** Ein Halt gilt als gemeinsamer Halt einer Richtung, wenn ihn dieser Anteil ihrer Abfahrten erreicht. */
const GEMEINSAM = 0.8;
/** Eine kleine Richtung geht in einer größeren auf, wenn dieser Anteil der größeren ihr Ziel erreicht. */
const TEILWEISE = 0.25;

export interface TafelOptionen {
  db: Db;
  feedVon: string;
  /** Form und Rand des Signets aus der Linienfarben-Sammlung. */
  signet: (unternehmen: string, linie: string, farbe: string | null, textfarbe: string | null) => Pick<LinienSignet, 'farbe' | 'textfarbe' | 'form' | 'rand'>;
}

/** Eine Abfahrt mit den Namen der Halte, die sie danach erreicht, in Fahrtreihenfolge. */
export interface Lauf {
  danach: string[];
  /** Fahrzeit in Sekunden bis zu jedem Halt von `danach`; ohne Angabe gilt jeder Halt als fern. */
  dauer?: number[];
}

/** Ein Halt, der näher liegt als das, ist nur der Weg hinaus und gibt keiner Richtung den Namen. */
const NAH = 15 * 60;
/** Beim Zusammenlegen gilt ein Halt der kleinen Richtung als bekannt, wenn ihn dieser Anteil der größeren erreicht. */
const BEKANNT = 0.1;
/** Ein kurzer Lauf liegt auf dem Weg einer Richtung, wenn dieser Anteil ihrer Abfahrten jeden seiner Halte erreicht. */
const AUF_DEM_WEG = 0.5;
/** Wie stark die Bedeutung eines Halts (Zahl seiner Linien) und seine Entfernung zählen, wenn die Knoten gewählt werden. */
const HOCH_GEWICHT = 0.5;
const HOCH_ZEIT = 1.5;

interface Gruppe {
  mitglieder: number[];
  name: string;
}

/** Wie bedeutend ein Halt ist (die Zahl seiner Linien): Bedeutende Halte werden eher Knoten einer Richtung. */
export type Gewicht = (name: string) => number;

/** Mittlere Fahrzeit (Median) der Gruppe bis zu diesem Halt; unendlich ohne Zeitangaben. */
function zeitBis(laeufe: Lauf[], gruppe: number[], name: string): number {
  const zeiten: number[] = [];
  for (const i of gruppe) {
    const lage = laeufe[i].danach.indexOf(name);
    const zeit = lage < 0 ? undefined : laeufe[i].dauer?.[lage];
    if (zeit !== undefined) zeiten.push(zeit);
  }
  if (zeiten.length === 0) return Infinity;
  zeiten.sort((a, b) => a - b);
  return zeiten[zeiten.length >> 1];
}

/**
 * Richtungen nach Knoten: Jede Richtung heißt nach dem ersten Knoten ihrer Strecke. Ein Knoten ist ein Halt jenseits
 * von `NAH`, den viele Abfahrten erreichen, der bedeutend ist und der nicht weit weg liegt – gewertet wird
 * Abfahrten × Bedeutung / Entfernung. Der beste nimmt alle offenen Abfahrten, die ihn erreichen; dann geht es mit
 * dem Rest weiter. So heißt die Strecke über Bruchsal nach Bruchsal und nicht nach Heidelberg, obwohl dort mehr
 * Linien halten, und die über Graben-Neudorf steht für sich, obwohl beide nach Mannheim führen.
 * Zurück bleiben Abfahrten ohne fernen Halt.
 */
function nachKnoten(laeufe: Lauf[], alle: number[], gewicht?: Gewicht): { gruppen: Gruppe[]; rest: number[] } {
  const gruppen: Gruppe[] = [];
  let offen = alle;
  for (;;) {
    const zahl = new Map<string, { n: number; zeit: number }>();
    for (const i of offen) {
      const { danach, dauer } = laeufe[i];
      danach.forEach((name, lage) => {
        const z = zahl.get(name) ?? { n: 0, zeit: 0 };
        z.n++;
        z.zeit += dauer![lage];
        zahl.set(name, z);
      });
    }
    let kern: string | null = null;
    let beste = 0;
    for (const [name, z] of zahl) {
      const zeit = z.zeit / z.n;
      if (zeit < NAH) continue;
      const wert = (z.n * (1 + (gewicht?.(name) ?? 0)) ** HOCH_GEWICHT) / zeit ** HOCH_ZEIT;
      if (wert > beste || (wert === beste && kern !== null && name < kern)) {
        kern = name;
        beste = wert;
      }
    }
    if (kern === null) return { gruppen, rest: offen };
    const name = kern;
    gruppen.push({ mitglieder: offen.filter((i) => laeufe[i].danach.includes(name)), name });
    offen = offen.filter((i) => !laeufe[i].danach.includes(name));
  }
}

/**
 * Kurze Läufe, die vor dem Knoten enden (die U-Bahn, die nur bis zur Mitte der Strecke fährt), gehören zu der
 * Richtung, auf deren Weg alle ihre Halte liegen – wenn es genau eine solche gibt. Hält danach nicht mehr fast jede
 * Abfahrt der Richtung am Knoten, heißt sie nach dem fernsten Halt, den fast alle erreichen.
 * Ergebnis: die Läufe, die keiner Richtung zufielen.
 */
function mitKurzen(laeufe: Lauf[], gruppen: Gruppe[], kurze: number[]): number[] {
  const erreicht = gruppen.map((g) => {
    const zahl = new Map<string, number>();
    for (const i of g.mitglieder) for (const name of laeufe[i].danach) zahl.set(name, (zahl.get(name) ?? 0) + 1);
    return { zahl, anzahl: g.mitglieder.length };
  });
  const dazu = gruppen.map((): number[] => []);
  const rest: number[] = [];
  for (const i of kurze) {
    const passend = erreicht.flatMap((e, nr) => (laeufe[i].danach.every((name) => (e.zahl.get(name) ?? 0) >= e.anzahl * AUF_DEM_WEG) ? [nr] : []));
    if (passend.length === 1) dazu[passend[0]].push(i);
    else rest.push(i);
  }
  gruppen.forEach((g, nr) => {
    if (dazu[nr].length === 0) return;
    g.mitglieder.push(...dazu[nr]);
    const zahl = new Map<string, { n: number; zeit: number }>();
    for (const i of g.mitglieder) {
      laeufe[i].danach.forEach((name, lage) => {
        const z = zahl.get(name) ?? { n: 0, zeit: 0 };
        z.n++;
        z.zeit += laeufe[i].dauer?.[lage] ?? 0;
        zahl.set(name, z);
      });
    }
    const genug = g.mitglieder.length * GEMEINSAM;
    if ((zahl.get(g.name)?.n ?? 0) >= genug) return;
    let fernste = -1;
    for (const [name, z] of zahl) {
      if (z.n >= genug && z.zeit / z.n > fernste) {
        g.name = name;
        fernste = z.zeit / z.n;
      }
    }
  });
  return rest;
}

/**
 * Richtungen nach dem meistbedienten Halt, für Abfahrten ohne fernen Halt (Stadtverkehr, kurze Läufe) und ohne
 * Zeitangaben: Der Halt, den die meisten noch nicht zugeordneten Abfahrten erreichen, bildet mit ihnen eine Gruppe.
 * Sie heißt nach dem fernsten Halt, den fast alle ihrer Abfahrten erreichen; wer diesen erreicht, den meistbedienten
 * aber auslässt, gehört auch dazu.
 */
function nachHaeufigkeit(laeufe: Lauf[], alle: number[]): Gruppe[] {
  const gruppen: Gruppe[] = [];
  let offen = alle;
  const zaehle = (gruppe: number[]) => {
    const zahl = new Map<string, { n: number; lage: number }>();
    for (const i of gruppe) {
      laeufe[i].danach.forEach((name, lage) => {
        const z = zahl.get(name) ?? { n: 0, lage: 0 };
        z.n++;
        z.lage += lage;
        zahl.set(name, z);
      });
    }
    return zahl;
  };
  while (offen.length > 0) {
    let kern = '';
    let beste = { n: 0, lage: 0 };
    for (const [name, z] of zaehle(offen)) {
      // Bei gleicher Zahl der nähere Halt: Er liegt vor der Verzweigung.
      if (z.n > beste.n || (z.n === beste.n && (z.lage < beste.lage || (z.lage === beste.lage && name < kern)))) {
        kern = name;
        beste = z;
      }
    }
    const mitglieder = offen.filter((i) => laeufe[i].danach.includes(kern));
    let name = kern;
    let fernLage = -1;
    for (const [halt, z] of zaehle(mitglieder)) {
      const lage = z.lage / z.n;
      if (z.n >= mitglieder.length * GEMEINSAM && (lage > fernLage || (lage === fernLage && halt < name))) {
        name = halt;
        fernLage = lage;
      }
    }
    if (name !== kern) for (const i of offen) if (!mitglieder.includes(i) && laeufe[i].danach.includes(name)) mitglieder.push(i);
    gruppen.push({ mitglieder, name });
    const weg = new Set(mitglieder);
    offen = offen.filter((i) => !weg.has(i));
  }
  return gruppen;
}

/**
 * Kleine Richtungen gehen in einer größeren auf, wenn sie dorthin fahren, wohin auch ein guter Teil der größeren
 * fährt: Fast alle der kleinen erreichen einen fernen Halt, den mindestens der Anteil `TEILWEISE` der größeren
 * erreicht, und ihre Halte bis dorthin liegen an deren Weg. So stehen Fernzüge, die an den Halten der S-Bahn vorbeifahren, bei den Zügen derselben Strecke.
 * Nahe Halte zählen nicht: Über sie fahren auch Richtungen, die sich gerade erst getrennt haben.
 */
function verschmolzen(laeufe: Lauf[], gruppen: Gruppe[]): Gruppe[] {
  const erreicht = (gruppe: number[]) => {
    const zahl = new Map<string, number>();
    for (const i of gruppe) for (const name of laeufe[i].danach) zahl.set(name, (zahl.get(name) ?? 0) + 1);
    return zahl;
  };
  const glieder = gruppen.map((g) => [...g.mitglieder]);
  // Die kleinsten zuerst; jede sucht die größte, zu der sie passt.
  const nachGroesse = gruppen.map((_, nr) => nr).sort((a, b) => glieder[a].length - glieder[b].length || b - a);
  for (const klein of nachGroesse) {
    const eigene = erreicht(glieder[klein]);
    const ziele = [...eigene].filter(([name, n]) => n >= glieder[klein].length * GEMEINSAM && zeitBis(laeufe, glieder[klein], name) >= NAH).map(([name]) => name);
    // Passen mehrere, dann die mit dem kürzesten Weg zum gemeinsamen Ziel: Ein Schnellzug ohne Zwischenhalt nimmt
    // die schnellere Strecke. Ohne Zeiten, oder bei gleicher Zeit, die größte.
    let gross: number | undefined;
    let kuerzeste = Infinity;
    for (const nr of nachGroesse.filter((nr) => nr !== klein && glieder[nr].length > glieder[klein].length).reverse()) {
      const dort = erreicht(glieder[nr]);
      for (const name of ziele) {
        if ((dort.get(name) ?? 0) < glieder[nr].length * TEILWEISE) continue;
        // Derselbe Weg, nicht nur dasselbe Ziel: Die Halte der kleinen bis dorthin kennt auch die größere.
        const passt = glieder[klein].filter((i) => {
          const bis = laeufe[i].danach.slice(0, laeufe[i].danach.indexOf(name) + 1);
          return bis.filter((h) => (dort.get(h) ?? 0) >= glieder[nr].length * BEKANNT).length >= bis.length * GEMEINSAM;
        });
        if (passt.length < glieder[klein].length * GEMEINSAM) continue;
        const zeit = zeitBis(laeufe, glieder[nr], name);
        if (gross === undefined || zeit < kuerzeste) {
          gross = nr;
          kuerzeste = zeit;
        }
      }
    }
    if (gross === undefined) continue;
    glieder[gross].push(...glieder[klein]);
    glieder[klein] = [];
  }
  // Die größere behält ihren Namen.
  return gruppen.flatMap((g, nr) => (glieder[nr].length === 0 ? [] : [{ mitglieder: glieder[nr], name: g.name }]));
}

/**
 * Große Richtungen: Abfahrten, die gemeinsam dieselbe Strecke hinausfahren. Mit Fahrzeiten heißt jede nach dem
 * ersten Knoten ihrer Strecke (`nachKnoten`); kurze Läufe derselben Strecke kommen dazu (`mitKurzen`), der Rest und alles ohne Zeiten nach dem meistbedienten Halt
 * (`nachHaeufigkeit`); schließlich gehen kleine Richtungen in passenden größeren auf (`verschmolzen`).
 *
 * Ergebnis: je Abfahrt die Nummer ihrer Richtung (-1 ohne weiteren Halt) und die Namen der Richtungen, die größte zuerst.
 */
export function grosseRichtungen(laeufe: Lauf[], gewicht?: Gewicht): { jeLauf: number[]; namen: string[] } {
  const alle = laeufe.map((_, i) => i).filter((i) => laeufe[i].danach.length > 0);
  const mitZeit = alle.filter((i) => laeufe[i].dauer);
  const knoten = nachKnoten(laeufe, mitZeit, gewicht);
  const uebrige = [...mitKurzen(laeufe, knoten.gruppen, knoten.rest), ...alle.filter((i) => !laeufe[i].dauer)];
  const gruppen = verschmolzen(laeufe, [...knoten.gruppen, ...nachHaeufigkeit(laeufe, uebrige)]);
  // Gleichnamige sind eine Richtung.
  const jeName = new Map<string, number[]>();
  for (const g of gruppen) jeName.set(g.name, [...(jeName.get(g.name) ?? []), ...g.mitglieder]);
  const sortiert = [...jeName].sort((a, b) => b[1].length - a[1].length);
  const jeLauf = laeufe.map(() => -1);
  sortiert.forEach(([, mitglieder], nr) => mitglieder.forEach((i) => (jeLauf[i] = nr)));
  return { jeLauf, namen: sortiert.map(([name]) => name) };
}

/**
 * Name einer Station und die Linien, die dort halten – für Titel und Vorschau ihrer Abfahrtstafel. Mehrere
 * Kennungen stehen für dieselbe Station in mehreren Feeds; ist eine unbekannt, gibt es die Station nicht.
 */
export function stationsAuskunft(db: Db): (bahnhoefe: string[]) => { name: string; linien: string[] } | null {
  const sqlName = db.prepare('SELECT name FROM bahnhoefe WHERE bahnhof_id = ?');
  const sqlLinien = db.prepare('SELECT l.name, l.verkehrsmittel FROM linie_bahnhof lb JOIN linien l ON l.linie_id = lb.linie_id WHERE lb.bahnhof_id = ?');
  const rang = new Map<string, number>(VERKEHRSMITTEL.map((v, i) => [v.id, i]));
  return (bahnhoefe) => {
    const namen = bahnhoefe.map((id) => (sqlName.get(id) as { name: string } | undefined)?.name);
    if (namen.length === 0 || namen.some((n) => !n)) return null;
    const linien = new Map<string, number>();
    for (const id of bahnhoefe) {
      for (const l of sqlLinien.all(id) as { name: string; verkehrsmittel: string }[]) {
        if (l.name) linien.set(l.name, Math.min(linien.get(l.name) ?? Infinity, rang.get(l.verkehrsmittel) ?? VERKEHRSMITTEL.length));
      }
    }
    const geordnet = [...linien].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0], 'de', { numeric: true })).map(([name]) => name);
    return { name: namen[0]!, linien: geordnet };
  };
}

/** Eine Fahrt, die hier in einem Umlauf beginnt oder endet. `ort`: der Steig, ohne Steigangabe der Halt. */
interface Rand {
  umlauf: string;
  endet: boolean;
  ort: string;
  nachMitternacht: boolean;
}

/** Länger bleibt kein Fahrzeug als Wende am Steig: Darüber gilt es als abgestellt, der Steig als frei. */
const WENDE_HOECHSTENS = 2 * 3600;

/**
 * Wenden: Zu jeder endenden Fahrt die nächste Fahrt desselben Umlaufs, die am selben Steig beginnt. Beide gehören
 * zum selben Betriebstag; eine Wende über das Ende des gezeigten Tags hinaus fehlt.
 */
function wenden(fahrten: TafelFahrt[], raender: (Rand | null)[]): [number, number][] {
  const paare: [number, number][] = [];
  const vergeben = new Set<number>();
  raender.forEach((ende, e) => {
    if (!ende?.endet) return;
    const an = fahrten[e].an!;
    let naechste = -1;
    raender.forEach((r, b) => {
      if (!r || r.endet || vergeben.has(b) || r.umlauf !== ende.umlauf || r.ort !== ende.ort || r.nachMitternacht !== ende.nachMitternacht) return;
      const ab = fahrten[b].ab!;
      if (ab < an || ab - an > WENDE_HOECHSTENS) return;
      if (naechste < 0 || ab < fahrten[naechste].ab!) naechste = b;
    });
    if (naechste >= 0) {
      vergeben.add(naechste);
      paare.push([e, naechste]);
    }
  });
  return paare;
}

/**
 * Abfahrtstafel einer Station für einen Kalendertag: alle Fahrten, die an einem der Bahnhöfe halten, mit Ankunft
 * und Abfahrt. Fahrten des Vortags, die nach Mitternacht hier sind, gehören dazu.
 *
 * Die Datenbank hat keinen Index über Halte. Der Weg führt deshalb über die Linien des Bahnhofs zu ihren Fahrten
 * und von dort zu den Haltezeiten jeder Fahrt, die an dem Tag oder am Vortag verkehrt.
 */
export function erstelleTafel(o: TafelOptionen): (bahnhoefe: string[], datum: string) => Abfahrtstafel | null {
  const { db } = o;
  const sqlBahnhof = db.prepare('SELECT name FROM bahnhoefe WHERE bahnhof_id = ?');
  const sqlSteige = db.prepare('SELECT stop_id, steig FROM stops WHERE bahnhof_id = ?');
  const sqlFahrten = db.prepare(
    `SELECT t.trip_id, t.service_id, t.block_id, t.short_name AS zugnummer, r.short_name, r.long_name, r.farbe, r.textfarbe, r.route_type, r.linie_id
     FROM linie_bahnhof lb JOIN routes r ON r.linie_id = lb.linie_id JOIN trips t ON t.route_id = r.route_id
     WHERE lb.bahnhof_id = ?`,
  );
  const sqlLinie = db.prepare('SELECT name, verkehrsmittel, unternehmen, farbe, textfarbe FROM linien WHERE linie_id = ?');
  const sqlLinienzahl = db.prepare('SELECT COUNT(*) AS n FROM linie_bahnhof WHERE bahnhof_id = ?');
  const sqlDienst = db.prepare('SELECT bitmaske FROM dienste WHERE service_id = ?');
  const mitVerbot = db.prepare("SELECT 1 FROM pragma_table_info('stop_times') WHERE name = 'verbot'").get() !== undefined;
  const sqlHalte = db.prepare(`SELECT st.stop_id, st.an, st.ab, ${mitVerbot ? 'st.verbot' : '0 AS verbot'}, COALESCE(b.name, s.name) AS name, s.bahnhof_id AS bahnhof
     FROM stop_times st LEFT JOIN stops s ON s.stop_id = st.stop_id LEFT JOIN bahnhoefe b ON b.bahnhof_id = s.bahnhof_id
     WHERE st.trip_id = ? ORDER BY st.seq`);

  return (bahnhoefe, datum) => {
    const namen = bahnhoefe.map((id) => (sqlBahnhof.get(id) as { name: string } | undefined)?.name);
    if (bahnhoefe.length === 0 || namen.some((n) => n === undefined)) return null;
    const tag = tagIndex(o.feedVon, datum);
    if (!Number.isFinite(tag)) return null;

    const steigVon = new Map<string, string | null>();
    for (const id of bahnhoefe) for (const s of sqlSteige.all(id) as { stop_id: string; steig: string | null }[]) steigVon.set(s.stop_id, s.steig?.trim() || null);

    const masken = new Map<string, Uint8Array | null>();
    /** Verkehrt der Dienst am Tag mit diesem Index? */
    const faehrt = (dienst: string, index: number): boolean => {
      let m = masken.get(dienst);
      if (m === undefined) masken.set(dienst, (m = (sqlDienst.get(dienst) as { bitmaske: Uint8Array } | undefined)?.bitmaske ?? null));
      return m !== null && index >= 0 && index < m.length && m[index] === 1;
    };

    const linien: LinienSignet[] = [];
    const linieNrVon = new Map<string, number>();
    type FahrtZeile = { trip_id: string; service_id: string; block_id: string | null; zugnummer: string | null; short_name: string | null; long_name: string | null; farbe: string | null; textfarbe: string | null; route_type: number; linie_id: number | null };
    const linieNr = (f: FahrtZeile): number => {
      const schluessel = f.linie_id !== null ? `l${f.linie_id}` : `r${f.short_name}|${f.long_name}`;
      let nr = linieNrVon.get(schluessel);
      if (nr === undefined) {
        const l = f.linie_id !== null ? (sqlLinie.get(f.linie_id) as { name: string; verkehrsmittel: VerkehrsmittelId; unternehmen: string | null; farbe: string | null; textfarbe: string | null } | undefined) : undefined;
        const name = l?.name ?? (f.short_name || f.long_name || '');
        nr = linien.length;
        linien.push({ name, verkehrsmittel: l?.verkehrsmittel ?? 'bus', ...o.signet(l?.unternehmen ?? '', name, l?.farbe ?? f.farbe, l?.textfarbe ?? f.textfarbe) });
        linieNrVon.set(schluessel, nr);
      }
      return nr;
    };

    const fahrten: TafelFahrt[] = [];
    /** Je Fahrt: beginnt oder endet sie hier in einem Umlauf, dann dessen Angaben für die Wenden. */
    const raender: (Rand | null)[] = [];
    const laeufe: Lauf[] = [];
    /** Je Haltename die Bahnhöfe dahinter und die Zahl ihrer Linien: das Gewicht für die Namen der Richtungen. */
    const bahnhofVon = new Map<string, Set<string>>();
    const linienzahl = new Map<string, number>();
    const gesehen = new Set<string>();
    const eigene = new Set(namen as string[]);
    for (const bahnhof of bahnhoefe) {
      for (const f of sqlFahrten.all(bahnhof) as FahrtZeile[]) {
        if (gesehen.has(f.trip_id)) continue;
        gesehen.add(f.trip_id);
        const heute = faehrt(f.service_id, tag);
        const gestern = faehrt(f.service_id, tag - 1);
        if (!heute && !gestern) continue;
        const halte = sqlHalte.all(f.trip_id) as { stop_id: string; an: number | null; ab: number | null; verbot: number; name: string | null; bahnhof: string | null }[];
        halte.forEach((h, i) => {
          if (!steigVon.has(h.stop_id)) return;
          // Ohne Ausstieg zählt nur die Abfahrt, ohne Einstieg nur die Ankunft; am ersten und letzten Halt ebenso.
          let an = i === 0 || h.verbot === 2 ? null : (h.an ?? h.ab);
          let ab = i === halte.length - 1 || h.verbot === 1 ? null : (h.ab ?? h.an);
          const zeit = ab ?? an;
          if (zeit === null) return;
          const nachMitternacht = zeit >= TAG;
          if (nachMitternacht ? !gestern : !heute) return;
          if (nachMitternacht) {
            an = an === null ? null : Math.max(0, an - TAG);
            ab = ab === null ? null : ab - TAG;
          }
          fahrten.push({
            id: f.trip_id,
            linieNr: linieNr(f),
            zugnummer: f.zugnummer || null,
            steig: steigVon.get(h.stop_id) ?? null,
            an,
            ab,
            von: an === null ? null : (halte[0].name ?? null),
            nach: ab === null ? null : (halte[halte.length - 1].name ?? null),
            richtung: null,
          });
          const beginnt = i === 0;
          const endet = i === halte.length - 1;
          raender.push(f.block_id && beginnt !== endet ? { umlauf: f.block_id, endet, ort: steigVon.get(h.stop_id) ?? `#${h.stop_id}`, nachMitternacht } : null);
          // Jeder Halt einmal, mit der Fahrzeit von hier bis zur ersten Ankunft dort.
          const danach: string[] = [];
          const dauer: number[] = [];
          if (ab !== null) {
            const los = h.ab ?? h.an ?? 0;
            for (const x of halte.slice(i + 1)) {
              if (!x.name || eigene.has(x.name) || danach.includes(x.name)) continue;
              danach.push(x.name);
              if (x.bahnhof) bahnhofVon.set(x.name, (bahnhofVon.get(x.name) ?? new Set()).add(x.bahnhof));
              dauer.push((x.an ?? x.ab ?? los) - los);
            }
          }
          laeufe.push({ danach, dauer });
        });
      }
    }

    const { jeLauf, namen: richtungen } = grosseRichtungen(laeufe, (name) => {
      let n = linienzahl.get(name);
      if (n === undefined) {
        n = 0;
        for (const id of bahnhofVon.get(name) ?? []) n += (sqlLinienzahl.get(id) as { n: number }).n;
        linienzahl.set(name, n);
      }
      return n;
    });
    fahrten.forEach((f, i) => (f.richtung = jeLauf[i] < 0 ? null : jeLauf[i]));
    const reihe = fahrten.map((_, i) => i).sort((a, b) => (fahrten[a].ab ?? fahrten[a].an!) - (fahrten[b].ab ?? fahrten[b].an!) || a - b);
    const steige = [...new Set(fahrten.map((f) => f.steig ?? ''))].sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
    const geordnet = reihe.map((i) => fahrten[i]);
    return { name: [...eigene][0], datum, steige, linien, richtungen, fahrten: geordnet, wenden: wenden(geordnet, reihe.map((i) => raender[i])) };
  };
}
