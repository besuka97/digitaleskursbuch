import { ohneFernverkehr } from '../fernverkehr';
import type { EditorHalt, EditorLinie, Tabelle, Tagesgruppe, VorlagenAuskunft } from '@kursbuch/shared';
import { hole } from '../api';
import type { Roh } from './modell';

// Die Sitzung der Verwaltung geht mit: Für sie gelten Schalter und Fahrtengrenze nicht.
function senden(koerper: unknown, signal?: AbortSignal): RequestInit {
  return { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(koerper), signal };
}

export function rechneTabelle(vorlage: Roh, tage: string, o: { betrieb?: boolean; vergangen?: boolean; alleZeilen?: boolean } = {}, signal?: AbortSignal): Promise<Tabelle> {
  return hole<Tabelle>('/api/tabelle', senden({ vorlage, tage, betrieb: o.betrieb === true, vergangen: o.vergangen === true, ...(o.alleZeilen ? { zeilen: 'alle' } : {}), ...(ohneFernverkehr() ? { fern: false } : {}) }, signal));
}

export function rechneTagesgruppen(vorlage: Roh, vergangen: boolean): Promise<Tagesgruppe[]> {
  return hole<Tagesgruppe[]>('/api/tagesgruppen', senden({ vorlage, vergangen }));
}

export function ladeAuskunft(vorlage: unknown, signal?: AbortSignal): Promise<VorlagenAuskunft> {
  return hole<VorlagenAuskunft>('/api/vorlage/auskunft', senden({ vorlage }, signal));
}

export function sucheHalte(suche: string, nahe?: string, signal?: AbortSignal): Promise<EditorHalt[]> {
  const p = new URLSearchParams({ suche });
  if (nahe) p.set('nahe', nahe);
  return hole<EditorHalt[]>(`/api/editor/halte?${p}`, { credentials: 'same-origin', signal });
}

export function sucheLinien(suche: string, signal?: AbortSignal): Promise<EditorLinie[]> {
  return hole<EditorLinie[]>(`/api/editor/linien?${new URLSearchParams({ suche })}`, { credentials: 'same-origin', signal });
}

/** Rohes JSON einer sichtbaren Vorlage des Servers. */
export function ladeVorlage(id: string, signal?: AbortSignal): Promise<unknown> {
  return hole<unknown>(`/api/vorlage/${encodeURIComponent(id)}`, { credentials: 'same-origin', signal });
}
