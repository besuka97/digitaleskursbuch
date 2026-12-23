import { useState } from 'react';
import type { Stueck } from './modell';
import stil from './Editor.module.css';

export interface Haltfolge {
  /** Titel der Tabelle, aus der übernommen wird. */
  titel: string;
  halte: { name: string; kennung: string }[];
}

/** Wählt ein zusammenhängendes Stück aus der Haltfolge einer anderen Tabelle; vorbelegt ist die ganze Folge. */
export function Teilstueck({ folge, onWahl, onAbbruch }: { folge: Haltfolge; onWahl: (s: Stueck) => void; onAbbruch: () => void }) {
  const [von, setVon] = useState(0);
  const [bis, setBis] = useState(folge.halte.length - 1);
  const [umgekehrt, setUmgekehrt] = useState(false);
  const erster = Math.min(von, bis);
  const letzter = Math.max(von, bis);
  const wahl = (name: string, wert: number, setze: (n: number) => void) => (
    <label className={stil.feld}>
      <span>{name}</span>
      <select value={wert} onChange={(e) => setze(Number(e.target.value))}>
        {folge.halte.map((h, i) => (
          <option key={i} value={i}>
            {h.name}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className={stil.teilstueck} role="group" aria-label={`Halte aus „${folge.titel}“ übernehmen`}>
      <strong>Halte aus „{folge.titel}“ übernehmen</strong>
      <div className={stil.teilstueckWahl}>
        {wahl('von', von, setVon)}
        {wahl('bis', bis, setBis)}
        <label className={stil.haken}>
          <input type="checkbox" checked={umgekehrt} onChange={(e) => setUmgekehrt(e.target.checked)} /> Reihenfolge umkehren
        </label>
      </div>
      <ol className={stil.teilstueckFolge}>
        {folge.halte.map((h, i) => (
          <li key={i} data-gewaehlt={(i >= erster && i <= letzter) || undefined}>
            {h.name} <span className={stil.kennung}>{h.kennung}</span>
          </li>
        ))}
      </ol>
      <p className={stil.knopfzeile}>
        <button type="button" className={stil.knopf} onClick={() => onWahl({ von: erster, bis: letzter, umgekehrt })}>
          {letzter - erster + 1} {letzter === erster ? 'Halt' : 'Halte'} einfügen
        </button>
        <button type="button" className={stil.textknopf} onClick={onAbbruch}>
          Abbrechen
        </button>
      </p>
    </div>
  );
}
