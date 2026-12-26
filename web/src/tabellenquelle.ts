import type { Tabelle, Tagesgruppe } from '@kursbuch/shared';
import { ladeTabelle, ladeTagesgruppen } from './api';
import { rechneTabelle, rechneTagesgruppen } from './editor/editorApi';
import type { Roh } from './editor/modell';

/** Woher die Tabellenseite ihre Tabelle bekommt: aus einer Vorlage des Servers oder aus einer mitgeschickten. */
export interface Tabellenquelle {
  /** Unterscheidet Quellen für Effekte und gemerkte Zustände. */
  schluessel: string;
  /** Adresse dieser Tabelle ohne Parameter. */
  pfad: string;
  /** Wohin „Zurück“ bei direktem Aufruf führt; ohne Angabe zur Liste, in der die Tabelle steht. */
  eltern?: string;
  /** Adresse der Gegenrichtung, wenn sie nicht aus der Tabelle selbst hervorgeht. */
  gegenrichtung?: string;
  /**
   * Quelle der Gegenrichtung für den Bildfahrplan (null: es gibt keine). Fehlt die Angabe, nennt die Tabelle selbst
   * ihre Gegenrichtung auf dem Server (`vorlage.gegenrichtungId`).
   */
  gegenQuelle?: () => Promise<Tabellenquelle | null>;
  /** Adresse, unter der sich die Vorlage dieser Tabelle ändern lässt. */
  bearbeiten?: string;
  /** Die Tabelle ist ein Entwurf: So wird sie als eigene Tabelle abgelegt. */
  speichern?: () => void;
  /** `alleZeilen`: auch Zeilen, an denen an diesen Tagen keine Fahrt hält (für die fortlaufende Ansicht). */
  tabelle(tage: string, betrieb: boolean, vergangen: boolean, signal?: AbortSignal, alleZeilen?: boolean): Promise<Tabelle>;
  tagesgruppen(vergangen: boolean): Promise<Tagesgruppe[]>;
}

export function serverQuelle(vorlageId: string): Tabellenquelle {
  return {
    schluessel: `server:${vorlageId}`,
    pfad: `/tabelle/${encodeURIComponent(vorlageId)}`,
    tabelle: (tage, betrieb, vergangen, signal, alleZeilen) => ladeTabelle(vorlageId, tage, betrieb, vergangen, signal, alleZeilen),
    tagesgruppen: (vergangen) => ladeTagesgruppen(vorlageId, vergangen),
  };
}

/** Eigene Tabelle: Die Vorlage liegt im Browser und geht bei jeder Berechnung mit. */
export function freieQuelle(id: string, vorlage: Roh, o: { gegenrichtung?: string; gegenQuelle?: () => Promise<Tabellenquelle | null> } = {}): Tabellenquelle {
  return {
    schluessel: `eigene:${id}`,
    pfad: `/eigene/${encodeURIComponent(id)}`,
    eltern: '/eigene',
    bearbeiten: `/eigene/${encodeURIComponent(id)}/bearbeiten`,
    gegenrichtung: o.gegenrichtung,
    // Die berechnete Tabelle einer eigenen Vorlage nennt keine Gegenrichtung.
    gegenQuelle: o.gegenQuelle ?? (() => Promise.resolve(null)),
    tabelle: (tage, betrieb, vergangen, signal, alleZeilen) => rechneTabelle(vorlage, tage, { betrieb, vergangen, alleZeilen }, signal),
    tagesgruppen: (vergangen) => rechneTagesgruppen(vorlage, vergangen),
  };
}
