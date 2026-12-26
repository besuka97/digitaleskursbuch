import type { Tabelle, TabellenLinie, TabellenSpalte } from '@kursbuch/shared';
import { tagPlus } from './zeit';

/** Fortlaufende Ansicht aus der Adresse: `ab` ist das Sprungziel, null heißt „heute, jetzt“. */
export interface Laufend {
  ab: string | null;
  /** Uhrzeit am Zieltag in Sekunden (über 24 Uhr für Fahrten nach Mitternacht); null: die erste Fahrt des Tages. */
  zeit: number | null;
}

function istDatum(text: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === text;
}

/**
 * Liest den Adress-Parameter `tage`: `laufend`, `laufend:JJJJ-MM-TT` oder mit Uhrzeit `laufend:JJJJ-MM-TTTHH:MM`;
 * alles andere ist keine fortlaufende Ansicht.
 */
export function parseLaufend(tage: string): Laufend | null {
  if (tage === 'laufend') return { ab: null, zeit: null };
  if (!tage.startsWith('laufend:')) return null;
  const [ab, uhr, ...rest] = tage.slice('laufend:'.length).split('T');
  if (!istDatum(ab!) || rest.length > 0) return null;
  if (uhr === undefined) return { ab: ab!, zeit: null };
  const m = /^(\d{1,2}):(\d{2})$/.exec(uhr);
  if (!m || Number(m[1]) >= 48 || Number(m[2]) >= 60) return null;
  return { ab: ab!, zeit: Number(m[1]) * 3600 + Number(m[2]) * 60 };
}

export function formatLaufend(ab: string | null, zeit: number | null = null): string {
  if (ab === null) return 'laufend';
  if (zeit === null) return `laufend:${ab}`;
  const minuten = Math.floor(zeit / 60);
  return `laufend:${ab}T${String(Math.floor(minuten / 60)).padStart(2, '0')}:${String(minuten % 60).padStart(2, '0')}`;
}

/** Der Tag, an dem die Ansicht beginnt, auf den Fahrplanzeitraum begrenzt. */
export function startTag(l: Laufend, heute: string, feed: { von: string; bis: string }): string {
  const tag = l.ab ?? heute;
  return tag < feed.von ? feed.von : tag > feed.bis ? feed.bis : tag;
}

export interface Tagestabelle {
  datum: string;
  tabelle: Tabelle;
}

export interface LaufendeSpalte extends TabellenSpalte {
  /** Der Tag, in dessen Block die Spalte steht. */
  datum: string;
  /**
   * Die Fahrt gehört zum Tag danach (dieses Datum) und steht nur wegen der Reihenfolge noch im Block davor: Sie
   * fährt kurz nach Mitternacht, vor einer Fahrt des Vortags, die noch unterwegs ist. Ihre Zeiten zählen ab 24 Uhr.
   */
  folgetag?: string;
  /** Platzhalter eines Tages ohne Fahrt; alle Zellen null. */
  leer?: true;
}

export interface LaufendeTabelle extends Tabelle {
  spalten: LaufendeSpalte[];
}

/** Ein Tag hat andere Zeilen als die übrigen: Die Vorlage wurde zwischen zwei Anfragen geändert. */
export class ZeilenWeichenAb extends Error {}

const BUCHSTABEN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** A … Z, AA … – dieselbe Folge, in der der Server Hinweiszeichen vergibt. */
function hinweisZeichen(nr: number): string {
  let text = '';
  for (let n = nr; n >= 0; n = Math.floor(n / 26) - 1) text = BUCHSTABEN[n % 26] + text;
  return text;
}

const TAG = 86_400;

/** So viele Spalten vor der Tagesgrenze werden höchstens angesehen. */
const GRENZBEREICH = 40;
/** Nur Fahrten, die so früh am neuen Tag beginnen, können vor eine des Vortags gehören. */
const FRUEH = 4 * 3600;

/**
 * Jeder Tag ist für sich sortiert. An der Grenze stimmt das nicht immer: Eine Fahrt kurz nach Mitternacht gehört vor
 * eine des Vortags, die um diese Zeit noch unterwegs ist. Solche Spalten wandern aus `block` (dem neuen Tag) an ihre
 * Stelle im Block davor – vor die erste Spalte von rechts, vor der sie an den gemeinsamen Zeilen mehrheitlich früher
 * sind, und nie über eine hinweg, nach der sie fahren. Ihre Zeiten zählen dort ab 24 Uhr.
 */
function ordneUeberGrenze(spalten: LaufendeSpalte[], davor: { datum: string; erste: number }, block: LaufendeSpalte[], datum: string): void {
  for (let nr = 0; nr < block.length && block.length > 1; nr++) {
    const s = block[nr]!;
    const beginn = s.zellen.find((z): z is number => typeof z === 'number');
    if (beginn === undefined || beginn >= FRUEH) continue;
    let ziel = -1;
    for (let i = spalten.length - 1; i >= Math.max(davor.erste, spalten.length - GRENZBEREICH); i--) {
      let vor = 0;
      let nach = 0;
      spalten[i]!.zellen.forEach((z, zi) => {
        const eigene = s.zellen[zi];
        if (typeof z !== 'number' || typeof eigene !== 'number') return;
        if (eigene + TAG < z) vor++;
        else if (eigene + TAG > z) nach++;
      });
      if (vor > nach) ziel = i;
      else if (nach > 0) break;
    }
    if (ziel < 0) continue;
    spalten.splice(ziel, 0, {
      ...s,
      datum: davor.datum,
      folgetag: datum,
      zellen: s.zellen.map((z) => (typeof z === 'number' ? z + TAG : z)),
      ...(s.zellenGegenzeit ? { zellenGegenzeit: s.zellenGegenzeit.map((z) => (z === null ? null : z + TAG)) } : {}),
      ...(s.zellenRand ? { zellenRand: s.zellenRand.map((z) => (z === null ? null : z + TAG)) } : {}),
      ...(s.leisten ? { leisten: s.leisten.map((a) => a && { ...a, zellen: a.zellen.map((z) => (typeof z === 'number' ? z + TAG : z)) }) } : {}),
    });
    block.splice(nr--, 1);
  }
}

const linienSchluessel = (l: TabellenLinie) => `${l.name}|${l.verkehrsmittel}|${l.unternehmen}`;

/**
 * Hängt die Tabellen einzelner Tage hintereinander. `tage` aufsteigend, mindestens einer. Linien und Hinweise der Tage
 * werden vereinigt und die Verweise der Spalten umgeschrieben; alles Übrige stammt vom ersten Tag.
 */
export function fuegeZusammen(tage: Tagestabelle[]): LaufendeTabelle {
  const erste = tage[0]!.tabelle;
  const zeilen = erste.zeilen.length;
  if (tage.some((t) => t.tabelle.zeilen.length !== zeilen)) throw new ZeilenWeichenAb();
  // Auch die Anschlussleisten müssen an jedem Tag dieselben sein: Ihre Zeilen stehen zwischen denen der Tabelle.
  const leistenForm = (t: Tabelle) => (t.leisten ?? []).map((l) => `${l.zeile}${l.richtung}${l.zeilen.length}`).join('|');
  if (tage.some((t) => leistenForm(t.tabelle) !== leistenForm(erste))) throw new ZeilenWeichenAb();

  const linien: TabellenLinie[] = [];
  const linieNr = new Map<string, number>();
  const nrFuer = (l: TabellenLinie): number => {
    const k = linienSchluessel(l);
    let nr = linieNr.get(k);
    // Fährt die Linie an einem Tag nur als Anschluss, an einem anderen in der Tabelle, gilt sie als Linie der Tabelle.
    if (nr !== undefined && linien[nr]!.nurAnschluss && !l.nurAnschluss) linien[nr] = l;
    if (nr === undefined) {
      nr = linien.length;
      linien.push(l);
      linieNr.set(k, nr);
    }
    return nr;
  };

  // Ein Hinweis ohne Zeichen gilt für alle Fahrten seines Tages. Für alle Fahrten der Ansicht gilt er nur, wenn
  // jeder Tag mit Fahrten ihn so nennt; sonst bekommt er ein Zeichen und hängt an den Fahrten seiner Tage.
  const mitFahrten = tage.filter((t) => t.tabelle.spalten.length > 0);
  const fuerAlleTage = (text: string) => mitFahrten.every((t) => t.tabelle.hinweise.some((h) => h.zeichen === null && h.text === text));
  const ohneZeichen: string[] = [];
  const zeichenVonText = new Map<string, string>();
  const zeichenFuer = (text: string): string => {
    let z = zeichenVonText.get(text);
    if (z === undefined) {
      z = hinweisZeichen(zeichenVonText.size);
      zeichenVonText.set(text, z);
    }
    return z;
  };

  const spalten: LaufendeSpalte[] = [];
  /** Der Block des Tages zuvor: sein Datum und seine erste Spalte; null nach einem Tag ohne Fahrt. */
  let davor: { datum: string; erste: number } | null = null;
  for (const { datum, tabelle } of tage) {
    if (tabelle.spalten.length === 0) {
      spalten.push({
        linie: '', linieNr: 0, zugnummer: null, von: null, nach: null, durchVon: null, durchNach: null, fussnote: null, hinweis: null,
        zellen: Array.from({ length: zeilen }, () => null), fahrten: [], datum, leer: true,
      });
      davor = null;
      continue;
    }
    const text = new Map(tabelle.hinweise.filter((h) => h.zeichen !== null).map((h) => [h.zeichen!, h.text]));
    const neu = (zeichen: string | null): string | null => {
      const t = zeichen === null ? undefined : text.get(zeichen);
      return t === undefined ? null : zeichenFuer(t);
    };
    // Hinweise für alle Fahrten dieses Tages, die nicht an jedem Tag gelten.
    let nurHier: string | null = null;
    for (const h of tabelle.hinweise) {
      if (h.zeichen !== null) continue;
      if (fuerAlleTage(h.text)) {
        if (!ohneZeichen.includes(h.text)) ohneZeichen.push(h.text);
      } else nurHier ??= zeichenFuer(h.text);
    }
    const block: LaufendeSpalte[] = tabelle.spalten.map((s) => ({
      ...s,
      datum,
      linieNr: nrFuer(tabelle.linien[s.linieNr]!),
      fussnote: null,
      hinweis: neu(s.hinweis) ?? nurHier,
      ...(s.zellenHinweise ? { zellenHinweise: s.zellenHinweise.map(neu) } : {}),
      ...(s.leisten ? { leisten: s.leisten.map((a) => a && { ...a, linieNr: nrFuer(tabelle.linien[a.linieNr]!) }) } : {}),
      ...(s.zellenLinie ? { zellenLinie: s.zellenLinie.map((nr) => (nr === null ? null : nrFuer(tabelle.linien[nr]!))) } : {}),
    }));
    if (davor && tagPlus(davor.datum, 1) === datum) ordneUeberGrenze(spalten, davor, block, datum);
    davor = { datum, erste: spalten.length };
    spalten.push(...block);
  }
  if (linien.length === 0) linien.push(...erste.linien);

  return {
    ...erste,
    linien,
    spalten,
    hinweise: [...ohneZeichen.map((text) => ({ zeichen: null, text })), ...[...zeichenVonText].map(([text, zeichen]) => ({ zeichen, text }))],
    fussnoten: [],
    sondertage: [],
  };
}

/**
 * Zeilen (als Index), an denen eine Fahrt der Tabelle hält. Mit `rand` zählen auch Zeilen, in denen nur eine
 * Randzeit stünde (`zellenRand`): Ob sie zu sehen sind, entscheidet erst die Tabellenseite.
 */
export function bedienteZeilen(tabelle: Tabelle, rand = true): Set<number> {
  const bedient = new Set<number>();
  for (const s of tabelle.spalten) {
    s.zellen.forEach((z, i) => (typeof z === 'number' || z === 'h') && bedient.add(i));
    if (rand) s.zellenRand?.forEach((z, i) => z !== null && bedient.add(i));
  }
  return bedient;
}

/**
 * Nimmt die Zeilen heraus, die nicht in `behalten` stehen – in der fortlaufenden Ansicht die, an denen an keinem
 * geladenen Tag eine Fahrt hält. Die Trennlinie einer entfernten Zeile wandert zur letzten sichtbaren davor.
 */
export function nurZeilen<T extends Tabelle>(tabelle: T, behalten: Set<number>): T {
  if (tabelle.zeilen.every((_, i) => behalten.has(i))) return tabelle;
  const zeilen: Tabelle['zeilen'] = [];
  tabelle.zeilen.forEach((z, i) => {
    if (behalten.has(i)) zeilen.push(z);
    else if (z.trennlinie && zeilen.length > 0) zeilen[zeilen.length - 1] = { ...zeilen[zeilen.length - 1]!, trennlinie: true };
  });
  const nur = <Z>(liste: Z[]): Z[] => liste.filter((_, i) => behalten.has(i));
  // Eine Anschlussleiste bleibt an ihrer Bezugsstation; ohne deren Zeile fällt sie weg.
  const bleibt = (tabelle.leisten ?? []).map((l) => behalten.has(l.zeile));
  const leisten = (tabelle.leisten ?? []).filter((_, i) => bleibt[i]).map((l) => ({ ...l, zeile: tabelle.zeilen.slice(0, l.zeile).filter((_, i) => behalten.has(i)).length }));
  const spalten = tabelle.spalten.map((s) => ({
    ...s,
    zellen: nur(s.zellen),
    ...(s.zellenHinweise ? { zellenHinweise: nur(s.zellenHinweise) } : {}),
    ...(s.zellenSteige ? { zellenSteige: nur(s.zellenSteige) } : {}),
    ...(s.zellenGegenzeit ? { zellenGegenzeit: nur(s.zellenGegenzeit) } : {}),
    ...(s.zellenRand ? { zellenRand: nur(s.zellenRand) } : {}),
    ...(s.zellenFluegel ? { zellenFluegel: nur(s.zellenFluegel) } : {}),
    ...(s.zellenLinie ? { zellenLinie: nur(s.zellenLinie) } : {}),
    ...(s.leisten ? { leisten: leisten.length > 0 ? s.leisten.filter((_, i) => bleibt[i]) : undefined } : {}),
  }));
  return { ...tabelle, zeilen, spalten, ...(tabelle.leisten ? { leisten: leisten.length > 0 ? leisten : undefined } : {}) };
}


/**
 * Je Zelle einer Spalte: Gehört sie schon zum Folgetag? Eine Zeit ab 24 Uhr ja, eine davor nein; eine Zelle ohne
 * Zeit zählt wie die letzte Zeit über ihr. Zwischen Zellen verschiedener Tage verläuft die Datumsgrenze.
 */
export function folgetagZellen(spalte: TabellenSpalte): boolean[] {
  let folgetag = false;
  return spalte.zellen.map((z) => {
    if (typeof z === 'number') folgetag = z >= TAG;
    return folgetag;
  });
}

/**
 * Je Zelle die Nummer ihres Tages: der ihrer Spalte (`tagNr`) oder, nach Mitternacht, der danach. Fest steht das
 * nur für Zellen mit einer Zeit; alle anderen (kein Halt, Durchfahrt, vor dem ersten oder nach dem letzten Halt)
 * richten sich nach der Datumsgrenze. Die beginnt je Tag oben am rechten Rand seiner Spalten und bleibt von Zeile
 * zu Zeile, wo sie ist: Nach links rückt sie, wenn dort eine Zeit nach Mitternacht steht, nach rechts nur, wenn
 * rechts von ihr eine Zeit vor Mitternacht steht. Unter einer Fahrt, die nach Mitternacht endet, springt sie also
 * nicht zurück.
 */
export function zellenTage(spalten: TabellenSpalte[], tagNr: number[]): number[][] {
  const raster: number[][] = spalten.map((s) => new Array<number>(s.zellen.length));
  for (let von = 0; von < spalten.length; ) {
    let bis = von + 1;
    while (bis < spalten.length && tagNr[bis] === tagNr[von]) bis++;
    const tag = tagNr[von]!;
    const fest = spalten.slice(von, bis).map((s) => {
      const folgetag = folgetagZellen(s);
      return s.zellen.map((z, zi) => (typeof z === 'number' ? folgetag[zi]! : null));
    });
    // Die Grenze liegt vor dieser Spalte des Tages; links von ihr der Tag selbst, ab ihr der Folgetag.
    let grenze = bis - von;
    for (let zi = 0; zi < (fest[0]?.length ?? 0); zi++) {
      let letzteDavor = -1;
      let ersteDanach = bis - von;
      fest.forEach((spalte, i) => {
        if (spalte[zi] === false) letzteDavor = i;
        else if (spalte[zi] === true && i < ersteDanach) ersteDanach = i;
      });
      const eindeutig = letzteDavor < ersteDanach;
      if (eindeutig) grenze = Math.min(Math.max(grenze, letzteDavor + 1), ersteDanach);
      // Überholen sich Fahrten um Mitternacht, gibt es keine eine Grenze: Dann zählt eine Zelle ohne Zeit wie die
      // letzte Zeit links von ihr.
      let links: boolean | null = null;
      fest.forEach((spalte, i) => {
        const wert = spalte[zi] ?? (eindeutig ? i >= grenze : (links ?? i >= grenze));
        if (spalte[zi] !== null) links = spalte[zi]!;
        raster[von + i]![zi] = tag + (wert ? 1 : 0);
      });
    }
    von = bis;
  }
  return raster;
}

/** Lage in Pixeln: Abstand des Ausschnitts zum linken und rechten Tabellenrand, Fensterbreite, Breite des ersten und letzten geladenen Tages. */
export interface Messung {
  links: number;
  rechts: number;
  breite: number;
  ersterTag: number;
  letzterTag: number;
}

export type Seite = 'links' | 'rechts';
export type Schritt = { art: 'lade'; seite: Seite } | { art: 'verwirf'; seite: Seite } | null;

/** Mehr Tage sind nie geladen. Bei dünnem Fahrplan passen so viele in die Nähe des Ausschnitts, dass keiner von selbst wegfällt. */
export const HOECHSTENS_TAGE = 31;

/** Der Rand ist so nah, dass dort der nächste Tag gebraucht wird. */
export function nah(m: Messung, seite: Seite): boolean {
  return m[seite] <= 2 * m.breite;
}

/**
 * Was als Nächstes zu tun ist. `offen`: Seiten, an denen es noch Tage gibt und weder eine Anfrage läuft noch eine
 * fehlschlug. Erst fällt ein Tag weg, der ganz mehr als drei Fensterbreiten neben dem Ausschnitt liegt, dann wird
 * am näheren der nahen Ränder geladen, bei Gleichstand rechts. `rechtsLaedt`: rechts läuft gerade eine Anfrage.
 */
export function naechsterSchritt(m: Messung, anzahl: number, offen: { links: boolean; rechts: boolean }, rechtsLaedt = false): Schritt {
  if (anzahl > 1) {
    if (m.links > m.ersterTag + 3 * m.breite) return { art: 'verwirf', seite: 'links' };
    if (m.rechts > m.letzterTag + 3 * m.breite) return { art: 'verwirf', seite: 'rechts' };
  }
  if (anzahl >= HOECHSTENS_TAGE) {
    // Dünner Fahrplan: So viele Tage passen in drei Fensterbreiten, dass keiner von selbst wegfällt. Kommt der Ausschnitt
    // einem Rand bis auf eine halbe Fensterbreite nahe, fällt gegenüber ein Tag weg, der danach noch mindestens ebenso
    // weit außerhalb läge – so kann der andere Rand nicht gleich wieder dasselbe verlangen.
    for (const seite of ['links', 'rechts'] as const) {
      const gegen = seite === 'links' ? 'rechts' : 'links';
      const aeusserer = gegen === 'links' ? m.ersterTag : m.letzterTag;
      if (offen[seite] && m[seite] <= m.breite / 2 && m[gegen] - aeusserer > m.breite / 2) return { art: 'verwirf', seite: gegen };
    }
    return null;
  }
  // Solange die Tabelle schmaler ist als das Fenster (Tage ohne Fahrt), lässt sie sich nicht verschieben: Ein Tag,
  // der links dazukäme, schöbe den Starttag vom linken Rand weg. Dann wird nur rechts geladen, bis sie breit genug ist.
  if (m.links + m.rechts <= 0 && (offen.rechts || rechtsLaedt)) return offen.rechts ? { art: 'lade', seite: 'rechts' } : null;
  const seiten = (['rechts', 'links'] as const).filter((s) => offen[s] && nah(m, s)).sort((a, b) => m[a] - m[b]);
  return seiten.length > 0 ? { art: 'lade', seite: seiten[0]! } : null;
}
