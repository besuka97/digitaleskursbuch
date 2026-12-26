import { useId, useState, type ReactNode } from 'react';
import type { ApiFehler } from '../api';
import stil from './Admin.module.css';

/** Ein Abschnitt mit eigener Schaltfläche zum Speichern, eigener Meldung und eigenem Fehler. */
export function Abschnitt(p: {
  titel: string; erklaerung: ReactNode; children: ReactNode;
  /** Liefert die Meldung nach gelungenem Speichern. */
  onSpeichern: () => Promise<string>;
}) {
  const kennung = useId();
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  async function speichere() {
    setLaeuft(true);
    setMeldung(null);
    setFehler(null);
    try {
      setMeldung(await p.onSpeichern());
    } catch (f) {
      setFehler((f as ApiFehler).meldung);
    }
    setLaeuft(false);
  }
  return (
    <section className={stil.block} aria-labelledby={kennung}>
      <h2 id={kennung}>{p.titel}</h2>
      <p className={stil.leise}>{p.erklaerung}</p>
      {p.children}
      <div className={stil.datenFuss}>
        <button type="button" className={stil.knopf} disabled={laeuft} onClick={speichere}>
          {laeuft ? 'Speichert …' : 'Speichern'}
        </button>
        {meldung && <span role="status">{meldung}</span>}
        {fehler && (
          <span className={stil.fehler} role="alert">
            {fehler}
          </span>
        )}
      </div>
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
