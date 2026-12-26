/** Ein Fehler an einer bestimmten Zeile einer Liste (gezählt ab 0): Die Verwaltung markiert damit die Zeile. */
export class ZeilenFehler extends Error {
  constructor(
    public readonly zeile: number,
    meldung: string,
  ) {
    super(meldung);
  }
}

/** Wie `map`; ein Fehler beim Prüfen eines Eintrags trägt danach dessen Stelle. */
export function jeZeile<R>(liste: unknown[], pruefe: (eintrag: unknown, i: number) => R): R[] {
  return liste.map((eintrag, i) => {
    try {
      return pruefe(eintrag, i);
    } catch (fehler) {
      throw new ZeilenFehler(i, fehler instanceof Error ? fehler.message : String(fehler));
    }
  });
}
