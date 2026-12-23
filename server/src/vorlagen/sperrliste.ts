import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import type { GesamtArt } from '@kursbuch/shared';

export interface Sperrliste {
  gesperrt: Set<string>;
  /** Kennungen, die trotz `erstNachFreigabe` gezeigt werden. */
  freigegeben: Set<string>;
  /** Vorlagenarten, deren Vorlagen erst nach Freigabe gezeigt werden. */
  erstNachFreigabe: Set<GesamtArt>;
}

export function leereSperrliste(): Sperrliste {
  return { gesperrt: new Set(), freigegeben: new Set(), erstNachFreigabe: new Set() };
}

export function istGesamtArt(wert: unknown): wert is GesamtArt {
  return wert === 'familie' || wert === 'strecke';
}

function liste<T>(wert: unknown, passt: (x: unknown) => x is T, meldung: string): Set<T> {
  if (!Array.isArray(wert) || !wert.every(passt)) throw new Error(meldung);
  return new Set(wert);
}

const istText = (x: unknown): x is string => typeof x === 'string';

/**
 * Fehlende Datei = leere Liste; `freigegeben` und `erstNachFreigabe` dürfen fehlen.
 * Wirft mit verständlicher Meldung bei unbrauchbarem Inhalt.
 */
export function leseSperrliste(pfad: string): Sperrliste {
  if (!existsSync(pfad)) return leereSperrliste();
  let roh: unknown;
  try {
    roh = JSON.parse(readFileSync(pfad, 'utf8'));
  } catch (fehler) {
    throw new Error(`kein gültiges JSON (${fehler instanceof Error ? fehler.message : fehler})`);
  }
  const inhalt = (roh ?? {}) as { gesperrt?: unknown; freigegeben?: unknown; erstNachFreigabe?: unknown };
  return {
    gesperrt: liste(inhalt.gesperrt, istText, '"gesperrt" fehlt oder ist keine Liste von Texten'),
    freigegeben: liste(inhalt.freigegeben === undefined ? [] : inhalt.freigegeben, istText, '"freigegeben" ist keine Liste von Texten'),
    erstNachFreigabe: liste(
      inhalt.erstNachFreigabe === undefined ? [] : inhalt.erstNachFreigabe,
      istGesamtArt,
      '"erstNachFreigabe" darf nur "familie" und "strecke" enthalten',
    ),
  };
}

/** Sortiert, über Zwischendatei und Umbenennen. */
export function schreibeSperrliste(pfad: string, s: Sperrliste): void {
  const zwischen = `${pfad}.tmp`;
  const inhalt = {
    gesperrt: [...s.gesperrt].sort(),
    freigegeben: [...s.freigegeben].sort(),
    erstNachFreigabe: [...s.erstNachFreigabe].sort(),
  };
  writeFileSync(zwischen, `${JSON.stringify(inhalt, null, 2)}\n`);
  renameSync(zwischen, pfad);
}
