import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { ApiFehler } from '../api';
import stil from './Admin.module.css';

/** Nimmt entgegen, ob der Abschnitt darunter ungespeicherte Änderungen hat. */
export const Aenderungsmelder = createContext<(offen: boolean) => void>(() => {});

/**
 * Ein Abschnitt mit eigener Schaltfläche zum Speichern, eigener Meldung und eigenem Fehler.
 * Er weiß aus `stand`, ob etwas ungespeichert ist, und reicht die Stelle einer vom Server abgelehnten Zeile
 * (ab 0) an seinen Inhalt weiter, solange die Eingabe unverändert ist.
 */
export function Abschnitt(p: {
  titel: string; erklaerung: ReactNode;
  /** Was gespeichert würde; muss sich als JSON vergleichen lassen. */
  stand: unknown;
  /** Der Anfangsstand ist schon eine Änderung (eine vorbereitete Zeile). */
  neu?: boolean;
  /** Der Speichern-Knopf steht über dem Inhalt statt darunter: bei langen Listen, die oben wachsen. */
  speichernOben?: boolean;
  children: ReactNode | ((fehlerZeile: number | null) => ReactNode);
  /** Liefert die Meldung nach gelungenem Speichern. */
  onSpeichern: () => Promise<string>;
}) {
  const kennung = useId();
  const abschnitt = useRef<HTMLElement>(null);
  const stand = JSON.stringify(p.stand);
  const [basis, setBasis] = useState<string | null>(p.neu ? null : stand);
  const [gespeichert, setGespeichert] = useState(0);
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState<string | null>(null);
  const [fehler, setFehler] = useState<{ meldung: string; zeile?: number; stand: string } | null>(null);
  const geaendert = basis !== stand;

  // Nach dem Speichern gilt, was dann im Formular steht (der Server gibt die Eingabe bereinigt zurück).
  useEffect(() => {
    if (gespeichert > 0) setBasis(stand);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gespeichert]);

  const melde = useContext(Aenderungsmelder);
  useEffect(() => {
    melde(geaendert);
    return () => melde(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geaendert]);

  useEffect(() => {
    if (fehler?.zeile !== undefined) abschnitt.current?.querySelector('[data-fehler]')?.scrollIntoView?.({ block: 'center' });
  }, [fehler]);

  async function speichere() {
    setLaeuft(true);
    setMeldung(null);
    setFehler(null);
    try {
      setMeldung(await p.onSpeichern());
      setGespeichert((n) => n + 1);
    } catch (f) {
      const { meldung, zeile } = f as ApiFehler;
      setFehler({ meldung, zeile, stand });
    }
    setLaeuft(false);
  }
  const fehlerZeile = fehler?.zeile !== undefined && fehler.stand === stand ? fehler.zeile : null;
  const speichern = (
    <div className={stil.datenFuss}>
      <button type="button" className={`${stil.knopf} ${stil.haupt}`} disabled={laeuft} onClick={speichere}>
        {laeuft ? 'Speichert …' : 'Speichern'}
      </button>
      {meldung && !geaendert && <span role="status">{meldung}</span>}
      {geaendert && !fehler && <span className={stil.offen}>Ungespeicherte Änderungen</span>}
      {fehler && (
        <span className={stil.fehler} role="alert">
          {fehler.meldung}
        </span>
      )}
    </div>
  );
  return (
    <section ref={abschnitt} className={stil.block} aria-labelledby={kennung}>
      <h2 id={kennung}>{p.titel}</h2>
      <p className={stil.leise}>{p.erklaerung}</p>
      {p.speichernOben && speichern}
      {typeof p.children === 'function' ? p.children(fehlerZeile) : p.children}
      {!p.speichernOben && speichern}
    </section>
  );
}

/** Ersetzt die Zeile `i` durch die geänderte. */
export const mit = <T,>(liste: T[], i: number, teil: Partial<T>): T[] => liste.map((z, j) => (j === i ? { ...z, ...teil } : z));
export const ohne = <T,>(liste: T[], i: number): T[] => liste.filter((_, j) => j !== i);

export function Entfernen(p: { was: string; onClick: () => void }) {
  return (
    <button type="button" className={stil.textknopf} aria-label={`${p.was} entfernen`} title="Entfernen" onClick={p.onClick}>
      ✕
    </button>
  );
}

/** Farbwähler neben einem Hex-Feld; `wert` und Ergebnis sind sechs Hex-Ziffern ohne `#`. */
export function Farbwahl(p: { name: string; wert: string | null | undefined; onChange: (hex: string) => void }) {
  const roh = (p.wert ?? '').trim().replace(/^#/, '').toLowerCase();
  const gueltig = /^[0-9a-f]{6}$/.test(roh);
  return (
    <input
      type="color" className={stil.farbwahl} aria-label={`${p.name} wählen`} title="Farbe wählen"
      data-leer={gueltig ? undefined : ''} value={gueltig ? `#${roh}` : '#000000'} onChange={(e) => p.onChange(e.target.value.slice(1))}
    />
  );
}

/** Suchfeld über einer langen Liste, mit der Zahl der Treffer. */
export function Listenfilter(p: { name: string; wert: string; onChange: (wert: string) => void; treffer: number; gesamt: number }) {
  return (
    <div className={stil.filter}>
      <input type="search" aria-label={p.name} placeholder="Suchen …" value={p.wert} onChange={(e) => p.onChange(e.target.value)} />
      {p.wert.trim() !== '' && (
        <span className={stil.leise}>
          {p.treffer} von {p.gesamt}
        </span>
      )}
    </div>
  );
}
