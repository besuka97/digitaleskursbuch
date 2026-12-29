import type { LinienSignet } from '@kursbuch/shared';
import type { Roh } from './modell';

export interface AblageEintrag {
  id: string;
  titel: string;
  /** Signets der Linien der Tabelle, soweit die Ablage sie kennt. */
  linien?: LinienSignet[];
  /** Ordner, in dem die Tabelle in der Liste steht. */
  ordner?: string;
  /** Die Tabelle gilt für beide Richtungen. */
  beideRichtungen?: boolean;
  /** Kennung einer eigens gepflegten Gegenrichtung. */
  gegenrichtungId?: string;
}

/** Wo der Editor Vorlagen holt und ablegt: auf dem Server (Verwaltung) oder im Browser (eigene Tabellen). */
export interface Ablage {
  art: 'admin' | 'browser';
  liste(): Promise<AblageEintrag[]>;
  lade(id: string): Promise<{ vorlage: Roh; stand: string }>;
  /** Wirft StandVeraltet, wenn die Vorlage seit dem Laden anderswo geändert wurde. */
  /** `linien`: Signets für die Liste der Ablage; ohne Angabe bleiben die bisherigen stehen. */
  speichere(id: string, vorlage: Roh, stand: string, linien?: LinienSignet[]): Promise<{ stand: string }>;
  legeAn(vorlage: Roh, linien?: LinienSignet[]): Promise<{ id: string; stand: string }>;
  loesche?(id: string): Promise<void>;
  /** Gibt der gespeicherten Tabelle eine neue Adresse (`adresse`, ohne Angabe neu aus dem Titel); liefert die neue Kennung. */
  benenneUm?(id: string, adresse: string | null): Promise<{ id: string }>;
  /** Adresse der fertigen Tabelle. */
  pfadTabelle(id: string): string;
  pfadEditor(id: string): string;
  /** Adresse für eine neue Vorlage, auf Wunsch als Kopie einer vorhandenen. */
  pfadNeu(von?: string): string;
  pfadListe: string;
}

export class StandVeraltet extends Error {
  constructor() {
    super('Die Vorlage wurde inzwischen an anderer Stelle geändert.');
  }
}
