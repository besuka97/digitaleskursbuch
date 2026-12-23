import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiFehler } from './api';
import type { Rand } from './komponenten/Fahrplantabelle';
import { bedienteZeilen, fuegeZusammen, nurZeilen, HOECHSTENS_TAGE, naechsterSchritt, ZeilenWeichenAb, type LaufendeTabelle, type Messung, type Seite, type Tagestabelle } from './laufend';
import type { Tabellenquelle } from './tabellenquelle';
import { tagPlus } from './zeit';

export interface LaufendZustand {
  /** null, bis der Starttag geladen ist; nach einem Sprung bleibt die bisherige Tabelle, bis der neue Starttag da ist. */
  tabelle: LaufendeTabelle | null;
  /** Fehler beim Laden des Starttags. */
  fehler: ApiFehler | null;
  /** Der Starttag wird geladen. */
  laedt: boolean;
  links: Rand;
  rechts: Rand;
  onLage: (m: Messung, tagLinks: string) => void;
  /** Tag am linken Rand des Ausschnitts; null vor der ersten Messung. */
  tagLinks: string | null;
  /** Zählt die Sprünge, deren Starttag geladen ist: Wechselt der Wert, schiebt die Tabelle zum Start. */
  sprung: number;
}

type SeitenZustand = 'frei' | 'laedt' | { fehler: string };
const BEIDE_FREI: Record<Seite, SeitenZustand> = { links: 'frei', rechts: 'frei' };

/**
 * Hält die Tage der fortlaufenden Ansicht: lädt den Starttag und, wenn die Tabelle ihre Lage meldet, an den Rändern
 * nach; ferne Tage fallen weg. `start` null: Die Ansicht ist nicht gewählt, nichts wird geladen.
 * `neu` wechselt bei jedem Sprung: So lädt auch ein Sprung zum selben Tag („Jetzt“, „Noch einmal versuchen“) neu.
 */
export function useLaufend(
  quelle: Tabellenquelle,
  start: string | null,
  neu: number,
  betrieb: boolean,
  feed: { von: string; bis: string } | null,
  springe: (datum: string) => void,
): LaufendZustand {
  const [tage, setzeTageZustand] = useState<Tagestabelle[]>([]);
  const [seiten, setzeSeitenZustand] = useState(BEIDE_FREI);
  const [fehler, setFehler] = useState<ApiFehler | null>(null);
  const [laedt, setLaedt] = useState(false);
  const [tagLinks, setTagLinks] = useState<string | null>(null);
  // Die Rückrufe der Tabelle und der Anfragen brauchen den Stand von jetzt, nicht den des letzten Zeichnens.
  const tageJetzt = useRef(tage);
  const seitenJetzt = useRef(seiten);
  const setTage = (neu: Tagestabelle[]) => {
    tageJetzt.current = neu;
    setzeTageZustand(neu);
  };
  const setSeite = (seite: Seite, zustand: SeitenZustand) => {
    seitenJetzt.current = { ...seitenJetzt.current, [seite]: zustand };
    setzeSeitenZustand(seitenJetzt.current);
  };
  /** Zählt die Ausgangspunkte: Antworten eines früheren werden verworfen. */
  const lauf = useRef(0);
  const abbruch = useRef(new AbortController());
  const startLaedt = useRef(false);
  const schluessel = useRef(quelle.schluessel);
  const ersatzStart = useRef<string | null>(null);
  const [neuanfang, setNeuanfang] = useState(0);
  /** Neuanfänge in Folge, ohne dass zwei Tage zusammenpassten. */
  const neuanfaenge = useRef(0);
  /** Zeilen (Index in der vollständigen Tabelle), die seit dem letzten Sprung zu sehen waren. */
  const gezeigteZeilen = useRef(new Set<number>());
  const umgebung = useRef({ quelle, betrieb, feed });
  umgebung.current = { quelle, betrieb, feed };
  const [sprung, setSprung] = useState(0);
  const tagLinksJetzt = useRef<string | null>(null);
  /** Wofür zuletzt geladen wurde: Ändert sich nur `betrieb`, ist das kein Sprung. */
  const zuletzt = useRef<{ schluessel: string; start: string | null; neu: number } | null>(null);

  useEffect(() => {
    const meiner = ++lauf.current;
    abbruch.current.abort();
    abbruch.current = new AbortController();
    seitenJetzt.current = BEIDE_FREI;
    setzeSeitenZustand(BEIDE_FREI);
    // Eine andere Tabelle: Die Tage der bisherigen gehören nicht mehr hierher. Nach einem Sprung bleiben sie stehen.
    if (schluessel.current !== quelle.schluessel) {
      schluessel.current = quelle.schluessel;
      setTage([]);
    }
    if (start === null) {
      startLaedt.current = false;
      setLaedt(false);
      setTage([]);
      setFehler(null);
      return;
    }
    // Betriebsfahrten an oder aus: dieselbe Stelle mit anderen Fahrten, kein Sprung.
    const z = zuletzt.current;
    if (z && z.schluessel === quelle.schluessel && z.start === start && z.neu === neu && tageJetzt.current.length > 0) ersatzStart.current ??= tagLinksJetzt.current;
    zuletzt.current = { schluessel: quelle.schluessel, start, neu };
    // Nach einem Neuanfang (siehe unten) beginnt das Laden am Tag, der zu sehen war.
    const ab = ersatzStart.current ?? start;
    const istSprung = ersatzStart.current === null;
    ersatzStart.current = null;
    // Welche Zeilen zu sehen sind, bleibt über das Nachladen hinweg; ein Sprung und ein Neuanfang beginnen neu.
    gezeigteZeilen.current = new Set();
    startLaedt.current = true;
    setLaedt(istSprung);
    quelle.tabelle(ab, betrieb, false, abbruch.current.signal, true).then(
      (tabelle) => {
        if (meiner !== lauf.current) return;
        startLaedt.current = false;
        setTage([{ datum: ab, tabelle }]);
        tagLinksJetzt.current = ab;
        setTagLinks(ab);
        if (istSprung) setSprung((n) => n + 1);
        setFehler(null);
        setLaedt(false);
      },
      (f) => {
        if (meiner !== lauf.current || !(f instanceof ApiFehler)) return;
        startLaedt.current = false;
        setFehler(f);
        setLaedt(false);
      },
    );
    return () => abbruch.current.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quelle, start, neu, betrieb, neuanfang]);

  const lade = useCallback((seite: Seite) => {
    const liste = tageJetzt.current;
    if (liste.length === 0) return;
    const meiner = lauf.current;
    const u = umgebung.current;
    const datum = seite === 'links' ? tagPlus(liste[0]!.datum, -1) : tagPlus(liste[liste.length - 1]!.datum, 1);
    setSeite(seite, 'laedt');
    u.quelle.tabelle(datum, u.betrieb, false, abbruch.current.signal, true).then(
      (tabelle) => {
        if (meiner !== lauf.current) return;
        const jetzt = tageJetzt.current;
        // Nur anfügen, wenn der Tag noch an die geladenen anschließt.
        if (seite === 'links' && jetzt[0] && tagPlus(jetzt[0].datum, -1) === datum) setTage([{ datum, tabelle }, ...jetzt]);
        else if (seite === 'rechts' && jetzt.length > 0 && tagPlus(jetzt[jetzt.length - 1]!.datum, 1) === datum) setTage([...jetzt, { datum, tabelle }]);
        setSeite(seite, 'frei');
      },
      (f) => {
        if (meiner !== lauf.current || !(f instanceof ApiFehler)) return;
        setSeite(seite, { fehler: f.meldung });
      },
    );
  }, []);

  const onLage = useCallback(
    (m: Messung, links: string) => {
      tagLinksJetzt.current = links;
      setTagLinks(links);
      const liste = tageJetzt.current;
      const { feed } = umgebung.current;
      if (startLaedt.current || liste.length === 0 || !feed) return;
      const schritt = naechsterSchritt(m, liste.length, {
        links: seitenJetzt.current.links === 'frei' && liste[0]!.datum > feed.von,
        rechts: seitenJetzt.current.rechts === 'frei' && liste[liste.length - 1]!.datum < feed.bis,
      }, seitenJetzt.current.rechts === 'laedt');
      if (schritt?.art === 'lade') lade(schritt.seite);
      else if (schritt?.art === 'verwirf') setTage(schritt.seite === 'links' ? liste.slice(1) : liste.slice(0, -1));
    },
    [lade],
  );

  // Jeder Tag kommt mit allen Zeilen der Vorlage; gezeigt werden die, an denen an einem geladenen Tag eine Fahrt
  // hält. Eine Zeile, die einmal zu sehen war, bleibt bis zum nächsten Sprung, damit die Tabelle beim Schieben
  // nicht in der Höhe springt.
  const { tabelle, passtNicht } = useMemo((): { tabelle: LaufendeTabelle | null; passtNicht: Tagestabelle | null } => {
    if (tage.length === 0) return { tabelle: null, passtNicht: null };
    let ganz: LaufendeTabelle;
    let passtNicht: Tagestabelle | null = null;
    try {
      ganz = fuegeZusammen(tage);
    } catch (f) {
      if (!(f instanceof ZeilenWeichenAb)) throw f;
      // Die Vorlage wurde zwischen zwei Anfragen geändert: Es bleibt der Tag am linken Rand.
      passtNicht = tage.find((t) => t.datum === tagLinks) ?? tage[0]!;
      ganz = fuegeZusammen([passtNicht]);
    }
    for (const i of bedienteZeilen(ganz)) gezeigteZeilen.current.add(i);
    // Ohne jede Fahrt bleiben alle Zeilen stehen, wie in der Tabelle eines einzelnen Tages.
    return { tabelle: gezeigteZeilen.current.size === 0 ? ganz : nurZeilen(ganz, gezeigteZeilen.current), passtNicht };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tage]);
  useEffect(() => {
    if (!passtNicht) {
      if (tage.length > 1) neuanfaenge.current = 0;
      return;
    }
    // Von diesem Tag aus neu laden. Passt es wiederholt nicht, bleibt es bei dem einen Tag, statt endlos zu laden.
    if (neuanfaenge.current++ < 2) {
      ersatzStart.current = passtNicht.datum;
      setNeuanfang((n) => n + 1);
    } else {
      setTage([passtNicht]);
      const meldung = { fehler: 'Die Tage ließen sich nicht zusammenfügen.' };
      seitenJetzt.current = { links: meldung, rechts: meldung };
      setzeSeitenZustand(seitenJetzt.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passtNicht]);

  const rand = (seite: Seite): Rand => {
    const zustand = seiten[seite];
    if (zustand === 'laedt') return { art: 'laedt' };
    if (zustand !== 'frei') return { art: 'fehler', meldung: zustand.fehler, nochmal: () => lade(seite) };
    if (tage.length === 0 || !feed) return null;
    const ziel = seite === 'links' ? tagPlus(tage[0]!.datum, -1) : tagPlus(tage[tage.length - 1]!.datum, 1);
    if (ziel < feed.von || ziel > feed.bis) return null;
    // Mehr Tage werden nicht geladen: weiter geht es per Sprung. Der Knopf steht, solange die Obergrenze erreicht ist,
    // unabhängig von der Lage – seine eigene Breite verschöbe sie sonst und ließe ihn flackern.
    if (tage.length >= HOECHSTENS_TAGE) return { art: 'sprung', datum: ziel, springe: () => springe(ziel) };
    return null;
  };

  return { tabelle, fehler, laedt, links: rand('links'), rechts: rand('rechts'), onLage, tagLinks, sprung };
}
