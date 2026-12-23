/**
 * Verkehrstags-Beschreibung (Ergebnis der Pattern-Analyse)
 */
export interface TrafficDescription {
  text: string;        // z.B. "Mo-Fr[S]; nicht 24.12."
  qualityScore: number; // Je niedriger, desto besser (weniger Ausnahmen)
}

/**
 * Tages-Attribute als Bit-Flags.
 * Werden intern für die Pattern-Erkennung verwendet.
 */
export enum DayAttr {
  Mo = 1,
  Di = 2,
  Mi = 4,
  Do = 8,
  Fr = 16,
  Sa = 32,
  So = 64,
  // S = Sonn- UND Feiertage (immer zusammen, Basismenge)
  S = 128,
  // vS = Tag VOR einem S-Tag (disjunkt zu S selbst)
  vS = 256,
  // nS = Tag NACH einem S-Tag (disjunkt zu S selbst)
  nS = 512,
}

/**
 * Wochentag-Flags für schnelle Prüfung
 */
export const WEEKDAY_FLAGS = {
  Mo: DayAttr.Mo,
  Di: DayAttr.Di,
  Mi: DayAttr.Mi,
  Do: DayAttr.Do,
  Fr: DayAttr.Fr,
  Sa: DayAttr.Sa,
  So: DayAttr.So,
} as const;

/**
 * Mo-Do kombiniert
 */
export const MO_DO = DayAttr.Mo | DayAttr.Di | DayAttr.Mi | DayAttr.Do;

/**
 * Mo-Fr kombiniert
 */
export const MO_FR = DayAttr.Mo | DayAttr.Di | DayAttr.Mi | DayAttr.Do | DayAttr.Fr;

/**
 * Mo-Sa kombiniert
 */
export const MO_SA = MO_FR | DayAttr.Sa;

/**
 * Di-Do kombiniert
 */
export const DI_DO = DayAttr.Di | DayAttr.Mi | DayAttr.Do;

/**
 * Di-Fr kombiniert
 */
export const DI_FR = DayAttr.Di | DayAttr.Mi | DayAttr.Do | DayAttr.Fr;

/**
 * Di-Sa kombiniert
 */
export const DI_SA = DI_FR | DayAttr.Sa;

/**
 * Di-So kombiniert (Di–So, ohne Montag)
 */
export const DI_SO = DI_SA | DayAttr.So;

/**
 * Template für die Pattern-Erkennung
 */
export interface TrafficTemplate {
  name: string;        // z.B. "Mo-Fr"
  suffix: string;      // z.B. "[S]"
  predicate: (attr: number) => boolean; // Welche Tage gehören dazu?
  basePenalty: number; // Grundkosten (niedrig = bevorzugt)
}
