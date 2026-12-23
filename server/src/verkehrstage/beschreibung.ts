import { TrafficPatternAnalyzer } from './TrafficPatternAnalyzer.js';

export interface TageKontext {
  feedVon: string;
  /** Anzahl Tage des Feed-Zeitraums. */
  tageImFeed: number;
  feiertage: Set<string>;
  /** Schulferientage als Index ab Feed-Beginn; fehlt oder leer, wenn keine hinterlegt sind. */
  schulferien?: Set<number>;
}

function utc(iso: string): Date {
  return new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))));
}

// Ein Analyzer je Tagesauswahl (die Auswahl-Arrays werden vom Aufrufer wiederverwendet).
const analyzerCache = new WeakMap<number[], { kontext: TageKontext; analyzer: TrafficPatternAnalyzer }>();

function analyzerFuer(tage: number[], k: TageKontext): TrafficPatternAnalyzer {
  const vorhanden = analyzerCache.get(tage);
  if (vorhanden && vorhanden.kontext === k) return vorhanden.analyzer;
  const analyzer = new TrafficPatternAnalyzer(utc(k.feedVon), k.tageImFeed, [...k.feiertage].map(utc), tage);
  analyzerCache.set(tage, { kontext: k, analyzer });
  return analyzer;
}

/** So viele Ferien- und Schultage muss eine Auswahl mindestens enthalten, damit „Schulferien“ als Muster gilt. */
const MINDEST_TAGE = 3;

// Auswahl geteilt in Ferien- und Schultage; je Auswahl einmal, damit die Analyzer wiederverwendet werden.
const teilungCache = new WeakMap<number[], { kontext: TageKontext; ferien: number[]; schule: number[] }>();
function teilung(tage: number[], k: TageKontext): { ferien: number[]; schule: number[] } | null {
  if (!k.schulferien || k.schulferien.size === 0) return null;
  let t = teilungCache.get(tage);
  if (!t || t.kontext !== k) {
    t = { kontext: k, ferien: tage.filter((i) => k.schulferien!.has(i)), schule: tage.filter((i) => !k.schulferien!.has(i)) };
    teilungCache.set(tage, t);
  }
  return t.ferien.length >= MINDEST_TAGE && t.schule.length >= MINDEST_TAGE ? t : null;
}

/** Bis zu so vielen fehlenden Tagen nennt die Fußnote die Tage selbst statt eines Musters. */
const EINZELN_NENNEN = 3;

/** Tag `index` ab Feed-Beginn als „24.12.“. */
function kurzesDatum(feedVon: string, index: number): string {
  const d = new Date(utc(feedVon).getTime() + index * 86_400_000);
  return `${d.getUTCDate()}.${d.getUTCMonth() + 1}.`;
}

function relativOhneFerien(tage: Uint8Array, gewaehlt: number[], k: TageKontext): string {
  const projiziert = new Array<number>(gewaehlt.length);
  let alle = true;
  for (let i = 0; i < gewaehlt.length; i++) {
    projiziert[i] = tage[gewaehlt[i]] ? 1 : 0;
    if (!projiziert[i]) alle = false;
  }
  if (alle) return '';
  // Fehlen nur einzelne der gewählten Tage, sind sie die kürzeste und klarste Angabe. Sonst hieße eine Fahrt in der
  // Samstagstabelle „Sa“, bloß weil sie am 24.12. und 31.12. nicht fährt, die zur Tagesart Samstag zählen.
  const fehlend = gewaehlt.filter((_, i) => !projiziert[i]);
  if (fehlend.length <= EINZELN_NENNEN && fehlend.length < gewaehlt.length - fehlend.length) {
    return `nicht ${fehlend.map((i) => kurzesDatum(k.feedVon, i)).join(', ')}`;
  }
  const text = analyzerFuer(gewaehlt, k).generateDescription(projiziert).text;
  if (text === 'täglich') return '';
  return text.startsWith('täglich; ') ? text.slice('täglich; '.length) : text;
}

/**
 * Text für die Verkehrstage einer Spalte relativ zu den gewählten Tagen
 * (Indizes ab Feed-Beginn, aufsteigend). Leer, wenn sie an allen gewählten Tagen fährt.
 * Fährt sie nur außerhalb oder nur innerhalb der Schulferien, wird das benannt und der
 * Rest relativ zu den Schul- bzw. Ferientagen beschrieben.
 */
export function beschreibeRelativ(tage: Uint8Array, gewaehlt: number[], k: TageKontext): string {
  if (gewaehlt.length === 0) return '';
  const t = teilung(gewaehlt, k);
  if (t) {
    const inFerien = t.ferien.some((i) => tage[i]);
    const anSchultagen = t.schule.some((i) => tage[i]);
    if (inFerien !== anSchultagen) {
      const rest = relativOhneFerien(tage, inFerien ? t.ferien : t.schule, k);
      const ferienText = inFerien ? 'nur in den Schulferien' : 'nicht in den Schulferien';
      // Nennt der Rest schon einzelne Tage („nur 21.12.“), sagt der Ferienzusatz nichts mehr.
      if (rest.startsWith('nur ')) return rest;
      return rest ? `${rest}; ${ferienText}` : ferienText;
    }
    // In den Ferien täglich, an Schultagen nur teilweise: Schultage beschreiben, Ferien als Zusatz.
    if (t.ferien.every((i) => tage[i]) && !t.schule.every((i) => tage[i])) {
      return `${relativOhneFerien(tage, t.schule, k)}; auch in den Schulferien`;
    }
  }
  return relativOhneFerien(tage, gewaehlt, k);
}

/** Text für eine Tagesmenge an sich, relativ zum Zeitraum `fenster` (z. B. "Mo-Fr"). */
export function beschreibeTage(tageIndizes: number[], fenster: number[], k: TageKontext): string {
  if (fenster.length === 0) return '';
  const menge = new Set(tageIndizes);
  const t = teilung(fenster, k);
  if (t) {
    const inFerien = t.ferien.some((i) => menge.has(i));
    const anSchultagen = t.schule.some((i) => menge.has(i));
    if (inFerien !== anSchultagen) {
      const teil = inFerien ? t.ferien : t.schule;
      const text = analyzerFuer(teil, k).generateDescription(teil.map((i) => (menge.has(i) ? 1 : 0))).text;
      const ferienText = inFerien ? 'nur in den Schulferien' : 'nicht in den Schulferien';
      return text === 'täglich' ? ferienText : `${text.startsWith('täglich; ') ? text.slice('täglich; '.length) : text}; ${ferienText}`;
    }
  }
  return analyzerFuer(fenster, k).generateDescription(fenster.map((i) => (menge.has(i) ? 1 : 0))).text;
}
