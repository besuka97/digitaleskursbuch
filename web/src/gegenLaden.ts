import { useEffect, useMemo, useRef, useState } from 'react';
import type { Tabelle } from '@kursbuch/shared';
import { ApiFehler } from './api';
import { fuegeZusammen, ZeilenWeichenAb, type LaufendeTabelle } from './laufend';
import type { Tabellenquelle } from './tabellenquelle';

export interface GegenTage {
  /** Die geladenen Tage der Gegenrichtung hintereinander; null, solange keiner da ist. */
  tabelle: LaufendeTabelle | null;
  /** Ein Tag ließ sich nicht laden; er fehlt im Bild, bis sich die Tage ändern. */
  fehler: string | null;
  /** Noch ist kein Tag da, und keiner schlug fehl. */
  offen: boolean;
}

/**
 * Gegenrichtung des fortlaufenden Bildfahrplans: lädt genau die Tage, die die gezeigte Richtung geladen hat
 * (`daten`, aufsteigend), und vergisst die übrigen. So zeigen beide Richtungen immer dieselben Tage; wo und wann
 * nachgeladen wird, entscheidet allein die gezeigte Richtung. `quelle` null oder `daten` leer: nichts wird geladen.
 */
export function useGegenTage(quelle: Tabellenquelle | null, daten: string[], betrieb: boolean): GegenTage {
  const [geladen, setGeladen] = useState<Map<string, Tabelle>>(new Map());
  const [fehler, setFehler] = useState<string | null>(null);
  /** Wofür die geladenen Tage gelten und welche Anfragen laufen oder fehlschlugen. */
  const stand = useRef({ fuer: '', unterwegs: new Set<string>(), fehlgeschlagen: new Set<string>(), tage: new Map<string, Tabelle>() });
  const fuer = quelle ? `${quelle.schluessel}|${betrieb}` : '';
  const datenText = daten.join(',');

  useEffect(() => {
    const s = stand.current;
    if (s.fuer !== fuer) stand.current = { fuer, unterwegs: new Set(), fehlgeschlagen: new Set(), tage: new Map() };
    const jetzt = stand.current;
    const gewollt = new Set(datenText ? datenText.split(',') : []);
    for (const d of [...jetzt.tage.keys()]) if (!gewollt.has(d)) jetzt.tage.delete(d);
    // Ein Tag, der fehlschlug, wird erst wieder versucht, wenn er aus den Tagen gefallen und zurückgekommen ist.
    for (const d of [...jetzt.fehlgeschlagen]) if (!gewollt.has(d)) jetzt.fehlgeschlagen.delete(d);
    setGeladen(new Map(jetzt.tage));
    if (jetzt.fehlgeschlagen.size === 0) setFehler(null);
    if (!quelle) return;
    for (const datum of gewollt) {
      if (jetzt.tage.has(datum) || jetzt.unterwegs.has(datum) || jetzt.fehlgeschlagen.has(datum)) continue;
      jetzt.unterwegs.add(datum);
      quelle.tabelle(datum, betrieb, false, undefined, true).then(
        (tabelle) => {
          jetzt.unterwegs.delete(datum);
          if (stand.current !== jetzt) return;
          jetzt.tage.set(datum, tabelle);
          setGeladen(new Map(jetzt.tage));
        },
        (f) => {
          jetzt.unterwegs.delete(datum);
          if (stand.current !== jetzt || !(f instanceof ApiFehler)) return;
          jetzt.fehlgeschlagen.add(datum);
          setFehler(f.meldung);
        },
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fuer, datenText]);

  return useMemo(() => {
    const gewollt = datenText ? datenText.split(',') : [];
    // Was noch von einer anderen Tabelle oder von verworfenen Tagen stammt, zählt nicht.
    const tage = stand.current.fuer === fuer ? gewollt.filter((d) => geladen.has(d)).map((datum) => ({ datum, tabelle: geladen.get(datum)! })) : [];
    let tabelle: LaufendeTabelle | null = null;
    let meldung = fehler;
    if (tage.length > 0) {
      try {
        tabelle = fuegeZusammen(tage);
      } catch (f) {
        if (!(f instanceof ZeilenWeichenAb)) throw f;
        meldung = 'Die Tage ließen sich nicht zusammenfügen.';
      }
    }
    return { tabelle, fehler: meldung, offen: quelle !== null && gewollt.length > 0 && tabelle === null && meldung === null };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geladen, fehler, fuer, datenText, quelle]);
}
