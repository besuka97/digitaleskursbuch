import { createHash } from 'node:crypto';
import { datumAusIndex, tagIndex, wochentag, zeitraumLaenge } from '../kalender/datum.js';
import { beschreibeTage, type TageKontext } from '../verkehrstage/beschreibung.js';
import type { RohSpalte } from './zusammenfassen.js';

export interface Zeitfenster {
  feedVon: string;
  feedBis: string;
  heute: string;
  feiertage: Set<string>;
}

/** Tage von heute bis Feed-Ende (Indizes ab Feed-Beginn). Liegt heute außerhalb des Feeds: der ganze Feed. */
export function fensterTage(z: Zeitfenster): number[] {
  const laenge = zeitraumLaenge(z.feedVon, z.feedBis);
  const heute = tagIndex(z.feedVon, z.heute);
  const start = heute >= 0 && heute < laenge ? heute : 0;
  const tage: number[] = [];
  for (let i = start; i < laenge; i++) tage.push(i);
  return tage;
}

/**
 * Mo–Fr und Sa ohne Feiertage; So = Sonntage und alle Feiertage.
 * Heiligabend und Silvester gelten als Samstag, außer sie fallen auf einen Sonntag.
 */
export function presetTage(art: 'mo-fr' | 'sa' | 'so', z: Zeitfenster): number[] {
  return fensterTage(z).filter((i) => tagesart(datumAusIndex(z.feedVon, i), z.feiertage) === art);
}

export function tagesart(datum: string, feiertage: Set<string>): 'mo-fr' | 'sa' | 'so' {
  const wt = wochentag(datum);
  if (wt === 6 || feiertage.has(datum)) return 'so';
  if (wt === 5 || datum.endsWith('-12-24') || datum.endsWith('-12-31')) return 'sa';
  return 'mo-fr';
}

/** Tage eines Datumsbereichs, auf den Feed beschnitten. */
export function bereichTage(von: string, bis: string, z: Zeitfenster): number[] {
  const laenge = zeitraumLaenge(z.feedVon, z.feedBis);
  const start = Math.max(0, tagIndex(z.feedVon, von));
  const ende = Math.min(laenge - 1, tagIndex(z.feedVon, bis));
  const tage: number[] = [];
  for (let i = start; i <= ende; i++) tage.push(i);
  return tage;
}

/** Fahrten, die an mindestens der Hälfte der Tage fahren. */
export function regelfahrten(spalten: RohSpalte[], tage: number[]): RohSpalte[] {
  if (tage.length === 0) return [];
  return spalten.filter((s) => {
    let n = 0;
    for (const i of tage) if (s.tage[i]) n++;
    return n * 2 >= tage.length;
  });
}

/** Ab diesem Anteil ausfallender oder zusätzlicher Fahrten weicht ein Tag deutlich vom Fahrplan seiner Tagesart ab. */
const ABWEICHUNG_AB = 0.25;

/** Ab so vielen Tagen eines Wochentags gilt „weicht meist ab“ als Wochentagsmuster (z. B. freitags anders), nicht als Abweichung. */
const MUSTER_AB = 4;

/**
 * Tage, deren Fahrplan deutlich von dem ihrer Tagesart abweicht (z. B. Fastnachtsdienstag, Brückentag).
 * Sie stehen nicht in der Tabelle ihrer Tagesart, sondern werden einzeln angeboten.
 * Kein einheitliches Bild, keine Abweichung: Weicht mehr als ein Drittel der Tage einer Art ab, zählt keiner;
 * ein Wochentag, der meist abweicht, wird an sich selbst gemessen.
 */
export function abweichendeTage(spalten: RohSpalte[], arten: number[][], feedVon: string): number[] {
  const wt = wochentag(feedVon);
  return abweichendJeArt(spalten, arten, (i) => (wt + i) % 7);
}

/**
 * Tage, deren Fahrtenbild es unter den übergebenen nur an diesem einen Tag gibt (z. B. ein Bautag).
 * Ein Tag ohne Fahrten zählt nicht, und eine Tagesart, in der mehr als ein Viertel der Tage einzeln wäre, auch nicht.
 */
export function einzeltage(spalten: RohSpalte[], arten: number[][]): number[] {
  const tage = arten.flat();
  if (tage.length === 0) return [];
  // Zwei Streuwerte je Tag statt einer Zeichenkette über alle Spalten
  const a = new Int32Array(tage.length);
  const b = new Int32Array(tage.length);
  for (let s = 0; s < spalten.length; s++) {
    const faehrt = spalten[s].tage;
    for (let t = 0; t < tage.length; t++) {
      if (!faehrt[tage[t]]) continue;
      a[t] = (Math.imul(a[t], 31) + s + 1) | 0;
      b[t] = (Math.imul(b[t], 1_000_003) ^ (s + 7)) | 0;
    }
  }
  const anzahl = new Map<string, number>();
  const bild = (t: number) => `${a[t]},${b[t]}`;
  for (let t = 0; t < tage.length; t++) anzahl.set(bild(t), (anzahl.get(bild(t)) ?? 0) + 1);
  const einzeln = new Set(tage.filter((_, t) => (a[t] !== 0 || b[t] !== 0) && anzahl.get(bild(t)) === 1));
  // Ist mehr als ein Viertel einer Tagesart einzeln, gibt es kein einheitliches Bild, von dem die Tage abwichen.
  return arten
    .flatMap((art) => {
      const hier = art.filter((i) => einzeln.has(i));
      return hier.length * 4 > art.length ? [] : hier;
    })
    .sort((x, y) => x - y);
}

/** Legt Tage mit gleichem Fahrtenbild zusammen (z. B. 24.12. und 31.12.); Reihenfolge nach dem ersten Tag. */
export function gleicheTage(spalten: RohSpalte[], tage: number[]): number[][] {
  const jeBild = new Map<string, number[]>();
  for (const i of tage) {
    let bild = '';
    for (let s = 0; s < spalten.length; s++) if (spalten[s].tage[i]) bild += `${s},`;
    const liste = jeBild.get(bild);
    if (liste) liste.push(i);
    else jeBild.set(bild, [i]);
  }
  return [...jeBild.values()];
}

function abweichendJeArt(spalten: RohSpalte[], arten: number[][], wochentagVon: (i: number) => number): number[] {
  /** Tage, die vom Regelfahrplan der übergebenen Tage deutlich abweichen. */
  const gegenRegel = (tage: number[]): number[] => {
    const regel = new Set(regelfahrten(spalten, tage));
    if (regel.size === 0) return [];
    const abweichend = tage.filter((i) => {
      let fehlt = regel.size;
      let zusaetzlich = 0;
      for (const s of spalten) {
        if (!s.tage[i]) continue;
        if (regel.has(s)) fehlt--;
        else zusaetzlich++;
      }
      return fehlt + zusaetzlich >= regel.size * ABWEICHUNG_AB;
    });
    return abweichend.length * 3 > tage.length ? [] : abweichend;
  };
  const alle: number[] = [];
  for (const tage of arten) {
    const abweichend = gegenRegel(tage);
    for (let w = 0; w < 7; w++) {
      const amTag = tage.filter((i) => wochentagVon(i) === w);
      const ab = abweichend.filter((i) => wochentagVon(i) === w);
      // Ein Wochentag mit eigenem Fahrplan wird an sich selbst gemessen.
      if (amTag.length >= MUSTER_AB && ab.length * 2 >= amTag.length) alle.push(...gegenRegel(amTag));
      else alle.push(...ab);
    }
  }
  return alle.sort((a, b) => a - b);
}

/**
 * Tage mit eigenem Fahrplan innerhalb einer Tagesart (z. B. 24.12. unter Mo–Fr).
 * Regelfahrten fahren an mindestens der Hälfte der gewählten Tage; ein Tag, an dem
 * weniger als die Hälfte der Regelfahrten fährt, ist ein Sondertag.
 */
export function sondertage(spalten: RohSpalte[], gewaehlt: number[]): number[] {
  const regel = regelfahrten(spalten, gewaehlt);
  if (regel.length === 0) return [];
  return gewaehlt.filter((i) => {
    let n = 0;
    for (const s of regel) if (s.tage[i]) n++;
    return n * 2 < regel.length;
  });
}

export interface TagesgruppeIntern {
  id: string;
  tage: number[];
  text: string;
}

/**
 * Tage mit gleichem Fahrtenbild bilden eine Gruppe; größte zuerst. Tage ohne Fahrt bilden keine.
 * Gruppiert wird über den ganzen Feed, gezeigt werden nur die Tage im Fenster. Die Kennung
 * hängt an allen Tagen der Gruppe, damit ein geteilter Link gilt, auch wenn Tage vergangen sind.
 */
export function tagesgruppen(spalten: RohSpalte[], fenster: number[], k: TageKontext): TagesgruppeIntern[] {
  const jeSignatur = new Map<string, number[]>();
  for (let tag = 0; tag < k.tageImFeed; tag++) {
    const hash = createHash('sha1');
    let faehrt = false;
    for (let s = 0; s < spalten.length; s++) {
      if (spalten[s].tage[tag]) {
        hash.update(`${s},`);
        faehrt = true;
      }
    }
    if (!faehrt) continue;
    const signatur = hash.digest('base64');
    const liste = jeSignatur.get(signatur);
    if (liste) liste.push(tag);
    else jeSignatur.set(signatur, [tag]);
  }
  const imFenster = new Set(fenster);
  return [...jeSignatur.values()]
    .map((alle) => ({ alle, tage: alle.filter((t) => imFenster.has(t)) }))
    .filter((g) => g.tage.length > 0)
    .sort((a, b) => b.tage.length - a.tage.length || a.tage[0] - b.tage[0])
    .map(({ alle, tage }) => ({
      id: createHash('sha1').update(alle.map((i) => datumAusIndex(k.feedVon, i)).join(',')).digest('hex').slice(0, 8),
      tage,
      text: beschreibeTage(tage, fenster, k),
    }));
}
