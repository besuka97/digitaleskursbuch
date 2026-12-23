import { useCallback, useEffect, useState } from 'react';

interface Zustand<T> {
  schritte: T[];
  stelle: number;
  /** Der Wert, der zuletzt gespeichert wurde, oder `nie`, solange nichts gespeichert ist. */
  gespeichert: T | typeof NIE;
  /** Gruppe und Zeit der letzten Änderung: Weitere derselben Gruppe kurz danach gehören zum selben Schritt. */
  gruppe: string | null;
  zeit: number;
}
/** Pause (ms), nach der Tippen im selben Feld einen neuen Schritt beginnt. */
const TIPPPAUSE = 1500;
const NIE = Symbol('nie');
/** Mehr Schritte merkt sich der Verlauf nicht. */
const HOECHSTENS = 200;

export interface Verlauf<T> {
  wert: T;
  /**
   * Neue Fassung; verwirft, was nach dem aktuellen Schritt zurückgenommen wurde. Mit `gruppe` (etwa dem Namen
   * eines Textfelds) verschmelzen rasch aufeinanderfolgende Änderungen zu einem Schritt.
   */
  setze(neu: T, gruppe?: string): void;
  zurueck(): void;
  vor(): void;
  kannZurueck: boolean;
  kannVor: boolean;
  /** Weicht der Wert vom zuletzt gespeicherten ab? */
  ungespeichert: boolean;
  /** Dieser Wert ist gespeichert; inzwischen gemachte Änderungen bleiben ungespeichert. */
  merkeGespeichert(wert: T): void;
  /** Beginnt von vorn, etwa nach dem Laden; `gespeichert` sagt, ob dieser Wert schon abgelegt ist. */
  ersetze(neu: T, gespeichert: boolean): void;
}

/** Wert mit Rückgängig und Wiederholen (auch über Strg+Z und Strg+Umschalt+Z bzw. Strg+Y). */
export function useVerlauf<T>(anfang: T): Verlauf<T> {
  const [z, setZ] = useState<Zustand<T>>({ schritte: [anfang], stelle: 0, gespeichert: NIE, gruppe: null, zeit: 0 });

  const setze = useCallback((neu: T, gruppe?: string) => {
    const jetzt = Date.now();
    setZ((alt) => {
      const bisher = alt.schritte[alt.stelle]!;
      if (bisher === neu) return alt;
      // Derselbe Schritt wird fortgeschrieben; der gespeicherte Stand bleibt als eigener Schritt erhalten.
      const gehoertDazu =
        gruppe !== undefined && alt.gruppe === gruppe && jetzt - alt.zeit < TIPPPAUSE && alt.stelle > 0 && alt.stelle === alt.schritte.length - 1 && bisher !== alt.gespeichert;
      const davor = gehoertDazu ? alt.schritte.slice(0, alt.stelle) : alt.schritte.slice(Math.max(0, alt.stelle + 1 - HOECHSTENS), alt.stelle + 1);
      const schritte = [...davor, neu];
      return { ...alt, schritte, stelle: schritte.length - 1, gruppe: gruppe ?? null, zeit: jetzt };
    });
  }, []);
  const zurueck = useCallback(() => setZ((alt) => (alt.stelle > 0 ? { ...alt, stelle: alt.stelle - 1, gruppe: null } : alt)), []);
  const vor = useCallback(() => setZ((alt) => (alt.stelle < alt.schritte.length - 1 ? { ...alt, stelle: alt.stelle + 1, gruppe: null } : alt)), []);
  const merkeGespeichert = useCallback((wert: T) => setZ((alt) => ({ ...alt, gespeichert: wert })), []);
  const ersetze = useCallback((neu: T, gespeichert: boolean) => setZ({ schritte: [neu], stelle: 0, gespeichert: gespeichert ? neu : NIE, gruppe: null, zeit: 0 }), []);

  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      // In Textfeldern gehört Strg+Z dem Feld.
      const ziel = e.target as HTMLElement | null;
      if (ziel && (ziel.tagName === 'TEXTAREA' || (ziel.tagName === 'INPUT' && !['checkbox', 'radio'].includes((ziel as HTMLInputElement).type)))) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) zurueck();
      else if ((k === 'z' && e.shiftKey) || k === 'y') vor();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', taste);
    return () => window.removeEventListener('keydown', taste);
  }, [zurueck, vor]);

  const wert = z.schritte[z.stelle]!;
  return {
    wert, setze, zurueck, vor, merkeGespeichert, ersetze,
    kannZurueck: z.stelle > 0,
    kannVor: z.stelle < z.schritte.length - 1,
    ungespeichert: z.gespeichert !== wert,
  };
}
