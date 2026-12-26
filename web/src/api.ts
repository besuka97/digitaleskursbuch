import { ohneFernverkehr } from './fernverkehr';
import type { Abfahrtstafel } from '@kursbuch/shared';
import type { KartenAusschnitt, KartenWeg, FahrtDetail, GesamtSeite, LinienSeite, Quellenangaben, Tabelle, Tagesgruppe, Uebersicht, VerkehrsmittelId } from '@kursbuch/shared';

export class ApiFehler extends Error {
  /** `zeile`: Stelle der abgelehnten Zeile einer Liste (ab 0), wenn der Server eine nennt. */
  constructor(public meldung: string, public status: number, public zeile?: number) {
    super(meldung);
  }
}

/** Anfrage an die API; wirft ApiFehler, wenn der Server nicht erreichbar ist oder einen Fehler meldet. */
export async function rufe(pfad: string, optionen?: RequestInit): Promise<Response> {
  let antwort: Response;
  try {
    antwort = await fetch(pfad, optionen);
  } catch (fehler) {
    if (fehler instanceof DOMException && fehler.name === 'AbortError') throw fehler;
    throw new ApiFehler('Der Server ist nicht erreichbar. Bitte später erneut versuchen.', 0);
  }
  if (!antwort.ok) {
    let meldung = 'Die Daten konnten nicht geladen werden.';
    let zeile: number | undefined;
    try {
      const k = (await antwort.json()) as { meldung?: string; zeile?: number };
      if (k.meldung) meldung = k.meldung;
      if (typeof k.zeile === 'number') zeile = k.zeile;
    } catch {
      // Antwort ohne JSON: allgemeine Meldung bleibt
    }
    throw new ApiFehler(meldung, antwort.status, zeile);
  }
  return antwort;
}

/** Wie `rufe`, liest dazu die JSON-Daten der Antwort. */
export async function hole<T>(pfad: string, optionen?: RequestInit): Promise<T> {
  const antwort = await rufe(pfad, optionen);
  try {
    return (await antwort.json()) as T;
  } catch (fehler) {
    if (fehler instanceof DOMException && fehler.name === 'AbortError') throw fehler;
    // z. B. eine HTML-Seite eines vorgeschalteten Servers statt der erwarteten Daten
    throw new ApiFehler('Der Server hat unerwartet geantwortet. Bitte später erneut versuchen.', antwort.status);
  }
}

const uebersichten = new Map<string, Promise<Uebersicht>>();
/** Vergisst die gemerkten Übersichten (für Tests). */
export function vergissUebersichten(): void {
  uebersichten.clear();
}

/** Die Übersicht des ganzen Bestands, mit `land` (Kürzel aus der Adresse) die eines Landes. */
export function ladeUebersicht(land?: string): Promise<Uebersicht> {
  const k = land ?? '';
  let u = uebersichten.get(k);
  if (!u) {
    u = hole<Uebersicht>(`/api/uebersicht${land ? `?land=${encodeURIComponent(land)}` : ''}`).catch((f) => {
      uebersichten.delete(k);
      throw f;
    });
    uebersichten.set(k, u);
  }
  return u;
}

/** Datenquellen und Lizenzen der Fahrplandaten. */
export function ladeQuellen(): Promise<Quellenangaben> {
  return hole<Quellenangaben>('/api/quellen');
}

/** Impressum des Betreibers; null, wenn keines hinterlegt ist. */
export async function ladeImpressum(): Promise<string | null> {
  try {
    return (await hole<{ text: string }>('/api/impressum')).text;
  } catch (f) {
    if (f instanceof ApiFehler && f.status === 404) return null;
    throw f;
  }
}

export interface LinienFilter {
  /** Kürzel aus der Adresse (`de`, `ohne`). */
  land?: string;
  verkehrsmittel?: VerkehrsmittelId;
  unternehmen?: string;
  /** Nur die Linien dieses Systems. */
  system?: string;
  suche?: string;
  gruppe?: 'unternehmen' | 'system';
  seite?: number;
}

export function ladeLinien(f: LinienFilter, signal?: AbortSignal): Promise<LinienSeite> {
  const p = new URLSearchParams();
  if (f.land) p.set('land', f.land);
  if (f.verkehrsmittel) p.set('verkehrsmittel', f.verkehrsmittel);
  if (f.unternehmen) p.set('unternehmen', f.unternehmen);
  if (f.system) p.set('system', f.system);
  if (f.suche) p.set('suche', f.suche);
  if (f.gruppe) p.set('gruppe', f.gruppe);
  if (f.seite) p.set('seite', String(f.seite));
  return hole<LinienSeite>(`/api/linien?${p}`, { signal });
}

export interface GesamtFilter {
  land?: string;
  art?: 'familie' | 'strecke';
  suche?: string;
  seite?: number;
}

export function ladeGesamt(f: GesamtFilter, signal?: AbortSignal): Promise<GesamtSeite> {
  const p = new URLSearchParams();
  if (f.land) p.set('land', f.land);
  if (f.art) p.set('art', f.art);
  if (f.suche) p.set('suche', f.suche);
  if (f.seite) p.set('seite', String(f.seite));
  return hole<GesamtSeite>(`/api/gesamt?${p}`, { signal });
}

/** `alleZeilen`: auch Zeilen, an denen an diesen Tagen keine Fahrt hält; so haben alle Tage dieselben Zeilen. */
export function ladeTabelle(id: string, tage: string, betrieb: boolean, vergangen: boolean, signal?: AbortSignal, alleZeilen = false): Promise<Tabelle> {
  const mehr = `${betrieb ? '&betrieb=1' : ''}${vergangen ? '&vergangen=1' : ''}${alleZeilen ? '&zeilen=alle' : ''}${ohneFernverkehr() ? '&fern=0' : ''}`;
  return hole<Tabelle>(`/api/tabelle/${encodeURIComponent(id)}?tage=${encodeURIComponent(tage)}${mehr}`, { signal });
}

/** Eine einzelne Fahrt auf ganzer Länge, siehe `TabellenSpalte.fahrten`. */
export function ladeFahrt(id: string, signal?: AbortSignal, tag?: string | null, betrieb = false): Promise<FahrtDetail> {
  return hole<FahrtDetail>(`/api/fahrt?id=${encodeURIComponent(id)}${tag ? `&tag=${tag}` : ''}${betrieb ? '&betrieb=1' : ''}`, { signal });
}

export function ladeTagesgruppen(id: string, vergangen: boolean): Promise<Tagesgruppe[]> {
  return hole<Tagesgruppe[]>(`/api/tagesgruppen/${encodeURIComponent(id)}${vergangen ? '?vergangen=1' : ''}`);
}

/** Abfahrtstafel einer Station für einen Tag; `halte`: Bahnhofskennungen, durch Komma getrennt. */
export function ladeTafel(halte: string, datum: string, signal?: AbortSignal): Promise<Abfahrtstafel> {
  return hole<Abfahrtstafel>(`/api/tafel?halte=${encodeURIComponent(halte)}&datum=${encodeURIComponent(datum)}`, { signal });
}

/** Linien und Stationen der Karte für ein Rechteck und eine Zoomstufe. */
/** `linie`: Diese Linie gehört auch dazu, wenn ihr Verkehrsmittel bei der Zoomstufe noch nicht erscheint. */
export function ladeKarte(a: { west: number; sued: number; ost: number; nord: number; zoom: number; linie?: number | null; /** Eigene Zoomstufen, `bus:11,fernverkehr:99`. */ ab?: string | null }, signal?: AbortSignal): Promise<KartenAusschnitt> {
  const p = new URLSearchParams(Object.entries(a).flatMap(([k, w]) => (w === null || w === undefined || w === '' ? [] : [[k, String(w)]])));
  return hole<KartenAusschnitt>(`/api/karte?${p}`, { signal });
}

/** Der Weg über die genannten Stationen mit den Linien daran, für eine Tabelle von der Karte. */
export function ladeKartenweg(ueber: string[], signal?: AbortSignal): Promise<KartenWeg> {
  return hole<KartenWeg>(`/api/karte/weg?${new URLSearchParams({ ueber: ueber.join(',') })}`, { signal });
}

/** Wo die Karte beginnt: [West, Süd, Ost, Nord]; null, wenn der Bestand keine Strecken hat. */
export async function ladeKartenrahmen(): Promise<[number, number, number, number] | null> {
  return (await hole<{ rahmen: [number, number, number, number] | null }>('/api/karte/rahmen')).rahmen;
}
