import type { LinienSignet, VorlagenAuskunft } from '@kursbuch/shared';
import { linienwahl, type Roh } from './modell';

/**
 * Signets der Linien, die eine Vorlage zeigt: die gewählten Routen, bei der Wahl nach Namen die genannten Linien
 * am Weg. Jede Linie einmal, in der Reihenfolge der Auskunft.
 */
export function signeteDer(vorlage: Roh, auskunft: VorlagenAuskunft | null): LinienSignet[] {
  if (!auskunft) return [];
  const wahl = linienwahl(vorlage);
  const routen = new Set(wahl.routeIds);
  const namen = new Set(wahl.filter.primary);
  const gewaehlt =
    wahl.modus === 'bestimmte'
      ? [...auskunft.gewaehlt.linien, ...auskunft.amWeg].filter((l) => l.routeIds.some((r) => routen.has(r)))
      : wahl.filter.mode === 'positive'
        ? auskunft.amWeg.filter((l) => namen.has(l.name))
        : [];
  const gesehen = new Set<string>();
  const signete: LinienSignet[] = [];
  for (const l of gewaehlt) {
    const k = `${l.verkehrsmittel}\u0001${l.name}\u0001${l.unternehmen}`;
    if (gesehen.has(k)) continue;
    gesehen.add(k);
    signete.push({ name: l.name, verkehrsmittel: l.verkehrsmittel, farbe: l.farbe, textfarbe: l.textfarbe, form: l.form, rand: l.rand });
  }
  return signete;
}
