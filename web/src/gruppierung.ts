/** Wonach die Linienlisten gegliedert sind: nach System (S-Bahn RheinNeckar) oder nach dem Unternehmen des Feeds. */
export type Gruppierung = 'system' | 'unternehmen';

const SCHLUESSEL = 'kursbuch.gruppierung';

/** Die gemerkte Wahl dieses Browsers; ohne Wahl nach System. */
export function liesGruppierung(): Gruppierung {
  try {
    return localStorage.getItem(SCHLUESSEL) === 'unternehmen' ? 'unternehmen' : 'system';
  } catch {
    return 'system';
  }
}

export function merkeGruppierung(g: Gruppierung): void {
  try {
    localStorage.setItem(SCHLUESSEL, g);
  } catch {
    // ohne Speicher gilt die Wahl bis zum Neuladen
  }
}
