const namen = (() => {
  try {
    return new Intl.DisplayNames('de', { type: 'region' });
  } catch {
    return null;
  }
})();

/** So heißt in Adressen und Abfragen die Gruppe der Linien ohne bekanntes Land. */
export const OHNE_LAND = 'ohne';

/** Anfang aller Adressen innerhalb eines Landes (`/l/jp`); ohne gewähltes Land leer. */
export function landPfad(land: string | undefined): string {
  return land === undefined ? '' : `/l/${land || OHNE_LAND}`;
}

/** Name eines Landes aus seinem ISO-Kürzel (`de` → „Deutschland“); ohne Kürzel „Ohne Land“. */
export function landName(kuerzel: string): string {
  if (!kuerzel || kuerzel === OHNE_LAND) return 'Ohne Land';
  try {
    return namen?.of(kuerzel.toUpperCase()) ?? kuerzel.toUpperCase();
  } catch {
    return kuerzel.toUpperCase();
  }
}

const DEUTSCH = new Intl.Collator('de');

/** Ordnet Einträge nach Land: Länder nach Namen, die ohne Land zuletzt; innerhalb bleibt die Reihenfolge. */
export function nachLand<T>(eintraege: T[], land: (e: T) => string): { land: string; name: string; eintraege: T[] }[] {
  const je = new Map<string, T[]>();
  for (const e of eintraege) je.set(land(e), [...(je.get(land(e)) ?? []), e]);
  return [...je]
    .map(([kuerzel, liste]) => ({ land: kuerzel, name: landName(kuerzel), eintraege: liste }))
    .sort((a, b) => Number(a.land === '') - Number(b.land === '') || DEUTSCH.compare(a.name, b.name));
}

/** Unter diesem Namen merkt sich der Browser das gewählte Land. */
export const LAND_SCHLUESSEL = 'kursbuch.land';

// Lässt sich die Wahl nicht speichern (privater Modus, Speicher voll), gilt sie bis zum Neuladen.
let ohneSpeicher: string | null = null;
const hoerer = new Set<() => void>();

/** Das gewählte Land in Adressform (`de`, `ohne`); null, solange niemand gewählt hat. */
export function gemerktesLand(): string | null {
  try {
    return localStorage.getItem(LAND_SCHLUESSEL) ?? ohneSpeicher;
  } catch {
    return ohneSpeicher;
  }
}

export function merkeLand(kuerzel: string): void {
  ohneSpeicher = kuerzel;
  try {
    localStorage.setItem(LAND_SCHLUESSEL, kuerzel);
  } catch {
    // Wahl gilt dann nur für diesen Besuch
  }
  for (const h of hoerer) h();
}

/** Meldet jede neue Wahl des Landes; liefert das Abmelden. */
export function beiLandwahl(h: () => void): () => void {
  hoerer.add(h);
  return () => hoerer.delete(h);
}

/**
 * Das Land der Startseite in Adressform: das gemerkte, sonst das der Browsersprache, sonst das mit den meisten
 * Linien. Bei höchstens einem Land undefined: Dann gibt es nichts zu wählen.
 */
export function startLand(laender: { land: string; linien: number }[], gemerkt: string | null, sprachen: readonly string[]): string | undefined {
  if (laender.length < 2) return undefined;
  const vorhanden = new Set(laender.map((l) => l.land || OHNE_LAND));
  if (gemerkt !== null && vorhanden.has(gemerkt)) return gemerkt;
  for (const s of sprachen) {
    const region = s.split('-').pop()!.toLowerCase();
    if (/^[a-z]{2}$/.test(region) && vorhanden.has(region)) return region;
  }
  const groesstes = laender.reduce((a, b) => (b.linien > a.linien ? b : a));
  return groesstes.land || OHNE_LAND;
}
