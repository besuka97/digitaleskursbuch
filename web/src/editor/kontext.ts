import type { VorlagenAuskunft } from '@kursbuch/shared';
import type { Ablage } from './ablage';
import type { Roh } from './modell';

/** Was der Editor über einen Halt weiß, um ihn ohne Kennung zu zeigen. */
export interface HaltName {
  name: string;
  steig: string | null;
  unbekannt: boolean;
}

/** Was die Teile des Formulars gemeinsam brauchen. */
export interface EditorKontext {
  vorlage: Roh;
  /** `gruppe`: Name eines Textfelds; zusammenhängendes Tippen darin ist ein einziger Rückgängig-Schritt. */
  aendere(neu: Roh, gruppe?: string): void;
  /** Nimmt den letzten Schritt zurück. */
  rueckgaengig(): void;
  /** Letzte Auskunft des Servers; kann einer Änderung kurz hinterherhinken. */
  auskunft: VorlagenAuskunft | null;
  /** Namen je Haltkennung (`stopRef`). */
  namen: ReadonlyMap<string, HaltName>;
  merkeName(ref: string, name: HaltName): void;
  ablage: Ablage;
  /** null = neue, noch nicht gespeicherte Vorlage. */
  id: string | null;
}
