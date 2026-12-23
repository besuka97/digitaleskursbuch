import { useEffect, useRef, useState } from 'react';
import type { Tabelle, Tagesart } from '@kursbuch/shared';
import { ApiFehler } from '../api';
import { Fahrplantabelle } from '../komponenten/Fahrplantabelle';
import { rechneTabelle } from './editorApi';
import type { Roh } from './modell';
import stil from './Editor.module.css';

const TAGESART_NAME: Record<Tagesart, string> = {
  'mo-fr': 'Montag bis Freitag',
  'mo-fr-schule': 'Montag bis Freitag (Schule)',
  'mo-fr-ferien': 'Montag bis Freitag (Ferien)',
  sa: 'Samstag',
  so: 'Sonn- und Feiertag',
};

/** Wartezeit nach der letzten Änderung, bevor neu gerechnet wird. */
const VERZOEGERUNG = 400;
/** Wartezeit vor dem zweiten Versuch, wenn der Server gerade zu viele Rechnungen hat. */
const NACHFASSEN = 2000;

interface Props {
  vorlage: Roh;
  /** Haltzeilen, die der Fahrplan kennt; daraus ergibt sich, wie viele Zeilen ohne Fahrten sind. */
  bekannteZeilen: number | null;
  /** Halte der Vorlage; unter zwei gibt es nichts zu rechnen. */
  halte: number;
}

/** Die gerechnete Tabelle zur Vorlage; folgt jeder Änderung mit kurzer Verzögerung. */
export function Vorschau({ vorlage, bekannteZeilen, halte }: Props) {
  const [tage, setTage] = useState<Tagesart>('mo-fr');
  const [tabelle, setTabelle] = useState<Tabelle | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [rechnet, setRechnet] = useState(false);
  /** Zählt die Anfragen: Nur die Antwort auf die jüngste zählt, auch wenn eine ältere später eintrifft. */
  const laufend = useRef(0);
  const zuWenig = halte < 2;

  useEffect(() => {
    if (zuWenig) {
      laufend.current++;
      setRechnet(false);
      return;
    }
    setRechnet(true);
    const abbruch = new AbortController();
    let nachfassen: ReturnType<typeof setTimeout> | undefined;
    const rechne = (ersterVersuch: boolean) => {
      const nummer = ++laufend.current;
      rechneTabelle(vorlage, tage, {}, abbruch.signal).then(
        (neu) => {
          if (nummer !== laufend.current) return;
          setTabelle(neu);
          setFehler(null);
          setRechnet(false);
        },
        (f) => {
          // Abgebrochen heißt: Eine neuere Änderung ist unterwegs, die bisherige Tabelle bleibt als veraltet stehen.
          if (abbruch.signal.aborted || nummer !== laufend.current) return;
          // Die Reihe des Servers war voll: einmal von selbst nachfassen.
          if (ersterVersuch && f instanceof ApiFehler && f.status === 429) {
            nachfassen = setTimeout(() => rechne(false), NACHFASSEN);
            return;
          }
          setFehler(f instanceof ApiFehler ? f.meldung : 'Die Vorschau konnte nicht gerechnet werden.');
          setRechnet(false);
        },
      );
    };
    const wecker = setTimeout(() => rechne(true), VERZOEGERUNG);
    return () => {
      clearTimeout(wecker);
      clearTimeout(nachfassen);
      abbruch.abort();
    };
  }, [vorlage, tage, zuWenig]);

  const arten = tabelle?.tage.tagesarten ?? (['mo-fr', 'sa', 'so'] as Tagesart[]);
  // Der Server zeigt statt „Mo–Fr“ gegebenenfalls Schul- oder Ferientage: Die Auswahl folgt dem.
  const gezeigt = tabelle && arten.includes(tabelle.tage.auswahl as Tagesart) ? (tabelle.tage.auswahl as Tagesart) : tage;
  const ohneFahrten = tabelle && bekannteZeilen !== null ? Math.max(0, bekannteZeilen - tabelle.zeilen.length) : 0;

  return (
    <section className={stil.vorschau} role="region" aria-label="Vorschau" aria-busy={rechnet}>
      <div className={stil.vorschauKopf}>
        <h2>Vorschau</h2>
        <select aria-label="Verkehrstage der Vorschau" value={arten.includes(gezeigt) ? gezeigt : arten[0]} onChange={(e) => setTage(e.target.value as Tagesart)}>
          {arten.map((a) => (
            <option key={a} value={a}>
              {TAGESART_NAME[a]}
            </option>
          ))}
        </select>
        {rechnet && <span className={stil.leise}>rechnet …</span>}
      </div>
      {zuWenig ? (
        <p className={stil.leise}>Die Vorschau erscheint, sobald die Vorlage zwei Halte hat.</p>
      ) : fehler ? (
        <p className={stil.fehler} role="alert">
          {fehler}
        </p>
      ) : tabelle ? (
        <div className={rechnet ? stil.veraltet : undefined}>
          {tabelle.spalten.length === 0 ? (
            <p className={stil.leise}>An diesen Tagen fährt nach dieser Vorlage nichts.</p>
          ) : (
            <Fahrplantabelle tabelle={tabelle} startZeit={null} schrift={0.875} />
          )}
          {ohneFahrten > 0 && (
            <p className={stil.leise}>
              {ohneFahrten === 1 ? '1 Zeile' : `${ohneFahrten} Zeilen`} ohne Fahrten an diesen Tagen; die Tabelle lässt sie weg.
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}
