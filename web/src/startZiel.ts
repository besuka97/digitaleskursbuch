import type { Tabelle, Zelle } from '@kursbuch/shared';

/** Gewählter Start und gewähltes Ziel: Namen von Zeilen der Tabelle. */
export interface StartZiel {
  von: string | null;
  nach: string | null;
}

/** Die Wahl aus der Adresse; ein Name, den die Tabelle nicht kennt (alter Link), gilt als nicht gewählt. */
export function bekannteWahl(tabelle: Tabelle, von: string | null, nach: string | null): StartZiel {
  const kennt = (name: string | null) => (name !== null && tabelle.zeilen.some((z) => z.name === name) ? name : null);
  return { von: kennt(von), nach: kennt(nach) };
}

const haelt = (zelle: Zelle): boolean => typeof zelle === 'number' || zelle === 'h';

/**
 * Nur die Fahrten, die am Start halten und in einer späteren Zeile am Ziel. Zeilen gleichen Namens (an/ab,
 * derselbe Halt mehrmals) zählen alle; eine Durchfahrt ist kein Halt. Ohne Start oder Ziel bleibt die Tabelle, wie sie ist.
 */
export function filtereStartZiel(tabelle: Tabelle, wahl: StartZiel): Tabelle {
  if (wahl.von === null || wahl.nach === null) return tabelle;
  const starts: number[] = [];
  const ziele: number[] = [];
  tabelle.zeilen.forEach((z, i) => {
    if (z.name === wahl.von) starts.push(i);
    if (z.name === wahl.nach) ziele.push(i);
  });
  const spalten = tabelle.spalten.filter((s) => {
    const start = starts.find((i) => haelt(s.zellen[i]));
    const ziel = ziele.findLast((i) => haelt(s.zellen[i]));
    return start !== undefined && ziel !== undefined && start < ziel;
  });
  return { ...tabelle, spalten };
}
