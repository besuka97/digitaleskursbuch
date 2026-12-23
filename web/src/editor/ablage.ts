import type { Roh } from './modell';

export interface AblageEintrag {
  id: string;
  titel: string;
}

/** Wo der Editor Vorlagen holt und ablegt: auf dem Server (Verwaltung) oder im Browser (eigene Tabellen). */
export interface Ablage {
  art: 'admin' | 'browser';
  liste(): Promise<AblageEintrag[]>;
  lade(id: string): Promise<{ vorlage: Roh; stand: string }>;
  /** Wirft StandVeraltet, wenn die Vorlage seit dem Laden anderswo geändert wurde. */
  speichere(id: string, vorlage: Roh, stand: string): Promise<{ stand: string }>;
  legeAn(vorlage: Roh): Promise<{ id: string; stand: string }>;
  loesche?(id: string): Promise<void>;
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
